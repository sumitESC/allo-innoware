window.AlloApp = (function () {
  var _searchHandler = null;
  var _previewUsersLoaded = false;
  var _authMode = "LOGIN";
  var _supabaseMeta = null;

  function navigate(page) {
    if (!AlloApiClient.hasGasRuntime()) {
      window.location.href = page + ".html";
      return;
    }
    var cfg = window.ALLO_BOOT_CONFIG || {};
    if (cfg.renderContext === "WEBAPP" && cfg.webAppUrl) {
      var sep = cfg.webAppUrl.indexOf("?") === -1 ? "?" : "&";
      window.open(cfg.webAppUrl + sep + "page=" + encodeURIComponent(page), "_top");
      return;
    }
    AlloApiClient.invoke("apiRenderPage", { page: page })
      .then(function (res) {
        if (res.data && res.data.html) {
          document.open();
          document.write(res.data.html);
          document.close();
        }
      })
      .catch(function (err) {
        AlloUiState.showNotice("Navigation failed: " + err.message, "error");
      });
  }

  function setSearchHandler(fn) {
    _searchHandler = typeof fn === "function" ? fn : null;
  }

  function handleGlobalSearch(value) {
    if (_searchHandler) _searchHandler(String(value || "").trim().toLowerCase());
  }

  function toggleNotifications() {
    var pop = document.getElementById("notificationsPopover");
    var prof = document.getElementById("profilePopover");
    if (prof) prof.classList.add("hidden");
    if (pop) pop.classList.toggle("hidden");
  }

  function toggleProfileMenu() {
    var prof = document.getElementById("profilePopover");
    var pop = document.getElementById("notificationsPopover");
    if (pop) pop.classList.add("hidden");
    if (prof) {
      prof.classList.toggle("hidden");
      if (!prof.classList.contains("hidden") && !_previewUsersLoaded) {
        loadDemoUsers();
      }
    }
  }

  function loadDemoUsers() {
    var loader = AlloApiClient.isHttpPreviewRuntime()
      ? fetch("/api/__preview/users").then(function (r) { return r.json(); })
      : AlloApiClient.invoke("apiGetSessionDirectory", {}).then(function (res) {
          var d = res.data || {};
          return {
            users: d.demoUsers || [],
            activeEmail: (d.user && d.user.email) || AlloApiClient.getDemoEmail()
          };
        });

    loader
      .then(function (data) {
        var wrap = document.getElementById("previewRoleSwitcherWrap");
        var list = document.getElementById("previewRoleUsersList");
        if (!wrap || !list || !data || !Array.isArray(data.users) || data.users.length === 0) return;
        _previewUsersLoaded = true;
        wrap.classList.remove("hidden");
        var activeEmail = AlloApiClient.getDemoEmail() || data.activeEmail || "";
        list.innerHTML = data.users.map(function (u) {
          var activeCls = String(u.email).toLowerCase() === String(activeEmail).toLowerCase() ? " active" : "";
          return (
            '<button type="button" class="popover-item' + activeCls + '" onclick="AlloApp.switchPreviewUser(\'' + AlloUiState.escapeHtml(u.email) + '\')">' +
            AlloUiState.escapeHtml(u.fullName + " (" + u.role + ")") +
            "</button>"
          );
        }).join("");
      })
      .catch(function () {});
  }

  function switchPreviewUser(email) {
    if (AlloApiClient.clearReadCache) AlloApiClient.clearReadCache();
    AlloApiClient.setSupabaseToken("");
    AlloApiClient.setDemoEmail(email);
    if (!AlloApiClient.isHttpPreviewRuntime()) {
      window.location.reload();
      return;
    }
    fetch("/api/__preview/switch-user", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email })
    })
      .then(function (r) { return r.json(); })
      .then(function (res) {
        if (res && res.success) window.location.reload();
      })
      .catch(function () { window.location.reload(); });
  }

  function showAuthAlert(msg, kind) {
    var box = document.getElementById("authModalAlert");
    var txt = document.getElementById("authModalAlertText");
    if (!box || !txt) return;
    box.className = "notice-banner " + (kind || "info");
    txt.textContent = msg;
    box.classList.remove("hidden");
  }

  function clearAuthAlert() {
    var box = document.getElementById("authModalAlert");
    if (box) box.classList.add("hidden");
  }

  function showUnauthorizedPopup(email, reason) {
    AlloApiClient.setSupabaseToken("");
    clearAuthAlert();
    var modal = document.getElementById("authModalBackdrop");
    if (modal) modal.classList.remove("hidden");
    var pop = document.getElementById("authUnauthorizedPopup");
    var msgEl = document.getElementById("authUnauthorizedMsg");
    var demoBtn = document.getElementById("btnContinueDemoAfterDeny");
    var boot = window.ALLO_BOOT_CONFIG || {};
    var cleanReason = String(reason || "")
      .replace(/^UNAUTHORIZED_USER:\s*/i, "")
      .replace(/^AUTH_FORBIDDEN:\s*/i, "")
      .trim();
    if (msgEl) {
      msgEl.textContent = cleanReason || ("Access denied: " + (email || "This account") + " is not an authorized active user. Unauthorized users are not allowed to log in.");
    }
    if (demoBtn) {
      var allowDemo = boot.demoAllowed || AlloApiClient.isHttpPreviewRuntime();
      demoBtn.classList.toggle("hidden", !allowDemo);
    }
    if (pop) pop.classList.remove("hidden");
  }

  function dismissUnauthorizedPopup() {
    var pop = document.getElementById("authUnauthorizedPopup");
    if (pop) pop.classList.add("hidden");
    var emailInp = document.getElementById("authEmailInput");
    if (emailInp) {
      emailInp.value = "";
      emailInp.focus();
    }
    var passInp = document.getElementById("authPasswordInput");
    if (passInp) passInp.value = "";
  }

  function useDemoWithoutLogin() {
    if (AlloApiClient.clearReadCache) AlloApiClient.clearReadCache();
    AlloApiClient.setExplicitSignedOut(false);
    var boot = window.ALLO_BOOT_CONFIG || {};
    if (boot.defaultDemoEmail) {
      AlloApiClient.setDemoEmail(boot.defaultDemoEmail);
    }
    if (AlloApiClient.isHttpPreviewRuntime()) {
      fetch("/api/__auth/guest-demo", { method: "POST" })
        .then(function () { window.location.reload(); })
        .catch(function () { window.location.reload(); });
    } else {
      window.location.reload();
    }
  }

  function refreshSupabaseStatus() {
    var note = document.getElementById("authGoogleStatusNote");
    var gBtn = document.getElementById("btnGoogleOAuth");
    var demoQuick = document.getElementById("authDemoQuickWrap");
    var boot = window.ALLO_BOOT_CONFIG || {};
    if (demoQuick) {
      demoQuick.classList.toggle("hidden", !(boot.demoAllowed || AlloApiClient.isHttpPreviewRuntime()));
    }

    var statusReq = AlloApiClient.isHttpPreviewRuntime()
      ? fetch("/api/__auth/status").then(function (r) { return r.json(); })
      : AlloApiClient.invoke("apiSupabaseStatus", {}).then(function (res) { return res.data || {}; });

    return statusReq
      .then(function (res) {
        _supabaseMeta = res && res.supabase ? res.supabase : null;
        if (note && _supabaseMeta) {
          if (!_supabaseMeta.configured) {
            note.textContent = "Supabase credentials missing from server configuration.";
            if (gBtn) gBtn.disabled = true;
          } else if (AlloApiClient.hasGasRuntime()) {
            note.textContent = "Authorized Email/Password login via Supabase active. Only registered active users may sign in.";
            if (gBtn) gBtn.disabled = true;
          } else if (_supabaseMeta.googleEnabled) {
            note.textContent = "Google OAuth & Email login active via Supabase. Unauthorized accounts are blocked.";
            if (gBtn) gBtn.disabled = false;
          } else {
            note.textContent = "Email login active. Paste Google Client ID & Secret into Supabase Google provider for OAuth.";
            if (gBtn) gBtn.disabled = false;
          }
        }
        return res;
      })
      .catch(function () {
        if (note) note.textContent = "Unable to check live Supabase provider status.";
        return null;
      });
  }

  function openAuthModal() {
    var prof = document.getElementById("profilePopover");
    if (prof) prof.classList.add("hidden");
    clearAuthAlert();
    var pop = document.getElementById("authUnauthorizedPopup");
    if (pop) pop.classList.add("hidden");
    var modal = document.getElementById("authModalBackdrop");
    if (modal) modal.classList.remove("hidden");
    refreshSupabaseStatus();
  }

  function closeAuthModal() {
    var modal = document.getElementById("authModalBackdrop");
    if (modal) modal.classList.add("hidden");
  }

  function toggleAuthMode() {
    _authMode = _authMode === "LOGIN" ? "SIGNUP" : "LOGIN";
    var title = document.getElementById("authModalTitle");
    var subBtn = document.getElementById("btnAuthPrimarySubmit");
    var togBtn = document.getElementById("btnAuthModeToggle");
    if (_authMode === "SIGNUP") {
      if (title) title.textContent = "Create Authorized Account";
      if (subBtn) subBtn.textContent = "Sign Up";
      if (togBtn) togBtn.textContent = "Back to Sign In";
    } else {
      if (title) title.textContent = "Supabase Account Sign In";
      if (subBtn) subBtn.textContent = "Sign In";
      if (togBtn) togBtn.textContent = "Create Account";
    }
    clearAuthAlert();
    var pop = document.getElementById("authUnauthorizedPopup");
    if (pop) pop.classList.add("hidden");
  }

  function isUnauthorizedAuthMessage(msg) {
    var s = String(msg || "").toUpperCase();
    return s.indexOf("UNAUTHORIZED_USER") !== -1 ||
      s.indexOf("AUTH_FORBIDDEN") !== -1 ||
      s.indexOf("NOT REGISTERED IN USERS") !== -1 ||
      s.indexOf("DEACTIVATED") !== -1 ||
      s.indexOf("NOT ALLOWED TO LOG IN") !== -1;
  }

  function submitSupabaseAuth(ev) {
    ev.preventDefault();
    clearAuthAlert();
    var pop = document.getElementById("authUnauthorizedPopup");
    if (pop) pop.classList.add("hidden");

    var email = document.getElementById("authEmailInput").value.trim();
    var password = document.getElementById("authPasswordInput").value;
    var btn = document.getElementById("btnAuthPrimarySubmit");

    var orig = btn.textContent;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span><span>Working...</span>';

    var reqPromise = AlloApiClient.isHttpPreviewRuntime()
      ? fetch(_authMode === "SIGNUP" ? "/api/__auth/signup" : "/api/__auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: email, password: password })
        }).then(function (r) { return r.json(); })
      : AlloApiClient.invoke(_authMode === "SIGNUP" ? "apiSupabaseSignup" : "apiSupabaseLogin", {
          email: email,
          password: password
        }).then(function (res) {
          return Object.assign({ success: true }, res.data || {});
        }).catch(function (err) {
          return { success: false, error: err.message, unauthorized: isUnauthorizedAuthMessage(err.message) };
        });

    reqPromise
      .then(function (res) {
        btn.disabled = false;
        btn.textContent = orig;
        if (!res || !res.success) {
          var errMsg = (res && res.error) || "Authentication failed.";
          if ((res && res.unauthorized) || isUnauthorizedAuthMessage(errMsg)) {
            showUnauthorizedPopup(email, errMsg);
          } else {
            showAuthAlert(errMsg, "error");
          }
          return;
        }
        if (res.access_token) {
          AlloApiClient.setDemoEmail("");
          AlloApiClient.setSupabaseToken(res.access_token);
          if (!res.user || !res.user.verified) {
            showUnauthorizedPopup(email, "Unauthorized users are not allowed to log in (" + email + " is not an active member in Users).");
            return;
          }
          window.location.reload();
        } else {
          showAuthAlert(res.message || "Confirmation email sent.", "success");
        }
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = orig;
        var msg = String(err.message || err);
        if (isUnauthorizedAuthMessage(msg)) showUnauthorizedPopup(email, msg);
        else showAuthAlert(msg, "error");
      });
  }

  function startSupabaseGoogleLogin() {
    refreshSupabaseStatus().then(function (res) {
      var sb = res && res.supabase;
      if (AlloApiClient.hasGasRuntime()) {
        showAuthAlert("Google OAuth redirect runs on web preview; inside Apps Script, use Email/Password or Workspace SSO.", "info");
        return;
      }
      if (!sb || !sb.url) {
        showAuthAlert("Supabase URL not configured.", "error");
        return;
      }
      if (!sb.googleEnabled) {
        showAuthAlert("Google OAuth is currently disabled in Supabase. Finish adding your Google Client ID & Secret in Supabase Authentication -> Providers -> Google.", "warning");
        return;
      }
      var redirectTo = window.location.origin + window.location.pathname;
      window.location.href = sb.url + "/auth/v1/authorize?provider=google&redirect_to=" + encodeURIComponent(redirectTo);
    });
  }

  function signOut() {
    if (AlloApiClient.clearReadCache) AlloApiClient.clearReadCache();
    AlloApiClient.setExplicitSignedOut(true);
    if (AlloApiClient.isHttpPreviewRuntime()) {
      fetch("/api/__auth/logout", { method: "POST" })
        .then(function () { window.location.reload(); })
        .catch(function () { window.location.reload(); });
    } else {
      window.location.reload();
    }
  }

  function checkOAuthHashCallback() {
    var hash = window.location.hash || "";
    if (hash.indexOf("access_token=") === -1) return;
    var params = new URLSearchParams(hash.slice(1));
    var tok = params.get("access_token");
    if (!tok) return;
    if (window.history && window.history.replaceState) {
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    AlloApiClient.setDemoEmail("");
    AlloApiClient.setSupabaseToken(tok);
    var verifyReq = AlloApiClient.isHttpPreviewRuntime()
      ? fetch("/api/__auth/verify-token", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ access_token: tok })
        }).then(function (r) { return r.json(); })
      : AlloApiClient.invoke("apiVerifySupabaseSession", { supabase_token: tok })
          .then(function (res) { return { success: true, data: res.data }; })
          .catch(function (err) { return { success: false, error: err.message, unauthorized: isUnauthorizedAuthMessage(err.message) }; });

    verifyReq
      .then(function (res) {
        if (res && res.success) {
          window.location.reload();
        } else {
          AlloApiClient.setSupabaseToken("");
          showUnauthorizedPopup("Google account", (res && res.error) || "Unauthorized users are not allowed to log in.");
        }
      })
      .catch(function () {
        AlloApiClient.setSupabaseToken("");
      });
  }

  function getOrCreateDeviceId() {
    var key = "allo_device_id";
    try {
      var existing = window.localStorage.getItem(key);
      if (existing) return existing;
      var generated = "DEV-" + Date.now().toString(36).toUpperCase() + "-" + Math.random().toString(36).slice(2, 8).toUpperCase();
      window.localStorage.setItem(key, generated);
      return generated;
    } catch (_e) {
      return "DEV-SESSION-" + Math.random().toString(36).slice(2, 8).toUpperCase();
    }
  }

  function getDeviceMetadata() {
    var ua = navigator.userAgent || "";
    var w = window.innerWidth || 0;
    var h = window.innerHeight || 0;
    var isIpad = /iPad/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    var isMobile = /iPhone|Android.*Mobile|Windows Phone/i.test(ua) || (w > 0 && w < 768);
    var deviceType = isIpad ? "Tablet" : (isMobile ? "Mobile" : (w >= 768 && w < 1024 ? "Tablet" : "Desktop"));

    var osName = "Unknown OS";
    if (/iPhone|iPad|iPod/i.test(ua)) osName = "iOS";
    else if (/Android/i.test(ua)) osName = "Android";
    else if (/Windows/i.test(ua)) osName = "Windows";
    else if (/Mac OS X|Macintosh/i.test(ua)) osName = "macOS";
    else if (/Linux/i.test(ua)) osName = "Linux";

    var browserName = "Browser";
    if (/Edg\//i.test(ua)) browserName = "Edge";
    else if (/CriOS|Chrome\//i.test(ua)) browserName = "Chrome";
    else if (/Safari\//i.test(ua) && !/Chrome|Chromium/i.test(ua)) browserName = "Safari";
    else if (/Firefox\//i.test(ua)) browserName = "Firefox";

    var hostName = window.location.hostname || "";
    var runtimeEnv = AlloApiClient.hasGasRuntime()
      ? "GAS_WEBAPP"
      : (hostName.indexOf("workers.dev") !== -1
          ? "CLOUDFLARE_WEB"
          : (/^(localhost|127\.0\.0\.1)$/i.test(hostName) ? "LOCAL_PREVIEW" : "LAN_PREVIEW"));

    var tz = "";
    try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch (_e) {}

    return {
      device_id: getOrCreateDeviceId(),
      device_type: deviceType,
      os_name: osName,
      browser_name: browserName,
      viewport: w + "x" + h,
      timezone: tz,
      language: navigator.language || "en",
      runtime_env: runtimeEnv,
      user_agent: ua.slice(0, 220)
    };
  }

  function trackActivity(actionType, targetId, status, details) {
    try {
      var pageName = document.body.getAttribute("data-page") || "unknown";
      AlloApiClient.invoke("apiLogClientActivity", {
        page_name: pageName,
        action_type: actionType || "PAGE_OPEN",
        target_id: targetId || "",
        status: status || "SUCCESS",
        details: details || "",
        device: getDeviceMetadata()
      }).catch(function () {});
    } catch (_e) {}
  }

  function setAlerts(items) {
    var alerts = Array.isArray(items) ? items : [];
    var dot = document.getElementById("bellUnreadDot");
    var badge = document.getElementById("notifCountBadge");
    var list = document.getElementById("notificationsList");
    if (dot) dot.classList.toggle("hidden", alerts.length === 0);
    if (badge) badge.textContent = String(alerts.length);
    if (list) {
      if (alerts.length === 0) {
        list.innerHTML = '<div class="field-hint">All active cycles are on track.</div>';
      } else {
        list.innerHTML = alerts.slice(0, 6).map(function (a) {
          return (
            '<button type="button" class="popover-item" onclick="AlloApp.navigate(\'manager\')">' +
            '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">' +
            "<strong>" + AlloUiState.escapeHtml(a.title) + "</strong>" +
            AlloUiState.statusBadgeHtml(a.status) +
            "</div>" +
            '<div class="mono" style="font-size:11px;color:var(--text-secondary);">' + AlloUiState.escapeHtml(a.subtitle) + "</div>" +
            "</button>"
          );
        }).join("");
      }
    }
  }

  function hydrateTopBar(user, extra) {
    var nameEl = document.getElementById("navUserName");
    var roleEl = document.getElementById("navUserRole");
    var avatarEl = document.getElementById("navUserAvatar");
    var tzEl = document.getElementById("navTimezoneBadge");
    var testEl = document.getElementById("navTestModePill");
    var emailEl = document.getElementById("profileEmailLabel");
    var vBadge = document.getElementById("profileVerifiedBadge");
    var signOutBtn = document.getElementById("btnSignOutMenu");

    if (user && user.verified) {
      if (nameEl) nameEl.textContent = user.fullName || user.email;
      if (roleEl) roleEl.textContent = user.role;
      if (emailEl) emailEl.textContent = user.email;
      if (vBadge) {
        var label = user.identitySource === "SUPABASE_JWT" ? "Supabase Verified"
          : (user.identitySource === "TEST_SESSION" ? "Interviewer Mode"
          : (AlloApiClient.hasGasRuntime() ? "Google Verified" : "Dev Session"));
        vBadge.textContent = label;
        vBadge.className = "badge badge-success";
      }
      if (avatarEl) {
        var initials = String(user.fullName || user.email || "U")
          .split(/\s+/)
          .slice(0, 2)
          .map(function (p) { return p.charAt(0).toUpperCase(); })
          .join("");
        avatarEl.textContent = initials || "U";
      }
      if (signOutBtn) signOutBtn.classList.remove("hidden");
    } else {
      if (nameEl) nameEl.textContent = "Sign In Required";
      if (roleEl) roleEl.textContent = "Unverified";
      if (emailEl) emailEl.textContent = "Sign in with Google Workspace or Supabase.";
      if (vBadge) {
        vBadge.textContent = "Unverified";
        vBadge.className = "badge badge-danger";
      }
      if (signOutBtn) signOutBtn.classList.add("hidden");
    }

    if (extra && extra.timezone && tzEl) tzEl.textContent = extra.timezone;
    if (testEl) testEl.classList.toggle("hidden", !(extra && extra.testMode));
  }

  function toggleMobileSearch() {
    var box = document.getElementById("mobileSearchDrawer");
    if (!box) return;
    box.classList.toggle("hidden");
    if (!box.classList.contains("hidden")) {
      var inp = document.getElementById("mobileSearchInput");
      if (inp) inp.focus();
    }
  }

  function highlightActiveNav() {
    var active = document.body.getAttribute("data-page") || "";
    document.querySelectorAll("[data-nav]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-nav") === active);
    });
  }

  document.addEventListener("DOMContentLoaded", function () {
    highlightActiveNav();
    checkOAuthHashCallback();
    var fireLog = function () {
      trackActivity("PAGE_OPEN", "", "SUCCESS", "Opened " + (document.body.getAttribute("data-page") || "page"));
    };
    if (window.requestIdleCallback) {
      window.requestIdleCallback(fireLog, { timeout: 1200 });
    } else {
      window.setTimeout(fireLog, 650);
    }
  });

  document.addEventListener("click", function (ev) {
    var notifWrap = document.getElementById("notificationsPopover");
    var profWrap = document.getElementById("profilePopover");
    if (notifWrap && !ev.target.closest("#btnNotifications") && !ev.target.closest("#notificationsPopover")) {
      notifWrap.classList.add("hidden");
    }
    if (profWrap && !ev.target.closest("#btnProfileMenu") && !ev.target.closest("#profilePopover")) {
      profWrap.classList.add("hidden");
    }
  });

  return {
    navigate: navigate,
    toggleMobileSearch: toggleMobileSearch,
    setSearchHandler: setSearchHandler,
    handleGlobalSearch: handleGlobalSearch,
    toggleNotifications: toggleNotifications,
    toggleProfileMenu: toggleProfileMenu,
    setAlerts: setAlerts,
    hydrateTopBar: hydrateTopBar,
    switchPreviewUser: switchPreviewUser,
    openAuthModal: openAuthModal,
    closeAuthModal: closeAuthModal,
    dismissUnauthorizedPopup: dismissUnauthorizedPopup,
    useDemoWithoutLogin: useDemoWithoutLogin,
    toggleAuthMode: toggleAuthMode,
    submitSupabaseAuth: submitSupabaseAuth,
    startSupabaseGoogleLogin: startSupabaseGoogleLogin,
    signOut: signOut,
    getDeviceMetadata: getDeviceMetadata,
    trackActivity: trackActivity
  };
})();
