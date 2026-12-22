var EventService = (function () {
  var ALLOWED_EVENTS = {
    TASK_CREATED: true,
    TASK_DUE: true,
    TASK_SUBMITTED: true,
    TASK_COMPLETED: true,
    TASK_BLOCKED: true,
    TASK_REASSIGNED: true,
    MANAGER_ALERT_SENT: true,
    MANAGER_ACKNOWLEDGED: true,
    LEADERSHIP_ESCALATED: true,
    TASK_RESOLVED: true,
    EXCEPTION_REQUESTED: true,
    EXCEPTION_DECIDED: true,
    BACKUP_VERIFIED: true
  };

  function buildEventEntry(eventType, params) {
    var p = params || {};
    var actor = p.actor || {};
    var type = String(eventType || "TASK_CREATED").toUpperCase();
    if (!ALLOWED_EVENTS[type]) type = "TASK_CREATED";

    return {
      Event_ID: "EVT-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase(),
      Event_Type: type,
      Cycle_ID: p.cycleId || "",
      Task_ID: p.taskId || "",
      Timestamp: TimeUtils.nowIso(),
      Actor_ID: actor.userId || p.actorId || "SYSTEM",
      Actor_Email: actor.email || p.actorEmail || "system@allo-innoware.internal",
      Details_JSON: JSON.stringify(p.details || {})
    };
  }

  function emit(eventType, params) {
    var entry = buildEventEntry(eventType, params);
    SpreadsheetRepository.appendObjects("System_Events", [entry]);
    return entry;
  }

  function emitBatch(items) {
    if (!items || items.length === 0) return [];
    var entries = items.map(function (it) {
      return buildEventEntry(it.eventType, it.params || it);
    });
    SpreadsheetRepository.appendObjects("System_Events", entries);
    return entries;
  }

  function listRecent(limit) {
    var rows = SpreadsheetRepository.readAllObjects("System_Events");
    if (limit && rows.length > limit) {
      return rows.slice(rows.length - limit);
    }
    return rows;
  }

  return {
    ALLOWED_EVENTS: ALLOWED_EVENTS,
    emit: emit,
    emitBatch: emitBatch,
    listRecent: listRecent
  };
})();
