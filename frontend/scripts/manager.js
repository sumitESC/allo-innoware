window.ManagerDashboard = (function () {
  var _state = {
    cycles: [],
    filterState: "ALL",
    filterEmployee: "ALL",
    searchText: "",
    activeCycleId: null
  };

  function init() {
    AlloApp.setSearchHandler(function (q) {
      _state.searchText = q;
      renderTable();
    });
    var cached = AlloApiClient.readCache ? AlloApiClient.readCache("mgr_dashboard") : null;
    if (cached) {
      applyDashboardData(cached);
    }
    loadDashboard();
  }

  function applyDashboardData(d) {
    if (d.user) {
      AlloApp.hydrateTopBar(d.user, { testMode: d.testMode !== false, timezone: d.timezone || "Asia/Kolkata" });
    }
    _state.cycles = d.cycles || [];

    var alerts = _state.cycles
      .filter(function (c) { return c.Operational_State === "OVERDUE" || c.Manager_Acknowledgement_Status === "PENDING"; })
      .map(function (c) { return { title: c.Task_Name, subtitle: c.Assigned_Employee_Email + " · " + c.Cycle_ID, status: c.Operational_State }; });
    AlloApp.setAlerts(alerts);

    renderSummary(d.summary || {});
    if (d.analytics) renderAnalytics(d.analytics);
    populateEmployeeFilter(_state.cycles);
    renderEmployeePerf(d.employeePerformance || []);
    renderTable();
  }

  function loadDashboard() {
    AlloApiClient.invoke("apiGetManagerDashboard", { filters: {} })
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("mgr_dashboard", d);
        applyDashboardData(d);
      })
      .catch(function (err) {
        var msg = String(err.message || err || "");
        if (msg.indexOf("FORBIDDEN") !== -1) {
          AlloUiState.showNotice("Restricted by RBAC: Employee accounts can only view their own Workbench. Click your top-right profile icon to switch to Manager or Platform Admin in Test Mode.", "warning");
          var tbody = document.getElementById("mgrCyclesBody");
          if (tbody) {
            tbody.innerHTML = '<tr><td colspan="9" class="empty-state">Manager, Leadership, or Admin role required. Use the top-right Profile menu to switch test roles or return to <a href="javascript:void(0)" onclick="AlloApp.navigate(\'employee\')">Workbench</a>.</td></tr>';
          }
          return;
        }
        AlloUiState.showNotice("Unable to load operations dashboard: " + msg, "error");
      });
  }

  function renderAnalytics(a) {
    var onTimeEl = document.getElementById("anOnTimeRate");
    var avgDelayEl = document.getElementById("anAvgDelay");
    var avgAckEl = document.getElementById("anAvgAck");
    var blkFreqEl = document.getElementById("anBlockedFreq");
    if (onTimeEl) onTimeEl.textContent = (a.onTimeCompletionRatePct || 0) + "%";
    if (avgDelayEl) avgDelayEl.textContent = (a.avgCompletionDelayMinutes || 0) + "m";
    if (avgAckEl) avgAckEl.textContent = (a.managerAckAvgMinutes || 0) + "m";
    if (blkFreqEl) blkFreqEl.textContent = (a.blockedFrequencyPct || 0) + "%";
  }

  function renderSummary(s) {
    document.getElementById("mgrTotalCycles").textContent = s.totalCycles || 0;
    document.getElementById("mgrOverdue").textContent = s.overdue || 0;
    document.getElementById("mgrAckPending").textContent = s.managerAckPending || 0;
    document.getElementById("mgrEscalatedSub").textContent = (s.leadershipEscalations || 0) + " escalated";

    var pct = Math.max(0, Math.min(100, Number(s.completionRatePct || 0)));
    document.getElementById("gaugePctValue").textContent = pct + "%";
    document.getElementById("gaugeCompletedCount").textContent = s.completed || 0;
    document.getElementById("gaugeOpenCount").textContent = (s.pending || 0) + (s.overdue || 0);

    var arc = document.getElementById("gaugeProgressArc");
    if (arc) {
      var totalLen = 251.2;
      arc.style.strokeDasharray = totalLen;
      arc.style.strokeDashoffset = totalLen - (totalLen * (pct / 100));
    }
  }

  function populateEmployeeFilter(cycles) {
    var sel = document.getElementById("mgrEmployeeFilter");
    if (!sel) return;
    var seen = {};
    var opts = ['<option value="ALL">All Employees</option>'];
    cycles.forEach(function (c) {
      if (c.Assigned_Employee_Email && !seen[c.Assigned_Employee_Email]) {
        seen[c.Assigned_Employee_Email] = true;
        opts.push('<option value="' + AlloUiState.escapeHtml(c.Assigned_Employee_Email) + '">' + AlloUiState.escapeHtml(c.Assigned_Employee_Email) + "</option>");
      }
    });
    sel.innerHTML = opts.join("");
    sel.value = _state.filterEmployee;
  }

  function renderEmployeePerf(list) {
    var container = document.getElementById("mgrEmployeePerfGrid");
    if (!container) return;
    if (list.length === 0) {
      container.innerHTML = '<div class="empty-state">No employee data yet.</div>';
      return;
    }
    container.innerHTML = list.map(function (e) {
      return (
        '<div class="emp-bar-row">' +
        '<div class="emp-bar-head">' +
        "<span>" + AlloUiState.escapeHtml(e.employeeEmail) + "</span>" +
        '<span class="mono" style="font-weight:600;">' + e.completionRatePct + "% (" + e.completed + "/" + e.total + ")</span>" +
        "</div>" +
        '<div class="progress-track"><div class="progress-fill" style="width:' + Math.min(100, e.completionRatePct) + '%"></div></div>' +
        "</div>"
      );
    }).join("");
  }

  function setStatusFilter(val, btn) {
    _state.filterState = val;
    document.querySelectorAll(".filter-pill").forEach(function (el) { el.classList.remove("active"); });
    if (btn) btn.classList.add("active");
    renderTable();
  }

  function setEmployeeFilter(val) {
    _state.filterEmployee = val || "ALL";
    renderTable();
  }

  function renderTable() {
    var tbody = document.getElementById("mgrCyclesBody");
    var filtered = _state.cycles.filter(function (r) {
      if (_state.filterState === "NEEDS_ACK" && r.Manager_Acknowledgement_Status !== "PENDING") return false;
      else if (_state.filterState === "ESCALATED" && (!r.Escalation_Status || r.Escalation_Status === "NONE")) return false;
      else if (["PENDING", "OVERDUE", "COMPLETED"].indexOf(_state.filterState) !== -1 && r.Operational_State !== _state.filterState) return false;

      if (_state.filterEmployee !== "ALL" && r.Assigned_Employee_Email !== _state.filterEmployee) return false;
      if (_state.searchText) {
        var hay = (r.Cycle_ID + " " + r.Task_Name + " " + r.Assigned_Employee_Email + " " + (r.Ticket_ID || "")).toLowerCase();
        if (hay.indexOf(_state.searchText) === -1) return false;
      }
      return true;
    });

    if (filtered.length === 0) {
      tbody.innerHTML = '<tr><td colspan="9" class="empty-state">No task cycles match this filter.</td></tr>';
      return;
    }

    tbody.innerHTML = filtered.map(function (r) {
      var proof = r.Ticket_ID ? r.Ticket_ID : (r.Daily_Confirmation === "TRUE" ? "WhatsApp Confirmed" : "Pending");
      return (
        "<tr>" +
        '<td data-label="Employee">' + AlloUiState.escapeHtml(r.Assigned_Employee_Email) + "</td>" +
        '<td data-label="Task">' + AlloUiState.escapeHtml(r.Task_Name) + "</td>" +
        '<td data-label="Cycle ID" class="mono">' + AlloUiState.escapeHtml(r.Cycle_ID) + "</td>" +
        '<td data-label="Due" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(r.Due_At)) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(r.Operational_State) + "</td>" +
        '<td data-label="Overdue" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatOverdue(r.Time_Overdue_Minutes)) + "</td>" +
        '<td data-label="Proof" class="mono">' + AlloUiState.escapeHtml(proof) + "</td>" +
        '<td data-label="Review">' + AlloUiState.statusBadgeHtml(r.Exception_Status && r.Exception_Status !== "NONE" ? r.Exception_Status : r.Manager_Acknowledgement_Status) + "</td>" +
        '<td data-label="Action"><button type="button" class="btn btn-secondary btn-sm" onclick="ManagerDashboard.openDrawer(\'' + AlloUiState.escapeHtml(r.Cycle_ID) + '\')">' + AlloUiState.iconHtml("ico-eye", "ico-xs") + "<span>Review</span></button></td>" +
        "</tr>"
      );
    }).join("");
  }

  function openDrawer(cycleId) {
    var row = _state.cycles.find(function (c) { return c.Cycle_ID === cycleId; });
    if (!row) return;
    _state.activeCycleId = cycleId;
    document.getElementById("drawerTaskName").textContent = row.Task_Name;
    document.getElementById("drawerCycleId").textContent = row.Cycle_ID;
    document.getElementById("drawerEmployee").textContent = row.Assigned_Employee_Email;
    document.getElementById("drawerDueAt").textContent = AlloUiState.formatShortDate(row.Due_At);
    document.getElementById("drawerStatusBadge").innerHTML = AlloUiState.statusBadgeHtml(row.Operational_State);
    document.getElementById("drawerProofInfo").textContent = row.Ticket_ID
      ? ("Ticket ID: " + row.Ticket_ID)
      : (row.Daily_Confirmation === "TRUE" ? "WhatsApp Confirmed" : "Pending submission");
    document.getElementById("drawerEscalation").textContent = row.Escalation_Status + (row.Escalation_Reason ? (" — " + row.Escalation_Reason) : "");
    document.getElementById("drawerException").textContent = (row.Exception_Status || "NONE") + (row.SLA_Paused === "TRUE" ? " (SLA Paused)" : "");
    document.getElementById("drawerComment").value = row.Manager_Comment || "";
    document.getElementById("managerDrawerBackdrop").classList.remove("hidden");

    AlloApiClient.invoke("apiGetEvidenceForCycle", { cycle_id: cycleId })
      .then(function (eRes) {
        var list = (eRes.data && eRes.data.evidence) || [];
        var el = document.getElementById("drawerEvidenceList");
        if (el) {
          el.textContent = list.length ? list.map(function (ev) { return ev.Original_Filename + " (" + ev.Mime_Type + ")"; }).join(", ") : "No attached files";
        }
      })
      .catch(function () {});
  }

  function closeDrawer() {
    _state.activeCycleId = null;
    document.getElementById("managerDrawerBackdrop").classList.add("hidden");
  }

  function submitAcknowledgement() {
    if (!_state.activeCycleId) return;
    var comment = document.getElementById("drawerComment").value.trim();
    if (!comment) {
      AlloUiState.showNotice("Please enter a manager review note before acknowledging.", "error");
      return;
    }
    var btn = document.getElementById("btnAckIssue");
    AlloApiClient.invoke(
      "apiAcknowledgeIssue",
      { cycle_id: _state.activeCycleId, manager_comment: comment },
      { buttonEl: btn, loadingText: "Saving...", lockKey: "ack_" + _state.activeCycleId }
    )
      .then(function () {
        AlloUiState.showNotice("Review logged for " + _state.activeCycleId + ". Task remains open until employee proof is submitted.", "success");
        closeDrawer();
        loadDashboard();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Acknowledgement failed: " + err.message, "error");
      });
  }

  function decideException(decision, btnEl) {
    if (!_state.activeCycleId) return;
    var comment = document.getElementById("drawerComment").value.trim();
    if (!comment) {
      AlloUiState.showNotice("Enter a manager comment before making an exception decision.", "error");
      return;
    }
    var payload = {
      cycle_id: _state.activeCycleId,
      decision: decision,
      manager_comment: comment
    };
    if (decision === "EXTENSION_APPROVED") {
      var extInput = document.getElementById("drawerApproveDue").value;
      if (extInput) payload.approved_due_at = extInput + ":00+05:30";
    }
    AlloApiClient.invoke("apiDecideException", payload, { buttonEl: btnEl, loadingText: "Applying..." })
      .then(function () {
        AlloUiState.showNotice("Decision '" + decision + "' applied to " + _state.activeCycleId + ".", "success");
        closeDrawer();
        loadDashboard();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Exception decision failed: " + err.message, "error");
      });
  }

  return {
    init: init,
    reload: loadDashboard,
    setStatusFilter: setStatusFilter,
    setEmployeeFilter: setEmployeeFilter,
    openDrawer: openDrawer,
    closeDrawer: closeDrawer,
    submitAcknowledgement: submitAcknowledgement,
    decideException: decideException
  };
})();
