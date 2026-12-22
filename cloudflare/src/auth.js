function toHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const na = a.trim().toLowerCase();
  const nb = b.trim().toLowerCase();
  if (na.length !== nb.length || na.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < na.length; i++) {
    diff |= na.charCodeAt(i) ^ nb.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeHmacHex(secret, canonicalMessage) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(canonicalMessage));
  return toHex(sig);
}

export async function verifySignedRequest(request, rawBody, url, env) {
  const secret = env.INTERNAL_GATEWAY_SECRET;
  if (!secret) {
    return { ok: false, status: 500, category: "CONFIG_ERROR", message: "Gateway signing secret not configured." };
  }

  const timestampStr = request.headers.get("X-Allo-Timestamp") || "";
  const requestId = (request.headers.get("X-Allo-Request-Id") || "").trim();
  const signature = (request.headers.get("X-Allo-Signature") || "").trim();

  if (!timestampStr || !requestId || !signature) {
    return { ok: false, status: 401, category: "AUTH_MISSING_HEADERS", message: "Missing required authentication headers." };
  }

  if (!/^[A-Za-z0-9_.:-]{4,96}$/.test(requestId)) {
    return { ok: false, status: 400, category: "INVALID_REQUEST_ID", message: "Malformed request ID." };
  }

  const tsNum = Number(timestampStr);
  if (!Number.isFinite(tsNum)) {
    return { ok: false, status: 401, category: "INVALID_TIMESTAMP", message: "Malformed request timestamp." };
  }

  const tsMs = tsNum < 1e12 ? tsNum * 1000 : tsNum;
  const skewMs = (Number(env.TIMESTAMP_SKEW_SECONDS || 300) || 300) * 1000;
  const nowMs = Date.now();
  if (Math.abs(nowMs - tsMs) > skewMs) {
    return { ok: false, status: 401, category: "STALE_TIMESTAMP", message: "Request timestamp outside allowed freshness window." };
  }

  const canonical = `${timestampStr}.${requestId}.${request.method.toUpperCase()}.${url.pathname}.${rawBody}`;
  const expected = await computeHmacHex(secret, canonical);
  if (!timingSafeEqualHex(signature, expected)) {
    return { ok: false, status: 401, category: "INVALID_SIGNATURE", message: "HMAC signature verification failed." };
  }

  if (env.GATEWAY_GUARD) {
    const callerKey = request.headers.get("X-Allo-Caller") || "apps-script";
    let operationName = "QUERY";
    try {
      const parsedPreview = JSON.parse(rawBody || "{}");
      if (parsedPreview && parsedPreview.operation) {
        operationName = String(parsedPreview.operation).toUpperCase().slice(0, 40);
      }
    } catch (_e) {}

    const id = env.GATEWAY_GUARD.idFromName("global-guard");
    const stub = env.GATEWAY_GUARD.get(id);
    const maxPerMin = Number(env.RATE_LIMIT_MAX_PER_MIN || 60) || 60;
    const opMaxPerMin = Number(env.OP_RATE_LIMIT_PER_MIN || 30) || 30;
    const maxConcurrent = Number(env.MAX_CONCURRENT_REQUESTS || 8) || 8;
    const guardResp = await stub.fetch("https://guard/check", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId,
        callerKey,
        operationName,
        ttlMs: skewMs * 2,
        maxPerMin,
        opMaxPerMin,
        maxConcurrent,
      }),
    });
    const guardData = await guardResp.json();
    if (!guardData.allowed) {
      const reason = guardData.reason || "RATE_LIMIT";
      return {
        ok: false,
        status: reason === "REPLAY" ? 409 : 429,
        category: reason === "REPLAY" ? "REPLAY_DETECTED" : (reason === "CONCURRENCY_LIMIT" ? "CONCURRENCY_LIMITED" : (reason === "OP_RATE_LIMIT" ? "OP_RATE_LIMITED" : "RATE_LIMITED")),
        message: guardData.message || "Request rejected by gateway guard.",
      };
    }
  }

  return { ok: true, requestId };
}
