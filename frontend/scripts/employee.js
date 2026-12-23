window.EmployeeWorkbench = (function () {
  var _state = {
    openTasks: [],
    history: [],
    searchQuery: "",
    selectedCycleId: null,
    panelTab: "COMPLETE"
  };

  function init() {
    AlloApp.setSearchHandler(function (q) {
      _state.searchQuery = q;
      renderTaskList();
      renderHistory();
    });
    var cached = AlloApiClient.readCache ? AlloApiClient.readCache("emp_tasks") : null;
    if (cached) {
      applyTasksData(cached);
    }
    loadTasks();
  }

  function switchPanelTab(tab, btn) {
    _state.panelTab = tab;
    document.querySelectorAll("[data-wb-tab]").forEach(function (el) {
      el.classList.toggle("active", el.getAttribute("data-wb-tab") === tab);
    });
    var compForm = document.getElementById("submissionForm");
    var excForm = document.getElementById("exceptionForm");
    if (compForm && excForm) {
      compForm.classList.toggle("hidden", tab !== "COMPLETE");
      excForm.classList.toggle("hidden", tab !== "EXCEPTION");
    }
  }

  function applyTasksData(d) {
    AlloApp.hydrateTopBar(d.user, { testMode: d.testMode, timezone: d.timezone });
    _state.openTasks = d.openTasks || [];
    _state.history = d.history || [];
    if (!_state.selectedCycleId && _state.openTasks.length > 0) {
      _state.selectedCycleId = _state.openTasks[0].Cycle_ID;
    }
    var alerts = _state.openTasks
      .filter(function (t) { return t.Operational_State === "OVERDUE" || (t.Exception_Status && t.Exception_Status !== "NONE"); })
      .map(function (t) { return { title: t.Task_Name, subtitle: t.Cycle_ID, status: t.Operational_State }; });
    AlloApp.setAlerts(alerts);

    renderCounts(d.counts || {});
    renderTaskList();
    renderSubmissionPanel();
    renderHistory();
  }

  function loadTasks() {
    AlloApiClient.invoke("apiGetMyTasks", {})
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("emp_tasks", d);
        applyTasksData(d);
      })
      .catch(function (err) {
        AlloUiState.showNotice("Unable to load tasks: " + err.message, "error");
      });
  }

  function renderCounts(counts) {
    document.getElementById("kpiOpenCount").textContent = counts.open || 0;
    document.getElementById("kpiOverdueCount").textContent = counts.overdue || 0;
    document.getElementById("kpiCompletedCount").textContent = counts.completed || 0;
  }

  function matchesSearch(item) {
    if (!_state.searchQuery) return true;
    var hay = (item.Task_Name + " " + item.Cycle_ID + " " + (item.Ticket_ID || "") + " " + (item.Assigned_Employee_Email || "")).toLowerCase();
    return hay.indexOf(_state.searchQuery) !== -1;
  }

  function renderTaskList() {
    var container = document.getElementById("employeeTaskList");
    var visible = _state.openTasks.filter(matchesSearch);
    var countBadge = document.getElementById("activeTaskCountLabel");
    if (countBadge) countBadge.textContent = visible.length + " open";

    if (visible.length === 0) {
      container.innerHTML = '<div class="card empty-state">No matching open tasks right now.</div>';
      return;
    }

    var tpl = document.getElementById("tpl-task-card");
    container.innerHTML = "";
    visible.forEach(function (task) {
      var frag = tpl.content.cloneNode(true);
      var card = frag.querySelector(".task-card");
      if (task.Cycle_ID === _state.selectedCycleId) card.classList.add("selected");
      card.querySelector(".task-card-title").textContent = task.Task_Name;

      var isWa = task.Required_Proof_Type === "WHATSAPP_CONFIRMATION";
      card.querySelector(".proof-badge").innerHTML = isWa
        ? (AlloUiState.iconHtml("ico-message", "ico-xs") + "<span>WhatsApp</span>")
        : (AlloUiState.iconHtml("ico-ticket", "ico-xs") + "<span>Ticket ID</span>");

      var statusBadgeEl = card.querySelector(".status-badge");
      var excOrState = task.Exception_Status && task.Exception_Status !== "NONE" ? task.Exception_Status : task.Operational_State;
      statusBadgeEl.outerHTML = AlloUiState.statusBadgeHtml(excOrState);

      var cadence = AlloUiState.formatCadence(task.Frequency_Label);
      card.querySelector(".cycle-meta").textContent = (cadence ? (cadence + " · ") : "") + task.Cycle_ID;
      card.querySelector(".due-meta").textContent = task.Operational_State === "OVERDUE"
        ? ("Overdue " + AlloUiState.formatOverdue(task.Minutes_Overdue))
        : ("Due " + AlloUiState.formatShortDate(task.Due_At));

      var selectFn = function () {
        _state.selectedCycleId = task.Cycle_ID;
        renderTaskList();
        renderSubmissionPanel();
      };
      card.addEventListener("click", selectFn);
      card.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectFn();
        }
      });
      container.appendChild(frag);
    });
  }

  function renderSubmissionPanel() {
    var emptyEl = document.getElementById("submissionEmpty");
    var bodyWrap = document.getElementById("submissionPanelBody");
    var selected = _state.openTasks.find(function (t) { return t.Cycle_ID === _state.selectedCycleId; });

    if (!selected) {
      emptyEl.classList.remove("hidden");
      if (bodyWrap) bodyWrap.classList.add("hidden");
      return;
    }

    emptyEl.classList.add("hidden");
    if (bodyWrap) bodyWrap.classList.remove("hidden");

    document.getElementById("subTaskTitle").textContent = selected.Task_Name;
    document.getElementById("subCycleId").textContent = selected.Cycle_ID;
    document.getElementById("subDueAt").textContent = "Due " + AlloUiState.formatShortDate(selected.Due_At);
    document.getElementById("subStatusWrap").innerHTML = AlloUiState.statusBadgeHtml(selected.Operational_State);

    var isWhatsApp = selected.Required_Proof_Type === "WHATSAPP_CONFIRMATION";
    document.getElementById("subProofTitle").textContent = isWhatsApp ? "WhatsApp Confirmation Required" : "Ticket ID Required";
    document.getElementById("subProofDesc").textContent = isWhatsApp
      ? "Confirm today's update was shared in the team WhatsApp group."
      : "Enter the portal Ticket ID to verify and close this cycle.";

    document.getElementById("ticketInputGroup").classList.toggle("hidden", isWhatsApp);
    document.getElementById("whatsappInputGroup").classList.toggle("hidden", !isWhatsApp);

    document.getElementById("inputTicketId").value = "";
    document.getElementById("inputWhatsAppConfirm").checked = false;
    document.getElementById("inputProofLink").value = "";
    document.getElementById("inputEmployeeNote").value = "";
    var fileInp = document.getElementById("inputEvidenceFile");
    if (fileInp) fileInp.value = "";
  }

  function renderHistory() {
    var tbody = document.getElementById("employeeHistoryBody");
    var rows = _state.history.filter(matchesSearch);
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No completed tasks recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (row) {
      var proof = row.Ticket_ID ? row.Ticket_ID : (row.Daily_Confirmation === "TRUE" ? "WhatsApp Confirmed" : "—");
      return (
        "<tr>" +
        '<td data-label="Cycle ID" class="mono">' + AlloUiState.escapeHtml(row.Cycle_ID) + "</td>" +
        '<td data-label="Task">' + AlloUiState.escapeHtml(row.Task_Name) + "</td>" +
        '<td data-label="Proof" class="mono">' + AlloUiState.escapeHtml(proof) + "</td>" +
        '<td data-label="Completed" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(row.Completed_At)) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(row.Cycle_Status || "COMPLETED") + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  function readFileAsBase64(file) {
    return new Promise(function (resolve, reject) {
      if (file.size > 5 * 1024 * 1024) {
        reject(new Error("Evidence file exceeds 5 MB limit."));
        return;
      }
      var reader = new FileReader();
      reader.onload = function () {
        var res = String(reader.result || "");
        var comma = res.indexOf(",");
        resolve(comma >= 0 ? res.slice(comma + 1) : res);
      };
      reader.onerror = function () { reject(new Error("Unable to read selected file.")); };
      reader.readAsDataURL(file);
    });
  }

  function handleSubmit(event) {
    event.preventDefault();
    var selected = _state.openTasks.find(function (t) { return t.Cycle_ID === _state.selectedCycleId; });
    if (!selected) return;

    var isWhatsApp = selected.Required_Proof_Type === "WHATSAPP_CONFIRMATION";
    var ticketId = document.getElementById("inputTicketId").value.trim();
    var waConfirm = document.getElementById("inputWhatsAppConfirm").checked;
    var proofLink = document.getElementById("inputProofLink").value.trim();
    var note = document.getElementById("inputEmployeeNote").value.trim();
    var fileInp = document.getElementById("inputEvidenceFile");
    var fileObj = fileInp && fileInp.files && fileInp.files[0];

    if (!isWhatsApp && ticketId.length < 3) {
      AlloUiState.showNotice("Please enter a valid Ticket ID (at least 3 characters).", "error");
      return;
    }
    if (isWhatsApp && !waConfirm) {
      AlloUiState.showNotice("Please check the WhatsApp confirmation box before submitting.", "error");
      return;
    }

    var btn = document.getElementById("btnSubmitCompletion");
    var uploadStep = fileObj
      ? readFileAsBase64(fileObj).then(function (b64) {
          return AlloApiClient.invoke("apiUploadEvidence", {
            cycle_id: selected.Cycle_ID,
            filename: fileObj.name,
            mime_type: fileObj.type || "application/octet-stream",
            base64_data: b64
          });
        })
      : Promise.resolve(null);

    uploadStep
      .then(function () {
        return AlloApiClient.invoke(
          "apiSubmitCompletion",
          {
            cycle_id: selected.Cycle_ID,
            ticket_id: ticketId,
            daily_confirmation: waConfirm,
            proof_link: proofLink,
            employee_note: note
          },
          { buttonEl: btn, loadingText: "Submitting...", lockKey: "submit_" + selected.Cycle_ID }
        );
      })
      .then(function (res) {
        var nextId = res.data && res.data.nextCycle ? res.data.nextCycle.Cycle_ID : "";
        AlloUiState.showNotice("Completed " + selected.Cycle_ID + (nextId ? (" · Next cycle: " + nextId) : ""), "success");
        _state.selectedCycleId = null;
        loadTasks();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Submission rejected: " + err.message, "error");
      });
  }

  function onExceptionTypeChange() {
    var t = document.getElementById("excTypeSelect").value;
    document.getElementById("excExtensionDateGroup").classList.toggle("hidden", t !== "EXTENSION_REQUESTED");
    document.getElementById("excReassignGroup").classList.toggle("hidden", t !== "REASSIGNMENT_REQUESTED");
  }

  function handleExceptionSubmit(event) {
    event.preventDefault();
    var selected = _state.openTasks.find(function (t) { return t.Cycle_ID === _state.selectedCycleId; });
    if (!selected) return;
    var type = document.getElementById("excTypeSelect").value;
    var reqDate = document.getElementById("excRequestedDue").value;
    var targetEmail = document.getElementById("excTargetEmail").value.trim();
    var reason = document.getElementById("excReason").value.trim();
    var btn = document.getElementById("btnSubmitException");

    AlloApiClient.invoke("apiRequestException", {
      cycle_id: selected.Cycle_ID,
      exception_type: type,
      requested_due_at: reqDate ? (reqDate + ":00+05:30") : "",
      target_employee_email: targetEmail,
      reason: reason
    }, { buttonEl: btn, loadingText: "Sending..." })
      .then(function () {
        AlloUiState.showNotice("Exception request (" + type + ") logged for manager approval.", "success");
        document.getElementById("excReason").value = "";
        switchPanelTab("COMPLETE");
        loadTasks();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Request rejected: " + err.message, "error");
      });
  }

  return {
    init: init,
    reload: loadTasks,
    switchPanelTab: switchPanelTab,
    onExceptionTypeChange: onExceptionTypeChange,
    handleSubmit: handleSubmit,
    handleExceptionSubmit: handleExceptionSubmit
  };
})();
