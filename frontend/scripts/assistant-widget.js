window.AlloAssistantWidget = (function () {
  var _pendingInput = null;
  var _isOpen = false;

  function open() {
    var panel = document.getElementById("assistantDrawer");
    var fab = document.getElementById("btnFloatingAssistant");
    if (panel) panel.classList.remove("hidden");
    if (fab) fab.classList.add("hidden");
    _isOpen = true;
    var inp = document.getElementById("assistantInput");
    if (inp) inp.focus();
  }

  function close() {
    var panel = document.getElementById("assistantDrawer");
    var fab = document.getElementById("btnFloatingAssistant");
    if (panel) panel.classList.add("hidden");
    if (fab) fab.classList.remove("hidden");
    _isOpen = false;
  }

  function toggle() {
    if (_isOpen) close();
    else open();
  }

  function setFocusState(pending) {
    _pendingInput = pending || null;
    var banner = document.getElementById("assistantFocusBanner");
    var txt = document.getElementById("assistantFocusText");
    var inp = document.getElementById("assistantInput");
    if (!banner || !txt) return;
    if (_pendingInput) {
      banner.classList.remove("hidden");
      txt.textContent = "Active task: " + (_pendingInput.cycle_id || _pendingInput.action) + " · Enter " + _pendingInput.field;
      if (inp) inp.placeholder = _pendingInput.placeholder || ("Enter " + _pendingInput.field + "...");
    } else {
      banner.classList.add("hidden");
      txt.textContent = "";
      if (inp) inp.placeholder = "Type a task command...";
    }
  }

  function cancelFocus() {
    setFocusState(null);
    appendBotMessage({ reply: "Focused task cancelled. Ready for your next command.", steps: [] });
  }

  function appendUserMessage(text) {
    var box = document.getElementById("assistantMessages");
    if (!box) return;
    var div = document.createElement("div");
    div.className = "assistant-user-msg";
    div.textContent = text;
    box.appendChild(div);
    box.scrollTop = box.scrollHeight;
  }

  function appendBotMessage(data) {
    var box = document.getElementById("assistantMessages");
    if (!box) return;
    var wrap = document.createElement("div");
    wrap.className = "assistant-msg";

    var stepsHtml = "";
    if (Array.isArray(data.steps) && data.steps.length > 0) {
      stepsHtml = '<div class="assistant-steps">' + data.steps.map(function (st) {
        var icoId = st.status === "done" ? "ico-check-circle" : (st.status === "failed" ? "ico-alert" : "ico-clock");
        var cls = "assistant-step " + AlloUiState.escapeHtml(st.status || "done");
        return (
          '<div class="' + cls + '">' +
          AlloUiState.iconHtml(icoId, "ico-xs") +
          '<span>' + AlloUiState.escapeHtml(st.title) + (st.detail ? (' <span class="mono" style="opacity:0.8;">(' + AlloUiState.escapeHtml(st.detail) + ")</span>") : "") + "</span>" +
          "</div>"
        );
      }).join("") + "</div>";
    }

    var optsHtml = "";
    if (Array.isArray(data.quickOptions) && data.quickOptions.length > 0) {
      optsHtml = '<div class="assistant-options">' + data.quickOptions.map(function (opt, idx) {
        return '<button type="button" class="btn btn-secondary btn-sm" data-opt-idx="' + idx + '">' + AlloUiState.escapeHtml(opt.label) + "</button>";
      }).join("") + "</div>";
    }

    wrap.innerHTML =
      '<div style="font-size:13px;">' + AlloUiState.escapeHtml(data.reply || "") + "</div>" +
      stepsHtml +
      optsHtml;

    if (Array.isArray(data.quickOptions) && data.quickOptions.length > 0) {
      wrap.querySelectorAll("[data-opt-idx]").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var opt = data.quickOptions[parseInt(btn.getAttribute("data-opt-idx"), 10)];
          if (opt) runOption(opt);
        });
      });
    }

    box.appendChild(wrap);
    box.scrollTop = box.scrollHeight;
  }

  function setButtonsDisabled(disabled) {
    document.querySelectorAll(".chatbot-quick button, .assistant-options button").forEach(function (b) {
      b.disabled = Boolean(disabled);
    });
  }

  function showThinkingBubble(label) {
    removeThinkingBubble();
    var box = document.getElementById("assistantMessages");
    if (!box) return;
    var wrap = document.createElement("div");
    wrap.id = "assistantThinkingBubble";
    wrap.className = "assistant-msg";
    wrap.innerHTML =
      '<div style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--text-secondary);">' +
      '<span class="spinner"></span><span>' + AlloUiState.escapeHtml(label || "Working on task...") + "</span>" +
      "</div>";
    box.appendChild(wrap);
    box.scrollTop = box.scrollHeight;
  }

  function removeThinkingBubble() {
    var existing = document.getElementById("assistantThinkingBubble");
    if (existing && existing.parentNode) existing.parentNode.removeChild(existing);
  }

  function invokeWorkflow(payload, userDisplay) {
    if (userDisplay) appendUserMessage(userDisplay);
    var body = Object.assign({}, payload, {
      page_name: document.body.getAttribute("data-page") || "assistant",
      device: AlloApp.getDeviceMetadata ? AlloApp.getDeviceMetadata() : {}
    });
    var btn = document.getElementById("btnSendAssistant");
    setButtonsDisabled(true);
    showThinkingBubble("Executing task...");
    AlloApiClient.invoke("apiRunAssistantWorkflow", body, { buttonEl: btn, loadingText: "" })
      .then(function (res) {
        removeThinkingBubble();
        setButtonsDisabled(false);
        var d = res.data || {};
        setFocusState(d.needsInput || null);
        appendBotMessage(d);
        if (d.navigateTo) {
          AlloApp.navigate(d.navigateTo);
          return;
        }
        if (d.refreshView) {
          AlloApiClient.clearReadCache();
          if (window.EmployeeWorkbench && EmployeeWorkbench.reload) EmployeeWorkbench.reload();
          else if (window.EmployeeWorkbench && EmployeeWorkbench.init) EmployeeWorkbench.init();
          if (window.ManagerDashboard && ManagerDashboard.reload) ManagerDashboard.reload();
          else if (window.ManagerDashboard && ManagerDashboard.init) ManagerDashboard.init();
          if (window.AdminConsoleView && AdminConsoleView.refreshAll) AdminConsoleView.refreshAll();
        }
      })
      .catch(function (err) {
        removeThinkingBubble();
        setButtonsDisabled(false);
        setFocusState(null);
        appendBotMessage({ reply: "Error: " + err.message, steps: [] });
      });
  }

  function runQuick(action, label) {
    open();
    setFocusState(null);
    invokeWorkflow({ action: action, message: label }, label);
  }

  function runOption(opt) {
    setFocusState(null);
    invokeWorkflow({
      action: opt.action,
      cycle_id: opt.cycle_id,
      daily_confirmation: opt.daily_confirmation,
      message: opt.message || opt.label
    }, opt.label);
  }

  function looksLikeNewCommand(text) {
    return /^(cancel|stop|never\s*mind|reset|help|show|list|open|go\s+to|navigate|which|what|run|check|acknowledge|ack|complete|finish|mark|confirm|overdue|health|devices|backup|seed)\b/i.test(text);
  }

  function handleSubmit(ev) {
    ev.preventDefault();
    var inp = document.getElementById("assistantInput");
    var txt = String(inp ? inp.value : "").trim();
    if (!txt) return;
    if (inp) inp.value = "";

    if (/^(cancel|stop|never\s*mind|reset)$/i.test(txt)) {
      if (_pendingInput) {
        appendUserMessage(txt);
        cancelFocus();
        return;
      }
    }

    if (_pendingInput && !looksLikeNewCommand(txt)) {
      var payload = {
        action: _pendingInput.action,
        cycle_id: _pendingInput.cycle_id
      };
      payload[_pendingInput.field] = txt;
      invokeWorkflow(payload, txt);
      return;
    }

    if (_pendingInput) {
      setFocusState(null);
    }
    invokeWorkflow({ message: txt }, txt);
  }

  return {
    open: open,
    close: close,
    toggle: toggle,
    cancelFocus: cancelFocus,
    runQuick: runQuick,
    handleSubmit: handleSubmit
  };
})();
