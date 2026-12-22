import { classifyHttpFailure } from "./groq.js";

export async function invokeGemini({ systemPrompt, userPrompt, expectJson, timeoutMs = 25000, modelOverride }, env) {
  const apiKey = env.GEMINI_API_KEY;
  const model = modelOverride || env.GEMINI_MODEL || "gemini-3.5-flash-lite";
  if (!apiKey) {
    return {
      ok: false,
      provider: "GEMINI",
      model,
      httpStatus: 500,
      category: "CONFIG_ERROR",
      retryable: true,
      error: "GEMINI_API_KEY secret is not configured.",
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const generationConfig = {
    temperature: 0.2,
    maxOutputTokens: expectJson ? 1200 : 800,
  };
  if (expectJson) {
    generationConfig.responseMimeType = "application/json";
  }

  const payload = {
    systemInstruction: {
      parts: [{ text: systemPrompt }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: userPrompt }],
      },
    ],
    generationConfig,
  };

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

  try {
    let resp;
    let rawText = "";
    for (let attempt = 0; attempt < 3; attempt++) {
      resp = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      rawText = await resp.text();
      if ((resp.status !== 503 && resp.status !== 429) || attempt === 2) break;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
    const latencyMs = Date.now() - startedAt;

    if (!resp.ok) {
      const cls = classifyHttpFailure(resp.status, rawText);
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: cls.category,
        retryable: cls.retryable,
        error: `Gemini HTTP ${resp.status}: ${rawText.slice(0, 300)}`,
        latencyMs,
      };
    }

    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch (_e) {
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: "MALFORMED_RESPONSE",
        retryable: true,
        error: "Gemini returned non-JSON envelope.",
        latencyMs,
      };
    }

    if (parsed.promptFeedback && parsed.promptFeedback.blockReason) {
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: "SAFETY_BLOCK",
        retryable: false,
        error: `Gemini blocked prompt: ${parsed.promptFeedback.blockReason}`,
        latencyMs,
      };
    }

    const candidates = Array.isArray(parsed.candidates) ? parsed.candidates : [];
    const cand = candidates.length > 0 ? candidates.at(0) : null;
    if (!cand) {
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: "EMPTY_RESPONSE",
        retryable: true,
        error: "Gemini returned no candidates.",
        latencyMs,
      };
    }

    if (cand.finishReason === "SAFETY") {
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: "SAFETY_BLOCK",
        retryable: false,
        error: "Gemini candidate blocked by safety filter.",
        latencyMs,
      };
    }

    const parts = (cand.content && cand.content.parts) || [];
    const text = parts.map((p) => p.text || "").join("").trim();
    if (!text) {
      return {
        ok: false,
        provider: "GEMINI",
        model,
        httpStatus: resp.status,
        category: "EMPTY_RESPONSE",
        retryable: true,
        error: "Gemini returned empty text.",
        latencyMs,
      };
    }

    const um = parsed.usageMetadata || {};
    return {
      ok: true,
      provider: "GEMINI",
      model: parsed.modelVersion || model,
      httpStatus: resp.status,
      text,
      usage: {
        input_tokens: Number.isFinite(um.promptTokenCount) ? um.promptTokenCount : null,
        output_tokens: Number.isFinite(um.candidatesTokenCount) ? um.candidatesTokenCount : null,
        total_tokens: Number.isFinite(um.totalTokenCount) ? um.totalTokenCount : null,
      },
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err && err.name === "AbortError";
    return {
      ok: false,
      provider: "GEMINI",
      model,
      httpStatus: isAbort ? 504 : 502,
      category: isAbort ? "TIMEOUT" : "NETWORK_ERROR",
      retryable: true,
      error: isAbort ? `Gemini request timed out after ${timeoutMs}ms.` : `Gemini network error: ${String(err)}`,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}
