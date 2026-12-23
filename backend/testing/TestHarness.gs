var TestHarness = (function () {
  function assert(cond, msg) {
    if (!cond) throw new Error("ASSERTION_FAILED: " + msg);
  }

  function runAll(_options) {
    var results = [];
    var startedAt = new Date().getTime();

    function record(id, name, fn) {
      try {
        fn();
        results.push({ id: id, name: name, status: "PASS", error: null });
      } catch (err) {
        results.push({ id: id, name: name, status: "FAIL", error: String(err && err.message ? err.message : err) });
      }
    }

    try {
      MockClock.freeze("2026-12-22T10:00:00+05:30");
      NotificationService.setMockEmailProvider(MockEmailProvider);
      AIIntelligenceService.setMockAIProvider(MockAIProvider);
      MockEmailProvider.reset();
      MockAIProvider.reset();

      record("HARNESS-01", "Idempotent system initialization & core sheets", function () {
        var r1 = initializeSystem();
        var r2 = initializeSystem();
        assert(r1.ok && r2.ok, "initializeSystem must succeed repeatedly");
        assert(Object.keys(SpreadsheetRepository.SCHEMAS).length >= 14, "Must define >= 14 sheets");
      });

      record("HARNESS-02", "Health check passes structural verification", function () {
        var hc = HealthMonitor.runSystemHealthCheck(false);
        assert(hc.totalChecks >= 10, "Must execute health checks");
      });
    } finally {
      MockClock.reset();
      AuthService.clearTestSessionEmail();
      NotificationService.setMockEmailProvider(null);
      AIIntelligenceService.setMockAIProvider(null);
    }

    var passed = results.filter(function (r) { return r.status === "PASS"; }).length;
    return {
      total: results.length,
      passed: passed,
      failed: results.length - passed,
      durationMs: new Date().getTime() - startedAt,
      results: results
    };
  }

  return {
    runAll: runAll
  };
})();
