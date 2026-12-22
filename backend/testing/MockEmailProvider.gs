var MockEmailProvider = (function () {
  var _sent = [];
  var _mode = "OK";

  function reset() {
    _sent = [];
    _mode = "OK";
  }

  function setMode(mode) {
    _mode = mode || "OK";
  }

  function send(msg) {
    if (_mode === "FAIL") {
      throw new Error("SIMULATED_MAIL_ERROR: Transient SMTP failure.");
    }
    _sent.push({
      to: msg.to,
      subject: msg.subject,
      body: msg.body,
      eventKey: msg.eventKey,
      sentAt: TimeUtils.nowIso()
    });
    if (_mode === "UNCERTAIN_AFTER_SEND") {
      return {
        ok: false,
        uncertainAfterSend: true,
        error: "SIMULATED_SCRIPT_ABORT_AFTER_MAIL_HANDOFF"
      };
    }
    return { ok: true, reference: "MOCK-MAIL-" + _sent.length };
  }

  function getSent() {
    return _sent.slice();
  }

  return {
    reset: reset,
    setMode: setMode,
    send: send,
    getSent: getSent
  };
})();
