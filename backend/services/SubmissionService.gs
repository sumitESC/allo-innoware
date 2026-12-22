var SubmissionService = (function () {
  var _processedRequestsMem = {};

  function isRequestAlreadyProcessed(requestId) {
    if (!requestId) return false;
    if (_processedRequestsMem[requestId]) return true;
    try {
      var cached = CacheService.getScriptCache().get("SUBREQ_" + requestId);
      if (cached) return true;
    } catch (_e) {}
    var audits = AuditRepository.listAudits(250);
    for (var i = audits.length - 1; i >= 0; i--) {
      if (String(audits[i].Request_ID) === String(requestId) && audits[i].Action === "TASK_COMPLETED") {
        return true;
      }
    }
    return false;
  }

  function markRequestProcessed(requestId, cycleId) {
    if (!requestId) return;
    _processedRequestsMem[requestId] = cycleId;
    try {
      CacheService.getScriptCache().put("SUBREQ_" + requestId, String(cycleId), 21600);
    } catch (_e) {}
  }

  function submitCompletion(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "SUBMIT_OWN_TASK");
    var data = InputValidator.ensureObject(payload);
    var reqId = InputValidator.normalizeRequestId(requestId || data.request_id);
    var cycleId = InputValidator.requireCycleId(data.cycle_id || data.Cycle_ID);

    var lock = LockService.getScriptLock();
    lock.waitLock(15000);
    try {
      if (isRequestAlreadyProcessed(reqId)) {
        return {
          idempotentReplay: true,
          cycle: CycleRepository.findByCycleId(cycleId),
          nextCycle: null,
          message: "Submission already processed for request " + reqId + "."
        };
      }

      var cycle = CycleRepository.findByCycleId(cycleId);
      if (!cycle) {
        throw new Error("NOT_FOUND: Unknown Cycle_ID " + cycleId + ".");
      }

      if (!AccessControl.canAccessCycleAsEmployee(actor, cycle)) {
        AuditService.logAction({
          actor: actor,
          action: "UNAUTHORIZED_SUBMISSION_ATTEMPT",
          taskId: cycle.Task_ID,
          cycleId: cycle.Cycle_ID,
          description: "User attempted to submit completion for another employee's cycle.",
          requestId: reqId
        });
        throw new Error("FORBIDDEN: You are not assigned to cycle " + cycleId + ".");
      }

      var status = String(cycle.Cycle_Status || "").toUpperCase();
      if (status !== "OPEN") {
        throw new Error("CONFLICT: Cycle " + cycleId + " is already " + status + " and cannot be resubmitted.");
      }

      var task = TaskRepository.findById(cycle.Task_ID);
      if (!task) {
        throw new Error("CONFIG_ERROR: Parent task " + cycle.Task_ID + " missing from Task_Master.");
      }

      var proofType = String(task.Required_Proof_Type || "TICKET_ID").toUpperCase();
      var ticketId = "";
      var dailyConfirmed = "FALSE";
      var proofLink = InputValidator.validateOptionalUrl(data.proof_link || data.Proof_Link || "");
      var note = InputValidator.validateComment(data.employee_note || data.Employee_Note || "", false);

      if (proofType === "TICKET_ID") {
        ticketId = InputValidator.validateTicketId(data.ticket_id || data.Ticket_ID);
      } else if (proofType === "WHATSAPP_CONFIRMATION") {
        var conf = data.daily_confirmation === true || String(data.daily_confirmation).toLowerCase() === "true";
        if (!conf) {
          throw new Error("VALIDATION_ERROR: Please confirm the WhatsApp update attestation checkbox before submitting.");
        }
        dailyConfirmed = "TRUE";
        if (data.ticket_id) {
          ticketId = HtmlSanitizer.sanitizePlainText(data.ticket_id, 64);
        }
      } else {
        throw new Error("CONFIG_ERROR: Unsupported Required_Proof_Type " + proofType);
      }

      var now = TimeUtils.now();
      var taskTz = task.Timezone || TimeUtils.getTimezone();
      var nowIso = TimeUtils.formatIsoWithOffset(now, taskTz);

      var patch = {
        Cycle_Status: "COMPLETED",
        Ticket_ID: ticketId,
        Daily_Confirmation: dailyConfirmed,
        Proof_Link: proofLink,
        Employee_Note: note,
        Submitted_By: actor.email,
        Submitted_At: nowIso,
        Completed_By: actor.email,
        Completed_At: nowIso
      };

      CycleRepository.updateCycleByRow(cycle._rowIndex, patch);
      markRequestProcessed(reqId, cycleId);

      var cancelledAlerts = NotificationService.cancelPendingForCycle(cycleId, "TASK_COMPLETED");

      var updatedCycle = CycleRepository.findByCycleId(cycleId);

      AuditService.logAction({
        actor: actor,
        action: "TASK_COMPLETED",
        taskId: cycle.Task_ID,
        cycleId: cycleId,
        oldValue: "OPEN",
        newValue: "COMPLETED",
        description: proofType === "TICKET_ID"
          ? ("Completed with Ticket_ID " + ticketId)
          : "Completed with employee WhatsApp update attestation",
        requestId: reqId
      });

      EventService.emit("TASK_SUBMITTED", {
        actor: actor,
        cycleId: cycleId,
        taskId: cycle.Task_ID,
        details: { proofType: proofType, ticketId: ticketId }
      });
      EventService.emit("TASK_COMPLETED", {
        actor: actor,
        cycleId: cycleId,
        taskId: cycle.Task_ID,
        details: { completedAt: nowIso }
      });

      NotificationService.queueResolutionNoticeIfAlerted(updatedCycle, task);

      var nextResult = CycleService.generateNextCycleAfterCompletion(updatedCycle, task, now, reqId);
      ReportingService.refreshOperationalViews();

      return {
        idempotentReplay: false,
        cycle: CycleRepository.findByCycleId(cycleId),
        nextCycle: nextResult.cycle || null,
        nextCycleCreated: Boolean(nextResult.created),
        cancelledPendingNotifications: cancelledAlerts,
        message: "Task cycle " + cycleId + " marked COMPLETED."
      };
    } finally {
      lock.releaseLock();
    }
  }

  return {
    submitCompletion: submitCompletion
  };
})();
