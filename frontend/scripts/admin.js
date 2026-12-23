window.AdminConsoleView = (function () {
  var _state = {
    tasks: [],
    users: [],
    holidays: [],
    settings: {},
    searchQuery: ""
  };

  var _telemetryLoaded = false;

  function init() {
    AlloApp.setSearchHandler(function (q) {
      _state.searchQuery = q;
      renderTasks();
      renderUsers();
    });
    var cachedCfg = AlloApiClient.readCache ? AlloApiClient.readCache("admin_cfg") : null;
    if (cachedCfg) applyConfigData(cachedCfg);
    var cachedHealth = AlloApiClient.readCache ? AlloApiClient.readCache("admin_health") : null;
    if (cachedHealth) applyHealthData(cachedHealth);
    var cachedProv = AlloApiClient.readCache ? AlloApiClient.readCache("admin_prov") : null;
    if (cachedProv) renderProviders(cachedProv);
    refreshAll();
  }

  function applyConfigData(d) {
    if (d.user) {
      AlloApp.hydrateTopBar(d.user, { testMode: d.testMode !== false, timezone: d.timezone || "Asia/Kolkata" });
    }
    _state.tasks = d.tasks || [];
    _state.users = d.users || [];
    _state.holidays = d.holidays || [];
    _state.settings = d.settings || {};
    renderTasks();
    renderUsers();
    renderHolidays();
    renderSettingsForm();
  }

  function applyHealthData(d) {
    renderHealth(d.health || {});
    renderOutbox(d.notifications || []);
    renderExecutions(d.executions || []);
    renderEvents(d.events || []);
    renderBackups(d.backups || []);
  }

  function loadDeviceTelemetry() {
    AlloApiClient.invoke("apiGetDeviceActivity", {})
      .then(function (res) {
        _telemetryLoaded = true;
        renderDeviceTelemetry(res.data || {});
      })
      .catch(function () {});
  }

  function switchTab(tabId, btn) {
    document.querySelectorAll(".subtab").forEach(function (t) { t.classList.remove("active"); });
    if (btn) btn.classList.add("active");
    document.querySelectorAll("[data-admin-tab]").forEach(function (sec) {
      sec.classList.toggle("hidden", sec.getAttribute("data-admin-tab") !== tabId);
    });
    if (tabId === "health" && !_telemetryLoaded) {
      loadDeviceTelemetry();
    }
  }

  function refreshAll() {
    AlloApiClient.invoke("apiGetConfiguration", {})
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("admin_cfg", d);
        applyConfigData(d);
      })
      .catch(function (err) {
        var msg = String(err.message || err || "");
        if (msg.indexOf("FORBIDDEN") !== -1) {
          AlloUiState.showNotice("Restricted by RBAC: Only Platform Administrator accounts can edit Settings & Rules. Open your top-right Profile menu to switch back to Platform Administrator.", "warning");
          return;
        }
        AlloUiState.showNotice("Configuration load error: " + msg, "error");
      });

    AlloApiClient.invoke("apiGetSystemHealth", { includeLiveAIProbes: false })
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("admin_health", d);
        applyHealthData(d);
      })
      .catch(function () {});

    AlloApiClient.invoke("apiGetAIProviderStatus", {})
      .then(function (res) {
        var d = res.data || {};
        if (AlloApiClient.writeCache) AlloApiClient.writeCache("admin_prov", d);
        renderProviders(d);
      })
      .catch(function () {});

    var healthSec = document.querySelector("section[data-admin-tab='health']");
    if (healthSec && !healthSec.classList.contains("hidden")) {
      loadDeviceTelemetry();
    }
  }

  function renderTasks() {
    var tbody = document.getElementById("adminTasksBody");
    var list = _state.tasks.filter(function (t) {
      if (!_state.searchQuery) return true;
      return (t.Task_ID + " " + t.Task_Name + " " + t.Assigned_Employee_Email).toLowerCase().indexOf(_state.searchQuery) !== -1;
    });
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No task rules configured.</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (t) {
      return (
        "<tr>" +
        '<td data-label="ID" class="mono">' + AlloUiState.escapeHtml(t.Task_ID) + "</td>" +
        '<td data-label="Task">' + AlloUiState.escapeHtml(t.Task_Name) + "</td>" +
        '<td data-label="Assignee">' + AlloUiState.escapeHtml(t.Assigned_Employee_Email) + "</td>" +
        '<td data-label="Frequency" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatCadence(t.Frequency_Value + " " + (t.Frequency_Unit || "DAYS"))) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(t.Active === "TRUE" ? "ACTIVE" : "INACTIVE") + "</td>" +
        '<td data-label="Action"><button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.editTask(\'' + AlloUiState.escapeHtml(t.Task_ID) + '\')">' + AlloUiState.iconHtml("ico-edit", "ico-xs") + "<span>Edit</span></button></td>" +
        "</tr>"
      );
    }).join("");
  }

  function resetTaskForm() {
    document.getElementById("taskFormId").value = "";
    document.getElementById("taskFormName").value = "";
    document.getElementById("taskFormEmail").value = "";
    document.getElementById("taskFormFreq").value = "7";
    document.getElementById("taskFormMode").value = "COMPLETION_BASED";
    document.getElementById("taskFormProof").value = "TICKET_ID";
    document.getElementById("taskFormDueTime").value = _state.settings.DEFAULT_DUE_TIME || "17:00";
    document.getElementById("taskFormMgrEmail").value = "";
    document.getElementById("taskFormActive").value = "TRUE";
    document.getElementById("taskFormTitle").textContent = "Add Task Rule";
  }

  function editTask(taskId) {
    var t = _state.tasks.find(function (x) { return x.Task_ID === taskId; });
    if (!t) return;
    document.getElementById("taskFormId").value = t.Task_ID;
    document.getElementById("taskFormName").value = t.Task_Name || "";
    document.getElementById("taskFormEmail").value = t.Assigned_Employee_Email || "";
    document.getElementById("taskFormFreq").value = t.Frequency_Value || 1;
    document.getElementById("taskFormMode").value = t.Recurrence_Mode || "COMPLETION_BASED";
    document.getElementById("taskFormProof").value = t.Required_Proof_Type || "TICKET_ID";
    document.getElementById("taskFormDueTime").value = t.Due_Time || "17:00";
    document.getElementById("taskFormMgrEmail").value = t.Manager_Email || "";
    document.getElementById("taskFormActive").value = t.Active === "FALSE" ? "FALSE" : "TRUE";
    document.getElementById("taskFormTitle").textContent = "Edit " + t.Task_ID + " (New Version)";
  }

  function saveTaskForm(event) {
    event.preventDefault();
    var btn = document.getElementById("btnSaveTaskRule");
    var mode = document.getElementById("taskFormMode").value;
    AlloApiClient.invoke("apiSaveTaskRule", {
      task: {
        Task_ID: document.getElementById("taskFormId").value.trim(),
        Task_Name: document.getElementById("taskFormName").value.trim(),
        Assigned_Employee_Email: document.getElementById("taskFormEmail").value.trim(),
        Frequency_Value: parseInt(document.getElementById("taskFormFreq").value || "1", 10),
        Frequency_Unit: mode === "WORKING_DAY" ? "WORKING_DAYS" : "DAYS",
        Recurrence_Mode: mode,
        Required_Proof_Type: document.getElementById("taskFormProof").value,
        Due_Time: document.getElementById("taskFormDueTime").value.trim() || "17:00",
        Manager_Email: document.getElementById("taskFormMgrEmail").value.trim(),
        Active: document.getElementById("taskFormActive").value === "TRUE"
      }
    }, { buttonEl: btn, loadingText: "Saving..." })
      .then(function (res) {
        AlloUiState.showNotice("Saved versioned task rule " + res.data.task.Task_ID + ".", "success");
        resetTaskForm();
        refreshAll();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Failed to save task rule: " + err.message, "error");
      });
  }

  function renderUsers() {
    var tbody = document.getElementById("adminUsersBody");
    var list = _state.users.filter(function (u) {
      if (!_state.searchQuery) return true;
      return (u.User_ID + " " + u.Full_Name + " " + u.Email + " " + u.Role).toLowerCase().indexOf(_state.searchQuery) !== -1;
    });
    if (list.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No users configured.</td></tr>';
      return;
    }
    tbody.innerHTML = list.map(function (u) {
      var isAct = u.Active === "TRUE";
      return (
        "<tr>" +
        '<td data-label="ID" class="mono">' + AlloUiState.escapeHtml(u.User_ID) + "</td>" +
        '<td data-label="Name">' + AlloUiState.escapeHtml(u.Full_Name) + "</td>" +
        '<td data-label="Email">' + AlloUiState.escapeHtml(u.Email) + "</td>" +
        '<td data-label="Role"><span class="badge">' + AlloUiState.escapeHtml(u.Role) + "</span></td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(isAct ? "ACTIVE" : "INACTIVE") + "</td>" +
        '<td data-label="Action" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">' +
        '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.editUser(\'' + AlloUiState.escapeHtml(u.User_ID) + '\')">' + AlloUiState.iconHtml("ico-edit", "ico-xs") + "<span>Edit</span></button>" +
        (isAct ? '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.deactivateUser(\'' + AlloUiState.escapeHtml(u.Email) + '\', this)">' + AlloUiState.iconHtml("ico-x", "ico-xs") + "<span>Deactivate</span></button>" : "") +
        "</td></tr>"
      );
    }).join("");
  }

  function resetUserForm() {
    document.getElementById("userFormId").value = "";
    document.getElementById("userFormName").value = "";
    document.getElementById("userFormEmail").value = "";
    document.getElementById("userFormRole").value = "EMPLOYEE";
    document.getElementById("userFormMgrEmail").value = "";
    document.getElementById("userFormActive").value = "TRUE";
    document.getElementById("userFormTitle").textContent = "Add Team Member";
  }

  function editUser(userId) {
    var u = _state.users.find(function (x) { return x.User_ID === userId; });
    if (!u) return;
    document.getElementById("userFormId").value = u.User_ID;
    document.getElementById("userFormName").value = u.Full_Name || "";
    document.getElementById("userFormEmail").value = u.Email || "";
    document.getElementById("userFormRole").value = u.Role || "EMPLOYEE";
    document.getElementById("userFormMgrEmail").value = u.Manager_Email || "";
    document.getElementById("userFormActive").value = u.Active === "FALSE" ? "FALSE" : "TRUE";
    document.getElementById("userFormTitle").textContent = "Edit " + u.User_ID;
  }

  function saveUserForm(event) {
    event.preventDefault();
    var btn = document.getElementById("btnSaveUser");
    AlloApiClient.invoke("apiSaveUser", {
      user: {
        User_ID: document.getElementById("userFormId").value.trim(),
        Full_Name: document.getElementById("userFormName").value.trim(),
        Email: document.getElementById("userFormEmail").value.trim(),
        Role: document.getElementById("userFormRole").value,
        Manager_Email: document.getElementById("userFormMgrEmail").value.trim(),
        Active: document.getElementById("userFormActive").value === "TRUE"
      }
    }, { buttonEl: btn, loadingText: "Saving..." })
      .then(function (res) {
        AlloUiState.showNotice("Saved user " + res.data.user.Email + ".", "success");
        resetUserForm();
        refreshAll();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Failed to save user: " + err.message, "error");
      });
  }

  function deactivateUser(email, btnEl) {
    AlloApiClient.invoke("apiDeactivateUser", { email: email }, { buttonEl: btnEl, loadingText: "Updating..." })
      .then(function () {
        AlloUiState.showNotice("Access revoked for " + email + ".", "success");
        refreshAll();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Deactivation failed: " + err.message, "error");
      });
  }

  function renderHolidays() {
    var tbody = document.getElementById("adminHolidaysBody");
    if (!tbody) return;
    if (_state.holidays.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No holidays configured.</td></tr>';
      return;
    }
    tbody.innerHTML = _state.holidays.map(function (h) {
      return (
        "<tr>" +
        '<td data-label="Date" class="mono">' + AlloUiState.escapeHtml(h.Date) + "</td>" +
        '<td data-label="Holiday">' + AlloUiState.escapeHtml(h.Holiday_Name) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(h.Active === "TRUE" ? "ACTIVE" : "INACTIVE") + "</td>" +
        '<td data-label="Action"><button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.toggleHoliday(\'' + AlloUiState.escapeHtml(h.Holiday_ID) + '\')">' + AlloUiState.iconHtml("ico-refresh", "ico-xs") + "<span>Toggle</span></button></td>" +
        "</tr>"
      );
    }).join("");
  }

  function saveHolidayForm(event) {
    event.preventDefault();
    var btn = document.getElementById("btnSaveHoliday");
    AlloApiClient.invoke("apiSaveHoliday", {
      holiday: {
        Date: document.getElementById("holidayDate").value,
        Holiday_Name: document.getElementById("holidayName").value.trim(),
        Active: true
      }
    }, { buttonEl: btn, loadingText: "Adding..." })
      .then(function () {
        AlloUiState.showNotice("Holiday added to Holiday_Calendar.", "success");
        document.getElementById("holidayDate").value = "";
        document.getElementById("holidayName").value = "";
        refreshAll();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Holiday save error: " + err.message, "error");
      });
  }

  function toggleHoliday(holId) {
    var h = _state.holidays.find(function (x) { return x.Holiday_ID === holId; });
    if (!h) return;
    AlloApiClient.invoke("apiSaveHoliday", {
      holiday: { Holiday_ID: h.Holiday_ID, Date: h.Date, Holiday_Name: h.Holiday_Name, Active: h.Active !== "TRUE" }
    }).then(refreshAll).catch(function (err) { AlloUiState.showNotice(err.message, "error"); });
  }

  function renderSettingsForm() {
    var s = _state.settings || {};
    document.getElementById("cfgTestMode").value = String(s.TEST_MODE || "true");
    document.getElementById("cfgTestEmail").value = s.TEST_EMAIL || "";
    document.getElementById("cfgDueTime").value = s.DEFAULT_DUE_TIME || "17:00";
    document.getElementById("cfgWorkingDays").value = s.WORKING_DAYS || "MON,TUE,WED,THU,FRI";
    document.getElementById("cfgAlertDelay").value = s.DEFAULT_MANAGER_ALERT_DELAY || "15";
    document.getElementById("cfgAckSla").value = s.DEFAULT_MANAGER_ACK_SLA || "120";
  }

  function saveSettings(event) {
    event.preventDefault();
    var btn = document.getElementById("btnSaveSettings");
    AlloApiClient.invoke("apiUpdateConfiguration", {
      settings: {
        TEST_MODE: document.getElementById("cfgTestMode").value,
        TEST_EMAIL: document.getElementById("cfgTestEmail").value.trim(),
        DEFAULT_DUE_TIME: document.getElementById("cfgDueTime").value.trim(),
        WORKING_DAYS: document.getElementById("cfgWorkingDays").value.trim().toUpperCase(),
        DEFAULT_MANAGER_ALERT_DELAY: document.getElementById("cfgAlertDelay").value.trim(),
        DEFAULT_MANAGER_ACK_SLA: document.getElementById("cfgAckSla").value.trim()
      }
    }, { buttonEl: btn, loadingText: "Saving..." })
      .then(function () {
        AlloUiState.showNotice("SLA and operational settings saved.", "success");
        refreshAll();
      })
      .catch(function (err) {
        AlloUiState.showNotice("Save settings failed: " + err.message, "error");
      });
  }

  function renderProviders(data) {
    var container = document.getElementById("providerCardsGrid");
    if (!container) return;
    var providers = (data.usage && data.usage.providers) || {};
    var specs = [
      { key: "GROQ", title: "Groq Engine", enabled: data.groqEnabled !== false },
      { key: "GEMINI", title: "Gemini Engine", enabled: data.geminiEnabled !== false },
      { key: "HUGGINGFACE", title: "Hugging Face (Optional)", enabled: Boolean(data.huggingfaceEnabled) }
    ];
    container.innerHTML = specs.map(function (s) {
      var stats = providers[s.key] || { requests: 0, success: 0, avgLatencyMs: 0, tokens: 0 };
      var rate = stats.requests > 0 ? Math.round((stats.success / stats.requests) * 100) + "%" : "—";
      var badge = s.enabled ? '<span class="badge badge-success">Connected</span>' : '<span class="badge">Standby</span>';
      return (
        '<div class="card">' +
        '<div class="card-header"><h3 class="card-title">' + AlloUiState.escapeHtml(s.title) + "</h3>" + badge + "</div>" +
        '<div class="card-body">' +
        '<div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-bottom:12px;">' +
        '<div><div class="kpi-label">Success</div><strong class="mono">' + rate + "</strong></div>" +
        '<div><div class="kpi-label">Latency</div><strong class="mono">' + (stats.avgLatencyMs || 0) + " ms</strong></div>" +
        '<div><div class="kpi-label">Tokens</div><strong class="mono">' + (stats.tokens || 0) + "</strong></div>" +
        "</div>" +
        '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.testProvider(\'' + s.key + '\', this)">' + AlloUiState.iconHtml("ico-activity", "ico-xs") + "<span>Verify Connection</span></button>" +
        "</div></div>"
      );
    }).join("");
  }

  function renderHealth(health) {
    var badge = document.getElementById("healthScoreBadge");
    if (badge) {
      badge.textContent = (health.passedCount || 0) + " / " + (health.totalChecks || 0) + " Healthy";
      badge.className = "badge " + (health.overallOk ? "badge-success" : "badge-warning");
    }
    var obs = health.observability || {};
    var sheetLink = document.getElementById("btnOpenActiveSheet");
    if (sheetLink) {
      if (obs.spreadsheetUrl) {
        sheetLink.href = obs.spreadsheetUrl;
        sheetLink.classList.remove("hidden");
      } else {
        sheetLink.classList.add("hidden");
      }
    }
    var obsEl = document.getElementById("observabilityStrip");
    if (obsEl) {
      obsEl.textContent = "Failed Runs: " + (obs.failedExecutionCount || 0) +
        " · Failed Alerts: " + (obs.failedNotificationCount || 0) +
        " · Recovery Backlog: " + (obs.recoveryBacklogCount || 0) +
        " · Email Quota: " + (obs.remainingEmailQuota !== undefined ? obs.remainingEmailQuota : "—");
    }
    var grid = document.getElementById("healthChecksGrid");
    if (!grid) return;
    grid.innerHTML = (health.checks || []).map(function (c) {
      return (
        '<div class="health-item">' +
        '<div><strong>' + AlloUiState.escapeHtml(c.name.replace(/_/g, " ")) + "</strong>" +
        '<div style="color:var(--text-secondary);margin-top:2px;">' + AlloUiState.escapeHtml(c.detail) + "</div></div>" +
        (c.ok ? '<span class="badge badge-success">Pass</span>' : '<span class="badge badge-danger">Check</span>') +
        "</div>"
      );
    }).join("");
  }

  function renderOutbox(rows) {
    var tbody = document.getElementById("adminOutboxBody");
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No notification events queued.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (r) {
      var st = String(r.Notification_Status || "").toUpperCase();
      var action = (st === "UNKNOWN" || st === "CLAIMED" || st === "FAILED")
        ? '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.reconcile(\'' + AlloUiState.escapeHtml(r.Notification_ID) + '\', \'APPROVE_RESEND\', this)">' + AlloUiState.iconHtml("ico-send", "ico-xs") + "<span>Resend</span></button>"
        : "—";
      return (
        "<tr>" +
        '<td data-label="Event Key" class="mono">' + AlloUiState.escapeHtml(r.Unique_Event_Key) + "</td>" +
        '<td data-label="Recipient" class="mono">' + AlloUiState.escapeHtml(r.Recipient) + "</td>" +
        '<td data-label="Created" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(r.Created_At)) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(st) + "</td>" +
        '<td data-label="Retries" class="mono">' + AlloUiState.escapeHtml(r.Retry_Count || 0) + "</td>" +
        '<td data-label="Action">' + action + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  function renderExecutions(rows) {
    var tbody = document.getElementById("adminExecutionBody");
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No scheduler runs recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (r) {
      return (
        "<tr>" +
        '<td data-label="Execution ID" class="mono">' + AlloUiState.escapeHtml(r.Execution_ID) + "</td>" +
        '<td data-label="Started" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(r.Started_At)) + "</td>" +
        '<td data-label="Status">' + AlloUiState.statusBadgeHtml(r.Execution_Status) + "</td>" +
        '<td data-label="Duration" class="mono">' + AlloUiState.escapeHtml(r.Duration_MS || 0) + " ms</td>" +
        '<td data-label="Summary">' + AlloUiState.escapeHtml(r.Execution_Summary || "") + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  function renderEvents(rows) {
    var tbody = document.getElementById("adminEventsBody");
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No system events recorded yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.slice(0, 15).map(function (r) {
      return (
        "<tr>" +
        '<td data-label="Event" class="mono">' + AlloUiState.escapeHtml(r.Event_Type) + "</td>" +
        '<td data-label="Cycle" class="mono">' + AlloUiState.escapeHtml(r.Cycle_ID || "—") + "</td>" +
        '<td data-label="Time" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(r.Timestamp)) + "</td>" +
        '<td data-label="Actor">' + AlloUiState.escapeHtml(r.Actor_Email || "SYSTEM") + "</td>" +
        "</tr>"
      );
    }).join("");
  }

  function renderBackups(rows) {
    var tbody = document.getElementById("adminBackupsBody");
    if (!tbody) return;
    if (rows.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No backups created yet.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(function (b) {
      return (
        "<tr>" +
        '<td data-label="Backup ID" class="mono">' + AlloUiState.escapeHtml(b.Backup_ID) + "</td>" +
        '<td data-label="Created" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(b.Timestamp)) + "</td>" +
        '<td data-label="Verified">' + AlloUiState.statusBadgeHtml(b.Integrity_Verified === "TRUE" ? "VERIFIED" : "PENDING") + "</td>" +
        '<td data-label="Restore Test" class="mono">' + AlloUiState.escapeHtml(b.Restore_Tested_At ? AlloUiState.formatShortDate(b.Restore_Tested_At) : "Not tested") + "</td>" +
        '<td data-label="Actions" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;">' +
        '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.verifyBackup(\'' + AlloUiState.escapeHtml(b.Backup_ID) + '\', this)">' + AlloUiState.iconHtml("ico-shield", "ico-xs") + "<span>Verify</span></button>" +
        '<button type="button" class="btn btn-secondary btn-sm" onclick="AdminConsoleView.testRestore(\'' + AlloUiState.escapeHtml(b.Backup_ID) + '\', this)">' + AlloUiState.iconHtml("ico-check-circle", "ico-xs") + "<span>Test Restore</span></button>" +
        "</td></tr>"
      );
    }).join("");
  }

  function renderDeviceTelemetry(tel) {
    var badge = document.getElementById("supabaseTelemetryBadge");
    var hint = document.getElementById("supabaseTelemetryHint");
    if (badge) {
      badge.textContent = tel.supabaseTablesReady ? "Supabase Live" : "Sheet Log Active";
      badge.className = "badge " + (tel.supabaseTablesReady ? "badge-success" : "badge-warning");
    }
    if (hint) hint.textContent = tel.supabaseMessage || "";

    var devBody = document.getElementById("adminDevicesBody");
    if (devBody) {
      var devs = tel.devices || [];
      if (devs.length === 0) {
        devBody.innerHTML = '<tr><td colspan="5" class="empty-state">No visitor devices recorded yet.</td></tr>';
      } else {
        devBody.innerHTML = devs.slice(0, 15).map(function (d) {
          return (
            "<tr>" +
            '<td data-label="Device">' + AlloUiState.iconHtml("ico-smartphone", "ico-xs") + " " + AlloUiState.escapeHtml(d.device_type || "Desktop") + "</td>" +
            '<td data-label="OS / Browser">' + AlloUiState.escapeHtml((d.os_name || "") + " / " + (d.browser_name || "")) + "</td>" +
            '<td data-label="Viewport" class="mono">' + AlloUiState.escapeHtml(d.viewport || "-") + "</td>" +
            '<td data-label="User">' + AlloUiState.escapeHtml(d.last_user_email || "anonymous") + "</td>" +
            '<td data-label="Seen" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(d.last_seen_at)) + "</td>" +
            "</tr>"
          );
        }).join("");
      }
    }

    var actBody = document.getElementById("adminActivityBody");
    if (actBody) {
      var acts = tel.activities || [];
      if (acts.length === 0) {
        actBody.innerHTML = '<tr><td colspan="4" class="empty-state">No user actions logged yet.</td></tr>';
      } else {
        actBody.innerHTML = acts.slice(0, 15).map(function (a) {
          return (
            "<tr>" +
            '<td data-label="Action" class="mono">' + AlloUiState.escapeHtml(a.action_type || "") + "</td>" +
            '<td data-label="Page">' + AlloUiState.escapeHtml(a.page_name || "-") + "</td>" +
            '<td data-label="User">' + AlloUiState.escapeHtml(a.user_email || "anonymous") + "</td>" +
            '<td data-label="Time" class="mono">' + AlloUiState.escapeHtml(AlloUiState.formatShortDate(a.created_at)) + "</td>" +
            "</tr>"
          );
        }).join("");
      }
    }
  }

  function testProvider(provider, btnEl) {
    AlloApiClient.invoke("apiTestAIProvider", { provider: provider, allow_fallback: false }, { buttonEl: btnEl, loadingText: "Testing..." })
      .then(function (res) {
        var d = res.data || {};
        if (d.success) AlloUiState.showNotice(provider + " connected (" + d.model + ", " + d.latency_ms + " ms).", "success");
        else AlloUiState.showNotice(provider + " status: " + (d.error_category || "Unavailable"), "warning");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Test failed: " + err.message, "error"); });
  }

  function runSchedulerNow(btnEl) {
    AlloApiClient.invoke("apiRunSchedulerNow", {}, { buttonEl: btnEl, loadingText: "Running..." })
      .then(function (res) {
        AlloUiState.showNotice("Scheduler run complete: " + (res.data.summary || res.data.status), "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Scheduler error: " + err.message, "error"); });
  }

  function sendDigest(btnEl) {
    AlloApiClient.invoke("apiSendDailyManagerDigest", {}, { buttonEl: btnEl, loadingText: "Sending..." })
      .then(function (res) {
        AlloUiState.showNotice("Manager digest dispatched (" + res.data.digestsSent + " digest(s), " + res.data.itemsAggregated + " item(s)).", "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Digest error: " + err.message, "error"); });
  }

  function createBackup(btnEl) {
    AlloApiClient.invoke("apiCreateBackup", {}, { buttonEl: btnEl, loadingText: "Backing up..." })
      .then(function (res) {
        AlloUiState.showNotice("Backup created & verified: " + (res.data.Backup_ID || res.data.backupName), "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Backup error: " + err.message, "error"); });
  }

  function seedDemoData(btnEl) {
    AlloApiClient.invoke("apiSeedEvaluatorDemo", {}, { buttonEl: btnEl, loadingText: "Seeding..." })
      .then(function (res) {
        var msg = (res.data && res.data.message) || "Evaluator demo dataset populated.";
        AlloUiState.showNotice(msg, "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Seed error: " + err.message, "error"); });
  }

  function runFullAutoSetup(btnEl) {
    AlloApiClient.invoke("apiRunFullAutoSetup", {}, { buttonEl: btnEl, loadingText: "Automating..." })
      .then(function (res) {
        var msg = (res.data && res.data.message) || "All automation steps completed.";
        AlloUiState.showNotice(msg, "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Auto-setup error: " + err.message, "error"); });
  }

  function verifyBackup(backupId, btnEl) {
    AlloApiClient.invoke("apiVerifyBackupIntegrity", { backup_id: backupId }, { buttonEl: btnEl, loadingText: "Checking..." })
      .then(function (res) {
        AlloUiState.showNotice("Backup " + backupId + " integrity: " + (res.data.verified ? "VERIFIED" : "MISMATCH"), res.data.verified ? "success" : "error");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice(err.message, "error"); });
  }

  function testRestore(backupId, btnEl) {
    AlloApiClient.invoke("apiTestBackupRestore", { backup_id: backupId }, { buttonEl: btnEl, loadingText: "Testing..." })
      .then(function (res) {
        AlloUiState.showNotice("Restore test passed for " + backupId + " (" + res.data.restoredCycleRowsVerified + " cycles verified).", "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice(err.message, "error"); });
  }

  function reconcile(notificationId, action, btnEl) {
    AlloApiClient.invoke("apiReconcileNotification", { notification_id: notificationId, resolution_action: action }, { buttonEl: btnEl, loadingText: "Updating..." })
      .then(function () {
        AlloUiState.showNotice("Updated notification " + notificationId + ".", "success");
        refreshAll();
      })
      .catch(function (err) { AlloUiState.showNotice("Reconcile error: " + err.message, "error"); });
  }

  return {
    init: init,
    switchTab: switchTab,
    refreshAll: refreshAll,
    resetTaskForm: resetTaskForm,
    editTask: editTask,
    saveTaskForm: saveTaskForm,
    resetUserForm: resetUserForm,
    editUser: editUser,
    saveUserForm: saveUserForm,
    deactivateUser: deactivateUser,
    saveHolidayForm: saveHolidayForm,
    toggleHoliday: toggleHoliday,
    saveSettings: saveSettings,
    testProvider: testProvider,
    runSchedulerNow: runSchedulerNow,
    sendDigest: sendDigest,
    seedDemoData: seedDemoData,
    runFullAutoSetup: runFullAutoSetup,
    createBackup: createBackup,
    verifyBackup: verifyBackup,
    testRestore: testRestore,
    reconcile: reconcile
  };
})();
