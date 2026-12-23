var AIController = (function () {
  function askManagerAssistant(reqObj, actor, requestId) {
    return AIIntelligenceService.askAssistant(reqObj.question, actor, requestId, reqObj);
  }

  function generateDailyReport(reqObj, actor, requestId) {
    return AIIntelligenceService.generateReport("DAILY_REPORT", actor, requestId, reqObj);
  }

  function generateWeeklyReport(reqObj, actor, requestId) {
    return AIIntelligenceService.generateReport("WEEKLY_REPORT", actor, requestId, reqObj);
  }

  function getAIProviderStatus(_reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    return {
      user: actor,
      testMode: ConfigService.isTestMode(),
      timezone: TimeUtils.getTimezone(),
      aiEnabled: ConfigService.getBool("AI_ENABLED", true),
      routingMode: ConfigService.getSetting("AI_ROUTING_MODE", "TASK_BASED"),
      groqEnabled: ConfigService.getBool("GROQ_ENABLED", true),
      geminiEnabled: ConfigService.getBool("GEMINI_ENABLED", true),
      huggingfaceEnabled: ConfigService.getBool("HUGGINGFACE_ENABLED", false),
      gatewayHealth: AIIntelligenceService.getGatewayHealthStatus(),
      usage: AIIntelligenceService.getUsageStatistics(),
      recentReports: AuditRepository.listAIReports(15).reverse()
    };
  }

  function getAIUsage(_reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    return AIIntelligenceService.getUsageStatistics();
  }

  function testProvider(reqObj, actor, requestId) {
    return AIIntelligenceService.testProviderConnection(reqObj.provider || "GROQ", actor, requestId, reqObj);
  }

  return {
    askManagerAssistant: askManagerAssistant,
    generateDailyReport: generateDailyReport,
    generateWeeklyReport: generateWeeklyReport,
    getAIProviderStatus: getAIProviderStatus,
    getAIUsage: getAIUsage,
    testProvider: testProvider
  };
})();
