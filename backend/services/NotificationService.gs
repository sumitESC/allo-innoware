var NotificationService = (function () {
  var MAX_RETRIES = 3;
  var PRIORITY_ORDER = { HIGH: 0, NORMAL: 1, LOW: 2 };
  var _mockEmailProvider = null;

  function setMockEmailProvider(provider) {
    _mockEmailProvider = provider || null;
  }

  function nextNotificationId() {
    return "NTF-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase();
  }

  function resolveRecipient(intendedRecipient) {
    if (ConfigService.isTestMode() || !ConfigService.isRealEmailsEnabled()) {
      return {
        effectiveRecipient: ConfigService.getTestEmail(),
        originalRecipient: intendedRecipient,
        isTestRouted: true
      };
    }
    return {
      effectiveRecipient: intendedRecipient,
      originalRecipient: intendedRecipient,
      isTestRouted: false
    };
  }

  function buildEmailBody(params) {
    var cycle = params.cycle || {};
    var task = params.task || {};
    var extra = params.extraContext || {};
    var type = params.notificationType;
    var routing = resolveRecipient(params.recipient);

    var lines = [];
    if (routing.isTestRouted) {
      lines.push("[TEST MODE ISOLATION] Intended Recipient: " + routing.originalRecipient);
      lines.push("");
    }
    lines.push("Allo Innoware Operations Platform Notification");
    lines.push("Notification Type: " + type);
    lines.push("Task: " + (cycle.Task_Name || task.Task_Name || "") + " (" + (cycle.Task_ID || "") + ")");
    lines.push("Cycle ID: " + (cycle.Cycle_ID || ""));
    lines.push("Assigned Employee: " + (cycle.Assigned_Employee_Email || ""));
    lines.push("Original Deadline: " + (cycle.Due_At || ""));
    lines.push("Current Cycle Status: " + (cycle.Cycle_Status || "OPEN"));
    lines.push("Required Proof: " + (task.Required_Proof_Type || ""));
    if (extra.overdueMinutes !== undefined) {
      lines.push("Time Overdue: " + extra.overdueMinutes + " minutes");
    }
    if (type === "MANAGER_ALERT") {
      lines.push("Required Manager Action: Review and acknowledge issue in Operations Dashboard (acknowledgement does not close employee task).");
      lines.push("Ack SLA Deadline: " + (extra.ackDeadline || ""));
    } else if (type === "LEADERSHIP_NO_ACK") {
      lines.push("Manager Alert Sent At: " + (extra.managerAlertAt || ""));
      lines.push("Missing Acknowledgement Since: " + (extra.ackDeadlineAt || ""));
      lines.push("Escalation Reason: Manager failed to acknowledge overdue task within configured SLA.");
      lines.push("Recommended Action: Follow up with assigned manager and employee immediately.");
    } else if (type === "LEADERSHIP_UNRESOLVED") {
      lines.push("Manager Reviewed By: " + (extra.managerReviewedBy || "") + " at " + (extra.managerReviewedAt || ""));
      lines.push("Manager Comment: " + (extra.managerComment || ""));
      lines.push("Escalation Reason: Task remains incomplete after manager acknowledgement past resolution SLA (" + (extra.resolutionDeadlineAt || "") + ").");
      lines.push("Recommended Intervention: Operational intervention required.");
    } else if (type === "TASK_RESOLVED_NOTICE") {
      lines.push("Resolution: Previously alerted cycle has now been completed by " + (cycle.Completed_By || "") + " at " + (cycle.Completed_At || "") + ".");
    }
    lines.push("");
    lines.push("Dashboard: Open the linked Google Sheet -> Allo Innoware Ops.");
    return lines.join("\n");
  }

  function reserveOutboxEvent(params) {
    var uniqueKey = String(params.uniqueEventKey);
    var lock = params.skipLock ? null : LockService.getScriptLock();
    if (lock) lock.waitLock(15000);
    try {
      var existing = NotificationRepository.findByEventKey(uniqueKey);
      if (existing) {
        return { created: false, notification: existing };
      }
      var routing = resolveRecipient(params.recipient);
      var priority = String(params.notificationPriority || (String(params.notificationType).indexOf("LEADERSHIP_") === 0 ? "HIGH" : "NORMAL")).toUpperCase();
      var obj = {
        Notification_ID: nextNotificationId(),
        Cycle_ID: params.cycle ? params.cycle.Cycle_ID : "",
        Unique_Event_Key: uniqueKey,
        Notification_Type: params.notificationType,
        Notification_Priority: priority,
        Recipient: routing.effectiveRecipient,
        Subject: HtmlSanitizer.sanitizePlainText(params.subject, 240),
        Notification_Status: "PENDING",
        Created_At: TimeUtils.nowIso(),
        Claimed_At: "",
        Sent_At: "",
        Retry_Count: 0,
        Last_Error: "",
        Delivery_Reference: JSON.stringify({
          intendedRecipient: routing.originalRecipient,
          testRouted: routing.isTestRouted,
          body: params.bodyOverride || buildEmailBody(params)
        }),
        Digest_Batch_ID: ""
      };
      NotificationRepository.insertNotification(obj);
      return { created: true, notification: obj };
    } finally {
      if (lock) lock.releaseLock();
    }
  }

  function queueResolutionNoticeIfAlerted(cycle, task) {
    if (!cycle || !task) return { created: false };
    var priorAlert = NotificationRepository.findByEventKey("MANAGER_ALERT|" + cycle.Cycle_ID);
    if (!priorAlert || String(priorAlert.Notification_Status).toUpperCase() !== "SENT") {
      return { created: false };
    }
    var res = reserveOutboxEvent({
      cycle: cycle,
      task: task,
      notificationType: "TASK_RESOLVED_NOTICE",
      notificationPriority: "LOW",
      recipient: task.Manager_Email,
      uniqueEventKey: "TASK_RESOLVED|" + cycle.Cycle_ID,
      subject: "[Allo Innoware Ops] Resolved: " + cycle.Task_Name + " (" + cycle.Cycle_ID + ")",
      skipLock: true
    });
    if (res.created) {
      EventService.emit("TASK_RESOLVED", {
        cycleId: cycle.Cycle_ID,
        taskId: cycle.Task_ID,
        details: { completedBy: cycle.Completed_By }
      });
    }
    return res;
  }

  function sendSingleEmail(recipient, subject, body, eventKey) {
    if (_mockEmailProvider) {
      return _mockEmailProvider.send({
        to: recipient,
        subject: subject,
        body: body,
        eventKey: eventKey
      });
    }
    var quota = MailApp.getRemainingDailyQuota();
    if (quota <= 0) {
      var qErr = new Error("QUOTA_EXCEEDED: Gmail remaining daily quota is 0.");
      qErr.retryable = true;
      throw qErr;
    }
    MailApp.sendEmail({
      to: recipient,
      subject: subject,
      body: body
    });
    return { ok: true, reference: "MAILAPP-" + TimeUtils.now().getTime() };
  }

  function sendManagerOverdueDigest(options) {
    var opts = options || {};
    var rows = NotificationRepository.listAll();
    var byManager = {};

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (String(r.Notification_Status).toUpperCase() !== "PENDING") continue;
      if (String(r.Notification_Type).toUpperCase() !== "MANAGER_ALERT") continue;

      var meta = {};
      try { meta = JSON.parse(r.Delivery_Reference || "{}"); } catch (_e) {}
      var intendedMgr = meta.intendedRecipient || r.Recipient;
      if (!byManager[intendedMgr]) byManager[intendedMgr] = [];
      byManager[intendedMgr].push({ row: r, meta: meta });
    }

    var digestsSent = 0;
    var itemsAggregated = 0;
    var mgrKeys = Object.keys(byManager);

    for (var m = 0; m < mgrKeys.length; m++) {
      var mgr = mgrKeys[m];
      var group = byManager[mgr];
      if (group.length < 2 && !opts.forceDigestForSingle) {
        continue;
      }
      var batchId = "DIG-" + TimeUtils.formatDateKey(TimeUtils.now()).replace(/-/g, "") + "-" + (m + 1);
      var routing = resolveRecipient(mgr);
      var lines = [];
      if (routing.isTestRouted) {
        lines.push("[TEST MODE ISOLATION] Intended Manager: " + mgr);
        lines.push("");
      }
      lines.push("Allo Innoware Operations — Daily Manager Overdue Digest (" + group.length + " issues)");
      lines.push("Digest Batch ID: " + batchId);
      lines.push("");
      for (var g = 0; g < group.length; g++) {
        var item = group[g].row;
        lines.push((g + 1) + ". " + item.Subject + " | Cycle: " + item.Cycle_ID + " | Key: " + item.Unique_Event_Key);
      }

      for (var k = 0; k < group.length; k++) {
        NotificationRepository.updateByRow(group[k].row._rowIndex, {
          Notification_Status: "CLAIMED",
          Claimed_At: TimeUtils.nowIso()
        });
      }

      try {
        var res = sendSingleEmail(
          routing.effectiveRecipient,
          "[Allo Innoware Digest] " + group.length + " Overdue Task Alerts (" + batchId + ")",
          lines.join("\n"),
          "MANAGER_DIGEST|" + batchId
        );
        if (res && res.uncertainAfterSend) {
          for (var u = 0; u < group.length; u++) {
            NotificationRepository.updateByRow(group[u].row._rowIndex, {
              Notification_Status: "UNKNOWN",
              Digest_Batch_ID: batchId,
              Last_Error: "Digest dispatch uncertain after send."
            });
          }
          continue;
        }
        var sentAt = TimeUtils.nowIso();
        for (var s = 0; s < group.length; s++) {
          var rowObj = group[s].row;
          NotificationRepository.updateByRow(rowObj._rowIndex, {
            Notification_Status: "SENT",
            Sent_At: sentAt,
            Digest_Batch_ID: batchId,
            Last_Error: "",
            Delivery_Reference: JSON.stringify({
              intendedRecipient: mgr,
              effectiveRecipient: routing.effectiveRecipient,
              digestBatchId: batchId,
              providerRef: (res && res.reference) || batchId
            })
          });
          EventService.emit("MANAGER_ALERT_SENT", {
            cycleId: rowObj.Cycle_ID,
            details: { digestBatchId: batchId, recipient: routing.effectiveRecipient }
          });
          itemsAggregated++;
        }
        digestsSent++;
      } catch (err) {
        var errMsg = String(err && err.message ? err.message : err);
        for (var f = 0; f < group.length; f++) {
          var failRow = group[f].row;
          NotificationRepository.updateByRow(failRow._rowIndex, {
            Notification_Status: "FAILED",
            Retry_Count: (parseInt(failRow.Retry_Count || 0, 10) || 0) + 1,
            Last_Error: errMsg
          });
        }
      }
    }

    return { digestsSent: digestsSent, itemsAggregated: itemsAggregated };
  }

  function processOutbox(options) {
    var opts = options || {};
    var lock = opts.skipLock ? null : LockService.getScriptLock();
    if (lock) lock.waitLock(15000);
    var stats = { processed: 0, sent: 0, failed: 0, unknown: 0, skippedUnknown: 0, digestsSent: 0 };

    try {
      if (ConfigService.getBool("ENABLE_MANAGER_DIGEST", false) || opts.useDigest) {
        var digRes = sendManagerOverdueDigest({ forceDigestForSingle: false });
        stats.digestsSent = digRes.digestsSent;
        stats.sent += digRes.itemsAggregated;
      }

      var rows = NotificationRepository.listAll();
      rows.sort(function (a, b) {
        var pa = PRIORITY_ORDER[String(a.Notification_Priority || "NORMAL").toUpperCase()];
        var pb = PRIORITY_ORDER[String(b.Notification_Priority || "NORMAL").toUpperCase()];
        return (pa === undefined ? 1 : pa) - (pb === undefined ? 1 : pb);
      });

      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        var status = String(row.Notification_Status || "").toUpperCase();

        if (status === "UNKNOWN") {
          stats.skippedUnknown++;
          continue;
        }
        if (status !== "PENDING" && status !== "FAILED") continue;

        var retries = parseInt(row.Retry_Count || 0, 10) || 0;
        if (status === "FAILED" && retries >= MAX_RETRIES) continue;

        if (row.Cycle_ID && String(row.Notification_Type) !== "TASK_RESOLVED_NOTICE") {
          var cycle = CycleRepository.findByCycleId(row.Cycle_ID);
          if (cycle && String(cycle.Cycle_Status).toUpperCase() !== "OPEN") {
            NotificationRepository.updateByRow(row._rowIndex, {
              Notification_Status: "CANCELLED",
              Last_Error: "Cycle closed before dispatch."
            });
            continue;
          }
        }

        stats.processed++;
        NotificationRepository.updateByRow(row._rowIndex, {
          Notification_Status: "CLAIMED",
          Claimed_At: TimeUtils.nowIso()
        });

        var meta = {};
        try { meta = JSON.parse(row.Delivery_Reference || "{}"); } catch (_e) {}
        var effectiveRecipient = (ConfigService.isTestMode() || !ConfigService.isRealEmailsEnabled())
          ? ConfigService.getTestEmail()
          : row.Recipient;
        var emailBody = meta.body || ("Allo Innoware Ops Alert for Cycle " + row.Cycle_ID + " (" + row.Unique_Event_Key + ")");

        try {
          var sendRes = sendSingleEmail(effectiveRecipient, row.Subject, emailBody, row.Unique_Event_Key);
          if (sendRes && sendRes.uncertainAfterSend) {
            NotificationRepository.updateByRow(row._rowIndex, {
              Notification_Status: "UNKNOWN",
              Last_Error: sendRes.error || "Uncertain dispatch: script interrupted after mail handoff."
            });
            stats.unknown++;
            AuditService.logAction({
              action: "NOTIFICATION_UNKNOWN_STATE",
              cycleId: row.Cycle_ID,
              newValue: row.Unique_Event_Key,
              description: "Notification marked UNKNOWN; requires manual reconciliation before resend."
            });
            continue;
          }

          NotificationRepository.updateByRow(row._rowIndex, {
            Notification_Status: "SENT",
            Sent_At: TimeUtils.nowIso(),
            Last_Error: "",
            Delivery_Reference: JSON.stringify({
              intendedRecipient: meta.intendedRecipient || row.Recipient,
              effectiveRecipient: effectiveRecipient,
              testRouted: ConfigService.isTestMode() || !ConfigService.isRealEmailsEnabled(),
              providerRef: (sendRes && sendRes.reference) || "SENT"
            })
          });
          stats.sent++;

          if (row.Notification_Type === "MANAGER_ALERT") {
            EventService.emit("MANAGER_ALERT_SENT", {
              cycleId: row.Cycle_ID,
              details: { notificationId: row.Notification_ID, recipient: effectiveRecipient }
            });
          } else if (String(row.Notification_Type).indexOf("LEADERSHIP_") === 0) {
            EventService.emit("LEADERSHIP_ESCALATED", {
              cycleId: row.Cycle_ID,
              details: { type: row.Notification_Type, notificationId: row.Notification_ID }
            });
          }

          AuditService.logAction({
            action: "NOTIFICATION_SENT",
            cycleId: row.Cycle_ID,
            newValue: row.Unique_Event_Key + " -> " + effectiveRecipient,
            description: "Email dispatched via Notification Outbox."
          });
        } catch (err) {
          var nextRetries = retries + 1;
          var errMsg = String(err && err.message ? err.message : err);
          if (err && err.uncertainAfterSend) {
            NotificationRepository.updateByRow(row._rowIndex, { Notification_Status: "UNKNOWN", Last_Error: errMsg });
            stats.unknown++;
          } else {
            NotificationRepository.updateByRow(row._rowIndex, {
              Notification_Status: "FAILED",
              Retry_Count: nextRetries,
              Last_Error: errMsg
            });
            stats.failed++;
            if (nextRetries >= MAX_RETRIES) {
              NotificationRepository.insertDeadLetter({
                Dead_Letter_ID: "DLQ-" + Utilities.getUuid().replace(/-/g, "").slice(0, 10).toUpperCase(),
                Timestamp: TimeUtils.nowIso(),
                Source_Type: "NOTIFICATION_OUTBOX",
                Reference_ID: row.Notification_ID,
                Error_Category: errMsg.indexOf("QUOTA_EXCEEDED") !== -1 ? "QUOTA_EXCEEDED" : "MAX_RETRIES_EXCEEDED",
                Error_Message: errMsg,
                Payload_Snapshot: row.Unique_Event_Key,
                Resolved: "FALSE",
                Resolution_Note: ""
              });
            }
          }
        }
      }
      return stats;
    } finally {
      if (lock) lock.releaseLock();
    }
  }

  function cancelPendingForCycle(cycleId, reason) {
    var rows = NotificationRepository.listByCycleId(cycleId);
    var cancelled = 0;
    for (var i = 0; i < rows.length; i++) {
      var st = String(rows[i].Notification_Status || "").toUpperCase();
      if (st === "PENDING" || st === "FAILED") {
        NotificationRepository.updateByRow(rows[i]._rowIndex, {
          Notification_Status: "CANCELLED",
          Last_Error: reason || "Resolved before dispatch"
        });
        cancelled++;
      }
    }
    return cancelled;
  }

  function reconcileUnknownNotification(notificationId, resolutionAction, actor, requestId) {
    AccessControl.requirePermission(actor, "RECONCILE_NOTIFICATIONS");
    var row = NotificationRepository.findByNotificationId(notificationId);
    if (!row) throw new Error("NOT_FOUND: Notification_ID " + notificationId + " not found.");
    var current = String(row.Notification_Status || "").toUpperCase();
    if (current !== "UNKNOWN" && current !== "CLAIMED" && current !== "FAILED") {
      throw new Error("CONFLICT: Notification is " + current + ", reconciliation applies only to UNKNOWN, FAILED, or stale CLAIMED states.");
    }
    var action = String(resolutionAction || "").toUpperCase();
    if (action !== "MARK_SENT" && action !== "APPROVE_RESEND" && action !== "CANCEL") {
      throw new Error("VALIDATION_ERROR: resolutionAction must be MARK_SENT, APPROVE_RESEND, or CANCEL.");
    }
    var newStatus = action === "MARK_SENT" ? "SENT" : (action === "APPROVE_RESEND" ? "PENDING" : "CANCELLED");
    var patch = {
      Notification_Status: newStatus,
      Last_Error: "Reconciled by " + actor.email + " (" + action + ")"
    };
    if (newStatus === "SENT") patch.Sent_At = TimeUtils.nowIso();
    if (newStatus === "PENDING") patch.Retry_Count = 0;
    NotificationRepository.updateByRow(row._rowIndex, patch);
    AuditService.logAction({
      actor: actor,
      action: "NOTIFICATION_RECONCILED",
      cycleId: row.Cycle_ID,
      oldValue: current,
      newValue: newStatus,
      description: "Admin reconciled notification " + notificationId + " via " + action,
      requestId: requestId
    });
    return NotificationRepository.findByNotificationId(notificationId);
  }

  return {
    setMockEmailProvider: setMockEmailProvider,
    reserveOutboxEvent: reserveOutboxEvent,
    queueResolutionNoticeIfAlerted: queueResolutionNoticeIfAlerted,
    sendManagerOverdueDigest: sendManagerOverdueDigest,
    processOutbox: processOutbox,
    cancelPendingForCycle: cancelPendingForCycle,
    reconcileUnknownNotification: reconcileUnknownNotification
  };
})();
