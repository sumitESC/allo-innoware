var TriggerManager = (function () {
  var HANDLER_NAME = "processOperationalTasks";
  var EDIT_HANDLER_NAME = "handleSpreadsheetEdit";

  function installOperationalTrigger(intervalMinutes) {
    var mins = parseInt(intervalMinutes || 5, 10);
    if ([1, 5, 10, 15, 30].indexOf(mins) === -1) mins = 5;
    removeOperationalTriggers();
    var trigger = ScriptApp.newTrigger(HANDLER_NAME)
      .timeBased()
      .everyMinutes(mins)
      .create();
    var editTriggerId = "";
    try {
      var ss = SpreadsheetRepository.getSpreadsheet();
      if (ss && ss.getId && ScriptApp.newTrigger(EDIT_HANDLER_NAME).forSpreadsheet) {
        var editTrig = ScriptApp.newTrigger(EDIT_HANDLER_NAME)
          .forSpreadsheet(ss.getId())
          .onEdit()
          .create();
        editTriggerId = editTrig.getUniqueId();
      }
    } catch (_eEdit) {}
    AuditService.logAction({
      action: "TRIGGER_INSTALLED",
      newValue: HANDLER_NAME + " every " + mins + "m" + (editTriggerId ? (", " + EDIT_HANDLER_NAME) : ""),
      description: "Installed time-driven operational scheduler trigger and single-point sheet edit automation."
    });
    return { installed: true, triggerId: trigger.getUniqueId(), editTriggerId: editTriggerId, intervalMinutes: mins };
  }

  function removeOperationalTriggers() {
    var triggers = ScriptApp.getProjectTriggers();
    var removed = 0;
    for (var i = 0; i < triggers.length; i++) {
      var fn = triggers[i].getHandlerFunction();
      if (fn === HANDLER_NAME || fn === EDIT_HANDLER_NAME) {
        ScriptApp.deleteTrigger(triggers[i]);
        removed++;
      }
    }
    return removed;
  }

  function getTriggerStatus() {
    var triggers = ScriptApp.getProjectTriggers();
    var matching = [];
    var hasEditTrigger = false;
    for (var i = 0; i < triggers.length; i++) {
      var fn = triggers[i].getHandlerFunction();
      if (fn === HANDLER_NAME) {
        matching.push({
          uniqueId: triggers[i].getUniqueId(),
          handler: fn,
          eventType: String(triggers[i].getEventType())
        });
      } else if (fn === EDIT_HANDLER_NAME) {
        hasEditTrigger = true;
      }
    }
    return {
      installed: matching.length > 0,
      hasEditTrigger: hasEditTrigger,
      count: matching.length,
      triggers: matching
    };
  }

  return {
    HANDLER_NAME: HANDLER_NAME,
    installOperationalTrigger: installOperationalTrigger,
    removeOperationalTriggers: removeOperationalTriggers,
    getTriggerStatus: getTriggerStatus
  };
})();
