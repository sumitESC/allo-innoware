var InputValidator = (function () {
  function ensureObject(val) {
    return val && typeof val === "object" && !Array.isArray(val) ? val : {};
  }

  function normalizeRequestId(raw) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 96);
    if (!s) {
      return "REQ-" + Utilities.getUuid().replace(/-/g, "").slice(0, 12).toUpperCase();
    }
    if (!/^[A-Za-z0-9_.:-]{4,96}$/.test(s)) {
      throw new Error("VALIDATION_ERROR: Invalid request_id format.");
    }
    return s;
  }

  function requireCycleId(raw) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 64);
    if (!s || !/^[A-Z0-9]+-[A-Z0-9]+-CYCLE-\d{6}$/.test(s) && !/^[A-Za-z0-9_-]{4,64}$/.test(s)) {
      throw new Error("VALIDATION_ERROR: Invalid or missing Cycle_ID.");
    }
    return s;
  }

  function validateTicketId(raw) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 64);
    if (!s || s.length < 3 || !/^[A-Za-z0-9][A-Za-z0-9._\-\/#]{1,62}$/.test(s)) {
      throw new Error("VALIDATION_ERROR: Ticket ID is required and must be a valid alphanumeric ticket reference (3-64 chars).");
    }
    return s;
  }

  function validateOptionalUrl(raw) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 512);
    if (!s) return "";
    var safe = HtmlSanitizer.sanitizeUrl(s);
    if (!safe) {
      throw new Error("VALIDATION_ERROR: Proof URL must start with http:// or https:// and contain valid URL characters.");
    }
    return safe;
  }

  function validateEmail(raw) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 160).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
      throw new Error("VALIDATION_ERROR: Invalid email address.");
    }
    return s;
  }

  function validateComment(raw, required) {
    var s = HtmlSanitizer.sanitizePlainText(raw, 1000);
    if (required && !s) {
      throw new Error("VALIDATION_ERROR: Comment is required.");
    }
    return s;
  }

  return {
    ensureObject: ensureObject,
    normalizeRequestId: normalizeRequestId,
    requireCycleId: requireCycleId,
    validateTicketId: validateTicketId,
    validateOptionalUrl: validateOptionalUrl,
    validateEmail: validateEmail,
    validateComment: validateComment
  };
})();
