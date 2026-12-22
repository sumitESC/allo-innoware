var CycleService = (function () {
  var MAX_DAILY_LOOKBACK_DAYS = 7;

  function acquireLock() {
    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    return lock;
  }

  function buildNewCycleObject(task, cycleNum, occurrenceKey, dueDateObj, prevCycleId, nowIso) {
    var latestVer = null;
    try {
      latestVer = TaskService.getLatestTaskVersion(task.Task_ID);
    } catch (_e) {}
    var snapshot = TaskService.buildConfigSnapshot(task);
    var dueIso = TimeUtils.formatIsoWithOffset(dueDateObj, task.Timezone || TimeUtils.getTimezone());

    return {
      Cycle_ID: CycleRepository.formatCycleId(task.Task_ID, cycleNum),
      Task_ID: task.Task_ID,
      Cycle_Number: cycleNum,
      Occurrence_Key: occurrenceKey,
      Previous_Cycle_ID: prevCycleId || "",
      Next_Cycle_ID: "",
      Task_Name: task.Task_Name,
      Assigned_Employee_ID: task.Assigned_Employee_ID,
      Assigned_Employee_Email: task.Assigned_Employee_Email,
      Created_At: nowIso,
      Due_At: dueIso,
      Original_Due_At: dueIso,
      Cycle_Status: "OPEN",
      Ticket_ID: "",
      Daily_Confirmation: "FALSE",
      Proof_Link: "",
      Employee_Note: "",
      Submitted_By: "",
      Submitted_At: "",
      Completed_By: "",
      Completed_At: "",
      Manager_Acknowledgement_Status: "NOT_REQUIRED",
      Manager_Reviewed_By: "",
      Manager_Reviewed_At: "",
      Manager_Comment: "",
      Escalation_Status: "NONE",
      Escalation_Reason: "",
      Exception_Status: "NONE",
      Exception_ID: "",
      SLA_Paused: "FALSE",
      SLA_Paused_At: "",
      SLA_Paused_Minutes: 0,
      Config_Version: latestVer ? latestVer.Version_ID : (task.Task_ID + "-V001"),
      Config_Snapshot_JSON: JSON.stringify(snapshot),
      Evidence_ID: "",
      Last_Updated_At: nowIso
    };
  }

  function ensureDueCyclesForActiveTasks(options) {
    var opts = options || {};
    var now = TimeUtils.now();
    var tz = TimeUtils.getTimezone();
    var todayKey = TimeUtils.formatDateKey(now, tz);
    var workingSet = TimeUtils.getWorkingDaysSet();
    var holidayMap = TimeUtils.getActiveHolidayMap();

    var lock = opts.skipLock ? null : acquireLock();
    try {
      var tasks = TaskRepository.listActive();
      var allCycles = CycleRepository.listAll();

      var byOccKey = {};
      var byTaskId = {};
      for (var i = 0; i < allCycles.length; i++) {
        var c = allCycles[i];
        byOccKey[String(c.Occurrence_Key)] = c;
        if (!byTaskId[c.Task_ID]) byTaskId[c.Task_ID] = [];
        byTaskId[c.Task_ID].push(c);
      }

      var toInsert = [];
      var nowIso = TimeUtils.formatIsoWithOffset(now, tz);

      for (var t = 0; t < tasks.length; t++) {
        var task = tasks[t];
        var mode = String(task.Recurrence_Mode || "").toUpperCase();
        var taskTz = task.Timezone || tz;
        var dueTime = task.Due_Time || ConfigService.getSetting("DEFAULT_DUE_TIME", "17:00");
        var taskCycles = byTaskId[task.Task_ID] || [];

        var maxNum = 0;
        var latestCycle = null;
        var openCount = 0;
        for (var j = 0; j < taskCycles.length; j++) {
          var tc = taskCycles[j];
          var cn = parseInt(tc.Cycle_Number, 10) || 0;
          if (cn >= maxNum) {
            maxNum = cn;
            latestCycle = tc;
          }
          if (String(tc.Cycle_Status).toUpperCase() === "OPEN") {
            openCount++;
          }
        }

        if (mode === "WORKING_DAY") {
          var startDateKey = TimeUtils.addCalendarDays(todayKey, -(MAX_DAILY_LOOKBACK_DAYS - 1));
          if (task.First_Due_At) {
            var firstKey = TimeUtils.formatDateKey(TimeUtils.parseTimestamp(task.First_Due_At, taskTz), taskTz);
            if (firstKey > startDateKey) startDateKey = firstKey;
          }

          var curKey = startDateKey;
          for (var step = 0; step <= MAX_DAILY_LOOKBACK_DAYS; step++) {
            if (curKey > todayKey) break;
            if (TimeUtils.isWorkingDayKey(curKey, taskTz, workingSet, holidayMap)) {
              var occKey = task.Task_ID + "|WORKDAY|" + curKey;
              if (!byOccKey[occKey]) {
                maxNum += 1;
                var dueObj = TimeUtils.buildDateTimeInZone(curKey, dueTime, taskTz);
                var prevId = latestCycle ? latestCycle.Cycle_ID : "";
                var newCycle = buildNewCycleObject(task, maxNum, occKey, dueObj, prevId, nowIso);
                toInsert.push(newCycle);
                byOccKey[occKey] = newCycle;
                if (latestCycle && latestCycle._rowIndex && !latestCycle.Next_Cycle_ID) {
                  CycleRepository.updateCycleByRow(latestCycle._rowIndex, { Next_Cycle_ID: newCycle.Cycle_ID });
                }
                latestCycle = newCycle;
              }
            }
            curKey = TimeUtils.addCalendarDays(curKey, 1);
          }
        } else if (mode === "COMPLETION_BASED") {
          if (taskCycles.length === 0 && openCount === 0) {
            var initialDue = task.First_Due_At
              ? TimeUtils.parseTimestamp(task.First_Due_At, taskTz)
              : TimeUtils.buildDateTimeInZone(todayKey, dueTime, taskTz);
            var initKey = task.Task_ID + "|COMPLETION|1";
            if (!byOccKey[initKey]) {
              var initCycle = buildNewCycleObject(task, 1, initKey, initialDue, "", nowIso);
              toInsert.push(initCycle);
              byOccKey[initKey] = initCycle;
            }
          }
        }
      }

      if (toInsert.length > 0) {
        CycleRepository.insertCycles(toInsert);
        var auditBatch = [];
        var eventBatch = [];
        for (var k = 0; k < toInsert.length; k++) {
          auditBatch.push({
            action: "CYCLE_CREATED",
            taskId: toInsert[k].Task_ID,
            cycleId: toInsert[k].Cycle_ID,
            newValue: toInsert[k].Due_At,
            description: "Cycle generated automatically (" + toInsert[k].Occurrence_Key + ")."
          });
          eventBatch.push({
            eventType: "TASK_CREATED",
            cycleId: toInsert[k].Cycle_ID,
            taskId: toInsert[k].Task_ID,
            details: { configVersion: toInsert[k].Config_Version, dueAt: toInsert[k].Due_At }
          });
        }
        if (typeof AuditService.logActions === "function") {
          AuditService.logActions(auditBatch);
        } else {
          for (var a = 0; a < auditBatch.length; a++) AuditService.logAction(auditBatch[a]);
        }
        if (typeof EventService.emitBatch === "function") {
          EventService.emitBatch(eventBatch);
        } else {
          for (var e = 0; e < eventBatch.length; e++) EventService.emit(eventBatch[e].eventType, eventBatch[e]);
        }
      }

      return { createdCount: toInsert.length, createdCycles: toInsert };
    } finally {
      if (lock) lock.releaseLock();
    }
  }

  function generateNextCycleAfterCompletion(completedCycle, task, completionDateObj, requestId) {
    var mode = String(task.Recurrence_Mode || "").toUpperCase();
    var taskTz = task.Timezone || TimeUtils.getTimezone();
    var dueTime = task.Due_Time || ConfigService.getSetting("DEFAULT_DUE_TIME", "17:00");
    var workingSet = TimeUtils.getWorkingDaysSet();
    var holidayMap = TimeUtils.getActiveHolidayMap();

    if (completedCycle.Next_Cycle_ID) {
      var existingNext = CycleRepository.findByCycleId(completedCycle.Next_Cycle_ID);
      if (existingNext) return { created: false, cycle: existingNext };
    }

    var compDateKey = TimeUtils.formatDateKey(completionDateObj, taskTz);
    var nextDueKey;
    var occKey;

    if (mode === "WORKING_DAY") {
      nextDueKey = TimeUtils.nextWorkingDayKey(compDateKey, taskTz, workingSet, holidayMap);
      occKey = task.Task_ID + "|WORKDAY|" + nextDueKey;
    } else {
      var openList = CycleRepository.listOpenByTaskId(task.Task_ID);
      if (openList.length > 0) {
        return { created: false, cycle: openList[0], reason: "OPEN_CYCLE_EXISTS" };
      }
      var freqDays = parseInt(task.Frequency_Value || 7, 10);
      nextDueKey = TimeUtils.addCalendarDays(compDateKey, freqDays);
      occKey = task.Task_ID + "|COMPLETION|FROM_" + completedCycle.Cycle_ID;
    }

    var dup = CycleRepository.findByOccurrenceKey(occKey);
    if (dup) {
      if (completedCycle._rowIndex && !completedCycle.Next_Cycle_ID) {
        CycleRepository.updateCycleByRow(completedCycle._rowIndex, { Next_Cycle_ID: dup.Cycle_ID });
      }
      return { created: false, cycle: dup, reason: "OCCURRENCE_KEY_EXISTS" };
    }

    var nextNum = CycleRepository.getNextCycleNumber(task.Task_ID);
    var dueObj = TimeUtils.buildDateTimeInZone(nextDueKey, dueTime, taskTz);
    var nowIso = TimeUtils.nowIso(taskTz);
    var nextCycle = buildNewCycleObject(task, nextNum, occKey, dueObj, completedCycle.Cycle_ID, nowIso);

    CycleRepository.insertCycles([nextCycle]);
    if (completedCycle._rowIndex) {
      CycleRepository.updateCycleByRow(completedCycle._rowIndex, { Next_Cycle_ID: nextCycle.Cycle_ID });
    }

    AuditService.logAction({
      action: "NEXT_CYCLE_GENERATED",
      taskId: task.Task_ID,
      cycleId: nextCycle.Cycle_ID,
      oldValue: completedCycle.Cycle_ID,
      newValue: nextCycle.Due_At,
      description: "Generated next cycle after completion of " + completedCycle.Cycle_ID + ".",
      requestId: requestId
    });

    return { created: true, cycle: nextCycle };
  }

  function computeOperationalState(cycle, referenceNow) {
    var status = String(cycle.Cycle_Status || "OPEN").toUpperCase();
    if (status === "COMPLETED") return "COMPLETED";
    if (status === "CANCELLED") return "CANCELLED";
    var now = referenceNow || TimeUtils.now();
    var due = TimeUtils.parseTimestamp(cycle.Due_At);
    if (now.getTime() > due.getTime()) {
      return "OVERDUE";
    }
    return "PENDING";
  }

  return {
    ensureDueCyclesForActiveTasks: ensureDueCyclesForActiveTasks,
    generateNextCycleAfterCompletion: generateNextCycleAfterCompletion,
    computeOperationalState: computeOperationalState
  };
})();
