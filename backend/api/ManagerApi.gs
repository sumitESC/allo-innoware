var ManagerApi = (function () {
  function getDashboard(reqObj, actor) {
    var base = ManagerService.getManagerDashboard(actor, reqObj.filters || {});
    base.user = actor;
    base.testMode = ConfigService.isTestMode();
    base.timezone = TimeUtils.getTimezone();
    base.analytics = AnalyticsService.computeOperationsAnalytics(actor, {});
    return base;
  }

  function getPendingReviews(_reqObj, actor) {
    return { reviews: ManagerService.getPendingReviews(actor) };
  }

  function acknowledgeIssue(reqObj, actor, requestId) {
    return ManagerService.acknowledgeIssue(reqObj, actor, requestId);
  }

  function getEscalationHistory(_reqObj, actor) {
    return { escalations: ManagerService.getEscalationHistory(actor) };
  }

  function decideException(reqObj, actor, requestId) {
    return ExceptionService.decideException(reqObj, actor, requestId);
  }

  function getPendingExceptions(_reqObj, actor) {
    return { exceptions: ExceptionService.listPendingForManager(actor) };
  }

  function getOperationsAnalytics(reqObj, actor) {
    return AnalyticsService.computeOperationsAnalytics(actor, reqObj || {});
  }

  return {
    getDashboard: getDashboard,
    getPendingReviews: getPendingReviews,
    acknowledgeIssue: acknowledgeIssue,
    getEscalationHistory: getEscalationHistory,
    decideException: decideException,
    getPendingExceptions: getPendingExceptions,
    getOperationsAnalytics: getOperationsAnalytics
  };
})();
