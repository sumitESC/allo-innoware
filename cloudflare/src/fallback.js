import { invokeGroq } from "./groq.js";
import { invokeGemini } from "./gemini.js";
import { invokeHuggingFace } from "./huggingface.js";
import { getFallbackProvider } from "./router.js";
import { validateStructuredOutput } from "./validator.js";

function callProvider(provider, reqCtx, env) {
  if (provider === "GROQ") return invokeGroq(reqCtx, env);
  if (provider === "GEMINI") return invokeGemini(reqCtx, env);
  if (provider === "HUGGINGFACE") return invokeHuggingFace(reqCtx, env);
  return Promise.resolve({
    ok: false,
    provider,
    model: "unknown",
    httpStatus: 400,
    category: "UNKNOWN_PROVIDER",
    retryable: false,
    error: `Unsupported provider: ${provider}`,
    latencyMs: 0,
  });
}

async function getCircuitState(provider, env) {
  if (!env.GATEWAY_GUARD) return { open: false };
  try {
    const id = env.GATEWAY_GUARD.idFromName("global-guard");
    const stub = env.GATEWAY_GUARD.get(id);
    const resp = await stub.fetch(`https://guard/circuit?provider=${encodeURIComponent(provider)}`);
    return await resp.json();
  } catch (_e) {
    return { open: false };
  }
}

async function recordCircuitResult(provider, success, env) {
  if (!env.GATEWAY_GUARD) return;
  try {
    const id = env.GATEWAY_GUARD.idFromName("global-guard");
    const stub = env.GATEWAY_GUARD.get(id);
    await stub.fetch("https://guard/circuit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ provider, success }),
    });
  } catch (_e) {
  }
}

export async function executeWithFallback({ primaryProvider, reqCtx, allowFallback, simulatePrimaryFailure }, env) {
  let primaryCircuit = { open: false };
  if (!simulatePrimaryFailure) {
    primaryCircuit = await getCircuitState(primaryProvider, env);
  }

  let primaryResult;
  if (simulatePrimaryFailure) {
    primaryResult = {
      ok: false,
      provider: primaryProvider,
      model: primaryProvider === "GROQ" ? (env.GROQ_MODEL || "openai/gpt-oss-20b") : (env.GEMINI_MODEL || "gemini-3.5-flash-lite"),
      httpStatus: 503,
      category: "SIMULATED_TRANSIENT_FAILURE",
      retryable: true,
      error: `Simulated primary failure on ${primaryProvider} for fallback verification.`,
      latencyMs: 5,
    };
  } else if (primaryCircuit.open) {
    primaryResult = {
      ok: false,
      provider: primaryProvider,
      model: "circuit-open",
      httpStatus: 503,
      category: "CIRCUIT_OPEN",
      retryable: true,
      error: `Circuit breaker open for ${primaryProvider}.`,
      latencyMs: 0,
    };
  } else {
    primaryResult = await callProvider(primaryProvider, reqCtx, env);
    if (!primaryResult.ok && primaryResult.retryable && primaryResult.category !== "LOCATION_UNSUPPORTED") {
      await new Promise((resolve) => setTimeout(resolve, 450));
      primaryResult = await callProvider(primaryProvider, reqCtx, env);
    }
    if (primaryResult.ok) {
      const checked = validateStructuredOutput(primaryResult.text, reqCtx.expectJson, reqCtx.operation);
      if (checked.ok) {
        await recordCircuitResult(primaryProvider, true, env);
        return {
          ...primaryResult,
          text: checked.text,
          structuredData: checked.structuredData,
          fallbackUsed: false,
          fallbackReason: null,
          attempts: [{ provider: primaryProvider, ok: true, httpStatus: primaryResult.httpStatus }],
        };
      }
      primaryResult = {
        ok: false,
        provider: primaryProvider,
        model: primaryResult.model,
        httpStatus: 502,
        category: checked.category,
        retryable: true,
        error: checked.error,
        latencyMs: primaryResult.latencyMs,
      };
    }
    if (primaryResult.retryable) {
      await recordCircuitResult(primaryProvider, false, env);
    }
  }

  const attempts = [{
    provider: primaryResult.provider,
    ok: false,
    httpStatus: primaryResult.httpStatus,
    category: primaryResult.category,
    error: primaryResult.error,
  }];

  if (!allowFallback || !primaryResult.retryable) {
    return {
      ...primaryResult,
      fallbackUsed: false,
      fallbackReason: null,
      attempts,
    };
  }

  const fallbackProvider = getFallbackProvider(primaryProvider);
  if (!fallbackProvider) {
    return {
      ...primaryResult,
      fallbackUsed: false,
      fallbackReason: null,
      attempts,
    };
  }

  const fallbackReqCtx = { ...reqCtx, modelOverride: undefined };
  const fbResult = await callProvider(fallbackProvider, fallbackReqCtx, env);
  if (fbResult.ok) {
    const checkedFb = validateStructuredOutput(fbResult.text, reqCtx.expectJson, reqCtx.operation);
    if (checkedFb.ok) {
      await recordCircuitResult(fallbackProvider, true, env);
      return {
        ...fbResult,
        text: checkedFb.text,
        structuredData: checkedFb.structuredData,
        fallbackUsed: true,
        fallbackReason: `${primaryProvider}:${primaryResult.category}`,
        attempts: [...attempts, { provider: fallbackProvider, ok: true, httpStatus: fbResult.httpStatus }],
      };
    }
    attempts.push({
      provider: fallbackProvider,
      ok: false,
      httpStatus: 502,
      category: checkedFb.category,
      error: checkedFb.error,
    });
    return {
      ok: false,
      provider: fallbackProvider,
      model: fbResult.model,
      httpStatus: 502,
      category: checkedFb.category,
      error: checkedFb.error,
      latencyMs: (primaryResult.latencyMs || 0) + (fbResult.latencyMs || 0),
      fallbackUsed: true,
      fallbackReason: `${primaryProvider}:${primaryResult.category}`,
      attempts,
    };
  }

  if (fbResult.retryable) {
    await recordCircuitResult(fallbackProvider, false, env);
  }
  attempts.push({
    provider: fallbackProvider,
    ok: false,
    httpStatus: fbResult.httpStatus,
    category: fbResult.category,
    error: fbResult.error,
  });

  return {
    ok: false,
    provider: fallbackProvider,
    model: fbResult.model,
    httpStatus: fbResult.httpStatus || 503,
    category: "ALL_PROVIDERS_UNAVAILABLE",
    error: `Primary (${primaryProvider}: ${primaryResult.category}) and fallback (${fallbackProvider}: ${fbResult.category}) both failed.`,
    latencyMs: (primaryResult.latencyMs || 0) + (fbResult.latencyMs || 0),
    fallbackUsed: true,
    fallbackReason: `${primaryProvider}:${primaryResult.category}`,
    attempts,
  };
}
