var MockAIProvider = (function () {
  var _behavior = "NORMAL";

  function reset() {
    _behavior = "NORMAL";
  }

  function setBehavior(b) {
    _behavior = b || "NORMAL";
  }

  function invoke(pathname, payload, requestId) {
    var op = payload.operation || "QUICK_QUERY";
    var isWeekly = op === "WEEKLY_REPORT" || op === "COMPLEX_QUERY" || op === "RISK_ANALYSIS";
    var primary = isWeekly ? "GEMINI" : "GROQ";
    if (payload.preferred_provider) primary = payload.preferred_provider;

    if (_behavior === "ALL_FAIL") {
      return {
        success: false,
        request_id: requestId,
        provider: primary,
        model: "mock-model",
        operation: op,
        http_status: 503,
        fallback_used: true,
        error_category: "ALL_PROVIDERS_UNAVAILABLE",
        error: "Simulated failure on all providers.",
        latency_ms: 12
      };
    }

    if (_behavior === "MALFORMED_JSON") {
      return {
        success: false,
        request_id: requestId,
        provider: primary,
        model: "mock-model",
        operation: op,
        http_status: 502,
        fallback_used: false,
        error_category: "MALFORMED_STRUCTURED_OUTPUT",
        error: "Simulated malformed JSON output rejected by validator.",
        latency_ms: 9
      };
    }

    if (_behavior === "HF_TIMEOUT" && primary === "HUGGINGFACE") {
      return {
        success: false,
        request_id: requestId,
        provider: "HUGGINGFACE",
        model: "space-endpoint",
        operation: op,
        http_status: 504,
        fallback_used: false,
        error_category: "TIMEOUT",
        error: "Simulated Hugging Face timeout.",
        latency_ms: 8001
      };
    }

    var fallbackUsed = false;
    var usedProvider = primary;
    if (_behavior === "FORCE_FALLBACK" || payload.simulate_primary_failure) {
      fallbackUsed = true;
      usedProvider = primary === "GROQ" ? "GEMINI" : "GROQ";
    }

    var snap = payload.operational_snapshot || {};
    var counts = snap.counts || {};
    var cycleRefs = (snap.cycles || []).slice(0, 3).map(function (c) { return c.Cycle_ID; });

    return {
      success: true,
      request_id: requestId,
      provider: usedProvider,
      model: usedProvider === "GROQ" ? "openai/gpt-oss-20b" : "gemini-3.5-flash-lite",
      operation: op,
      text: "Operational snapshot reviewed (" + (counts.total_scoped_cycles || 0) + " cycles; overdue=" + (counts.overdue || 0) + ").",
      structured_data: {
        summary: "Operational snapshot reviewed.",
        observed_facts: [
          "Completed=" + (counts.completed || 0) + ", Pending=" + (counts.pending || 0) + ", Overdue=" + (counts.overdue || 0)
        ],
        patterns_or_risks: ["Advisory check only; deterministic SLA engine remains authoritative."],
        recommendations: ["Follow up on open overdue cycles."],
        referenced_ids: cycleRefs,
        advisory_only: true
      },
      usage: { input_tokens: 120, output_tokens: 45, total_tokens: 165 },
      latency_ms: 42,
      http_status: 200,
      fallback_used: fallbackUsed
    };
  }

  return {
    reset: reset,
    setBehavior: setBehavior,
    invoke: invoke
  };
})();
