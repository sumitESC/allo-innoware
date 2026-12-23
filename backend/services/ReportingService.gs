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

    var empStats = {};
    for (var j = 0; j < cycles.length; j++) {
      var c = cycles[j];
      var t = taskMap[c.Task_ID] || {};
      var opState = CycleService.computeOperationalState(c, now);
      if (opState === "COMPLETED") completed++;
      if (opState === "PENDING") pending++;
      if (opState === "OVERDUE") overdue++;
      if (String(c.Manager_Acknowledgement_Status) === "PENDING") ackPending++;
      if (c.Escalation_Status && c.Escalation_Status !== "NONE") escalated++;

      var empKey = c.Assigned_Employee_ID || c.Assigned_Employee_Email || "UNASSIGNED";
      if (!empStats[empKey]) {
        empStats[empKey] = { email: c.Assigned_Employee_Email || empKey, open: 0, overdue: 0, completed: 0 };
      }
      if (opState === "COMPLETED") empStats[empKey].completed++;
      else if (opState === "OVERDUE") {
        empStats[empKey].open++;
        empStats[empKey].overdue++;
      } else if (opState === "PENDING") {
        empStats[empKey].open++;
      }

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

    var stateRank = { OVERDUE: 0, PENDING: 1, COMPLETED: 2, CANCELLED: 3 };
    wbRows.sort(function (a, b) {
      var ra = stateRank[a.Operational_State] !== undefined ? stateRank[a.Operational_State] : 9;
      var rb = stateRank[b.Operational_State] !== undefined ? stateRank[b.Operational_State] : 9;
      if (ra !== rb) return ra - rb;
      return String(a.Due_At).localeCompare(String(b.Due_At));
    });

    SpreadsheetRepository.replaceProjectionRows("Employee_Workbench", wbRows);

    var rate = total > 0 ? Math.round((completed / total) * 1000) / 10 : 0;
    var dashRows = [
      { Metric_Key: "TOTAL_CYCLES", Metric_Label: "Total Task Cycles", Metric_Value: "=COUNTA(Task_Cycles!A2:A)", Detail_Scope: "FORMULA_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "COMPLETED_CYCLES", Metric_Label: "Completed Cycles", Metric_Value: '=COUNTIF(Task_Cycles!L2:L,"COMPLETED")', Detail_Scope: "FORMULA_TASK_CYCLES", Last_Refreshed_At: nowIso },
      { Metric_Key: "PENDING_CYCLES", Metric_Label: "Pending (On-Time Open)", Metric_Value: '=COUNTIF(Employee_Workbench!I2:I,"PENDING")', Detail_Scope: "FORMULA_WORKBENCH", Last_Refreshed_At: nowIso },
      { Metric_Key: "OVERDUE_CYCLES", Metric_Label: "Overdue Cycles", Metric_Value: '=COUNTIF(Employee_Workbench!I2:I,"OVERDUE")', Detail_Scope: "FORMULA_WORKBENCH", Last_Refreshed_At: nowIso },
      { Metric_Key: "MANAGER_ACK_PENDING", Metric_Label: "Manager Ack Pending", Metric_Value: '=COUNTIF(Task_Cycles!U2:U,"PENDING")', Detail_Scope: "FORMULA_SLA_ENGINE", Last_Refreshed_At: nowIso },
      { Metric_Key: "LEADERSHIP_ESCALATIONS", Metric_Label: "Leadership Escalations", Metric_Value: '=COUNTIFS(Task_Cycles!Y2:Y,"<>NONE",Task_Cycles!Y2:Y,"<>")', Detail_Scope: "FORMULA_ESCALATION", Last_Refreshed_At: nowIso },
      { Metric_Key: "COMPLETION_PCT", Metric_Label: "Completion Rate (%)", Metric_Value: '=IF(C2>0,ROUND(C3/C2*100,1),0)', Detail_Scope: "FORMULA_CALCULATED", Last_Refreshed_At: nowIso }
    ];
    Object.keys(empStats).sort().forEach(function (eid) {
      var safeId = String(eid).replace(/"/g, "");
      dashRows.push({
        Metric_Key: "EMP_" + eid,
        Metric_Label: "Employee " + eid + " (" + empStats[eid].email + ")",
        Metric_Value: '=COUNTIFS(Employee_Workbench!D2:D,"' + safeId + '",Employee_Workbench!H2:H,"OPEN")&" open ("&COUNTIFS(Employee_Workbench!D2:D,"' + safeId + '",Employee_Workbench!I2:I,"OVERDUE")&" overdue), "&COUNTIFS(Employee_Workbench!D2:D,"' + safeId + '",Employee_Workbench!I2:I,"COMPLETED")&" completed"',
        Detail_Scope: "FORMULA_EMPLOYEE_STATUS",
        Last_Refreshed_At: nowIso
      });
    });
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
