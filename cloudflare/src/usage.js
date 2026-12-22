export function formatSuccessEnvelope({ requestId, operation, result }) {
  const usage = result.usage || {};
  return {
    success: true,
    request_id: requestId,
    provider: result.provider,
    model: result.model,
    operation,
    text: result.text || "",
    structured_data: result.structuredData || {},
    usage: {
      input_tokens: usage.input_tokens ?? null,
      output_tokens: usage.output_tokens ?? null,
      total_tokens: usage.total_tokens ?? null,
    },
    latency_ms: result.latencyMs ?? 0,
    http_status: result.httpStatus ?? 200,
    fallback_used: Boolean(result.fallbackUsed),
    fallback_reason: result.fallbackReason || null,
    attempts: result.attempts || [],
  };
}

export function formatErrorEnvelope({ requestId, operation, result, status }) {
  return {
    success: false,
    request_id: requestId || null,
    provider: result?.provider || "NONE",
    model: result?.model || "NONE",
    operation: operation || "UNKNOWN",
    text: "",
    structured_data: {},
    usage: {
      input_tokens: null,
      output_tokens: null,
      total_tokens: null,
    },
    latency_ms: result?.latencyMs ?? 0,
    http_status: status || result?.httpStatus || 500,
    fallback_used: Boolean(result?.fallbackUsed),
    fallback_reason: result?.fallbackReason || null,
    error_category: result?.category || "GATEWAY_ERROR",
    error: result?.error || "Gateway request failed.",
    attempts: result?.attempts || [],
  };
}
