var ReportingService = (function () {
  function refreshOperationalViews() {
    var tasks = TaskRepository.listAll();
    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) {
      taskMap[tasks[i].Task_ID] = tasks[i];
    }

    var cycles = CycleRepository.listAll();
    var now = TimeUtils.now();
    var nowIso = TimeUtils.formatIsoWithOffset(now);

    var wbRows = [];
    var total = cycles.length;
    var completed = 0;
    var pending = 0;
    var overdue = 0;
    var ackPending = 0;
    var escalated = 0;

    for (var j = 0; j < cycles.length; j++) {
      var c = cycles[j];
      var t = taskMap[c.Task_ID] || {};
      var opState = CycleService.computeOperationalState(c, now);
      if (opState === "COMPLETED") completed++;
      if (opState === "PENDING") pending++;
      if (opState === "OVERDUE") overdue++;
      if (String(c.Manager_Acknowledgement_Status) === "PENDING") ackPending++;
      if (c.Escalation_Status && c.Escalation_Status !== "NONE") escalated++;

      wbRows.push({
        Cycle_ID: c.Cycle_ID,
        Task_ID: c.Task_ID,
        Task_Name: c.Task_Name,
        Assigned_Employee_ID: c.Assigned_Employee_ID,
        Assigned_Employee_Email: c.Assigned_Employee_Email,
        Due_At: c.Due_At,
        Required_Proof_Type: t.Required_Proof_Type || "",
        Cycle_Status: c.Cycle_Status,
        Operational_State: opState,
        Ticket_ID: c.Ticket_ID || "",
        Daily_Confirmation: c.Daily_Confirmation || "FALSE",
        Proof_Link: c.Proof_Link || "",
        Employee_Note: c.Employee_Note || "",
        Completed_At: c.Completed_At || "",
        Last_Refreshed_At: nowIso
      });
    }

    SpreadsheetRepository.replaceProjectionRows("Employee_Workbench", wbRows);

    var rate = total > 0 ? Math.round((completed / total) * 1000) / 10 : 0;
    var dashRows = [
      { Metric_Key: "TOTAL_CYCLES", Metric_Label: "Total Task Cycles", Metric_Value: total, Detail_Scope: "CANONICAL_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "COMPLETED_CYCLES", Metric_Label: "Completed Cycles", Metric_Value: completed, Detail_Scope: "CANONICAL_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "PENDING_CYCLES", Metric_Label: "Pending (On-Time Open)", Metric_Value: pending, Detail_Scope: "CANONICAL_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "OVERDUE_CYCLES", Metric_Label: "Overdue Cycles", Metric_Value: overdue, Detail_Scope: "CANONICAL_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "MANAGER_ACK_PENDING", Metric_Label: "Manager Ack Pending", Metric_Value: ackPending, Detail_Scope: "SLA_ENGINE", Last_Refreshed_At: nowIso },
      { Metric_Key: "LEADERSHIP_ESCALATIONS", Metric_Label: "Leadership Escalations", Metric_Value: escalated, Detail_Scope: "ESCALATION_ENGINE", Last_Refreshed_At: nowIso },
      { Metric_Key: "COMPLETION_PCT", Metric_Label: "Completion Rate (%)", Metric_Value: rate, Detail_Scope: "CALCULATED", Last_Refreshed_At: nowIso }
    ];
    SpreadsheetRepository.replaceProjectionRows("Manager_Dashboard", dashRows);

    return {
      totalCycles: total,
      completed: completed,
      pending: pending,
      overdue: overdue,
      ackPending: ackPending,
      escalated: escalated,
      completionRatePct: rate
    };
  }

  function buildScopedOperationalSnapshot(actor, periodDays) {
    var days = periodDays || 7;
    var now = TimeUtils.now();
    var cutoffMs = now.getTime() - days * 24 * 60 * 60 * 1000;
    var tasks = TaskRepository.listAll();
    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) taskMap[tasks[i].Task_ID] = tasks[i];

    var cycles = CycleRepository.listAll();
    var scopedCycles = [];
    var completed = 0;
    var pending = 0;
    var overdue = 0;
    var ackPending = 0;
    var escalated = 0;
    var delayMinutesSum = 0;
    var delayCount = 0;

    for (var j = 0; j < cycles.length; j++) {
      var c = cycles[j];
      var t = taskMap[c.Task_ID] || {};
      var role = String(actor.role || "").toUpperCase();

      if (role === "EMPLOYEE") {
        if (!AccessControl.canAccessCycleAsEmployee(actor, c)) continue;
      } else if (role === "MANAGER") {
        if (!AccessControl.canManageCycle(actor, c, t)) continue;
      }

      var opState = CycleService.computeOperationalState(c, now);
      var due = TimeUtils.parseTimestamp(c.Due_At);
      if (opState === "COMPLETED") {
        completed++;
        if (c.Completed_At) {
          var compDate = TimeUtils.parseTimestamp(c.Completed_At);
          var diff = TimeUtils.minutesBetween(compDate, due);
          if (diff > 0) {
            delayMinutesSum += diff;
            delayCount++;
          }
        }
      } else if (opState === "OVERDUE") {
        overdue++;
      } else if (opState === "PENDING") {
        pending++;
      }
      if (c.Manager_Acknowledgement_Status === "PENDING") ackPending++;
      if (c.Escalation_Status && c.Escalation_Status !== "NONE") escalated++;

      var createdMs = TimeUtils.parseTimestamp(c.Created_At || c.Due_At).getTime();
      if (opState !== "COMPLETED" || createdMs >= cutoffMs) {
        var alias = String(c.Assigned_Employee_ID || "EMP").replace(/^USR-/, "");
        scopedCycles.push({
          Cycle_ID: c.Cycle_ID,
          Task_ID: c.Task_ID,
          Task_Name: c.Task_Name,
          Employee_Alias: alias,
          Due_At: c.Due_At,
          Status: opState,
          Exception_Status: c.Exception_Status || "NONE",
          Ticket_ID: c.Ticket_ID || null,
          Daily_Confirmation: c.Daily_Confirmation === "TRUE",
          Manager_Ack: c.Manager_Acknowledgement_Status,
          Escalation: c.Escalation_Status,
          Overdue_Minutes: opState === "OVERDUE" ? TimeUtils.minutesBetween(now, due) : 0,
          Employee_Note: HtmlSanitizer.sanitizePlainText(c.Employee_Note || "", 120)
        });
      }
    }

    var analytics = null;
    try {
      if (actor.role !== "EMPLOYEE") {
        analytics = AnalyticsService.computeOperationsAnalytics(actor, {});
      }
    } catch (_e) {}

    return {
      snapshot_timestamp: TimeUtils.formatIsoWithOffset(now),
      generated_at: TimeUtils.formatIsoWithOffset(now),
      scope_role: actor.role,
      period_days: days,
      counts: {
        total_scoped_cycles: completed + pending + overdue,
        completed: completed,
        pending: pending,
        overdue: overdue,
        manager_ack_pending: ackPending,
        leadership_escalations: escalated,
        avg_delay_minutes: delayCount > 0 ? Math.round(delayMinutesSum / delayCount) : 0
      },
      deterministic_analytics: analytics,
      cycles: scopedCycles.slice(-40)
    };
  }

  return {
    refreshOperationalViews: refreshOperationalViews,
    buildScopedOperationalSnapshot: buildScopedOperationalSnapshot
  };
})();
