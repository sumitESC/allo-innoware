var AssistantApi = (function () {
  function runWorkflow(reqObj, actor, requestId) {
    return AssistantService.runWorkflow(reqObj, actor, requestId);
  }

  function logClientActivity(reqObj, actor) {
    return TelemetryService.recordActivity(reqObj, actor);
  }

  function getDeviceActivity(_reqObj, actor) {
    return TelemetryService.listDeviceTelemetry(actor);
  }

  return {
    runWorkflow: runWorkflow,
    logClientActivity: logClientActivity,
    getDeviceActivity: getDeviceActivity
  };
})();
