var SlaService = (function () {
  function getNextWorkingDayResolutionTime(dueDate, task) {
    var tz = (task && task.Timezone) || TimeUtils.getTimezone();
    var workingSet = TimeUtils.getWorkingDaysSet();
    var holidayMap = TimeUtils.getActiveHolidayMap();
    var dueKey = TimeUtils.formatDateKey(dueDate, tz);
    var nextWorkKey = TimeUtils.nextWorkingDayKey(dueKey, tz, workingSet, holidayMap);
    var resClock = ConfigService.getSetting("DEFAULT_RESOLUTION_SLA", "10:00");
    return TimeUtils.buildDateTimeInZone(nextWorkKey, resClock, tz);
  }

  function evaluateOpenCycles(options) {
    var opts = options || {};
    var now = TimeUtils.now();
    var tasks = TaskRepository.listAll();
    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) {
      taskMap[tasks[i].Task_ID] = tasks[i];
    }

    var openCycles = CycleRepository.listOpenCycles();
    var stats = {
      evaluated: openCycles.length,
      managerAlertsQueued: 0,
      noAckEscalationsQueued: 0,
      unresolvedEscalationsQueued: 0,
      errors: 0
    };

    for (var j = 0; j < openCycles.length; j++) {
      var cycle = openCycles[j];
      try {
        var task = taskMap[cycle.Task_ID];
        if (!task) continue;

        var effectiveCfg = task;
        if (cycle.Config_Snapshot_JSON) {
          try {
            var snap = JSON.parse(cycle.Config_Snapshot_JSON);
            if (snap && snap.Task_ID) {
              effectiveCfg = Object.assign({}, task, snap);
            }
          } catch (_eCfg) {}
        }

        var excStatus = String(cycle.Exception_Status || "NONE").toUpperCase();
        if (String(cycle.SLA_Paused).toUpperCase() === "TRUE" || excStatus === "PAUSED" || excStatus === "WAIVED" || excStatus === "CANCELLED") {
          continue;
        }

        var pausedMinutes = parseInt(cycle.SLA_Paused_Minutes || 0, 10) || 0;
        var dueRaw = TimeUtils.parseTimestamp(cycle.Due_At, effectiveCfg.Timezone || TimeUtils.getTimezone());
        var due = TimeUtils.addMinutes(dueRaw, pausedMinutes);
        var alertDelayMin = parseInt(effectiveCfg.Manager_Alert_Delay_Minutes || ConfigService.getInt("DEFAULT_MANAGER_ALERT_DELAY", 15), 10);
        var ackSlaMin = parseInt(effectiveCfg.Manager_Acknowledgement_SLA_Minutes || ConfigService.getInt("DEFAULT_MANAGER_ACK_SLA", 120), 10);

        var managerAlertAt = TimeUtils.addMinutes(due, alertDelayMin);
        var ackDeadlineAt = TimeUtils.addMinutes(managerAlertAt, ackSlaMin);
        var resolutionDeadlineAt = getNextWorkingDayResolutionTime(due, effectiveCfg);

        var ackStatus = String(cycle.Manager_Acknowledgement_Status || "NOT_REQUIRED").toUpperCase();
        var escStatus = String(cycle.Escalation_Status || "NONE").toUpperCase();

        if (now.getTime() >= due.getTime() && ackStatus === "NOT_REQUIRED") {
          EventService.emit("TASK_DUE", {
            cycleId: cycle.Cycle_ID,
            taskId: cycle.Task_ID,
            details: { dueAt: cycle.Due_At }
          });
        }

        if (now.getTime() >= managerAlertAt.getTime()) {
          if (ackStatus === "NOT_REQUIRED") {
            CycleRepository.updateCycleByRow(cycle._rowIndex, {
              Manager_Acknowledgement_Status: "PENDING"
            });
            cycle.Manager_Acknowledgement_Status = "PENDING";
            ackStatus = "PENDING";
          }
          var alertRes = NotificationService.reserveOutboxEvent({
            cycle: cycle,
            task: effectiveCfg,
            notificationType: "MANAGER_ALERT",
            notificationPriority: "NORMAL",
            recipient: effectiveCfg.Manager_Email,
            uniqueEventKey: "MANAGER_ALERT|" + cycle.Cycle_ID,
            subject: "[Allo Innoware Ops] Overdue Task Alert: " + cycle.Task_Name + " (" + cycle.Cycle_ID + ")",
            skipLock: Boolean(opts.skipLock),
            extraContext: {
              overdueMinutes: TimeUtils.minutesBetween(now, due),
              ackDeadline: TimeUtils.formatIsoWithOffset(ackDeadlineAt, effectiveCfg.Timezone)
            }
          });
          if (alertRes.created) stats.managerAlertsQueued++;
        }

        var escRes = EscalationService.evaluateEscalationForCycle({
          cycle: cycle,
          task: effectiveCfg,
          now: now,
          due: due,
          managerAlertAt: managerAlertAt,
          ackDeadlineAt: ackDeadlineAt,
          resolutionDeadlineAt: resolutionDeadlineAt,
          ackStatus: ackStatus,
          escStatus: escStatus,
          skipLock: Boolean(opts.skipLock)
        });
        stats.noAckEscalationsQueued += escRes.noAckQueued || 0;
        stats.unresolvedEscalationsQueued += escRes.unresolvedQueued || 0;
      } catch (err) {
        stats.errors++;
        AuditService.logAction({
          action: "SLA_EVALUATION_ERROR",
          taskId: cycle.Task_ID,
          cycleId: cycle.Cycle_ID,
          description: "Error evaluating SLA: " + String(err)
        });
      }
    }

    return stats;
  }

  return {
    getNextWorkingDayResolutionTime: getNextWorkingDayResolutionTime,
    evaluateOpenCycles: evaluateOpenCycles
  };
})();
