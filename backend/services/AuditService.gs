var AuditService = (function () {
  function nextAuditId() {
    return "AUD-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase();
  }

  function buildEntry(params) {
    var actor = params.actor || {};
    return {
      Audit_ID: nextAuditId(),
      Timestamp: TimeUtils.nowIso(),
      Actor_ID: actor.userId || params.actorId || "SYSTEM",
      Actor_Email: actor.email || params.actorEmail || "system@allo-innoware.internal",
      Actor_Role: actor.role || params.actorRole || "SYSTEM",
      Action: String(params.action || "UNKNOWN"),
      Task_ID: params.taskId || "",
      Cycle_ID: params.cycleId || "",
      Old_Value: params.oldValue !== undefined && params.oldValue !== null ? String(params.oldValue) : "",
      New_Value: params.newValue !== undefined && params.newValue !== null ? String(params.newValue) : "",
      Description: HtmlSanitizer.sanitizePlainText(params.description || "", 500),
      Request_ID: params.requestId || ""
    };
  }

  function logAction(params) {
    var entry = buildEntry(params);
    AuditRepository.appendAudit(entry);
    return entry;
  }

  function logActions(paramsList) {
    if (!paramsList || paramsList.length === 0) return [];
    var entries = paramsList.map(buildEntry);
    AuditRepository.appendAudits(entries);
    return entries;
  }

  function logExecution(summary) {
    var entry = {
      Execution_ID: "EXE-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase(),
      Started_At: summary.startedAt || TimeUtils.nowIso(),
      Completed_At: summary.completedAt || TimeUtils.nowIso(),
      Function_Name: summary.functionName || "processOperationalTasks",
      Execution_Status: summary.status || "SUCCESS",
      Duration_MS: summary.durationMs || 0,
      Cycles_Processed: summary.cyclesProcessed || 0,
      Alerts_Sent: summary.alertsSent || 0,
      Escalations_Sent: summary.escalationsSent || 0,
      Errors: summary.errors || 0,
      Execution_Summary: HtmlSanitizer.sanitizePlainText(summary.summary || "", 800)
    };
    AuditRepository.appendExecution(entry);
    return entry;
  }

  return {
    logAction: logAction,
    logActions: logActions,
    logExecution: logExecution
  };
})();
