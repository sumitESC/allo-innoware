function resolveHfSpaceBase(baseUrl) {
  const clean = String(baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) return { type: "none", url: "" };
  const m = clean.match(/^https:\/\/huggingface\.co\/spaces\/([^/]+)\/([^/]+)$/i);
  if (m) {
    const owner = m[1].toLowerCase().replace(/[^a-z0-9-]/g, "-");
    const repo = m[2].toLowerCase().replace(/[^a-z0-9-]/g, "-");
    return { type: "space", url: `https://${owner}-${repo}.hf.space` };
  }
  return { type: "direct", url: clean };
}

function parseGradioSseOutput(sseBody) {
  const lines = String(sseBody || "").split(/\r?\n/);
  let currentEvent = "";
  let lastData = "";
  for (const line of lines) {
    if (line.startsWith("event:")) {
      currentEvent = line.slice(6).trim();
    } else if (line.startsWith("data:")) {
      lastData = line.slice(5).trim();
      if (currentEvent === "error") {
        throw new Error(`Gradio Space error: ${lastData.slice(0, 220)}`);
      }
    }
  }
  if (!lastData) return null;
  const arr = JSON.parse(lastData);
  if (Array.isArray(arr) && arr.length > 0) {
    return arr[0];
  }
  return arr;
}

export async function invokeHuggingFace({ systemPrompt, userPrompt, timeoutMs = 25000 }, env) {
  const enabled = String(env.HUGGINGFACE_ENABLED || "false").toLowerCase() === "true";
  const baseUrl = env.HUGGINGFACE_BASE_URL || "";
  const model = env.HUGGINGFACE_MODEL || "Qwen/Qwen2.5-0.5B-Instruct";

  if (!enabled) {
    return {
      ok: false,
      provider: "HUGGINGFACE",
      model,
      httpStatus: 503,
      category: "PROVIDER_DISABLED",
      retryable: true,
      error: "Hugging Face optional inference is disabled by configuration.",
      latencyMs: 0,
    };
  }

  const target = resolveHfSpaceBase(baseUrl);
  if (!target.url) {
    return {
      ok: false,
      provider: "HUGGINGFACE",
      model,
      httpStatus: 500,
      category: "CONFIG_ERROR",
      retryable: true,
      error: "HUGGINGFACE_BASE_URL is not configured.",
      latencyMs: 0,
    };
  }

  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers = { "Content-Type": "application/json" };
  if (env.HUGGINGFACE_API_TOKEN) {
    headers["Authorization"] = `Bearer ${env.HUGGINGFACE_API_TOKEN}`;
  }

  try {
    let rawOutput;
    let httpStatus = 200;

    if (target.type === "space") {
      const submitRes = await fetch(`${target.url}/gradio_api/call/predict`, {
        method: "POST",
        headers,
        body: JSON.stringify({ data: [String(systemPrompt || ""), String(userPrompt || "")] }),
        signal: controller.signal,
      });
      httpStatus = submitRes.status;
      const submitText = await submitRes.text();
      if (!submitRes.ok) {
        return {
          ok: false,
          provider: "HUGGINGFACE",
          model,
          httpStatus,
          category: httpStatus === 503 ? "SERVER_SLEEPING" : "UPSTREAM_ERROR",
          retryable: true,
          error: `Hugging Face HTTP ${httpStatus}: ${submitText.slice(0, 240)}`,
          latencyMs: Date.now() - startedAt,
        };
      }
      const submitJson = JSON.parse(submitText);
      const eventId = submitJson && submitJson.event_id;
      if (!eventId) {
        return {
          ok: false,
          provider: "HUGGINGFACE",
          model,
          httpStatus: 502,
          category: "UPSTREAM_ERROR",
          retryable: true,
          error: `Missing Gradio event_id: ${submitText.slice(0, 200)}`,
          latencyMs: Date.now() - startedAt,
        };
      }

      const pollHeaders = {};
      if (env.HUGGINGFACE_API_TOKEN) {
        pollHeaders["Authorization"] = `Bearer ${env.HUGGINGFACE_API_TOKEN}`;
      }
      const pollRes = await fetch(`${target.url}/gradio_api/call/predict/${encodeURIComponent(eventId)}`, {
        method: "GET",
        headers: pollHeaders,
        signal: controller.signal,
      });
      httpStatus = pollRes.status;
      const sseText = await pollRes.text();
      if (!pollRes.ok) {
        return {
          ok: false,
          provider: "HUGGINGFACE",
          model,
          httpStatus,
          category: httpStatus === 503 ? "SERVER_SLEEPING" : "UPSTREAM_ERROR",
          retryable: true,
          error: `Hugging Face poll HTTP ${httpStatus}: ${sseText.slice(0, 240)}`,
          latencyMs: Date.now() - startedAt,
        };
      }
      rawOutput = parseGradioSseOutput(sseText);
    } else {
      const directUrl = target.url.includes("router.huggingface.co") && model
        ? `${target.url}/models/${encodeURIComponent(model)}`
        : target.url;
      const resp = await fetch(directUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          inputs: `${systemPrompt}\n\n${userPrompt}`,
          data: [String(systemPrompt || ""), String(userPrompt || "")],
        }),
        signal: controller.signal,
      });
      httpStatus = resp.status;
      const rawText = await resp.text();
      if (!resp.ok) {
        return {
          ok: false,
          provider: "HUGGINGFACE",
          model,
          httpStatus,
          category: httpStatus === 503 ? "SERVER_SLEEPING" : "UPSTREAM_ERROR",
          retryable: true,
          error: `Hugging Face HTTP ${httpStatus}: ${rawText.slice(0, 240)}`,
          latencyMs: Date.now() - startedAt,
        };
      }
      rawOutput = rawText;
    }

    const latencyMs = Date.now() - startedAt;
    let text = typeof rawOutput === "string" ? rawOutput : JSON.stringify(rawOutput || "");
    let usage = { input_tokens: null, output_tokens: null, total_tokens: null };
    let resolvedModel = model;
    try {
      const parsed = typeof rawOutput === "string" ? JSON.parse(rawOutput) : rawOutput;
      if (Array.isArray(parsed) && parsed[0] && parsed[0].generated_text) {
        text = parsed[0].generated_text;
      } else if (parsed && Array.isArray(parsed.data) && parsed.data[0]) {
        text = String(parsed.data[0]);
      } else if (parsed && typeof parsed.text === "string") {
        text = parsed.text;
      }
      if (parsed && parsed.model) resolvedModel = String(parsed.model);
      if (parsed && parsed.usage && typeof parsed.usage === "object") {
        usage = {
          input_tokens: parsed.usage.input_tokens ?? null,
          output_tokens: parsed.usage.output_tokens ?? null,
          total_tokens: parsed.usage.total_tokens ?? null,
        };
      }
    } catch (_e) {}

    return {
      ok: true,
      provider: "HUGGINGFACE",
      model: resolvedModel,
      httpStatus,
      text: String(text || "").trim(),
      usage,
      latencyMs,
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const isAbort = err && err.name === "AbortError";
    return {
      ok: false,
      provider: "HUGGINGFACE",
      model,
      httpStatus: isAbort ? 504 : 502,
      category: isAbort ? "TIMEOUT" : "UNAVAILABLE",
      retryable: true,
      error: isAbort ? `Hugging Face timed out after ${timeoutMs}ms.` : `Hugging Face unavailable: ${String(err)}`,
      latencyMs,
    };
  } finally {
    clearTimeout(timer);
  }
}
