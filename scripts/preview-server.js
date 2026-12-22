const fs = require("fs");
const http = require("http");
const path = require("path");
const zlib = require("zlib");
const { execFileSync } = require("child_process");
const { createGasContext } = require("../tests/gas-runtime");

const ROOT = path.resolve(__dirname, "..");
const PREVIEW_DIR = path.join(ROOT, "dist", "preview");

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml"
};

function parseArgs() {
  const args = process.argv.slice(2);
  let port = 4173;
  let host = "0.0.0.0";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && args[i + 1]) port = parseInt(args[++i], 10) || 4173;
    else if (args[i] === "--host" && args[i + 1]) host = args[++i];
  }
  return { port, host };
}

function loadEnv() {
  const envPath = path.join(ROOT, ".env");
  const env = {};
  if (!fs.existsSync(envPath)) return env;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith("#") || !s.includes("=")) continue;
    const idx = s.indexOf("=");
    env[s.slice(0, idx).trim()] = s.slice(idx + 1).trim();
  }
  return env;
}

function syncHttpFetch(url, params) {
  const script = `
    const url = process.argv[1];
    const opts = JSON.parse(process.argv[2]);
    fetch(url, { method: opts.method || "GET", headers: opts.headers || {}, body: opts.payload })
      .then(async (r) => {
        const text = await r.text();
        process.stdout.write(JSON.stringify({ status: r.status, text }));
      })
      .catch((e) => {
        process.stderr.write(String(e));
        process.exit(1);
      });
  `;
  const out = execFileSync(process.execPath, ["-e", script, url, JSON.stringify(params || {})], {
    encoding: "utf8",
    timeout: 35000
  });
  const parsed = JSON.parse(out);
  return {
    getResponseCode: () => parsed.status,
    getContentText: () => parsed.text
  };
}

function createBackendRuntime() {
  const env = loadEnv();
  const harness = createGasContext({
    spreadsheetId: env.DEV_SPREADSHEET_ID || env.SPREADSHEET_ID || "LOCAL_DEV_WORKBOOK",
    appEnv: "DEVELOPMENT",
    gatewayUrl: env.AI_GATEWAY_URL || "",
    gatewaySecret: env.INTERNAL_GATEWAY_SECRET || "",
    scriptProperties: {
      SUPABASE_URL: env.SUPABASE_URL || "",
      SUPABASE_JWT_SECRET: env.SUPABASE_JWT_SECRET || "",
      SUPABASE_SERVICE_ROLE_KEY: env.SUPABASE_SERVICE_ROLE_KEY || ""
    },
    urlFetchImpl: syncHttpFetch
  });
  const { ctx } = harness;
  ctx.NotificationService.setMockEmailProvider(ctx.MockEmailProvider);
  harness.setActiveEmail(env.TEST_EMAIL || "imkussumit@gmail.com");
  ctx.initializeSystem();
  return { harness, env };
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error("Request payload too large."));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      try {
        const raw = Buffer.concat(chunks).toString("utf8").trim();
        resolve(raw ? JSON.parse(raw) : {});
      } catch (_e) {
        reject(new Error("Invalid JSON request body."));
      }
    });
    req.on("error", reject);
  });
}

async function fetchSupabaseSettings(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return { configured: false, emailEnabled: false, googleEnabled: false };
  }
  try {
    const r = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/settings`, {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
      }
    });
    if (!r.ok) {
      return { configured: true, emailEnabled: false, googleEnabled: false, error: `HTTP ${r.status}` };
    }
    const j = await r.json();
    return {
      configured: true,
      url: env.SUPABASE_URL.replace(/\/+$/, ""),
      emailEnabled: Boolean(j.external && j.external.email),
      googleEnabled: Boolean(j.external && j.external.google),
      mailerAutoconfirm: Boolean(j.mailer_autoconfirm)
    };
  } catch (err) {
    return { configured: true, emailEnabled: false, googleEnabled: false, error: String(err.message || err) };
  }
}

function startServer() {
  const { port, host } = parseArgs();
  if (!fs.existsSync(PREVIEW_DIR)) {
    throw new Error("dist/preview/ not found. Run 'python run.py build' first.");
  }

  const { harness, env } = createBackendRuntime();
  const { ctx } = harness;
  let signedOut = false;

  const server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url, "http://localhost");
    const pathname = urlObj.pathname;

    if (req.method === "GET" && pathname === "/api/__preview/users") {
      const users = ctx.UserRepository.listAll().filter((u) => String(u.Active).toUpperCase() === "TRUE");
      sendJson(res, 200, {
        success: true,
        users: users.map((u) => ({
          email: u.Email,
          fullName: u.Full_Name,
          role: u.Role
        })),
        activeEmail: signedOut ? "" : ctx.AuthService.getCurrentUser(true).email
      });
      return;
    }

    if (req.method === "POST" && pathname === "/api/__preview/switch-user") {
      try {
        const body = await readJsonBody(req);
        const email = String(body.email || "").trim().toLowerCase();
        const found = ctx.UserRepository.findByEmail(email);
        if (!found) {
          sendJson(res, 404, { success: false, error: "User email not registered in Users." });
          return;
        }
        signedOut = false;
        harness.setActiveEmail(email);
        sendJson(res, 200, { success: true, activeEmail: email });
      } catch (err) {
        sendJson(res, 400, { success: false, error: String(err.message || err) });
      }
      return;
    }

    if (req.method === "GET" && pathname === "/api/__auth/status") {
      const sb = await fetchSupabaseSettings(env);
      const user = ctx.AuthService.getCurrentUser(true);
      sendJson(res, 200, {
        success: true,
        supabase: sb,
        user
      });
      return;
    }

    if (req.method === "POST" && pathname === "/api/__auth/login") {
      try {
        if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
          sendJson(res, 400, { success: false, error: "Supabase credentials missing in .env." });
          return;
        }
        const body = await readJsonBody(req);
        const loginEmail = String(body.email || "").trim().toLowerCase();
        try {
          ctx.AuthService.assertAuthorizedUserRecord(loginEmail, "REQ-SB-PRELOGIN", "SUPABASE_LOGIN");
        } catch (authErr) {
          const msg = String(authErr.message || authErr);
          const isUnauth = msg.includes("UNAUTHORIZED_USER");
          sendJson(res, isUnauth ? 403 : 400, {
            success: false,
            unauthorized: isUnauth,
            code: isUnauth ? "UNAUTHORIZED_USER" : "VALIDATION_ERROR",
            email: loginEmail,
            error: msg
          });
          return;
        }

        const sbRes = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/token?grant_type=password`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          },
          body: JSON.stringify({
            email: loginEmail,
            password: String(body.password || "")
          })
        });
        const sbJson = await sbRes.json();
        if (!sbRes.ok || !sbJson.access_token) {
          sendJson(res, sbRes.status || 401, {
            success: false,
            error: sbJson.error_description || sbJson.msg || sbJson.error || "Invalid email or password."
          });
          return;
        }
        const claims = ctx.AuthService.verifySupabaseJwt(sbJson.access_token);
        const verified = ctx.apiVerifySupabaseSession({ request_id: "REQ-SB-LOGIN", supabase_token: sbJson.access_token });
        if (!verified.success) {
          const errStr = String(verified.error || "");
          sendJson(res, 403, {
            success: false,
            unauthorized: true,
            code: "UNAUTHORIZED_USER",
            email: claims.email || loginEmail,
            error: errStr || "Unauthorized users are not allowed to log in."
          });
          return;
        }
        signedOut = false;
        harness.setActiveEmail("");
        sendJson(res, 200, {
          success: true,
          access_token: sbJson.access_token,
          claims,
          user: verified.data && verified.data.user ? verified.data.user : null
        });
      } catch (err) {
        sendJson(res, 400, { success: false, error: String(err.message || err) });
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/__auth/signup") {
      try {
        if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
          sendJson(res, 400, { success: false, error: "Supabase credentials missing in .env." });
          return;
        }
        const body = await readJsonBody(req);
        const signupEmail = String(body.email || "").trim().toLowerCase();
        try {
          ctx.AuthService.assertAuthorizedUserRecord(signupEmail, "REQ-SB-PRESIGNUP", "SUPABASE_SIGNUP");
        } catch (authErr) {
          const msg = String(authErr.message || authErr);
          const isUnauth = msg.includes("UNAUTHORIZED_USER");
          sendJson(res, isUnauth ? 403 : 400, {
            success: false,
            unauthorized: isUnauth,
            code: isUnauth ? "UNAUTHORIZED_USER" : "VALIDATION_ERROR",
            email: signupEmail,
            error: msg
          });
          return;
        }

        const sbRes = await fetch(`${env.SUPABASE_URL.replace(/\/+$/, "")}/auth/v1/signup`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`
          },
          body: JSON.stringify({
            email: signupEmail,
            password: String(body.password || "")
          })
        });
        const sbJson = await sbRes.json();
        if (!sbRes.ok) {
          sendJson(res, sbRes.status || 400, {
            success: false,
            error: sbJson.msg || sbJson.error_description || sbJson.error || "Sign up failed."
          });
          return;
        }
        sendJson(res, 200, {
          success: true,
          access_token: sbJson.access_token || "",
          confirmationRequired: !sbJson.access_token,
          message: sbJson.access_token
            ? "Account created and verified."
            : "Account created. Check your inbox to confirm your email before signing in."
        });
      } catch (err) {
        sendJson(res, 400, { success: false, error: String(err.message || err) });
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/__auth/verify-token") {
      try {
        const body = await readJsonBody(req);
        const verified = ctx.apiVerifySupabaseSession({
          request_id: "REQ-SB-OAUTH",
          supabase_token: body.access_token
        });
        if (!verified.success) {
          const errMsg = String(verified.error || "");
          const isUnauth = errMsg.includes("UNAUTHORIZED_USER") || errMsg.includes("AUTH_FORBIDDEN");
          sendJson(res, isUnauth ? 403 : 401, {
            success: false,
            unauthorized: isUnauth,
            code: isUnauth ? "UNAUTHORIZED_USER" : "INVALID_TOKEN",
            error: errMsg
          });
          return;
        }
        signedOut = false;
        harness.setActiveEmail("");
        sendJson(res, 200, { success: true, data: verified.data });
      } catch (err) {
        sendJson(res, 401, { success: false, error: String(err.message || err) });
      }
      return;
    }

    if (req.method === "POST" && pathname === "/api/__auth/guest-demo") {
      const demoEmail = env.TEST_EMAIL || "imkussumit@gmail.com";
      signedOut = false;
      harness.setActiveEmail(demoEmail);
      sendJson(res, 200, { success: true, demoEmail });
      return;
    }

    if (req.method === "POST" && pathname === "/api/__auth/logout") {
      signedOut = true;
      harness.setActiveEmail("");
      sendJson(res, 200, { success: true });
      return;
    }

async function asyncSyncTelemetryToSupabase(env, rec, body) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json"
  };
  const dev = (body && body.device) || {};
  try {
    await fetch(`${base}/rest/v1/app_device_sessions?on_conflict=device_id`, {
      method: "POST",
      headers: Object.assign({}, headers, { Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify({
        device_id: rec.deviceId,
        last_seen_at: new Date().toISOString(),
        last_user_email: rec.userEmail || "",
        last_user_role: rec.userRole || "NONE",
        auth_source: rec.authSource || "",
        device_type: String(dev.device_type || "Desktop").slice(0, 32),
        os_name: String(dev.os_name || "").slice(0, 32),
        browser_name: String(dev.browser_name || "").slice(0, 48),
        viewport: String(dev.viewport || "").slice(0, 24),
        timezone: String(dev.timezone || "Asia/Kolkata").slice(0, 48),
        language: String(dev.language || "en").slice(0, 24),
        runtime_env: String(dev.runtime_env || "LOCAL_PREVIEW").slice(0, 32),
        user_agent: String(dev.user_agent || "").slice(0, 220)
      }),
      signal: AbortSignal.timeout(4000)
    });
    await fetch(`${base}/rest/v1/app_activity_logs`, {
      method: "POST",
      headers: Object.assign({}, headers, { Prefer: "return=minimal" }),
      body: JSON.stringify({
        device_id: rec.deviceId,
        user_email: rec.userEmail || "",
        user_role: rec.userRole || "NONE",
        page_name: String((body && body.page_name) || "").slice(0, 40),
        action_type: String((body && body.action_type) || "PAGE_OPEN").slice(0, 48).toUpperCase(),
        target_id: String((body && body.target_id) || "").slice(0, 80),
        status: String((body && body.status) || "SUCCESS").slice(0, 24).toUpperCase(),
        details: String((body && body.details) || "").slice(0, 240),
        runtime_env: String(dev.runtime_env || "LOCAL_PREVIEW").slice(0, 32)
      }),
      signal: AbortSignal.timeout(4000)
    });
  } catch (_err) {
  }
}

async function asyncFetchDeviceTelemetry(env, ctx) {
  const sheetRows = (() => {
    try {
      return ctx.SpreadsheetRepository.readAllObjects("Device_Activity_Log").slice(-80).reverse();
    } catch (_e) {
      return [];
    }
  })();

  const base = (env.SUPABASE_URL || "").replace(/\/+$/, "");
  const key = env.SUPABASE_SERVICE_ROLE_KEY || "";
  if (base && key) {
    try {
      const headers = { apikey: key, Authorization: `Bearer ${key}` };
      const [devRes, actRes] = await Promise.all([
        fetch(`${base}/rest/v1/app_device_sessions?select=*&order=last_seen_at.desc&limit=50`, { headers, signal: AbortSignal.timeout(2500) }),
        fetch(`${base}/rest/v1/app_activity_logs?select=*&order=created_at.desc&limit=80`, { headers, signal: AbortSignal.timeout(2500) })
      ]);
      if (devRes.ok && actRes.ok) {
        const [devices, activities] = await Promise.all([devRes.json(), actRes.json()]);
        return {
          supabaseConfigured: true,
          supabaseTablesReady: true,
          supabaseMessage: "Live Supabase sync active",
          devices,
          activities
        };
      }
    } catch (_e) {}
  }

  const byDev = {};
  for (const r of sheetRows) {
    const id = r.Device_ID || "UNKNOWN";
    if (!byDev[id]) {
      byDev[id] = {
        device_id: id,
        last_seen_at: r.Timestamp,
        last_user_email: r.User_Email,
        last_user_role: r.User_Role,
        device_type: r.Device_Type,
        os_name: r.OS_Name,
        browser_name: r.Browser_Name,
        viewport: r.Viewport,
        runtime_env: r.Runtime_Env,
        visit_count: 1
      };
    } else {
      byDev[id].visit_count++;
    }
  }
  return {
    supabaseConfigured: Boolean(base && key),
    supabaseTablesReady: false,
    supabaseMessage: base && key ? "Showing local Sheet log (Supabase sync slow/offline)" : "Not configured",
    devices: Object.values(byDev),
    activities: sheetRows.map((r) => ({
      created_at: r.Timestamp,
      device_id: r.Device_ID,
      user_email: r.User_Email,
      user_role: r.User_Role,
      page_name: r.Page_Name,
      action_type: r.Action_Type,
      target_id: r.Target_ID,
      status: r.Status,
      details: r.Details,
      runtime_env: r.Runtime_Env
    }))
  };
}

function sendStaticFile(req, res, safePath, ext) {
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const isImage = [".jpg", ".jpeg", ".png", ".webp", ".svg"].includes(ext);
  const cacheHdr = isImage ? "public, max-age=3600" : "no-store";
  const buf = fs.readFileSync(safePath);
  const acceptGzip = /\bgzip\b/i.test(String(req.headers["accept-encoding"] || ""));
  if (!isImage && acceptGzip && buf.length > 1024) {
    zlib.gzip(buf, (err, zipped) => {
      if (err) {
        res.writeHead(200, { "Content-Type": mime, "Cache-Control": cacheHdr });
        res.end(buf);
        return;
      }
      res.writeHead(200, {
        "Content-Type": mime,
        "Content-Encoding": "gzip",
        "Cache-Control": cacheHdr
      });
      res.end(zipped);
    });
    return;
  }
  res.writeHead(200, { "Content-Type": mime, "Cache-Control": cacheHdr });
  res.end(buf);
}

    if (req.method === "POST" && pathname.startsWith("/api/")) {
      const methodName = decodeURIComponent(pathname.slice("/api/".length));
      if (!/^api[A-Za-z0-9_]+$/.test(methodName) || typeof ctx[methodName] !== "function") {
        sendJson(res, 404, { success: false, request_id: "REQ-ERR", error: `Unknown API method: ${methodName}` });
        return;
      }
      try {
        const body = await readJsonBody(req);
        if (methodName === "apiLogClientActivity") {
          const fastBody = Object.assign({}, body, { skipSupabaseSync: true });
          const result = ctx.apiLogClientActivity(fastBody);
          sendJson(res, 200, result);
          if (result && result.success) {
            let actor = { email: "", role: "NONE", identitySource: "" };
            try { actor = ctx.AuthService.getCurrentUser(true); } catch (_ae) {}
            setImmediate(() => {
              asyncSyncTelemetryToSupabase(env, {
                deviceId: result.data.deviceId,
                userEmail: actor.email || "",
                userRole: actor.role || "NONE",
                authSource: actor.identitySource || ""
              }, body);
            });
          }
          return;
        }
        if (methodName === "apiGetDeviceActivity") {
          try {
            const actor = ctx.AuthService.getCurrentUser(false);
            ctx.AccessControl.requirePermission(actor, "VIEW_SYSTEM_HEALTH");
            const data = await asyncFetchDeviceTelemetry(env, ctx);
            sendJson(res, 200, { success: true, request_id: body.request_id || "REQ-TEL", data, message: "OK", error: null });
          } catch (err) {
            sendJson(res, 200, { success: false, request_id: body.request_id || "REQ-TEL", data: {}, message: "", error: String(err.message || err) });
          }
          return;
        }
        const result = ctx[methodName](body);
        sendJson(res, 200, result);
      } catch (err) {
        sendJson(res, 500, { success: false, request_id: "REQ-ERR", error: String(err.message || err) });
      }
      return;
    }

    let relPath = pathname === "/" ? "/employee.html" : pathname;
    const safePath = path.normalize(path.join(PREVIEW_DIR, relPath));
    if (!safePath.startsWith(PREVIEW_DIR) || !fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }

    const ext = path.extname(safePath).toLowerCase();
    sendStaticFile(req, res, safePath, ext);
  });

  server.listen(port, host, () => {
    const bound = server.address();
    console.log(`PREVIEW_SERVER_READY port=${bound.port} host=${host}`);
  });
}

startServer();
