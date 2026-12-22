var Scheduler = (function () {
  function runOperationalCycle(options) {
    var opts = options || {};
    var startedAtDate = TimeUtils.now();
    var startedAt = TimeUtils.formatIsoWithOffset(startedAtDate);
    var startMs = new Date().getTime();

    var lock = LockService.getScriptLock();
    if (!lock.tryLock(10000)) {
      return {
        status: "SKIPPED_LOCKED",
        message: "Another operational scheduler execution holds the lock."
      };
    }

    var summary = {
      startedAt: startedAt,
      functionName: "processOperationalTasks",
      status: "SUCCESS",
      cyclesCreated: 0,
      cyclesEvaluated: 0,
      alertsSent: 0,
      escalationsSent: 0,
      recoveredStale: 0,
      errors: 0
    };

    try {
      SpreadsheetRepository.resetCache();
      var tS = new Date().getTime();
      summary.recoveredStale = RecoveryService.recoverStaleClaimedNotifications(15);
      var genRes = CycleService.ensureDueCyclesForActiveTasks({ skipLock: true });
      summary.cyclesCreated = genRes.createdCount || 0;

      var slaRes = SlaService.evaluateOpenCycles({ skipLock: true });
      summary.cyclesEvaluated = slaRes.evaluated || 0;
      summary.errors += slaRes.errors || 0;

      if (!opts.skipOutbox) {
        var outboxRes = NotificationService.processOutbox({ skipLock: true });
        summary.alertsSent = outboxRes.sent || 0;
        summary.errors += outboxRes.failed || 0;
      }

      ReportingService.refreshOperationalViews();
      console.log("[scheduler] completed in " + (new Date().getTime() - tS) + "ms | created=" + summary.cyclesCreated + ", eval=" + summary.cyclesEvaluated + ", sent=" + summary.alertsSent);
      var completedAt = TimeUtils.nowIso();
      ConfigService.updateSetting("LAST_SUCCESSFUL_SCHEDULER_RUN", completedAt);
      summary.completedAt = completedAt;
      summary.durationMs = new Date().getTime() - startMs;
      summary.cyclesProcessed = summary.cyclesCreated + summary.cyclesEvaluated;
      summary.summary = "Created=" + summary.cyclesCreated + ", Evaluated=" + summary.cyclesEvaluated + ", Sent=" + summary.alertsSent + ", Errors=" + summary.errors;

      AuditService.logExecution(summary);
      return summary;
    } catch (err) {
      summary.status = "FAILED";
      summary.errors += 1;
      summary.completedAt = TimeUtils.nowIso();
      summary.durationMs = new Date().getTime() - startMs;
      summary.summary = "Scheduler failure: " + String(err);
      AuditService.logExecution(summary);
      return summary;
    } finally {
      lock.releaseLock();
    }
  }

  return {
    runOperationalCycle: runOperationalCycle
  };
})();
