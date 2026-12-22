var AIIntelligenceService = (function () {
  var _mockAIProvider = null;
  var MAX_SNAPSHOT_CHARS = 12000;

  function setMockAIProvider(provider) {
    _mockAIProvider = provider || null;
  }

  function bytesToHex(bytes) {
    var hex = [];
    for (var i = 0; i < bytes.length; i++) {
      var b = bytes[i];
      if (b < 0) b += 256;
      var h = b.toString(16);
      if (h.length === 1) h = "0" + h;
      hex.push(h);
    }
    return hex.join("");
  }

  function computeHmacSignature(secret, canonical) {
    var sigBytes = Utilities.computeHmacSha256Signature(canonical, secret);
    return bytesToHex(sigBytes);
  }

  function countTodaysRequests() {
    var todayKey = TimeUtils.formatDateKey(TimeUtils.now());
    var rows = AuditRepository.listAIUsage(500);
    var count = 0;
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].Timestamp || "").slice(0, 10) === todayKey) {
        count++;
      }
    }
    return count;
  }

  function checkAndEnforceBudget(actor, requestId) {
    var budget = ConfigService.getInt("AI_DAILY_REQUEST_BUDGET", 200);
    if (budget <= 0) return { ok: true, used: 0, budget: budget };
    var used = countTodaysRequests();
    if (used >= budget) {
      AuditService.logAction({
        actor: actor,
        action: "AI_BUDGET_EXCEEDED",
        newValue: used + "/" + budget,
        description: "Daily AI request budget exceeded.",
        requestId: requestId
      });
      return {
        ok: false,
        used: used,
        budget: budget,
        error: "Daily AI request budget (" + used + "/" + budget + ") exceeded. Core operations remain unaffected."
      };
    }
    if (used >= Math.floor(budget * 0.8)) {
      AuditService.logAction({
        actor: actor,
        action: "AI_BUDGET_WARNING",
        newValue: used + "/" + budget,
        description: "AI usage reached >=80% of daily budget.",
        requestId: requestId
      });
    }
    return { ok: true, used: used, budget: budget };
  }

  function logUsage(entry) {
    AuditRepository.appendAIUsage({
      Request_ID: entry.requestId,
      Timestamp: TimeUtils.nowIso(),
      Provider: entry.provider || "NONE",
      Model: entry.model || "NONE",
      Operation: entry.operation || "",
      Requested_By: entry.requestedBy || "SYSTEM",
      Input_Tokens: entry.inputTokens !== null && entry.inputTokens !== undefined ? entry.inputTokens : "",
      Output_Tokens: entry.outputTokens !== null && entry.outputTokens !== undefined ? entry.outputTokens : "",
      Total_Tokens: entry.totalTokens !== null && entry.totalTokens !== undefined ? entry.totalTokens : "",
      Latency_MS: entry.latencyMs !== null && entry.latencyMs !== undefined ? entry.latencyMs : 0,
      Request_Status: entry.success ? "SUCCESS" : "FAILED",
      HTTP_Status: entry.httpStatus || 0,
      Fallback_Used: entry.fallbackUsed ? "TRUE" : "FALSE",
      Error_Category: entry.errorCategory || ""
    });
  }

  function attachProvenanceAndFactuality(resp, snapshot, periodLabel) {
    if (!resp || typeof resp !== "object") return resp;
    var snap = snapshot || {};
    var counts = snap.counts || {};
    var allowedTasks = {};
    var allowedCycles = {};
    var snapCycles = Array.isArray(snap.cycles) ? snap.cycles : [];
    for (var i = 0; i < snapCycles.length; i++) {
      if (snapCycles[i].Task_ID) allowedTasks[snapCycles[i].Task_ID] = true;
      if (snapCycles[i].Cycle_ID) allowedCycles[snapCycles[i].Cycle_ID] = true;
    }

    var sd = resp.structured_data || {};
    var rawRefs = Array.isArray(sd.referenced_ids) ? sd.referenced_ids : [];
    var verifiedTaskIds = [];
    var verifiedCycleIds = [];
    for (var r = 0; r < rawRefs.length; r++) {
      var ref = String(rawRefs[r]);
      if (allowedTasks[ref] && verifiedTaskIds.indexOf(ref) === -1) verifiedTaskIds.push(ref);
      if (allowedCycles[ref] && verifiedCycleIds.indexOf(ref) === -1) verifiedCycleIds.push(ref);
    }

    var verifiedFacts = [
      "Snapshot timestamp: " + (snap.snapshot_timestamp || TimeUtils.nowIso()),
      "Measured totals — Total: " + (counts.total_scoped_cycles || 0) +
      ", Completed: " + (counts.completed || 0) +
      ", Pending: " + (counts.pending || 0) +
      ", Overdue: " + (counts.overdue || 0) +
      ", Ack Pending: " + (counts.manager_ack_pending || 0) +
      ", Escalations: " + (counts.leadership_escalations || 0)
    ];

    resp.provenance = {
      provider: resp.provider || "NONE",
      model: resp.model || "NONE",
      generated_at: TimeUtils.nowIso(),
      reporting_period: periodLabel || (snap.period_days ? ("LAST_" + snap.period_days + "_DAYS") : "LIVE_SNAPSHOT"),
      snapshot_timestamp: snap.snapshot_timestamp || snap.generated_at || TimeUtils.nowIso(),
      relevant_task_ids: verifiedTaskIds.length ? verifiedTaskIds : Object.keys(allowedTasks),
      relevant_cycle_ids: verifiedCycleIds.length ? verifiedCycleIds : Object.keys(allowedCycles),
      fallback_used: Boolean(resp.fallback_used)
    };

    resp.structured_data = Object.assign({}, sd, {
      verified_facts: verifiedFacts,
      historical_observations: Array.isArray(sd.observed_facts) ? sd.observed_facts : [],
      ai_interpretations: Array.isArray(sd.patterns_or_risks) ? sd.patterns_or_risks : [],
      recommendations: Array.isArray(sd.recommendations) ? sd.recommendations : [],
      referenced_ids: verifiedCycleIds.concat(verifiedTaskIds),
      advisory_only: true
    });
    return resp;
  }

  function buildCacheKey(pathname, payload, actor) {
    var raw = pathname + "|" + (payload.operation || "") + "|" + (payload.question || "") + "|" +
      JSON.stringify((payload.operational_snapshot && payload.operational_snapshot.counts) || {}) + "|" +
      (actor ? actor.role : "ANON");
    return "AICACHE_" + raw.slice(0, 180);
  }

  function callGateway(pathname, payload, actor, requestId, options) {
    var opts = options || {};
    if (!ConfigService.getBool("AI_ENABLED", true)) {
      return {
        success: false,
        request_id: requestId,
        provider: "DISABLED",
        model: "NONE",
        operation: payload.operation,
        error_category: "AI_DISABLED",
        error: "AI intelligence layer is currently disabled in Settings. Core operations continue normally."
      };
    }

    var budgetCheck = checkAndEnforceBudget(actor, requestId);
    if (!budgetCheck.ok) {
      logUsage({
        requestId: requestId,
        provider: "BUDGET_GUARD",
        model: "NONE",
        operation: payload.operation,
        requestedBy: actor ? actor.email : "SYSTEM",
        latencyMs: 0,
        success: false,
        httpStatus: 429,
        fallbackUsed: false,
        errorCategory: "BUDGET_EXCEEDED"
      });
      return {
        success: false,
        request_id: requestId,
        provider: "BUDGET_GUARD",
        model: "NONE",
        operation: payload.operation,
        http_status: 429,
        error_category: "BUDGET_EXCEEDED",
        error: budgetCheck.error
      };
    }

    var cacheTtl = ConfigService.getInt("AI_CACHE_TTL_SECONDS", 300);
    var useCache = cacheTtl > 0 && !payload.simulate_primary_failure && !opts.bypassCache && pathname !== "/v1/ai/test";
    var cacheKey = useCache ? buildCacheKey(pathname, payload, actor) : "";
    if (useCache && cacheKey) {
      try {
        var cachedStr = CacheService.getScriptCache().get(cacheKey);
        if (cachedStr) {
          var cachedObj = JSON.parse(cachedStr);
          cachedObj.cached = true;
          cachedObj.request_id = requestId;
          return cachedObj;
        }
      } catch (_ce) {}
    }

    if (payload.operational_snapshot && JSON.stringify(payload.operational_snapshot).length > MAX_SNAPSHOT_CHARS) {
      payload.operational_snapshot.cycles = (payload.operational_snapshot.cycles || []).slice(-15);
    }

    if (_mockAIProvider) {
      var mockResp = _mockAIProvider.invoke(pathname, payload, requestId);
      logUsage({
        requestId: requestId,
        provider: mockResp.provider,
        model: mockResp.model,
        operation: payload.operation,
        requestedBy: actor ? actor.email : "SYSTEM",
        inputTokens: mockResp.usage ? mockResp.usage.input_tokens : null,
        outputTokens: mockResp.usage ? mockResp.usage.output_tokens : null,
        totalTokens: mockResp.usage ? mockResp.usage.total_tokens : null,
        latencyMs: mockResp.latency_ms,
        success: mockResp.success,
        httpStatus: mockResp.http_status || (mockResp.success ? 200 : 502),
        fallbackUsed: mockResp.fallback_used,
        errorCategory: mockResp.error_category || ""
      });
      return mockResp;
    }

    var gw = ConfigService.getGatewayConfig();
    if (!gw.url || !gw.secret) {
      throw new Error("CONFIG_ERROR: AI_GATEWAY_URL or AI_GATEWAY_SIGNING_SECRET missing from ScriptProperties.");
    }

    var cleanBase = gw.url.replace(/\/+$/, "");
    var fullUrl = cleanBase + pathname;
    var rawBody = JSON.stringify(payload);
    var timestamp = String(Date.now());
    var canonical = timestamp + "." + requestId + ".POST." + pathname + "." + rawBody;
    var signature = computeHmacSignature(gw.secret, canonical);

    var started = new Date().getTime();
    var resp;
    try {
      resp = UrlFetchApp.fetch(fullUrl, {
        method: "post",
        contentType: "application/json",
        muteHttpExceptions: true,
        headers: {
          "X-Allo-Timestamp": timestamp,
          "X-Allo-Request-Id": requestId,
          "X-Allo-Signature": signature,
          "X-Allo-Caller": actor ? actor.userId : "apps-script"
        },
        payload: rawBody
      });
    } catch (netErr) {
      var errResult = {
        success: false,
        request_id: requestId,
        provider: "GATEWAY",
        model: "NONE",
        operation: payload.operation,
        latency_ms: new Date().getTime() - started,
        http_status: 502,
        fallback_used: false,
        error_category: "NETWORK_ERROR",
        error: "Gateway unreachable: " + String(netErr)
      };
      logUsage({
        requestId: requestId,
        provider: "GATEWAY",
        model: "NONE",
        operation: payload.operation,
        requestedBy: actor ? actor.email : "SYSTEM",
        latencyMs: errResult.latency_ms,
        success: false,
        httpStatus: 502,
        fallbackUsed: false,
        errorCategory: "NETWORK_ERROR"
      });
      return errResult;
    }

    var status = resp.getResponseCode();
    var text = resp.getContentText();
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (_e) {
      parsed = {
        success: false,
        request_id: requestId,
        provider: "GATEWAY",
        model: "NONE",
        operation: payload.operation,
        http_status: status,
        error_category: "MALFORMED_GATEWAY_RESPONSE",
        error: "Gateway returned non-JSON HTTP " + status
      };
    }

    logUsage({
      requestId: requestId,
      provider: parsed.provider || "NONE",
      model: parsed.model || "NONE",
      operation: payload.operation,
      requestedBy: actor ? actor.email : "SYSTEM",
      inputTokens: parsed.usage ? parsed.usage.input_tokens : null,
      outputTokens: parsed.usage ? parsed.usage.output_tokens : null,
      totalTokens: parsed.usage ? parsed.usage.total_tokens : null,
      latencyMs: parsed.latency_ms || (new Date().getTime() - started),
      success: Boolean(parsed.success),
      httpStatus: parsed.http_status || status,
      fallbackUsed: Boolean(parsed.fallback_used),
      errorCategory: parsed.error_category || ""
    });

    if (useCache && cacheKey && parsed.success) {
      try {
        CacheService.getScriptCache().put(cacheKey, JSON.stringify(parsed), Math.min(21600, cacheTtl));
      } catch (_ce2) {}
    }

    return parsed;
  }

  function classifyQuestionOperation(question) {
    var q = String(question || "").toLowerCase();
    if (/weekly|trend|pattern|bottleneck|repeated|risk|7 days|seven days|leadership/.test(q)) {
      return "COMPLEX_QUERY";
    }
    return "QUICK_QUERY";
  }

  function askAssistant(question, actor, requestId, options) {
    if (actor.role === "EMPLOYEE") {
      AccessControl.requirePermission(actor, "ASK_AI_OWN_SCOPE");
    } else if (actor.role === "MANAGER") {
      AccessControl.requirePermission(actor, "ASK_AI_TEAM_SCOPE");
    } else {
      AccessControl.requirePermission(actor, "ASK_AI_ORG_SCOPE");
    }

    var cleanQuestion = HtmlSanitizer.sanitizePlainText(question, 1200);
    if (!cleanQuestion) {
      throw new Error("VALIDATION_ERROR: Question cannot be empty.");
    }

    var opts = options || {};
    var operation = opts.operation || classifyQuestionOperation(cleanQuestion);
    var snapshot = ReportingService.buildScopedOperationalSnapshot(actor, 14);

    var payload = {
      operation: operation,
      question: cleanQuestion,
      role_scope: actor.role,
      operational_snapshot: snapshot,
      expect_json: true,
      allow_fallback: opts.allow_fallback !== false,
      preferred_provider: opts.preferred_provider || undefined,
      simulate_primary_failure: Boolean(opts.simulate_primary_failure)
    };

    var resp = callGateway("/v1/ai/query", payload, actor, requestId, opts);
    resp = attachProvenanceAndFactuality(resp, snapshot, "LAST_14_DAYS");

    AuditService.logAction({
      actor: actor,
      action: "AI_ASSISTANT_QUERY",
      description: "Read-only AI query (" + operation + ") -> " + (resp.provider || "FAILED"),
      requestId: requestId
    });
    return resp;
  }

  function generateReport(reportType, actor, requestId, options) {
    AccessControl.requirePermission(actor, "GENERATE_AI_REPORT");
    var type = String(reportType || "DAILY_REPORT").toUpperCase();
    var isWeekly = type === "WEEKLY_REPORT";
    var periodDays = isWeekly ? 7 : 1;
    var snapshot = ReportingService.buildScopedOperationalSnapshot(actor, periodDays);
    var opts = options || {};

    var prompt = isWeekly
      ? "Interpret the computed operational metrics and identify bottlenecks without inventing counts. Separate verified facts from interpretations and recommendations."
      : "Summarize today's measured operational counts, overdue items, and manager review status without inventing counts.";

    var payload = {
      operation: type,
      question: prompt,
      role_scope: actor.role,
      operational_snapshot: snapshot,
      expect_json: true,
      allow_fallback: opts.allow_fallback !== false,
      preferred_provider: opts.preferred_provider || undefined,
      simulate_primary_failure: Boolean(opts.simulate_primary_failure)
    };

    var resp = callGateway("/v1/ai/report", payload, actor, requestId, opts);
    resp = attachProvenanceAndFactuality(resp, snapshot, isWeekly ? "LAST_7_DAYS" : "DAILY_SNAPSHOT");

    var reportId = "RPT-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase();
    var sd = resp.structured_data || {};

    var record = {
      Report_ID: reportId,
      Report_Type: type,
      Generated_At: TimeUtils.nowIso(),
      Reporting_Period: isWeekly ? "LAST_7_DAYS" : "DAILY_SNAPSHOT",
      Operational_Snapshot: JSON.stringify(snapshot.counts),
      Provider: resp.provider || "NONE",
      Model: resp.model || "NONE",
      AI_Summary: resp.text || resp.error || "",
      Identified_Risks: JSON.stringify(sd.ai_interpretations || sd.patterns_or_risks || []),
      Recommendations: JSON.stringify(sd.recommendations || []),
      Generation_Status: resp.success ? "SUCCESS" : "FAILED"
    };
    AuditRepository.appendAIReport(record);

    AuditService.logAction({
      actor: actor,
      action: "AI_REPORT_GENERATED",
      newValue: reportId + " (" + record.Provider + ")",
      description: "Generated " + type + " status=" + record.Generation_Status,
      requestId: requestId
    });

    return {
      report: record,
      gatewayResponse: resp,
      operationalSnapshot: snapshot
    };
  }

  function testProviderConnection(provider, actor, requestId, options) {
    AccessControl.requirePermission(actor, "TEST_AI_PROVIDERS");
    var target = String(provider || "GROQ").toUpperCase();
    var op = target === "GEMINI" ? "HEALTH_PING_GEMINI" : (target === "HUGGINGFACE" ? "HEALTH_PING_HUGGINGFACE" : "HEALTH_PING_GROQ");
    var opts = options || {};
    var payload = {
      operation: op,
      preferred_provider: target,
      question: "Respond with JSON confirming operational connectivity.",
      role_scope: "ADMIN",
      operational_snapshot: { ping: true, timestamp: TimeUtils.nowIso() },
      expect_json: true,
      allow_fallback: Boolean(opts.allow_fallback),
      model_override: opts.model_override || undefined,
      simulate_primary_failure: Boolean(opts.simulate_primary_failure)
    };
    return callGateway("/v1/ai/test", payload, actor, requestId, { bypassCache: true });
  }

  function getUsageStatistics() {
    var rows = AuditRepository.listAIUsage(500);
    var stats = {
      totalRequests: rows.length,
      todaysRequests: countTodaysRequests(),
      dailyBudget: ConfigService.getInt("AI_DAILY_REQUEST_BUDGET", 200),
      fallbackCount: 0,
      providers: {
        GROQ: { requests: 0, success: 0, failed: 0, totalLatency: 0, tokens: 0, lastSuccessAt: "" },
        GEMINI: { requests: 0, success: 0, failed: 0, totalLatency: 0, tokens: 0, lastSuccessAt: "" },
        HUGGINGFACE: { requests: 0, success: 0, failed: 0, totalLatency: 0, tokens: 0, lastSuccessAt: "" }
      },
      recentLogs: rows.slice(-25).reverse()
    };

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var p = String(r.Provider || "NONE").toUpperCase();
      if (String(r.Fallback_Used).toUpperCase() === "TRUE") stats.fallbackCount++;
      if (!stats.providers[p]) {
        stats.providers[p] = { requests: 0, success: 0, failed: 0, totalLatency: 0, tokens: 0, lastSuccessAt: "" };
      }
      var bucket = stats.providers[p];
      bucket.requests++;
      if (r.Request_Status === "SUCCESS") {
        bucket.success++;
        bucket.lastSuccessAt = r.Timestamp;
      } else {
        bucket.failed++;
      }
      bucket.totalLatency += parseFloat(r.Latency_MS || 0) || 0;
      bucket.tokens += parseInt(r.Total_Tokens || 0, 10) || 0;
    }

    Object.keys(stats.providers).forEach(function (k) {
      var b = stats.providers[k];
      b.avgLatencyMs = b.requests > 0 ? Math.round(b.totalLatency / b.requests) : 0;
    });

    return stats;
  }

  function getGatewayHealthStatus() {
    var gw = ConfigService.getGatewayConfig();
    if (!gw.url) {
      return { ok: false, configured: false, error: "AI_GATEWAY_URL not configured." };
    }
    try {
      var resp = UrlFetchApp.fetch(gw.url.replace(/\/+$/, "") + "/health", {
        method: "get",
        muteHttpExceptions: true
      });
      return {
        ok: resp.getResponseCode() === 200,
        configured: true,
        httpStatus: resp.getResponseCode(),
        body: JSON.parse(resp.getContentText())
      };
    } catch (err) {
      return { ok: false, configured: true, error: String(err) };
    }
  }

  return {
    setMockAIProvider: setMockAIProvider,
    askAssistant: askAssistant,
    generateReport: generateReport,
    testProviderConnection: testProviderConnection,
    getUsageStatistics: getUsageStatistics,
    getGatewayHealthStatus: getGatewayHealthStatus
  };
})();
