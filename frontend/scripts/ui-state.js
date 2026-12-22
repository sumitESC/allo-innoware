window.AlloUiState = (function () {
  function escapeHtml(str) {
    if (str === null || str === undefined) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function iconHtml(id, sizeCls) {
    return '<svg class="ico ' + (sizeCls || "ico-xs") + '" aria-hidden="true"><use href="#' + escapeHtml(id) + '"></use></svg>';
  }

  function showNotice(message, type) {
    var el = document.getElementById("globalToastBanner");
    var txt = document.getElementById("globalToastText");
    if (!el || !txt) return;
    el.className = "notice-banner " + (type || "info");
    txt.textContent = String(message || "");
    el.classList.remove("hidden");
  }

  function clearNotice() {
    var el = document.getElementById("globalToastBanner");
    if (el) el.classList.add("hidden");
  }

  var STATUS_LABELS = {
    OPEN: "Open",
    COMPLETED: "Completed",
    CANCELLED: "Cancelled",
    PENDING: "Pending",
    OVERDUE: "Overdue",
    SENT: "Sent",
    FAILED: "Failed",
    UNKNOWN: "Unknown",
    CLAIMED: "Claimed",
    SUCCESS: "Success",
    ACKNOWLEDGED: "Reviewed",
    NOT_REQUIRED: "None",
    VERIFIED: "Verified",
    TRUE: "Active",
    FALSE: "Inactive",
    ACTIVE: "Active",
    INACTIVE: "Inactive",
    NONE: "None",
    BLOCKED: "Blocked",
    PAUSED: "SLA Paused",
    WAIVED: "Waived",
    EXTENSION_REQUESTED: "Extension Req.",
    EXTENSION_APPROVED: "Extended",
    EXTENSION_REJECTED: "Ext. Rejected",
    REASSIGNMENT_REQUESTED: "Reassign Req.",
    REASSIGNMENT_APPROVED: "Reassigned",
    ESCALATED_NO_ACK: "Escalated (No Ack)",
    ESCALATED_UNRESOLVED: "Escalated (Unresolved)"
  };

  function statusBadgeHtml(status) {
    var s = String(status || "OPEN").toUpperCase();
    var cls = "badge";
    var ico = "";
    var label = STATUS_LABELS[s] || s.replace(/_/g, " ");

    if (["COMPLETED", "SENT", "SUCCESS", "ACKNOWLEDGED", "VERIFIED", "TRUE", "ACTIVE", "EXTENSION_APPROVED", "REASSIGNMENT_APPROVED"].indexOf(s) !== -1) {
      cls = "badge badge-success";
      ico = iconHtml("ico-check-circle", "ico-xs");
    } else if (["OVERDUE", "FAILED", "ESCALATED_NO_ACK", "ESCALATED_UNRESOLVED", "BLOCKED", "EXTENSION_REJECTED"].indexOf(s) !== -1) {
      cls = "badge badge-danger";
      ico = iconHtml("ico-alert", "ico-xs");
    } else if (["PENDING", "UNKNOWN", "CLAIMED", "EXTENSION_REQUESTED", "REASSIGNMENT_REQUESTED", "PAUSED"].indexOf(s) !== -1) {
      cls = "badge badge-warning";
      ico = iconHtml("ico-clock", "ico-xs");
    } else if (s === "CANCELLED" || s === "WAIVED") {
      ico = iconHtml("ico-x", "ico-xs");
    }

    return '<span class="' + cls + '">' + ico + "<span>" + escapeHtml(label) + "</span></span>";
  }

  function formatCadence(freqLabel) {
    var raw = String(freqLabel || "").trim();
    if (!raw) return "";
    var parts = raw.split(/\s+/);
    var n = parseInt(parts[0], 10);
    var unit = (parts[1] || "DAYS").toUpperCase();
    if (unit === "WORKING_DAYS" || unit === "WORKING_DAY") {
      return n === 1 ? "Every working day" : ("Every " + n + " working days");
    }
    if (!isNaN(n)) {
      return n === 1 ? "Daily" : ("Every " + n + " days");
    }
    return raw;
  }

  function formatOverdue(minutes) {
    var m = parseInt(minutes || 0, 10);
    if (!m || m <= 0) return "On time";
    var hrs = Math.floor(m / 60);
    var rem = m % 60;
    return hrs > 0 ? (hrs + "h " + rem + "m") : (rem + "m");
  }

  function formatShortDate(iso) {
    if (!iso) return "—";
    var s = String(iso);
    return s.length >= 16 ? (s.slice(0, 10) + " " + s.slice(11, 16)) : s;
  }

  return {
    escapeHtml: escapeHtml,
    iconHtml: iconHtml,
    showNotice: showNotice,
    clearNotice: clearNotice,
    statusBadgeHtml: statusBadgeHtml,
    formatCadence: formatCadence,
    formatOverdue: formatOverdue,
    formatShortDate: formatShortDate
  };
})();
