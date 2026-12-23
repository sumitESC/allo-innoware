var HealthMonitor = (function () {
  function runSystemHealthCheck(includeLiveAIProbes) {
    var checks = [];
    var now = TimeUtils.now();

    function addCheck(name, ok, detail) {
      checks.push({ name: name, ok: Boolean(ok), detail: String(detail || "") });
    }

    var ss = null;
    try {
      ss = SpreadsheetRepository.getSpreadsheet();
      addCheck("SPREADSHEET_CONNECTION", Boolean(ss), ss ? "Connected to " + ss.getName() : "Not connected");
    } catch (e) {
      addCheck("SPREADSHEET_CONNECTION", false, String(e));
    }

    var requiredSheets = Object.keys(SpreadsheetRepository.SCHEMAS);
    var missingSheets = [];
    var headerErrors = [];
    for (var i = 0; i < requiredSheets.length; i++) {
      var sName = requiredSheets[i];
      var hv = SpreadsheetRepository.validateSheetHeaders(sName);
      if (!hv.ok) {
        if (hv.error.indexOf("Missing sheet") !== -1) missingSheets.push(sName);
        else headerErrors.push(hv.error);
      }
    }
    addCheck("REQUIRED_SHEETS_EXIST", missingSheets.length === 0, missingSheets.length === 0 ? ("All " + requiredSheets.length + " sheets present") : "Missing: " + missingSheets.join(", "));
    addCheck("REQUIRED_HEADERS_VALID", headerErrors.length === 0, headerErrors.length === 0 ? "All schemas verified" : headerErrors.join("; "));

    var expectedTz = ConfigService.getSetting("SYSTEM_TIMEZONE", "Asia/Kolkata");
    var ssTz = ss ? ss.getSpreadsheetTimeZone() : "";
    var scriptTz = Session.getScriptTimeZone();
    addCheck("TIMEZONE_ALIGNMENT", ssTz === expectedTz && scriptTz === expectedTz, "Expected=" + expectedTz + ", Sheet=" + ssTz + ", Script=" + scriptTz);

    var trig = TriggerManager.getTriggerStatus();
    addCheck("OPERATIONAL_TRIGGER", trig.installed, trig.installed ? trig.count + " trigger(s) active" : "Operational trigger not installed");

    var emailQuota = 0;
    try {
      emailQuota = MailApp.getRemainingDailyQuota();
      addCheck("EMAIL_AUTHORIZATION", true, "MailApp authorized");
      addCheck("EMAIL_QUOTA_AVAILABLE", emailQuota > 0, "Remaining daily quota: " + emailQuota);
    } catch (e2) {
      addCheck("EMAIL_AUTHORIZATION", false, String(e2));
      addCheck("EMAIL_QUOTA_AVAILABLE", false, "Unavailable");
    }

    var gw = ConfigService.getGatewayConfig();
    addCheck("AI_GATEWAY_CONFIGURED", Boolean(gw.url && gw.secret), gw.url ? "Gateway URL configured" : "AI_GATEWAY_URL or signing secret missing");

    var aiEnabled = ConfigService.getBool("AI_ENABLED", true);
    addCheck("AI_PROVIDER_CONFIG", true, "AI_ENABLED=" + aiEnabled + ", Env=" + ConfigService.getEnvironment());

    if (includeLiveAIProbes && gw.url) {
      var gwHealth = AIIntelligenceService.getGatewayHealthStatus();
      addCheck("CLOUDFLARE_GATEWAY_HEALTH", gwHealth.ok, gwHealth.ok ? "HTTP 200" : (gwHealth.error || "HTTP " + gwHealth.httpStatus));
    } else {
      addCheck("CLOUDFLARE_GATEWAY_HEALTH", Boolean(gw.url), "Gateway configured; live probe optional");
    }

    var consistencyIssues = [];
    try {
      var cycles = CycleRepository.listAll();
      var seenCycleIds = {};
      var seenOccKeys = {};
      for (var c = 0; c < cycles.length; c++) {
        var cy = cycles[c];
        if (seenCycleIds[cy.Cycle_ID]) consistencyIssues.push("Duplicate Cycle_ID: " + cy.Cycle_ID);
        seenCycleIds[cy.Cycle_ID] = true;
        if (seenOccKeys[cy.Occurrence_Key]) consistencyIssues.push("Duplicate Occurrence_Key: " + cy.Occurrence_Key);
        seenOccKeys[cy.Occurrence_Key] = true;
      }
    } catch (e3) {
      consistencyIssues.push(String(e3));
    }
    addCheck("DATA_CONSISTENCY", consistencyIssues.length === 0, consistencyIssues.length === 0 ? "No duplicate cycles or keys" : consistencyIssues.join("; "));

    var lastRun = ConfigService.getSetting("LAST_SUCCESSFUL_SCHEDULER_RUN", "");
    addCheck("SCHEDULER_HEARTBEAT", Boolean(lastRun), lastRun ? "Last run: " + lastRun : "No scheduler run recorded yet");

    var execs = AuditRepository.listExecutions(100);
    var failedExecs = execs.filter(function (x) { return String(x.Execution_Status).toUpperCase() === "FAILED"; }).length;
    var notifs = NotificationRepository.listAll();
    var failedNotifs = notifs.filter(function (n) { return String(n.Notification_Status).toUpperCase() === "FAILED"; }).length;
    var recoveryBacklog = notifs.filter(function (n) {
      var st = String(n.Notification_Status).toUpperCase();
      return st === "UNKNOWN" || st === "CLAIMED";
    }).length;
    var dlqOpen = NotificationRepository.listDeadLetters().filter(function (d) { return String(d.Resolved).toUpperCase() !== "TRUE"; }).length;

    var passedCount = checks.filter(function (x) { return x.ok; }).length;
    return {
      checkedAt: TimeUtils.formatIsoWithOffset(now),
      environment: ConfigService.getEnvironment(),
      overallOk: passedCount === checks.length,
      passedCount: passedCount,
      totalChecks: checks.length,
      checks: checks,
      observability: {
        spreadsheetId: ss ? ss.getId() : ConfigService.getScriptProp("SPREADSHEET_ID", ""),
        spreadsheetUrl: ss ? ss.getUrl() : "",
        lastExecution: execs.length ? execs[execs.length - 1] : null,
        failedExecutionCount: failedExecs,
        failedNotificationCount: failedNotifs,
        recoveryBacklogCount: recoveryBacklog + dlqOpen,
        remainingEmailQuota: emailQuota
      }
    };
  }

  return {
    runSystemHealthCheck: runSystemHealthCheck
  };
})();
