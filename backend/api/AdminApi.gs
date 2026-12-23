var AdminApi = (function () {
  function getSystemHealth(reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_SYSTEM_HEALTH");
    return {
      health: HealthMonitor.runSystemHealthCheck(Boolean(reqObj.includeLiveAIProbes)),
      triggers: TriggerManager.getTriggerStatus(),
      executions: AuditRepository.listExecutions(20).reverse(),
      notifications: NotificationRepository.listAll().slice(-30).reverse(),
      deadLetters: NotificationRepository.listDeadLetters().slice(-20).reverse(),
      audits: AuditRepository.listAudits(30).reverse(),
      events: EventService.listRecent(30).reverse(),
      backups: RecoveryService.listBackups().slice(0, 15)
    };
  }

  function getConfiguration(_reqObj, actor) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    return {
      user: actor,
      testMode: ConfigService.isTestMode(),
      timezone: TimeUtils.getTimezone(),
      settings: ConfigService.getAllSettings(),
      tasks: TaskRepository.listAll(),
      taskVersions: SpreadsheetRepository.readAllObjects("Task_Master_Versions").slice(-30).reverse(),
      users: UserRepository.listAll(),
      holidays: SpreadsheetRepository.readAllObjects("Holiday_Calendar")
    };
  }

  function updateConfiguration(reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var updates = InputValidator.ensureObject(reqObj.settings || reqObj);
    var keys = Object.keys(updates);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      if (k === "request_id" || k === "SPREADSHEET_ID") continue;
      ConfigService.updateSetting(k, updates[k]);
    }
    AuditService.logAction({
      actor: actor,
      action: "CONFIG_UPDATED",
      newValue: keys.join(","),
      description: "Updated non-secret operational settings.",
      requestId: requestId
    });
    return { settings: ConfigService.getAllSettings() };
  }

  function runSystemCheck(reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_SYSTEM_HEALTH");
    return HealthMonitor.runSystemHealthCheck(Boolean(reqObj.includeLiveAIProbes));
  }

  function runSchedulerNow(_reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "RUN_SCHEDULER");
    var res = Scheduler.runOperationalCycle();
    AuditService.logAction({
      actor: actor,
      action: "MANUAL_SCHEDULER_RUN",
      description: "Admin triggered scheduler manually.",
      requestId: requestId
    });
    return res;
  }

  function reconcileNotification(reqObj, actor, requestId) {
    return NotificationService.reconcileUnknownNotification(
      reqObj.notification_id,
      reqObj.resolution_action,
      actor,
      requestId
    );
  }

  function createBackup(_reqObj, actor, requestId) {
    return RecoveryService.createOperationalBackup(actor, requestId, "MANUAL");
  }

  function verifyBackupIntegrity(reqObj, actor, requestId) {
    return RecoveryService.verifyBackupIntegrity(reqObj.backup_id || reqObj.Backup_ID, actor, requestId);
  }

  function testBackupRestore(reqObj, actor, requestId) {
    return RecoveryService.testBackupRestore(reqObj.backup_id || reqObj.Backup_ID, actor, requestId);
  }

  function sendDailyManagerDigest(_reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "RUN_SCHEDULER");
    var res = NotificationService.sendManagerOverdueDigest({ forceDigestForSingle: true });
    AuditService.logAction({
      actor: actor,
      action: "MANAGER_DIGEST_DISPATCHED",
      newValue: "digests=" + res.digestsSent + ",items=" + res.itemsAggregated,
      description: "Dispatched manager overdue notification digest.",
      requestId: requestId
    });
    return res;
  }

  function runTestSuite(reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "RUN_TESTS");
    var suiteResult = TestHarness.runAll(reqObj);
    AuditService.logAction({
      actor: actor,
      action: "TEST_SUITE_EXECUTED",
      newValue: suiteResult.passed + "/" + suiteResult.total,
      description: "Executed deterministic test suite in isolated test context.",
      requestId: requestId
    });
    return suiteResult;
  }

  function seedEvaluatorDemo(_reqObj, actor, requestId) {
    return EvaluatorSeed.seedEvaluatorDemoData(actor, requestId);
  }

  function runFullAutoSetup(_reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    return setupAllAutomated({
      actor: actor,
      requestId: requestId,
      seedStarterData: ConfigService.getEnvironment() !== "PRODUCTION"
    });
  }

  return {
    getSystemHealth: getSystemHealth,
    getConfiguration: getConfiguration,
    updateConfiguration: updateConfiguration,
    runSystemCheck: runSystemCheck,
    runSchedulerNow: runSchedulerNow,
    reconcileNotification: reconcileNotification,
    createBackup: createBackup,
    verifyBackupIntegrity: verifyBackupIntegrity,
    testBackupRestore: testBackupRestore,
    sendDailyManagerDigest: sendDailyManagerDigest,
    runTestSuite: runTestSuite,
    seedEvaluatorDemo: seedEvaluatorDemo,
    runFullAutoSetup: runFullAutoSetup
  };
})();
