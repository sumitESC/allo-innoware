var ManagerService = (function () {
  function buildConsolidatedRows(actor, filters) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    var f = filters || {};
    var tasks = TaskRepository.listAll();
    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) {
      taskMap[tasks[i].Task_ID] = tasks[i];
    }

    var allCycles = CycleRepository.listAll();
    var now = TimeUtils.now();
    var rows = [];

    for (var j = 0; j < allCycles.length; j++) {
      var c = allCycles[j];
      var t = taskMap[c.Task_ID] || {};
      if (!AccessControl.canManageCycle(actor, c, t)) {
        continue;
      }
      var opState = CycleService.computeOperationalState(c, now);
      var due = TimeUtils.parseTimestamp(c.Due_At);
      var overdueMin = opState === "OVERDUE" ? Math.max(0, TimeUtils.minutesBetween(now, due)) : 0;

      var row = {
        Cycle_ID: c.Cycle_ID,
        Task_ID: c.Task_ID,
        Task_Name: c.Task_Name,
        Recurrence_Mode: t.Recurrence_Mode || "",
        Frequency_Label: t.Frequency_Value ? (t.Frequency_Value + " " + (t.Frequency_Unit || "DAYS")) : "",
        Assigned_Employee_ID: c.Assigned_Employee_ID,
        Assigned_Employee_Email: c.Assigned_Employee_Email,
        Due_At: c.Due_At,
        Cycle_Status: c.Cycle_Status,
        Operational_State: opState,
        Time_Overdue_Minutes: overdueMin,
        Required_Proof_Type: t.Required_Proof_Type || "",
        Ticket_ID: c.Ticket_ID || "",
        Daily_Confirmation: c.Daily_Confirmation || "FALSE",
        Proof_Link: c.Proof_Link || "",
        Employee_Note: c.Employee_Note || "",
        Completed_By: c.Completed_By || "",
        Completed_At: c.Completed_At || "",
        Manager_Acknowledgement_Status: c.Manager_Acknowledgement_Status || "NOT_REQUIRED",
        Manager_Reviewed_By: c.Manager_Reviewed_By || "",
        Manager_Reviewed_At: c.Manager_Reviewed_At || "",
        Manager_Comment: c.Manager_Comment || "",
        Escalation_Status: c.Escalation_Status || "NONE",
        Escalation_Reason: c.Escalation_Reason || "",
        Exception_Status: c.Exception_Status || "NONE",
        Exception_ID: c.Exception_ID || "",
        Original_Due_At: c.Original_Due_At || c.Due_At,
        SLA_Paused: c.SLA_Paused || "FALSE",
        Evidence_ID: c.Evidence_ID || "",
        Config_Version: c.Config_Version || ""
      };

      if (f.state && f.state !== "ALL") {
        if (f.state === "NEEDS_ACK" && row.Manager_Acknowledgement_Status !== "PENDING") continue;
        else if (f.state === "ESCALATED" && row.Escalation_Status === "NONE") continue;
        else if (["OPEN", "PENDING", "OVERDUE", "COMPLETED"].indexOf(f.state) !== -1) {
          if (f.state === "OPEN" && row.Cycle_Status !== "OPEN") continue;
          if (f.state !== "OPEN" && row.Operational_State !== f.state) continue;
        }
      }
      if (f.employee && f.employee !== "ALL" && row.Assigned_Employee_Email !== f.employee) {
        continue;
      }
      rows.push(row);
    }

    rows.sort(function (a, b) {
      if (a.Operational_State === "OVERDUE" && b.Operational_State !== "OVERDUE") return -1;
      if (b.Operational_State === "OVERDUE" && a.Operational_State !== "OVERDUE") return 1;
      return String(b.Due_At).localeCompare(String(a.Due_At));
    });

    return rows;
  }

  function getManagerDashboard(actor, filters) {
    var rows = buildConsolidatedRows(actor, filters);
    var allForSummary = buildConsolidatedRows(actor, {});

    var totals = {
      totalCycles: allForSummary.length,
      completed: 0,
      pending: 0,
      overdue: 0,
      managerAckPending: 0,
      leadershipEscalations: 0,
      completionRatePct: 0
    };

    var byEmployeeMap = {};
    for (var i = 0; i < allForSummary.length; i++) {
      var r = allForSummary[i];
      if (r.Operational_State === "COMPLETED") totals.completed++;
      if (r.Operational_State === "PENDING") totals.pending++;
      if (r.Operational_State === "OVERDUE") totals.overdue++;
      if (r.Manager_Acknowledgement_Status === "PENDING") totals.managerAckPending++;
      if (r.Escalation_Status && r.Escalation_Status !== "NONE") totals.leadershipEscalations++;

      var empKey = r.Assigned_Employee_Email;
      if (!byEmployeeMap[empKey]) {
        byEmployeeMap[empKey] = {
          employeeEmail: empKey,
          employeeId: r.Assigned_Employee_ID,
          total: 0,
          completed: 0,
          pending: 0,
          overdue: 0,
          escalations: 0
        };
      }
      byEmployeeMap[empKey].total++;
      if (r.Operational_State === "COMPLETED") byEmployeeMap[empKey].completed++;
      if (r.Operational_State === "PENDING") byEmployeeMap[empKey].pending++;
      if (r.Operational_State === "OVERDUE") byEmployeeMap[empKey].overdue++;
      if (r.Escalation_Status && r.Escalation_Status !== "NONE") byEmployeeMap[empKey].escalations++;
    }

    totals.completionRatePct = totals.totalCycles > 0
      ? Math.round((totals.completed / totals.totalCycles) * 1000) / 10
      : 0;

    var employeePerformance = Object.keys(byEmployeeMap).map(function (k) {
      var e = byEmployeeMap[k];
      e.completionRatePct = e.total > 0 ? Math.round((e.completed / e.total) * 1000) / 10 : 0;
      return e;
    });

    return {
      summary: totals,
      employeePerformance: employeePerformance,
      cycles: rows,
      recentAudits: AuditRepository.listAudits(20).reverse(),
      recentNotifications: NotificationRepository.listAll().slice(-25).reverse()
    };
  }

  function getPendingReviews(actor) {
    return buildConsolidatedRows(actor, { state: "NEEDS_ACK" });
  }

  function acknowledgeIssue(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "ACKNOWLEDGE_ISSUE");
    var data = InputValidator.ensureObject(payload);
    var reqId = InputValidator.normalizeRequestId(requestId || data.request_id);
    var cycleId = InputValidator.requireCycleId(data.cycle_id || data.Cycle_ID);
    var comment = InputValidator.validateComment(data.manager_comment || data.Manager_Comment, true);

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var cycle = CycleRepository.findByCycleId(cycleId);
      if (!cycle) {
        throw new Error("NOT_FOUND: Unknown Cycle_ID " + cycleId + ".");
      }
      var task = TaskRepository.findById(cycle.Task_ID);
      if (!AccessControl.canManageCycle(actor, cycle, task)) {
        AuditService.logAction({
          actor: actor,
          action: "UNAUTHORIZED_MANAGER_ACK_ATTEMPT",
          taskId: cycle.Task_ID,
          cycleId: cycleId,
          description: "Unauthorized user attempted manager acknowledgement.",
          requestId: reqId
        });
        throw new Error("FORBIDDEN: You are not authorized to acknowledge cycle " + cycleId + ".");
      }

      var prevAck = cycle.Manager_Acknowledgement_Status || "NOT_REQUIRED";
      var nowIso = TimeUtils.nowIso(task && task.Timezone ? task.Timezone : TimeUtils.getTimezone());

      CycleRepository.updateCycleByRow(cycle._rowIndex, {
        Manager_Acknowledgement_Status: "ACKNOWLEDGED",
        Manager_Reviewed_By: actor.email,
        Manager_Reviewed_At: nowIso,
        Manager_Comment: comment
      });

      AuditService.logAction({
        actor: actor,
        action: "MANAGER_ACKNOWLEDGED",
        taskId: cycle.Task_ID,
        cycleId: cycleId,
        oldValue: prevAck,
        newValue: "ACKNOWLEDGED",
        description: "Manager reviewed & acknowledged issue. Task remains " + cycle.Cycle_Status + ". Comment: " + comment,
        requestId: reqId
      });

      EventService.emit("MANAGER_ACKNOWLEDGED", {
        actor: actor,
        cycleId: cycleId,
        taskId: cycle.Task_ID,
        details: { comment: comment }
      });

      ReportingService.refreshOperationalViews();
      return {
        cycle: CycleRepository.findByCycleId(cycleId),
        previousStatus: prevAck,
        newStatus: "ACKNOWLEDGED",
        taskRemainsOpen: String(cycle.Cycle_Status).toUpperCase() === "OPEN"
      };
    } finally {
      lock.releaseLock();
    }
  }

  function getEscalationHistory(actor) {
    AccessControl.requirePermission(actor, "VIEW_ESCALATION_HISTORY");
    var rows = buildConsolidatedRows(actor, {});
    return rows.filter(function (r) {
      return (r.Escalation_Status && r.Escalation_Status !== "NONE") || r.Manager_Acknowledgement_Status !== "NOT_REQUIRED";
    });
  }

  return {
    getManagerDashboard: getManagerDashboard,
    getPendingReviews: getPendingReviews,
    acknowledgeIssue: acknowledgeIssue,
    getEscalationHistory: getEscalationHistory
  };
})();
