window.AlloApiClient = (function () {
  var activeLocks = {};
  var TOKEN_STORAGE_KEY = "allo_sb_access_token";
  var DEMO_EMAIL_KEY = "allo_demo_session_email";
  var SIGNED_OUT_KEY = "allo_explicit_signed_out";

  function generateRequestId(prefix) {
    var rnd = Math.random().toString(36).slice(2, 8).toUpperCase();
    return (prefix || "REQ") + "-" + Date.now().toString(36).toUpperCase() + "-" + rnd;
  }

  function hasGasRuntime() {
    return Boolean(window.google && window.google.script && window.google.script.run);
  }

  function isHttpPreviewRuntime() {
    if (hasGasRuntime()) return false;
    var proto = window.location.protocol || "";
    return proto === "http:" || proto === "https:";
  }

  function getSupabaseToken() {
    try {
      return window.sessionStorage.getItem(TOKEN_STORAGE_KEY) || "";
    } catch (_e) {
      return "";
    }
  }

  function setSupabaseToken(token) {
    try {
      if (token) {
        window.sessionStorage.setItem(TOKEN_STORAGE_KEY, String(token));
        window.sessionStorage.removeItem(SIGNED_OUT_KEY);
      } else {
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
      }
    } catch (_e) {}
  }

  function getDemoEmail() {
    try {
      if (window.sessionStorage.getItem(SIGNED_OUT_KEY) === "1") return "";
      var saved = window.sessionStorage.getItem(DEMO_EMAIL_KEY) || "";
      if (saved) return saved;
      var boot = window.ALLO_BOOT_CONFIG || {};
      if (boot.demoAllowed && boot.defaultDemoEmail) {
        return boot.defaultDemoEmail;
      }
      return "";
    } catch (_e) {
      return "";
    }
  }

  function setDemoEmail(email) {
    try {
      if (email) {
        window.sessionStorage.removeItem(SIGNED_OUT_KEY);
        window.sessionStorage.setItem(DEMO_EMAIL_KEY, String(email).trim().toLowerCase());
      } else {
        window.sessionStorage.removeItem(DEMO_EMAIL_KEY);
      }
    } catch (_e) {}
  }

  function setExplicitSignedOut(flag) {
    try {
      if (flag) {
        window.sessionStorage.setItem(SIGNED_OUT_KEY, "1");
        window.sessionStorage.removeItem(TOKEN_STORAGE_KEY);
        window.sessionStorage.removeItem(DEMO_EMAIL_KEY);
      } else {
        window.sessionStorage.removeItem(SIGNED_OUT_KEY);
      }
    } catch (_e) {}
  }

  function validateEnvelope(res) {
    if (!res || typeof res !== "object" || typeof res.success !== "boolean") {
      throw new Error("Invalid API response envelope received from backend.");
    }
    return res;
  }

  function invoke(methodName, payload, options) {
    var opts = options || {};
    var lockKey = opts.lockKey || "";
    if (lockKey && activeLocks[lockKey]) {
      return Promise.reject(new Error("Request already in progress. Please wait."));
    }

    var body = Object.assign({}, payload || {});
    if (!body.request_id) {
      body.request_id = generateRequestId("REQ");
    }
    var sbTok = getSupabaseToken();
    if (sbTok && !body.supabase_token) {
      body.supabase_token = sbTok;
    } else if (!body.demo_session_email) {
      var demoEm = getDemoEmail();
      if (demoEm) body.demo_session_email = demoEm;
    }
    try {
      if (window.sessionStorage.getItem(SIGNED_OUT_KEY) === "1") {
        body.explicit_signed_out = true;
      }
    } catch (_eSo) {}

    if (lockKey) activeLocks[lockKey] = true;
    if (opts.buttonEl) {
      opts.buttonEl.disabled = true;
      opts.buttonEl.dataset.origHtml = opts.buttonEl.innerHTML;
      opts.buttonEl.innerHTML = '<span class="spinner"></span><span>' + AlloUiState.escapeHtml(opts.loadingText || "Processing...") + "</span>";
    }

    var cleanup = function () {
      if (lockKey) delete activeLocks[lockKey];
      if (opts.buttonEl) {
        opts.buttonEl.disabled = false;
        if (opts.buttonEl.dataset.origHtml !== undefined) {
          opts.buttonEl.innerHTML = opts.buttonEl.dataset.origHtml;
        }
      }
    };

    if (hasGasRuntime()) {
      return new Promise(function (resolve, reject) {
        window.google.script.run
          .withSuccessHandler(function (res) {
            cleanup();
            try {
              var checked = validateEnvelope(res);
              if (!checked.success) {
                reject(new Error(checked.error || "Operation failed."));
              } else {
                resolve(checked);
              }
            } catch (e) {
              reject(e);
            }
          })
          .withFailureHandler(function (err) {
            cleanup();
            reject(new Error(err && err.message ? err.message : String(err || "Backend RPC failed.")));
          })[methodName](body);
      });
    }

    if (isHttpPreviewRuntime()) {
      return fetch("/api/" + encodeURIComponent(methodName), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body)
      })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          cleanup();
          var checked = validateEnvelope(res);
          if (!checked.success) {
            throw new Error(checked.error || "Operation failed.");
          }
          return checked;
        })
        .catch(function (err) {
          cleanup();
          throw (err instanceof Error ? err : new Error(String(err || "Request failed.")));
        });
    }

    cleanup();
    return Promise.reject(new Error("Backend runtime unavailable."));
  }

  return {
    generateRequestId: generateRequestId,
    invoke: invoke,
    hasGasRuntime: hasGasRuntime,
    isHttpPreviewRuntime: isHttpPreviewRuntime,
    getSupabaseToken: getSupabaseToken,
    setSupabaseToken: setSupabaseToken,
    getDemoEmail: getDemoEmail,
    setDemoEmail: setDemoEmail,
    setExplicitSignedOut: setExplicitSignedOut
  };
})();
