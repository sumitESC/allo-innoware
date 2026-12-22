var AnalyticsService = (function () {
  function computeOperationsAnalytics(actor, options) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    var opts = options || {};
    var cycles = CycleRepository.listAll();
    var tasks = TaskRepository.listAll();
    var exceptions = SpreadsheetRepository.readAllObjects("Task_Exceptions");
    var now = TimeUtils.now();

    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) taskMap[tasks[i].Task_ID] = tasks[i];

    var blockedCycleIds = {};
    for (var e = 0; e < exceptions.length; e++) {
      if (String(exceptions[e].Exception_Type) === "BLOCKED") {
        blockedCycleIds[exceptions[e].Cycle_ID] = true;
      }
    }

    var total = 0;
    var completed = 0;
    var onTimeCompleted = 0;
    var overdueCount = 0;
    var blockedCount = 0;
    var escalatedCount = 0;
    var delaySum = 0;
    var delayCount = 0;
    var ackDelaySum = 0;
    var ackCount = 0;

    var byTask = {};
    var byWeek = {};

    for (var j = 0; j < cycles.length; j++) {
      var c = cycles[j];
      var t = taskMap[c.Task_ID] || {};
      if (!AccessControl.canManageCycle(actor, c, t)) continue;

      total++;
      var status = String(c.Cycle_Status || "OPEN").toUpperCase();
      var opState = CycleService.computeOperationalState(c, now);
      var due = TimeUtils.parseTimestamp(c.Due_At);
      var origDue = c.Original_Due_At ? TimeUtils.parseTimestamp(c.Original_Due_At) : due;

      if (!byTask[c.Task_ID]) {
        byTask[c.Task_ID] = { taskId: c.Task_ID, taskName: c.Task_Name, total: 0, completed: 0, onTime: 0, overdue: 0, blocked: 0 };
      }
      byTask[c.Task_ID].total++;

      var weekKey = TimeUtils.formatDateKey(due).slice(0, 7);
      var dueKey = TimeUtils.formatDateKey(due);
      var wkBucket = dueKey.slice(0, 10);
      if (!byWeek[wkBucket]) byWeek[wkBucket] = { date: wkBucket, total: 0, completed: 0, overdue: 0 };
      byWeek[wkBucket].total++;

      if (blockedCycleIds[c.Cycle_ID] || String(c.Exception_Status) === "BLOCKED") {
        blockedCount++;
        byTask[c.Task_ID].blocked++;
      }
      if (c.Escalation_Status && c.Escalation_Status !== "NONE") {
        escalatedCount++;
      }

      if (status === "COMPLETED") {
        completed++;
        byTask[c.Task_ID].completed++;
        byWeek[wkBucket].completed++;
        if (c.Completed_At) {
          var compDate = TimeUtils.parseTimestamp(c.Completed_At);
          var delayMin = TimeUtils.minutesBetween(compDate, origDue);
          if (delayMin <= 0) {
            onTimeCompleted++;
            byTask[c.Task_ID].onTime++;
          } else {
            delaySum += delayMin;
            delayCount++;
          }
        }
      } else if (opState === "OVERDUE") {
        overdueCount++;
        byTask[c.Task_ID].overdue++;
        byWeek[wkBucket].overdue++;
      }

      if (c.Manager_Reviewed_At && c.Due_At) {
        var alertDelay = parseInt(t.Manager_Alert_Delay_Minutes || 15, 10);
        var alertStart = TimeUtils.addMinutes(due, alertDelay);
        var revDate = TimeUtils.parseTimestamp(c.Manager_Reviewed_At);
        var ackDiff = Math.max(0, TimeUtils.minutesBetween(revDate, alertStart));
        ackDelaySum += ackDiff;
        ackCount++;
      }
    }

    var taskReliability = Object.keys(byTask).map(function (k) {
      var bt = byTask[k];
      bt.reliabilityPct = bt.total > 0 ? Math.round((bt.onTime / bt.total) * 1000) / 10 : 0;
      return bt;
    });

    var weeklyTrend = Object.keys(byWeek).sort().slice(-14).map(function (d) {
      return byWeek[d];
    });

    return {
      computedAt: TimeUtils.formatIsoWithOffset(now),
      totalCycles: total,
      completedCycles: completed,
      onTimeCompletionRatePct: total > 0 ? Math.round((onTimeCompleted / total) * 1000) / 10 : 0,
      avgCompletionDelayMinutes: delayCount > 0 ? Math.round(delaySum / delayCount) : 0,
      overdueFrequencyPct: total > 0 ? Math.round((overdueCount / total) * 1000) / 10 : 0,
      blockedFrequencyPct: total > 0 ? Math.round((blockedCount / total) * 1000) / 10 : 0,
      managerAckAvgMinutes: ackCount > 0 ? Math.round(ackDelaySum / ackCount) : 0,
      escalationFrequencyPct: total > 0 ? Math.round((escalatedCount / total) * 1000) / 10 : 0,
      taskReliability: taskReliability,
      weeklyTrend: weeklyTrend
    };
  }

  return {
    computeOperationsAnalytics: computeOperationsAnalytics
  };
})();
