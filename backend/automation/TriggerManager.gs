var TriggerManager = (function () {
  var HANDLER_NAME = "processOperationalTasks";

  function installOperationalTrigger(intervalMinutes) {
    var mins = parseInt(intervalMinutes || 5, 10);
    if ([1, 5, 10, 15, 30].indexOf(mins) === -1) mins = 5;
    removeOperationalTriggers();
    var trigger = ScriptApp.newTrigger(HANDLER_NAME)
      .timeBased()
      .everyMinutes(mins)
      .create();
    AuditService.logAction({
      action: "TRIGGER_INSTALLED",
      newValue: HANDLER_NAME + " every " + mins + "m",
      description: "Installed time-driven operational scheduler trigger."
    });
    return { installed: true, triggerId: trigger.getUniqueId(), intervalMinutes: mins };
  }

  function removeOperationalTriggers() {
    var triggers = ScriptApp.getProjectTriggers();
    var removed = 0;
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === HANDLER_NAME) {
        ScriptApp.deleteTrigger(triggers[i]);
        removed++;
      }
    }
    return removed;
  }

  function getTriggerStatus() {
    var triggers = ScriptApp.getProjectTriggers();
    var matching = [];
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === HANDLER_NAME) {
        matching.push({
          uniqueId: triggers[i].getUniqueId(),
          handler: triggers[i].getHandlerFunction(),
          eventType: String(triggers[i].getEventType())
        });
      }
    }
    return {
      installed: matching.length > 0,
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
