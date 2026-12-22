var AuthService = (function () {
  var _testSessionOverrideEmail = null;
  var _verifiedSupabaseIdentity = null;

  function setTestSessionEmail(email) {
    if (email && (!ConfigService.isTestMode() || ConfigService.getEnvironment() === "PRODUCTION")) {
      throw new Error("FORBIDDEN: Test session identity switching is permitted only in Test Mode outside PRODUCTION.");
    }
    _testSessionOverrideEmail = email ? String(email).trim().toLowerCase() : null;
  }

  function clearTestSessionEmail() {
    _testSessionOverrideEmail = null;
  }

  function base64UrlEncodeBytes(byteArray) {
    var chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    var out = [];
    var len = byteArray.length;
    for (var i = 0; i < len; i += 3) {
      var b1 = byteArray[i] & 0xff;
      var hasB2 = i + 1 < len;
      var hasB3 = i + 2 < len;
      var b2 = hasB2 ? (byteArray[i + 1] & 0xff) : 0;
      var b3 = hasB3 ? (byteArray[i + 2] & 0xff) : 0;
      var triplet = (b1 << 16) | (b2 << 8) | b3;
      out.push(chars.charAt((triplet >> 18) & 0x3f));
      out.push(chars.charAt((triplet >> 12) & 0x3f));
      if (hasB2) out.push(chars.charAt((triplet >> 6) & 0x3f));
      if (hasB3) out.push(chars.charAt(triplet & 0x3f));
    }
    return out.join("");
  }

  function base64UrlDecodeToUtf8(b64u) {
    var s = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4 !== 0) s += "=";
    var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    var bytes = [];
    for (var i = 0; i < s.length; i += 4) {
      var e1 = alphabet.indexOf(s.charAt(i));
      var e2 = alphabet.indexOf(s.charAt(i + 1));
      var c3 = s.charAt(i + 2);
      var c4 = s.charAt(i + 3);
      var e3 = c3 === "=" ? -1 : alphabet.indexOf(c3);
      var e4 = c4 === "=" ? -1 : alphabet.indexOf(c4);
      if (e1 < 0 || e2 < 0) throw new Error("INVALID_TOKEN: Malformed base64url segment.");
      var bits = (e1 << 18) | (e2 << 12) | ((e3 >= 0 ? e3 : 0) << 6) | (e4 >= 0 ? e4 : 0);
      bytes.push((bits >> 16) & 0xff);
      if (e3 >= 0) bytes.push((bits >> 8) & 0xff);
      if (e4 >= 0) bytes.push(bits & 0xff);
    }
    var pct = "";
    for (var j = 0; j < bytes.length; j++) {
      var hx = bytes[j].toString(16);
      pct += "%" + (hx.length < 2 ? "0" + hx : hx);
    }
    return decodeURIComponent(pct);
  }

  function constantTimeEquals(a, b) {
    var sa = String(a || "");
    var sb = String(b || "");
    if (sa.length !== sb.length || sa.length === 0) return false;
    var diff = 0;
    for (var i = 0; i < sa.length; i++) {
      diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
    }
    return diff === 0;
  }

  function verifySupabaseJwt(token) {
    var sbCfg = ConfigService.getSupabaseConfig();
    var rawToken = String(token || "").trim();
    var parts = rawToken.split(".");
    if (parts.length !== 3) {
      throw new Error("INVALID_TOKEN: Malformed JWT.");
    }
    var header = JSON.parse(base64UrlDecodeToUtf8(parts[0]));
    var alg = header && String(header.alg || "").toUpperCase();
    var payload = JSON.parse(base64UrlDecodeToUtf8(parts[1]));
    var nowSec = Math.floor(TimeUtils.now().getTime() / 1000);

    if (!payload.exp || Number(payload.exp) <= nowSec) {
      throw new Error("TOKEN_EXPIRED: Supabase session expired.");
    }
    if (payload.aud && payload.aud !== "authenticated") {
      throw new Error("INVALID_TOKEN: Unexpected JWT audience.");
    }

    if (alg === "HS256") {
      if (!sbCfg.jwtSecret) {
        throw new Error("AUTH_CONFIG_ERROR: SUPABASE_JWT_SECRET is not configured.");
      }
      var expectedSig = base64UrlEncodeBytes(
        Utilities.computeHmacSha256Signature(parts[0] + "." + parts[1], sbCfg.jwtSecret)
      );
      if (!constantTimeEquals(expectedSig, parts[2])) {
        throw new Error("INVALID_TOKEN: JWT signature verification failed.");
      }
      var emailHs = String(payload.email || "").trim().toLowerCase();
      if (!emailHs || emailHs.indexOf("@") === -1) {
        throw new Error("INVALID_TOKEN: Verified email claim missing.");
      }
      return {
        email: emailHs,
        sub: String(payload.sub || ""),
        provider: (payload.app_metadata && payload.app_metadata.provider) || "supabase",
        alg: alg,
        exp: Number(payload.exp)
      };
    }

    if (alg === "ES256" || alg === "RS256") {
      if (!sbCfg.url || !sbCfg.apiKey) {
        throw new Error("AUTH_CONFIG_ERROR: SUPABASE_URL and server API key required to verify " + alg + " tokens.");
      }
      if (payload.iss && String(payload.iss).indexOf(sbCfg.url) !== 0) {
        throw new Error("INVALID_TOKEN: Unexpected JWT issuer.");
      }
      var cacheKey = "sb_tok_" + base64UrlEncodeBytes(
        Utilities.computeHmacSha256Signature(rawToken, sbCfg.jwtSecret || sbCfg.apiKey)
      ).slice(0, 32);
      try {
        var cachedRaw = CacheService.getScriptCache().get(cacheKey);
        if (cachedRaw) {
          return JSON.parse(cachedRaw);
        }
      } catch (_ce) {}

      var res = UrlFetchApp.fetch(sbCfg.url + "/auth/v1/user", {
        method: "get",
        muteHttpExceptions: true,
        headers: {
          "Authorization": "Bearer " + rawToken,
          "apikey": sbCfg.apiKey
        }
      });
      var status = res.getResponseCode();
      if (status !== 200) {
        throw new Error("INVALID_TOKEN: Supabase Auth rejected session token (HTTP " + status + ").");
      }
      var userJson = JSON.parse(res.getContentText() || "{}");
      var emailAsym = String(userJson.email || "").trim().toLowerCase();
      if (!emailAsym || emailAsym.indexOf("@") === -1) {
        throw new Error("INVALID_TOKEN: Verified email claim missing from Supabase profile.");
      }
      var verifiedClaims = {
        email: emailAsym,
        sub: String(userJson.id || payload.sub || ""),
        provider: (userJson.app_metadata && userJson.app_metadata.provider) || "supabase",
        alg: alg,
        exp: Number(payload.exp)
      };
      try {
        CacheService.getScriptCache().put(cacheKey, JSON.stringify(verifiedClaims), 55);
      } catch (_ce2) {}
      return verifiedClaims;
    }

    throw new Error("INVALID_TOKEN: Unsupported JWT algorithm (" + alg + ").");
  }

  function setSupabaseSessionToken(token) {
    if (!token) {
      _verifiedSupabaseIdentity = null;
      return null;
    }
    _verifiedSupabaseIdentity = verifySupabaseJwt(token);
    return _verifiedSupabaseIdentity;
  }

  function clearSupabaseSessionToken() {
    _verifiedSupabaseIdentity = null;
  }

  function resolveRawSessionEmail() {
    if (_testSessionOverrideEmail) {
      return { email: _testSessionOverrideEmail, source: "TEST_SESSION" };
    }
    if (_verifiedSupabaseIdentity && _verifiedSupabaseIdentity.email) {
      return { email: _verifiedSupabaseIdentity.email, source: "SUPABASE_JWT" };
    }
    var activeEmail = "";
    try {
      activeEmail = Session.getActiveUser().getEmail() || "";
    } catch (_e) {
      activeEmail = "";
    }
    if (activeEmail) {
      return { email: activeEmail.trim().toLowerCase(), source: "SESSION_ACTIVE_USER" };
    }
    return { email: "", source: "UNAVAILABLE" };
  }

  function getCurrentUser(allowUnverifiedPreview) {
    var resolved = resolveRawSessionEmail();
    if (!resolved.email) {
      if (allowUnverifiedPreview) {
        return {
          verified: false,
          userId: "",
          email: "",
          fullName: "Unverified Session",
          role: "NONE",
          active: false,
          identitySource: resolved.source,
          permissions: []
        };
      }
      throw new Error("AUTH_REQUIRED: Verified identity unavailable. Sign in via Google Workspace or Supabase.");
    }

    var record = UserRepository.findByEmail(resolved.email);
    if (!record) {
      if (allowUnverifiedPreview) {
        return {
          verified: false,
          userId: "",
          email: resolved.email,
          fullName: "Unregistered User",
          role: "NONE",
          active: false,
          identitySource: resolved.source,
          permissions: []
        };
      }
      throw new Error("AUTH_FORBIDDEN: UNAUTHORIZED_USER: Unauthorized users are not allowed to log in (" + resolved.email + " is not registered in Users).");
    }

    var activeStr = String(record.Active).toLowerCase();
    var isActive = activeStr === "true" || activeStr === "1" || activeStr === "yes";
    var role = String(record.Role || "EMPLOYEE").toUpperCase();

    return {
      verified: true,
      userId: String(record.User_ID),
      email: String(record.Email).toLowerCase(),
      fullName: String(record.Full_Name || record.Email),
      role: role,
      active: isActive,
      managerId: String(record.Manager_ID || ""),
      managerEmail: String(record.Manager_Email || "").toLowerCase(),
      identitySource: resolved.source,
      permissions: AccessControl.getPermissionsForRole(role)
    };
  }

  function assertAuthorizedUserRecord(email, requestId, actionContext) {
    var cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanEmail || cleanEmail.indexOf("@") === -1) {
      throw new Error("VALIDATION_ERROR: Please enter a valid email address.");
    }
    var record = UserRepository.findByEmail(cleanEmail);
    var activeStr = record ? String(record.Active || "").toLowerCase() : "";
    var isActive = activeStr === "true" || activeStr === "1" || activeStr === "yes";
    if (!record || !isActive) {
      var reasonMsg = !record
        ? ("UNAUTHORIZED_USER: Unauthorized user (" + cleanEmail + ") is not registered in Users and is not allowed to log in.")
        : ("UNAUTHORIZED_USER: Account (" + cleanEmail + ") is deactivated and is not allowed to log in.");
      try {
        AuditService.logAction({
          action: "AUTH_LOGIN_DENIED",
          newValue: cleanEmail,
          description: (actionContext || "Login") + " rejected: " + reasonMsg,
          requestId: requestId || ""
        });
      } catch (_ae) {}
      try {
        TelemetryService.recordActivity({
          page_name: "auth",
          action_type: "AUTH_LOGIN_DENIED",
          target_id: cleanEmail,
          status: "DENIED",
          details: reasonMsg
        }, { verified: false, email: cleanEmail, role: "UNAUTHORIZED", active: false, identitySource: actionContext || "AUTH" });
      } catch (_te) {}
      throw new Error(reasonMsg);
    }
    return record;
  }

  function getSupabasePublicStatus() {
    var sbCfg = ConfigService.getSupabaseConfig();
    if (!sbCfg.url || !sbCfg.apiKey) {
      return { configured: false, url: "", emailEnabled: false, googleEnabled: false };
    }
    try {
      var res = UrlFetchApp.fetch(sbCfg.url + "/auth/v1/settings", {
        method: "get",
        muteHttpExceptions: true,
        headers: {
          "apikey": sbCfg.apiKey,
          "Authorization": "Bearer " + sbCfg.apiKey
        }
      });
      if (res.getResponseCode() !== 200) {
        return { configured: true, url: sbCfg.url, emailEnabled: true, googleEnabled: false, error: "HTTP " + res.getResponseCode() };
      }
      var data = JSON.parse(res.getContentText() || "{}");
      return {
        configured: true,
        url: sbCfg.url,
        emailEnabled: Boolean(data.external && data.external.email),
        googleEnabled: Boolean(data.external && data.external.google),
        mailerAutoconfirm: Boolean(data.mailer_autoconfirm)
      };
    } catch (err) {
      return { configured: true, url: sbCfg.url, emailEnabled: false, googleEnabled: false, error: String(err && err.message ? err.message : err) };
    }
  }

  function loginWithSupabasePassword(email, password, requestId) {
    var cleanEmail = String(email || "").trim().toLowerCase();
    assertAuthorizedUserRecord(cleanEmail, requestId, "SUPABASE_LOGIN");

    var sbCfg = ConfigService.getSupabaseConfig();
    if (!sbCfg.url || !sbCfg.apiKey) {
      throw new Error("AUTH_CONFIG_ERROR: Supabase credentials are not configured on the server.");
    }
    var res = UrlFetchApp.fetch(sbCfg.url + "/auth/v1/token?grant_type=password", {
      method: "post",
      muteHttpExceptions: true,
      contentType: "application/json",
      headers: {
        "apikey": sbCfg.apiKey,
        "Authorization": "Bearer " + sbCfg.apiKey
      },
      payload: JSON.stringify({
        email: cleanEmail,
        password: String(password || "")
      })
    });
    var body = {};
    try { body = JSON.parse(res.getContentText() || "{}"); } catch (_e) {}
    if (res.getResponseCode() >= 400 || !body.access_token) {
      throw new Error(body.error_description || body.msg || body.error || "Invalid email or password.");
    }
    var claims = verifySupabaseJwt(body.access_token);
    var rec = assertAuthorizedUserRecord(claims.email, requestId, "SUPABASE_JWT");
    var userObj = {
      verified: true,
      userId: String(rec.User_ID),
      email: String(rec.Email).toLowerCase(),
      fullName: String(rec.Full_Name || rec.Email),
      role: String(rec.Role || "EMPLOYEE").toUpperCase(),
      active: true,
      identitySource: "SUPABASE_JWT"
    };
    try {
      TelemetryService.recordActivity({
        page_name: "auth",
        action_type: "AUTH_LOGIN",
        target_id: claims.provider || "email",
        status: "SUCCESS",
        details: "Supabase login verified"
      }, userObj);
    } catch (_te) {}
    return {
      access_token: body.access_token,
      claims: claims,
      user: userObj
    };
  }

  function signupWithSupabasePassword(email, password, requestId) {
    var cleanEmail = String(email || "").trim().toLowerCase();
    assertAuthorizedUserRecord(cleanEmail, requestId, "SUPABASE_SIGNUP");

    var sbCfg = ConfigService.getSupabaseConfig();
    if (!sbCfg.url || !sbCfg.apiKey) {
      throw new Error("AUTH_CONFIG_ERROR: Supabase credentials are not configured on the server.");
    }
    var res = UrlFetchApp.fetch(sbCfg.url + "/auth/v1/signup", {
      method: "post",
      muteHttpExceptions: true,
      contentType: "application/json",
      headers: {
        "apikey": sbCfg.apiKey,
        "Authorization": "Bearer " + sbCfg.apiKey
      },
      payload: JSON.stringify({
        email: cleanEmail,
        password: String(password || "")
      })
    });
    var body = {};
    try { body = JSON.parse(res.getContentText() || "{}"); } catch (_e) {}
    if (res.getResponseCode() >= 400) {
      throw new Error(body.msg || body.error_description || body.error || "Sign up failed.");
    }
    return {
      access_token: body.access_token || "",
      confirmationRequired: !body.access_token,
      message: body.access_token
        ? "Account created and verified."
        : "Account created. Check your inbox to confirm your email before signing in."
    };
  }

  return {
    setTestSessionEmail: setTestSessionEmail,
    clearTestSessionEmail: clearTestSessionEmail,
    verifySupabaseJwt: verifySupabaseJwt,
    setSupabaseSessionToken: setSupabaseSessionToken,
    clearSupabaseSessionToken: clearSupabaseSessionToken,
    getCurrentUser: getCurrentUser,
    assertAuthorizedUserRecord: assertAuthorizedUserRecord,
    getSupabasePublicStatus: getSupabasePublicStatus,
    loginWithSupabasePassword: loginWithSupabasePassword,
    signupWithSupabasePassword: signupWithSupabasePassword
  };
})();
