export function classifyHttpFailure(status, bodyText) {
  if (/location is not supported/i.test(bodyText || "")) return { category: "LOCATION_UNSUPPORTED", retryable: true };
  if (status === 401 || status === 403) return { category: "AUTH_ERROR", retryable: false };
  if (status === 400 || status === 422) return { category: "BAD_REQUEST", retryable: false };
  if (status === 404) return { category: "MODEL_UNAVAILABLE", retryable: false };
  if (status === 429) return { category: "RATE_LIMIT", retryable: true };
  if (status >= 500) return { category: "SERVER_ERROR", retryable: true };
  if (/safety|blocked/i.test(bodyText || "")) return { category: "SAFETY_BLOCK", retryable: false };
  return { category: "UPSTREAM_ERROR", retryable: true };
}

export async function invokeGroq({ systemPrompt, userPrompt, expectJson, timeoutMs = 20000, modelOverride }, env) {
  const apiKey = env.GROQ_API_KEY;
  const model = modelOverride || env.GROQ_MODEL || "openai/gpt-oss-20b";
  if (!apiKey) {
    return {
      ok: false,
      provider: "GROQ",
      model,
      httpStatus: 500,
      category: "CONFIG_ERROR",
      retryable: true,
      error: "GROQ_API_KEY secret is not configured.",
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const payload = {
    model,
    temperature: 0.2,
    max_tokens: expectJson ? 1200 : 800,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
  };

  if (expectJson) {
    payload.response_format = { type: "json_object" };
  }

  try {
    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${apiKey}`,
        "User-Agent": "AlloInnoware-Gateway/1.0",
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const latencyMs = Date.now() - startedAt;
    const rawText = await resp.text();

    if (!resp.ok) {
      const cls = classifyHttpFailure(resp.status, rawText);
      return {
        ok: false,
        provider: "GROQ",
        model,
        httpStatus: resp.status,
        category: cls.category,
        retryable: cls.retryable,
        error: `Groq HTTP ${resp.status}: ${rawText.slice(0, 300)}`,
        latencyMs,
      };
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_e) {
      return {
        ok: false,
        provider: "GROQ",
        model,
        httpStatus: resp.status,
        category: "MALFORMED_RESPONSE",
        retryable: true,
        error: "Groq returned non-JSON envelope.",
        latencyMs,
      };
    }

    const choices = Array.isArray(parsed.choices) ? parsed.choices : [];
    const choice = choices.length > 0 ? choices.at(0) : null;
    const text = choice && choice.message && typeof choice.message.content === "string"
      ? choice.message.content
      : "";

    if (!text) {
      return {
        ok: false,
        provider: "GROQ",
        model: parsed.model || model,
        httpStatus: resp.status,
        category: "EMPTY_RESPONSE",
        retryable: true,
        error: "Groq response contained empty content.",
        latencyMs,
      };
    }

    const u = parsed.usage || {};
    return {
      ok: true,
      provider: "GROQ",
      model: parsed.model || model,
      httpStatus: resp.status,
      text,
      usage: {
        input_tokens: Number.isFinite(u.prompt_tokens) ? u.prompt_tokens : null,
        output_tokens: Number.isFinite(u.completion_tokens) ? u.completion_tokens : null,
        total_tokens: Number.isFinite(u.total_tokens) ? u.total_tokens : null,
      },
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err && err.name === "AbortError";
    return {
      ok: false,
      provider: "GROQ",
      model,
      httpStatus: isAbort ? 504 : 502,
      category: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
      retryable: true,
      error: isAbort ? `Groq request timed out after ${timeoutMs}ms.` : `Groq network error: ${String(err)}`,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}
