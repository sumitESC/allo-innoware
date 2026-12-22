var ApiController = (function () {
  function sanitizePublicError(err) {
    var msg = err && err.message ? String(err.message) : String(err || "Unknown error");
    return HtmlSanitizer.sanitizePlainText(msg.split("\n")[0], 260);
  }

  function wrap(requestPayload, handlerFn, options) {
    var opts = options || {};
    var reqObj = InputValidator.ensureObject(requestPayload);
    var reqId = "REQ-INIT";
    var appliedSupabase = false;
    try {
      reqId = InputValidator.normalizeRequestId(reqObj.request_id);
      if (reqObj.supabase_token) {
        AuthService.setSupabaseSessionToken(reqObj.supabase_token);
        appliedSupabase = true;
      } else if (reqObj.demo_session_email) {
        if (!ConfigService.isInterviewerDemoAllowed()) {
          throw new Error("FORBIDDEN: Interviewer demo mode is disabled in this environment.");
        }
        var demoEmail = String(reqObj.demo_session_email).trim().toLowerCase();
        var demoRec = UserRepository.findByEmail(demoEmail);
        if (!demoRec || String(demoRec.Active).toUpperCase() !== "TRUE") {
          throw new Error("UNAUTHORIZED_USER: Unauthorized demo identity (" + demoEmail + ") is not allowed.");
        }
        AuthService.setTestSessionEmail(demoEmail);
      }
      var actor = AuthService.getCurrentUser(Boolean(opts.allowUnverifiedPreview));
      var rawResult = handlerFn(reqObj, actor, reqId);
      var safeResult = rawResult !== undefined ? JSON.parse(JSON.stringify(rawResult)) : {};
      return {
        success: true,
        request_id: reqId,
        data: safeResult,
        message: (safeResult && safeResult.message) || "OK",
        error: null
      };
    } catch (err) {
      return {
        success: false,
        request_id: reqId,
        data: {},
        message: "",
        error: sanitizePublicError(err)
      };
    } finally {
      if (appliedSupabase) {
        AuthService.clearSupabaseSessionToken();
      }
      AuthService.clearTestSessionEmail();
    }
  }

  return {
    wrap: wrap
  };
})();
