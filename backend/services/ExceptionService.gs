var ExceptionService = (function () {
  function nextExceptionId() {
    return "EXC-" + Utilities.getUuid().replace(/-/g, "").slice(0, 10).toUpperCase();
  }

  function listByCycle(cycleId) {
    return SpreadsheetRepository.readAllObjects("Task_Exceptions").filter(function (e) {
      return String(e.Cycle_ID) === String(cycleId);
    });
  }

  function listPendingForManager(actor) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    var all = SpreadsheetRepository.readAllObjects("Task_Exceptions");
    return all.filter(function (e) {
      return ["BLOCKED", "EXTENSION_REQUESTED", "REASSIGNMENT_REQUESTED", "PAUSED"].indexOf(String(e.Exception_Status)) !== -1;
    });
  }

  function requestException(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "SUBMIT_OWN_TASK");
    var data = InputValidator.ensureObject(payload);
    var cycleId = InputValidator.requireCycleId(data.cycle_id || data.Cycle_ID);
    var reqType = String(data.exception_type || data.Exception_Type || "").toUpperCase();
    var reason = InputValidator.validateComment(data.reason || data.Reason, true);

    if (["BLOCKED", "EXTENSION_REQUESTED", "REASSIGNMENT_REQUESTED"].indexOf(reqType) === -1) {
      throw new Error("VALIDATION_ERROR: Employees may request BLOCKED, EXTENSION_REQUESTED, or REASSIGNMENT_REQUESTED.");
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var cycle = CycleRepository.findByCycleId(cycleId);
      if (!cycle) throw new Error("NOT_FOUND: Unknown Cycle_ID " + cycleId + ".");
      if (!AccessControl.canAccessCycleAsEmployee(actor, cycle)) {
        throw new Error("FORBIDDEN: Cannot submit exception for another employee's cycle.");
      }
      if (String(cycle.Cycle_Status).toUpperCase() !== "OPEN") {
        throw new Error("CONFLICT: Cannot raise exception on non-OPEN cycle " + cycleId + ".");
      }

      var requestedDueAt = "";
      var targetEmail = "";
      if (reqType === "EXTENSION_REQUESTED") {
        if (!data.requested_due_at) {
          throw new Error("VALIDATION_ERROR: requested_due_at is required for deadline extension.");
        }
        var parsedReq = TimeUtils.parseTimestamp(data.requested_due_at);
        var origDue = TimeUtils.parseTimestamp(cycle.Due_At);
        if (parsedReq.getTime() <= origDue.getTime()) {
          throw new Error("VALIDATION_ERROR: Requested deadline must be later than original deadline.");
        }
        requestedDueAt = TimeUtils.formatIsoWithOffset(parsedReq);
      } else if (reqType === "REASSIGNMENT_REQUESTED" && data.target_employee_email) {
        targetEmail = InputValidator.validateEmail(data.target_employee_email);
      }

      var excId = nextExceptionId();
      var nowIso = TimeUtils.nowIso();
      var record = {
        Exception_ID: excId,
        Cycle_ID: cycleId,
        Task_ID: cycle.Task_ID,
        Exception_Type: reqType,
        Exception_Status: reqType,
        Requested_By_ID: actor.userId,
        Requested_By_Email: actor.email,
        Requested_At: nowIso,
        Reason: reason,
        Original_Due_At: cycle.Original_Due_At || cycle.Due_At,
        Requested_Due_At: requestedDueAt,
        Target_Employee_Email: targetEmail,
        Reviewed_By_Email: "",
        Decision_At: "",
        Manager_Comment: "",
        Pause_Started_At: "",
        Pause_Ended_At: ""
      };
      SpreadsheetRepository.appendObjects("Task_Exceptions", [record]);

      var patch = {
        Exception_Status: reqType,
        Exception_ID: excId
      };
      if (!cycle.Original_Due_At) patch.Original_Due_At = cycle.Due_At;
      CycleRepository.updateCycleByRow(cycle._rowIndex, patch);

      AuditService.logAction({
        actor: actor,
        action: "EXCEPTION_" + reqType,
        taskId: cycle.Task_ID,
        cycleId: cycleId,
        oldValue: cycle.Due_At,
        newValue: requestedDueAt || reqType,
        description: reason,
        requestId: requestId
      });

      EventService.emit(reqType === "BLOCKED" ? "TASK_BLOCKED" : "EXCEPTION_REQUESTED", {
        actor: actor,
        cycleId: cycleId,
        taskId: cycle.Task_ID,
        details: { exceptionId: excId, type: reqType, reason: reason }
      });

      ReportingService.refreshOperationalViews();
      return { exception: record, cycle: CycleRepository.findByCycleId(cycleId) };
    } finally {
      lock.releaseLock();
    }
  }

  function decideException(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "ACKNOWLEDGE_ISSUE");
    var data = InputValidator.ensureObject(payload);
    var cycleId = InputValidator.requireCycleId(data.cycle_id || data.Cycle_ID);
    var decision = String(data.decision || data.Exception_Status || "").toUpperCase();
    var comment = InputValidator.validateComment(data.manager_comment || data.Manager_Comment || "", true);

    var validDecisions = [
      "EXTENSION_APPROVED", "EXTENSION_REJECTED",
      "REASSIGNMENT_APPROVED", "PAUSED", "RESUME_SLA", "WAIVED", "CANCELLED"
    ];
    if (validDecisions.indexOf(decision) === -1) {
      throw new Error("VALIDATION_ERROR: Unsupported manager exception decision " + decision);
    }

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      var cycle = CycleRepository.findByCycleId(cycleId);
      if (!cycle) throw new Error("NOT_FOUND: Unknown Cycle_ID " + cycleId + ".");
      var task = TaskRepository.findById(cycle.Task_ID);
      if (!AccessControl.canManageCycle(actor, cycle, task)) {
        throw new Error("FORBIDDEN: Not authorized to decide exception on cycle " + cycleId + ".");
      }

      var allExc = SpreadsheetRepository.readAllObjects("Task_Exceptions");
      var excRow = null;
      if (data.exception_id || cycle.Exception_ID) {
        var targetId = data.exception_id || cycle.Exception_ID;
        for (var i = allExc.length - 1; i >= 0; i--) {
          if (String(allExc[i].Exception_ID) === String(targetId)) {
            excRow = allExc[i];
            break;
          }
        }
      }

      var now = TimeUtils.now();
      var nowIso = TimeUtils.formatIsoWithOffset(now);
      var cyclePatch = {};
      var excPatch = {
        Reviewed_By_Email: actor.email,
        Decision_At: nowIso,
        Manager_Comment: comment
      };

      if (decision === "EXTENSION_APPROVED") {
        var newDueRaw = data.approved_due_at || (excRow && excRow.Requested_Due_At);
        if (!newDueRaw) throw new Error("VALIDATION_ERROR: Approved due timestamp missing.");
        var newDueIso = TimeUtils.formatIsoWithOffset(TimeUtils.parseTimestamp(newDueRaw));
        if (!cycle.Original_Due_At) cyclePatch.Original_Due_At = cycle.Due_At;
        cyclePatch.Due_At = newDueIso;
        cyclePatch.Exception_Status = "EXTENSION_APPROVED";
        excPatch.Exception_Status = "EXTENSION_APPROVED";
      } else if (decision === "EXTENSION_REJECTED") {
        cyclePatch.Exception_Status = "EXTENSION_REJECTED";
        excPatch.Exception_Status = "EXTENSION_REJECTED";
      } else if (decision === "REASSIGNMENT_APPROVED") {
        var nextEmail = InputValidator.validateEmail(data.target_employee_email || (excRow && excRow.Target_Employee_Email));
        var nextUser = UserRepository.findByEmail(nextEmail);
        if (!nextUser || String(nextUser.Active).toUpperCase() !== "TRUE") {
          throw new Error("VALIDATION_ERROR: Target reassignment employee must be an active user.");
        }
        cyclePatch.Assigned_Employee_Email = nextUser.Email;
        cyclePatch.Assigned_Employee_ID = nextUser.User_ID;
        cyclePatch.Exception_Status = "REASSIGNMENT_APPROVED";
        excPatch.Exception_Status = "REASSIGNMENT_APPROVED";
        excPatch.Target_Employee_Email = nextUser.Email;
        EventService.emit("TASK_REASSIGNED", {
          actor: actor,
          cycleId: cycleId,
          taskId: cycle.Task_ID,
          details: { previousEmployee: cycle.Assigned_Employee_Email, newEmployee: nextUser.Email, comment: comment }
        });
      } else if (decision === "PAUSED") {
        cyclePatch.Exception_Status = "PAUSED";
        cyclePatch.SLA_Paused = "TRUE";
        cyclePatch.SLA_Paused_At = nowIso;
        excPatch.Exception_Status = "PAUSED";
        excPatch.Pause_Started_At = nowIso;
      } else if (decision === "RESUME_SLA") {
        var prevPausedMin = parseInt(cycle.SLA_Paused_Minutes || 0, 10) || 0;
        var addedMin = cycle.SLA_Paused_At ? Math.max(0, TimeUtils.minutesBetween(now, TimeUtils.parseTimestamp(cycle.SLA_Paused_At))) : 0;
        cyclePatch.SLA_Paused = "FALSE";
        cyclePatch.SLA_Paused_Minutes = prevPausedMin + addedMin;
        cyclePatch.Exception_Status = "NONE";
        if (excRow) {
          excPatch.Pause_Ended_At = nowIso;
        }
      } else if (decision === "WAIVED" || decision === "CANCELLED") {
        cyclePatch.Exception_Status = decision;
        cyclePatch.Cycle_Status = "CANCELLED";
        excPatch.Exception_Status = decision;
        NotificationService.cancelPendingForCycle(cycleId, "Cycle " + decision + " by manager");
      }

      if (excRow) {
        SpreadsheetRepository.updateRowByIndex("Task_Exceptions", excRow._rowIndex, excPatch);
      } else {
        var createdExcId = nextExceptionId();
        SpreadsheetRepository.appendObjects("Task_Exceptions", [{
          Exception_ID: createdExcId,
          Cycle_ID: cycleId,
          Task_ID: cycle.Task_ID,
          Exception_Type: decision,
          Exception_Status: decision,
          Requested_By_ID: actor.userId,
          Requested_By_Email: actor.email,
          Requested_At: nowIso,
          Reason: comment,
          Original_Due_At: cycle.Original_Due_At || cycle.Due_At,
          Requested_Due_At: cyclePatch.Due_At || "",
          Target_Employee_Email: cyclePatch.Assigned_Employee_Email || "",
          Reviewed_By_Email: actor.email,
          Decision_At: nowIso,
          Manager_Comment: comment,
          Pause_Started_At: excPatch.Pause_Started_At || "",
          Pause_Ended_At: excPatch.Pause_Ended_At || ""
        }]);
        cyclePatch.Exception_ID = createdExcId;
      }

      CycleRepository.updateCycleByRow(cycle._rowIndex, cyclePatch);

      AuditService.logAction({
        actor: actor,
        action: "EXCEPTION_" + decision,
        taskId: cycle.Task_ID,
        cycleId: cycleId,
        oldValue: cycle.Exception_Status || "NONE",
        newValue: cyclePatch.Exception_Status || decision,
        description: comment,
        requestId: requestId
      });

      EventService.emit("EXCEPTION_DECIDED", {
        actor: actor,
        cycleId: cycleId,
        taskId: cycle.Task_ID,
        details: { decision: decision, comment: comment }
      });

      ReportingService.refreshOperationalViews();
      return { cycle: CycleRepository.findByCycleId(cycleId) };
    } finally {
      lock.releaseLock();
    }
  }

  return {
    listByCycle: listByCycle,
    listPendingForManager: listPendingForManager,
    requestException: requestException,
    decideException: decideException
  };
})();
