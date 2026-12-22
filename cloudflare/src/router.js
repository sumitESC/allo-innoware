export const TASK_ROUTES = Object.freeze({
  QUICK_QUERY: "GROQ",
  DAILY_REPORT: "GROQ",
  COMMENT_SUMMARY: "GROQ",
  TASK_EXPLANATION: "GROQ",
  DRAFT_COMMUNICATION: "GROQ",
  HEALTH_PING_GROQ: "GROQ",

  WEEKLY_REPORT: "GEMINI",
  TREND_ANALYSIS: "GEMINI",
  RISK_ANALYSIS: "GEMINI",
  LEADERSHIP_REPORT: "GEMINI",
  COMPLEX_QUERY: "GEMINI",
  HEALTH_PING_GEMINI: "GEMINI",

  CUSTOM_INFERENCE: "HUGGINGFACE",
  HEALTH_PING_HUGGINGFACE: "HUGGINGFACE",
});

export function resolvePrimaryProvider(operation, payload, env) {
  const op = String(operation || "QUICK_QUERY").toUpperCase();
  const requested = payload && payload.preferred_provider ? String(payload.preferred_provider).toUpperCase() : "";

  if (requested === "GROQ" || requested === "GEMINI" || requested === "HUGGINGFACE") {
    if (
      requested === "HUGGINGFACE" &&
      op !== "HEALTH_PING_HUGGINGFACE" &&
      payload && payload.allow_fallback !== false &&
      String(env.HUGGINGFACE_ENABLED || "false").toLowerCase() !== "true"
    ) {
      return "GROQ";
    }
    return requested;
  }

  const routed = TASK_ROUTES[op] || "GROQ";
  if (
    routed === "HUGGINGFACE" &&
    op !== "HEALTH_PING_HUGGINGFACE" &&
    String(env.HUGGINGFACE_ENABLED || "false").toLowerCase() !== "true"
  ) {
    return "GROQ";
  }
  return routed;
}

export function getFallbackProvider(primaryProvider) {
  if (primaryProvider === "GROQ") return "GEMINI";
  if (primaryProvider === "GEMINI") return "GROQ";
  if (primaryProvider === "HUGGINGFACE") return "GROQ";
  return null;
}
