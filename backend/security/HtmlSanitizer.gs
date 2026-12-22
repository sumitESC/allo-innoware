var HtmlSanitizer = (function () {
  var ESCAPE_MAP = {
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
    "/": "&#x2F;"
  };

  function escapeHtml(value) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[&<>"'\/]/g, function (ch) {
      return ESCAPE_MAP[ch] || ch;
    });
  }

  function stripControlChars(value) {
    if (value === null || value === undefined) return "";
    return String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  }

  function sanitizePlainText(value, maxLen) {
    var cleaned = stripControlChars(value);
    if (maxLen && cleaned.length > maxLen) {
      return cleaned.slice(0, maxLen);
    }
    return cleaned;
  }

  function sanitizeUrl(url) {
    var clean = stripControlChars(url);
    if (!clean) return "";
    if (/^https?:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+$/i.test(clean)) {
      return clean;
    }
    return "";
  }

  return {
    escapeHtml: escapeHtml,
    stripControlChars: stripControlChars,
    sanitizePlainText: sanitizePlainText,
    sanitizeUrl: sanitizeUrl
  };
})();
