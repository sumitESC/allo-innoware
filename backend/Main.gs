function setupAllAutomated(options) {
  var opts = options || {};
  var t0 = new Date().getTime();
  var initRes = initializeSystem(opts);
  if (!initRes || !initRes.ok) {
    return initRes;
  }

  var env = ConfigService.getEnvironment();
  var demoRes = null;
  if (env !== "PRODUCTION") {
    demoRes = EvaluatorSeed.seedEvaluatorDemoData(opts.actor || null, opts.requestId || "AUTO_SETUP");
  }

  var trgStatus = TriggerManager.getTriggerStatus();
  var triggerInstalledNow = false;
  if (!trgStatus.installed || !trgStatus.hasEditTrigger) {
    trgStatus = TriggerManager.installOperationalTrigger(5);
    triggerInstalledNow = true;
  }
  try {
    ConfigService.setScriptProperties({ AUTO_TRIGGER_ENSURED_V1: "true" });
  } catch (_eTrg) {}

  var schedRes = Scheduler.runOperationalCycle();
  AuditService.logAction({
    actor: opts.actor || { userId: "SYSTEM", email: "system@allo-innoware.internal", role: "SYSTEM" },
    action: "AUTO_SETUP_COMPLETE",
    newValue: "sheets=" + initRes.sheets + ",trigger=" + (trgStatus.triggerId || "ACTIVE"),
    description: "One-click setupAllAutomated() completed: sheets, config, cycles, trigger, and initial scheduler pass.",
    requestId: opts.requestId || ""
  });

  var elapsedMs = new Date().getTime() - t0;
  var ssUrl = "";
  try {
    var activeSs = SpreadsheetRepository.getSpreadsheet();
    if (activeSs && activeSs.getUrl) ssUrl = activeSs.getUrl();
  } catch (_eu) {}
  console.log("[auto-setup] COMPLETE in " + elapsedMs + "ms | sheets=" + initRes.sheets + ", triggerInstalledNow=" + triggerInstalledNow + ", sched=" + (schedRes && schedRes.status) + ", sheetUrl=" + ssUrl);
  return {
    ok: true,
    environment: env,
    spreadsheetUrl: ssUrl,
    initialization: initRes,
    demoSeed: demoRes,
    trigger: trgStatus,
    triggerInstalledNow: triggerInstalledNow,
    scheduler: schedRes,
    elapsedMs: elapsedMs,
    message: "Full automation active: 20 sheets initialized, 5-min background trigger installed, and live operational view refreshed."
  };
}

function handleSpreadsheetEdit(e) {
  if (!e || !e.range) return;
  var sheet = e.range.getSheet();
  if (!sheet || sheet.getName() !== "Employee_Workbench") return;
  var row = e.range.getRow();
  var col = e.range.getColumn();
  if (row < 2 || (col !== 10 && col !== 11)) return;

  SpreadsheetRepository.resetCache();
  var headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var rowVals = sheet.getRange(row, 1, 1, sheet.getLastColumn()).getValues()[0];
  var rowObj = {};
  for (var i = 0; i < headers.length; i++) {
    rowObj[String(headers[i] || "").trim()] = rowVals[i];
  }
  var cycleId = String(rowObj.Cycle_ID || "").trim();
  if (!cycleId || String(rowObj.Cycle_Status || "").toUpperCase() !== "OPEN") return;

  var reqProof = String(rowObj.Required_Proof_Type || "TICKET_ID").toUpperCase();
  var ticketVal = String(rowObj.Ticket_ID || "").trim();
  var dailyConf = rowObj.Daily_Confirmation === true || String(rowObj.Daily_Confirmation || "").toUpperCase() === "TRUE";
  if (reqProof === "TICKET_ID" && ticketVal.length < 3) return;
  if (reqProof === "WHATSAPP_CONFIRMATION" && !dailyConf) return;

  var activeEmail = "";
  try {
    activeEmail = String(Session.getActiveUser().getEmail() || "").trim().toLowerCase();
  } catch (_eUser) {}
  var actingEmail = activeEmail;
  if (!actingEmail && ConfigService.isInterviewerDemoAllowed()) {
    actingEmail = String(rowObj.Assigned_Employee_Email || "").trim().toLowerCase();
  }
  if (!actingEmail) return;

  AuthService.setTestSessionEmail(actingEmail);
  try {
    var actor = AuthService.getCurrentUser(false);
    var res = SubmissionService.submitCompletion({
      cycle_id: cycleId,
      ticket_id: ticketVal,
      daily_confirmation: dailyConf,
      proof_link: String(rowObj.Proof_Link || "").trim(),
      employee_note: String(rowObj.Employee_Note || "Completed directly via Employee_Workbench sheet").trim()
    }, actor, "REQ-SHEET-" + new Date().getTime());
    try {
      var ss = SpreadsheetRepository.getSpreadsheet();
      if (ss && typeof ss.toast === "function") {
        ss.toast(res.message + (res.nextCycle ? (" Next cycle: " + res.nextCycle.Cycle_ID) : ""), "Allo Innoware Ops", 6);
      }
    } catch (_et) {}
    return res;
  } finally {
    AuthService.clearTestSessionEmail();
  }
}

function initOpenSpreadsheetAndTz_() {
  SpreadsheetRepository.resetCache();
  var ss = SpreadsheetRepository.getSpreadsheet();
  if (!ConfigService.getScriptProp("SPREADSHEET_ID", "") && ss && ss.getId) {
    var prodSid = ConfigService.getScriptProp("PROD_SPREADSHEET_ID", "");
    if (!prodSid || ss.getId() !== prodSid || ConfigService.getEnvironmentFast() === "PRODUCTION") {
      ConfigService.setScriptProperties({ SPREADSHEET_ID: ss.getId() });
    }
  }
  var tz = ConfigService.getScriptProp("SYSTEM_TIMEZONE", "Asia/Kolkata") || "Asia/Kolkata";
  try {
    if (ss.getSpreadsheetTimeZone() !== tz) {
      ss.setSpreadsheetTimeZone(tz);
    }
  } catch (_e) {}
  return { ss: ss, tz: tz };
}

function initStep1_Schemas(options) {
  var opts = options || {};
  var t0 = new Date().getTime();
  var lock = opts.skipLock ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(20000);
  try {
    var ctx = opts._ssCtx || initOpenSpreadsheetAndTz_();
    var deadlineMs = opts.deadlineMs || (t0 + 240000);
    var schemaRes = SpreadsheetRepository.ensureAllSchemasFast({
      verifyHeaders: Boolean(opts.verifyHeaders),
      deadlineMs: deadlineMs
    });
    console.log("[init] step1 schemas (" + (schemaRes.fastSkipped ? "cached-skip" : ("checked " + (schemaRes.completedCount || schemaRes.total))) + ") in " + (new Date().getTime() - t0) + "ms");
    return Object.assign({ timezone: ctx.tz }, schemaRes);
  } finally {
    if (lock) lock.releaseLock();
  }
}

function initStep2_SeedCore(options) {
  var opts = options || {};
  var t0 = new Date().getTime();
  var lock = opts.skipLock ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(20000);
  try {
    if (!opts._ssCtx) {
      initOpenSpreadsheetAndTz_();
      SpreadsheetRepository.preloadAllSheets();
    }
    var tz = (opts._ssCtx && opts._ssCtx.tz) || ConfigService.getScriptProp("SYSTEM_TIMEZONE", "Asia/Kolkata") || "Asia/Kolkata";

    var t2 = new Date().getTime();
    var existingSettings = {};
    var settingRows = SpreadsheetRepository.readAllObjects("Settings");
    for (var s = 0; s < settingRows.length; s++) {
      existingSettings[settingRows[s].Setting_Key] = true;
    }
    var toAddSettings = [];
    var nowIso = TimeUtils.nowIso(tz);
    Object.keys(ConfigService.DEFAULTS).forEach(function (key) {
      if (!existingSettings[key]) {
        toAddSettings.push({
          Setting_Key: key,
          Setting_Value: ConfigService.DEFAULTS[key],
          Updated_At: nowIso
        });
      }
    });
    if (toAddSettings.length > 0) {
      SpreadsheetRepository.appendObjects("Settings", toAddSettings);
    }
    console.log("[init] step2 Settings (" + toAddSettings.length + " added) in " + (new Date().getTime() - t2) + "ms");

    var t3 = new Date().getTime();
    var allowStarterSeed = opts.seedStarterData !== undefined
      ? Boolean(opts.seedStarterData)
      : ConfigService.getEnvironment() !== "PRODUCTION";

    var existingUsers = UserRepository.listAll();
    var userIds = {};
    for (var u = 0; u < existingUsers.length; u++) userIds[existingUsers[u].User_ID] = true;

    var adminEmail = ConfigService.getTestEmail();
    try {
      var activeSessEmail = Session.getActiveUser().getEmail();
      if (ConfigService.getEnvironment() === "PRODUCTION" && activeSessEmail) {
        adminEmail = activeSessEmail.trim().toLowerCase();
      }
    } catch (_e2) {}

    var defaultUsers = allowStarterSeed
      ? [
          { User_ID: "USR-EMP-A", Full_Name: "Employee A", Email: "employee.a@allo-innoware.example", Role: "EMPLOYEE", Active: "TRUE", Manager_ID: "USR-MGR-01", Manager_Email: "manager@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-EMP-B", Full_Name: "Employee B", Email: "employee.b@allo-innoware.example", Role: "EMPLOYEE", Active: "TRUE", Manager_ID: "USR-MGR-01", Manager_Email: "manager@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-EMP-C", Full_Name: "Employee C", Email: "employee.c@allo-innoware.example", Role: "EMPLOYEE", Active: "TRUE", Manager_ID: "USR-MGR-01", Manager_Email: "manager@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-EMP-D", Full_Name: "Employee D", Email: "employee.d@allo-innoware.example", Role: "EMPLOYEE", Active: "TRUE", Manager_ID: "USR-MGR-01", Manager_Email: "manager@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-MGR-01", Full_Name: "Operations Manager", Email: "manager@allo-innoware.example", Role: "MANAGER", Active: "TRUE", Manager_ID: "USR-LEAD-01", Manager_Email: "leadership@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-LEAD-01", Full_Name: "Operations Leadership", Email: "leadership@allo-innoware.example", Role: "LEADERSHIP", Active: "TRUE", Manager_ID: "", Manager_Email: "", Created_At: nowIso, Updated_At: nowIso },
          { User_ID: "USR-ADMIN-01", Full_Name: "Platform Administrator", Email: adminEmail, Role: "ADMIN", Active: "TRUE", Manager_ID: "USR-LEAD-01", Manager_Email: "leadership@allo-innoware.example", Created_At: nowIso, Updated_At: nowIso }
        ]
      : [
          { User_ID: "USR-ADMIN-01", Full_Name: "Platform Administrator", Email: adminEmail, Role: "ADMIN", Active: "TRUE", Manager_ID: "", Manager_Email: "", Created_At: nowIso, Updated_At: nowIso }
        ];
    var newUsers = defaultUsers.filter(function (du) { return !userIds[du.User_ID]; });
    if (newUsers.length > 0) {
      SpreadsheetRepository.appendObjects("Users", newUsers);
    }
    console.log("[init] step3 Users (" + newUsers.length + " added) in " + (new Date().getTime() - t3) + "ms");

    var t4 = new Date().getTime();
    var existingTasks = TaskRepository.listAll();
    var taskIds = {};
    for (var t = 0; t < existingTasks.length; t++) taskIds[existingTasks[t].Task_ID] = true;

    var todayKey = TimeUtils.formatDateKey(TimeUtils.now(), tz);
    var firstDueIso = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(todayKey, "17:00", tz), tz);
    var defaultTasks = allowStarterSeed
      ? [
      {
        Task_ID: "TASK-001",
        Task_Name: "Daily Operations Update",
        Description: "Share end-of-day operational status update on the team WhatsApp group.",
        Assigned_Employee_ID: "USR-EMP-A",
        Assigned_Employee_Email: "employee.a@allo-innoware.example",
        Frequency_Value: 1,
        Frequency_Unit: "WORKING_DAYS",
        Recurrence_Mode: "WORKING_DAY",
        First_Due_At: firstDueIso,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "WHATSAPP_CONFIRMATION",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      },
      {
        Task_ID: "TASK-002",
        Task_Name: "Portal Task A",
        Description: "Weekly portal operations verification and ticket logging.",
        Assigned_Employee_ID: "USR-EMP-B",
        Assigned_Employee_Email: "employee.b@allo-innoware.example",
        Frequency_Value: 7,
        Frequency_Unit: "DAYS",
        Recurrence_Mode: "COMPLETION_BASED",
        First_Due_At: firstDueIso,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "TICKET_ID",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      },
      {
        Task_ID: "TASK-003",
        Task_Name: "Portal Task B",
        Description: "Bi-monthly portal reconciliation cycle and ticket confirmation.",
        Assigned_Employee_ID: "USR-EMP-C",
        Assigned_Employee_Email: "employee.c@allo-innoware.example",
        Frequency_Value: 15,
        Frequency_Unit: "DAYS",
        Recurrence_Mode: "COMPLETION_BASED",
        First_Due_At: firstDueIso,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "TICKET_ID",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      },
      {
        Task_ID: "TASK-004",
        Task_Name: "Portal Task C",
        Description: "Monthly portal audit and closure ticket confirmation.",
        Assigned_Employee_ID: "USR-EMP-D",
        Assigned_Employee_Email: "employee.d@allo-innoware.example",
        Frequency_Value: 30,
        Frequency_Unit: "DAYS",
        Recurrence_Mode: "COMPLETION_BASED",
        First_Due_At: firstDueIso,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "TICKET_ID",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      }
    ]
      : [];
    var newTasks = defaultTasks.filter(function (dt) { return !taskIds[dt.Task_ID]; });
    if (newTasks.length > 0) {
      SpreadsheetRepository.appendObjects("Task_Master", newTasks);
      var existingVersions = SpreadsheetRepository.readAllObjects("Task_Master_Versions");
      var maxVerByTask = {};
      for (var ev = 0; ev < existingVersions.length; ev++) {
        var evTid = String(existingVersions[ev].Task_ID || "");
        var evNum = parseInt(existingVersions[ev].Version_Number || 0, 10) || 0;
        if (!maxVerByTask[evTid] || evNum > maxVerByTask[evTid]) {
          maxVerByTask[evTid] = evNum;
        }
      }
      var versionRows = [];
      for (var nt = 0; nt < newTasks.length; nt++) {
        var nextVer = (maxVerByTask[newTasks[nt].Task_ID] || 0) + 1;
        versionRows.push({
          Version_ID: newTasks[nt].Task_ID + "-V" + String(nextVer).padStart(3, "0"),
          Task_ID: newTasks[nt].Task_ID,
          Version_Number: nextVer,
          Config_Snapshot_JSON: JSON.stringify(TaskService.buildConfigSnapshot(newTasks[nt])),
          Modified_By: "system@allo-innoware.internal",
          Modified_At: nowIso,
          Change_Summary: "Initial system task version"
        });
      }
      SpreadsheetRepository.appendObjects("Task_Master_Versions", versionRows);
    }
    console.log("[init] step4 Tasks (" + newTasks.length + " added) in " + (new Date().getTime() - t4) + "ms");

    var t5 = new Date().getTime();
    var holidays = SpreadsheetRepository.readAllObjects("Holiday_Calendar");
    if (holidays.length === 0) {
      SpreadsheetRepository.appendObjects("Holiday_Calendar", [
        { Holiday_ID: "HOL-2026-01", Date: "2026-12-25", Holiday_Name: "Christmas Day", Active: "TRUE" },
        { Holiday_ID: "HOL-2027-01", Date: "2027-01-26", Holiday_Name: "Republic Day", Active: "TRUE" }
      ]);
    }

    var testCtrl = SpreadsheetRepository.readAllObjects("Test_Control");
    if (testCtrl.length === 0) {
      SpreadsheetRepository.appendObjects("Test_Control", [
        {
          Test_Mode: "TRUE",
          Simulated_Now: "",
          Test_Email: ConfigService.getTestEmail(),
          Real_Emails_Enabled: "FALSE",
          Selected_Test_Case: "ALL",
          Last_Test_Result: "NOT_RUN",
          Last_Test_Run: ""
        }
      ]);
    }
    console.log("[init] step5 Holidays & Test_Control in " + (new Date().getTime() - t5) + "ms");

    return { ok: true, settingsAdded: toAddSettings.length, usersAdded: newUsers.length, tasksAdded: newTasks.length, elapsedMs: new Date().getTime() - t0 };
  } finally {
    if (lock) lock.releaseLock();
  }
}

function initStep3_CyclesAndViews(options) {
  var opts = options || {};
  var t0 = new Date().getTime();
  var lock = opts.skipLock ? null : LockService.getScriptLock();
  if (lock) lock.waitLock(20000);
  try {
    if (!opts._ssCtx) {
      initOpenSpreadsheetAndTz_();
      SpreadsheetRepository.preloadAllSheets();
    }
    var sheetNames = Object.keys(SpreadsheetRepository.SCHEMAS);
    var tCycles = new Date().getTime();
    CycleService.ensureDueCyclesForActiveTasks({ skipLock: true });
    console.log("[init] step6a Cycles ensured in " + (new Date().getTime() - tCycles) + "ms");

    var tRep = new Date().getTime();
    ReportingService.refreshOperationalViews();
    console.log("[init] step6b Projections refreshed in " + (new Date().getTime() - tRep) + "ms");

    var tAud = new Date().getTime();
    AuditService.logAction({
      action: "SYSTEM_INITIALIZED",
      description: "Idempotent initializeSystem() completed with " + sheetNames.length + " sheets verified."
    });
    console.log("[init] step7 Audit written in " + (new Date().getTime() - tAud) + "ms (phase total " + (new Date().getTime() - t0) + "ms)");
    return { ok: true, sheets: sheetNames.length, elapsedMs: new Date().getTime() - t0 };
  } finally {
    if (lock) lock.releaseLock();
  }
}

function initializeSystem(options) {
  var opts = options || {};
  var t0 = new Date().getTime();
  var softBudgetMs = opts.softTimeoutMs || 240000;
  var deadlineMs = t0 + softBudgetMs;
  var step = "lock";
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    step = "open_spreadsheet";
    var ctx = initOpenSpreadsheetAndTz_();
    var sheetNames = Object.keys(SpreadsheetRepository.SCHEMAS);

    step = "step1_schemas";
    var s1 = initStep1_Schemas({
      skipLock: true,
      _ssCtx: ctx,
      deadlineMs: deadlineMs,
      verifyHeaders: Boolean(opts.verifyHeaders)
    });
    if (s1.partial) {
      console.log("[init] PAUSED safely inside step1 at " + s1.nextSheet + " after " + (new Date().getTime() - t0) + "ms. Re-run initializeSystem() to continue.");
      return { ok: false, partial: true, nextStep: "initStep1_Schemas", nextSheet: s1.nextSheet, sheetsCreated: s1.created };
    }

    if (new Date().getTime() > deadlineMs) {
      console.log("[init] PAUSED safely before step2 after " + (new Date().getTime() - t0) + "ms. Run initializeSystem() or initStep2_SeedCore() to finish.");
      return { ok: false, partial: true, nextStep: "initStep2_SeedCore" };
    }

    step = "step2_seed";
    initStep2_SeedCore({
      skipLock: true,
      _ssCtx: ctx,
      seedStarterData: opts.seedStarterData
    });

    if (new Date().getTime() > deadlineMs) {
      console.log("[init] PAUSED safely before step3 after " + (new Date().getTime() - t0) + "ms. Run initializeSystem() or initStep3_CyclesAndViews() to finish.");
      return { ok: false, partial: true, nextStep: "initStep3_CyclesAndViews" };
    }

    step = "step3_cycles";
    initStep3_CyclesAndViews({
      skipLock: true,
      _ssCtx: ctx
    });

    console.log("[init] COMPLETE in " + (new Date().getTime() - t0) + "ms");
    return { ok: true, sheets: sheetNames.length, timezone: ctx.tz, elapsedMs: new Date().getTime() - t0 };
  } catch (err) {
    console.error("[init] FAILED at " + step + " after " + (new Date().getTime() - t0) + "ms: " + (err && err.message ? err.message : err));
    throw err;
  } finally {
    lock.releaseLock();
  }
}

function pingHealthFast() {
  var t0 = new Date().getTime();
  var sid = ConfigService.getScriptProp("SPREADSHEET_ID", "");
  var env = ConfigService.getEnvironmentFast();
  return { ok: true, env: env, hasSpreadsheetId: Boolean(sid), ms: new Date().getTime() - t0 };
}

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Allo Innoware Ops")
    .addItem("Open Employee Workbench (Sidebar)", "openWorkbenchSidebar")
    .addItem("Open Employee Workbench (Modal)", "openEmployeeModal")
    .addItem("Open Manager Dashboard", "openManagerModal")
    .addItem("Open AI Manager Assistant", "openAIAssistantModal")
    .addItem("Open Admin & Health Console", "openAdminConsoleModal")
    .addItem("Open Platform User Guide", "openGuideModal")
    .addSeparator()
    .addItem("Run One-Click Full Auto-Setup", "setupAllAutomated")
    .addItem("Run Operational Scheduler Now", "processOperationalTasks")
    .addItem("Run System Health Check", "runSystemHealthCheck")
    .addItem("Install 5-Minute Trigger", "installDefaultTrigger")
    .addItem("Initialize / Verify System", "initializeSystem")
    .addItem("Seed Evaluator Demo Dataset", "seedEvaluatorDemoData")
    .addToUi();
}

function include(filename) {
  return HtmlService.createHtmlOutputFromFile(filename).getContent();
}

function renderPage_(pageName, title, renderContext) {
  var allowed = {
    "employee": "page_employee",
    "manager": "page_manager",
    "ai-assistant": "page_ai_assistant",
    "admin": "page_admin",
    "guide": "page_guide"
  };
  var normalized = allowed[pageName] ? pageName : "employee";
  var tmpl = HtmlService.createTemplateFromFile(allowed[normalized]);
  var webAppUrl = "";
  try {
    webAppUrl = ScriptApp.getService().getUrl() || "";
  } catch (_e) {}
  var envFast = ConfigService.getEnvironmentFast();
  var demoAllowed = envFast !== "PRODUCTION";
  var defaultDemoEmail = demoAllowed ? ConfigService.getScriptProp("TEST_EMAIL", "imkussumit@gmail.com") : "";

  tmpl.ACTIVE_PAGE = normalized;
  tmpl.APP_TITLE = title || "Allo Innoware Operations";
  tmpl.BOOT_CONFIG_JSON = JSON.stringify({
    activePage: normalized,
    webAppUrl: webAppUrl,
    renderContext: renderContext || "SHEET_UI",
    demoAllowed: demoAllowed,
    defaultDemoEmail: defaultDemoEmail
  });

  return tmpl.evaluate()
    .setTitle(title || "Allo Innoware Operations Platform")
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

function doGet(e) {
  var page = (e && e.parameter && e.parameter.page) ? String(e.parameter.page).toLowerCase() : "employee";
  if (e && e.parameter && String(e.parameter.ping || "") === "1") {
    return ContentService.createTextOutput(JSON.stringify(pingHealthFast()))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return renderPage_(page, "Allo Innoware Operations Platform", "WEBAPP");
}

function bytesToHexBridge_(bytes) {
  var hex = [];
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i];
    if (b < 0) b += 256;
    var h = b.toString(16);
    if (h.length === 1) h = "0" + h;
    hex.push(h);
  }
  return hex.join("");
}

function constantTimeEqualsBridge_(a, b) {
  var sa = String(a || "").trim().toLowerCase();
  var sb = String(b || "").trim().toLowerCase();
  if (!sa || sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function verifyGasRpcBridge_(envelope) {
  var secret = ConfigService.getScriptProp("AI_GATEWAY_SIGNING_SECRET", "");
  if (!secret) return { ok: false, error: "CONFIG_ERROR: Gateway signing secret not configured." };
  var ts = Number(envelope && envelope.ts);
  var nonce = String((envelope && envelope.nonce) || "").trim();
  var method = String((envelope && envelope.rpc_method) || "").trim();
  var payloadJson = String((envelope && envelope.payload_json) !== undefined ? envelope.payload_json : "{}");
  var sig = String((envelope && envelope.sig) || "").trim();

  if (!nonce || !/^[A-Za-z0-9_.:-]{6,96}$/.test(nonce) || !method || !sig || !isFinite(ts)) {
    return { ok: false, error: "UNAUTHORIZED: Malformed RPC bridge authentication metadata." };
  }
  var nowMs = new Date().getTime();
  if (Math.abs(nowMs - ts) > 300000) {
    return { ok: false, error: "UNAUTHORIZED: Expired RPC bridge timestamp." };
  }
  var cache = CacheService.getScriptCache();
  var cacheKey = "RPC_NONCE_" + nonce;
  if (cache.get(cacheKey)) {
    return { ok: false, error: "UNAUTHORIZED: Duplicate RPC nonce rejected." };
  }
  var canonical = String(ts) + "." + nonce + "." + method + "." + payloadJson;
  var expected = bytesToHexBridge_(Utilities.computeHmacSha256Signature(canonical, secret));
  if (!constantTimeEqualsBridge_(expected, sig)) {
    return { ok: false, error: "UNAUTHORIZED: Invalid RPC bridge signature." };
  }
  cache.put(cacheKey, "1", 300);
  return { ok: true, method: method, payloadJson: payloadJson };
}

function getRpcDispatchMap_() {
  return {
    apiGetCurrentUser: apiGetCurrentUser,
    apiGetUserPermissions: apiGetUserPermissions,
    apiVerifySupabaseSession: apiVerifySupabaseSession,
    apiGetSessionDirectory: apiGetSessionDirectory,
    apiSupabaseStatus: apiSupabaseStatus,
    apiSupabaseLogin: apiSupabaseLogin,
    apiSupabaseSignup: apiSupabaseSignup,
    apiGetMyTasks: apiGetMyTasks,
    apiGetMyTaskHistory: apiGetMyTaskHistory,
    apiSubmitCompletion: apiSubmitCompletion,
    apiGetManagerDashboard: apiGetManagerDashboard,
    apiGetPendingReviews: apiGetPendingReviews,
    apiAcknowledgeIssue: apiAcknowledgeIssue,
    apiGetEscalationHistory: apiGetEscalationHistory,
    apiGetSystemHealth: apiGetSystemHealth,
    apiGetConfiguration: apiGetConfiguration,
    apiUpdateConfiguration: apiUpdateConfiguration,
    apiSaveTaskRule: apiSaveTaskRule,
    apiSaveUser: apiSaveUser,
    apiSaveHoliday: apiSaveHoliday,
    apiDeactivateUser: apiDeactivateUser,
    apiReassignEmployeeTasks: apiReassignEmployeeTasks,
    apiRequestException: apiRequestException,
    apiUploadEvidence: apiUploadEvidence,
    apiGetEvidenceForCycle: apiGetEvidenceForCycle,
    apiDecideException: apiDecideException,
    apiGetPendingExceptions: apiGetPendingExceptions,
    apiGetOperationsAnalytics: apiGetOperationsAnalytics,
    apiVerifyBackupIntegrity: apiVerifyBackupIntegrity,
    apiTestBackupRestore: apiTestBackupRestore,
    apiSendDailyManagerDigest: apiSendDailyManagerDigest,
    apiRunSystemCheck: apiRunSystemCheck,
    apiRunSchedulerNow: apiRunSchedulerNow,
    apiReconcileNotification: apiReconcileNotification,
    apiCreateBackup: apiCreateBackup,
    apiRunTestSuite: apiRunTestSuite,
    apiAskManagerAssistant: apiAskManagerAssistant,
    apiGenerateDailyReport: apiGenerateDailyReport,
    apiGenerateWeeklyReport: apiGenerateWeeklyReport,
    apiGetAIProviderStatus: apiGetAIProviderStatus,
    apiGetAIUsage: apiGetAIUsage,
    apiTestAIProvider: apiTestAIProvider,
    apiRunAssistantWorkflow: apiRunAssistantWorkflow,
    apiLogClientActivity: apiLogClientActivity,
    apiGetDeviceActivity: apiGetDeviceActivity,
    apiSeedEvaluatorDemo: apiSeedEvaluatorDemo,
    apiRunFullAutoSetup: apiRunFullAutoSetup
  };
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? String(e.postData.contents) : "{}";
    var envelope = JSON.parse(raw);
    var auth = verifyGasRpcBridge_(envelope);
    if (!auth.ok) {
      return jsonOut_({ success: false, request_id: "RPC-AUTH", data: {}, message: "", error: auth.error });
    }
    var map = getRpcDispatchMap_();
    var fn = map[auth.method];
    if (typeof fn !== "function") {
      return jsonOut_({ success: false, request_id: "RPC-METHOD", data: {}, message: "", error: "NOT_FOUND: Unsupported RPC method." });
    }
    var reqObj = JSON.parse(auth.payloadJson || "{}");
    if (!reqObj || typeof reqObj !== "object" || Array.isArray(reqObj)) {
      reqObj = {};
    }
    if (!reqObj.supabase_token && !reqObj.demo_session_email && !reqObj.explicit_signed_out) {
      var activeEmail = "";
      try { activeEmail = Session.getActiveUser().getEmail() || ""; } catch (_se) {}
      if (!activeEmail && ConfigService.isInterviewerDemoAllowed()) {
        reqObj.demo_session_email = ConfigService.getTestEmail();
      }
    }
    return jsonOut_(fn(reqObj));
  } catch (err) {
    return jsonOut_({
      success: false,
      request_id: "RPC-ERR",
      data: {},
      message: "",
      error: err && err.message ? String(err.message) : "RPC execution error."
    });
  }
}

function openWorkbenchSidebar() {
  var html = renderPage_("employee", "Employee Workbench", "SHEET_UI").setWidth(420);
  SpreadsheetApp.getUi().showSidebar(html);
}

function openEmployeeModal() {
  var html = renderPage_("employee", "Employee Workbench", "SHEET_UI").setWidth(1160).setHeight(760);
  SpreadsheetApp.getUi().showModalDialog(html, "Employee Workbench — Allo Innoware Ops");
}

function openManagerModal() {
  var html = renderPage_("manager", "Manager Operations Dashboard", "SHEET_UI").setWidth(1240).setHeight(800);
  SpreadsheetApp.getUi().showModalDialog(html, "Manager Operations Dashboard — Allo Innoware Ops");
}

function openAIAssistantModal() {
  var html = renderPage_("ai-assistant", "AI Manager Assistant", "SHEET_UI").setWidth(1200).setHeight(780);
  SpreadsheetApp.getUi().showModalDialog(html, "AI Manager Assistant — Allo Innoware Ops");
}

function openAdminConsoleModal() {
  var html = renderPage_("admin", "Admin & System Health Console", "SHEET_UI").setWidth(1240).setHeight(800);
  SpreadsheetApp.getUi().showModalDialog(html, "Admin & System Health Console — Allo Innoware Ops");
}

function openGuideModal() {
  var html = renderPage_("guide", "Platform User Guide", "SHEET_UI").setWidth(1240).setHeight(800);
  SpreadsheetApp.getUi().showModalDialog(html, "Platform User Guide — Allo Innoware Ops");
}

function installDefaultTrigger() {
  return TriggerManager.installOperationalTrigger(5);
}

function seedEvaluatorDemoData() {
  return EvaluatorSeed.seedEvaluatorDemoData(null, "MANUAL_SHEET_SEED");
}

function processOperationalTasks() {
  return Scheduler.runOperationalCycle();
}

function runSystemHealthCheck() {
  return HealthMonitor.runSystemHealthCheck(true);
}

function testGroqConnection() {
  return ApiController.wrap({}, function (_r, actor, reqId) {
    return AIIntelligenceService.testProviderConnection("GROQ", actor, reqId, { allow_fallback: false });
  });
}

function testGeminiConnection() {
  return ApiController.wrap({}, function (_r, actor, reqId) {
    return AIIntelligenceService.testProviderConnection("GEMINI", actor, reqId, { allow_fallback: false });
  });
}

function testHuggingFaceConnection() {
  return ApiController.wrap({}, function (_r, actor, reqId) {
    return AIIntelligenceService.testProviderConnection("HUGGINGFACE", actor, reqId, { allow_fallback: false });
  });
}

function testAllAIProviders() {
  return ApiController.wrap({}, function (_r, actor, reqId) {
    return {
      groq: AIIntelligenceService.testProviderConnection("GROQ", actor, reqId + "-G", { allow_fallback: false }),
      gemini: AIIntelligenceService.testProviderConnection("GEMINI", actor, reqId + "-M", { allow_fallback: false }),
      huggingface: AIIntelligenceService.testProviderConnection("HUGGINGFACE", actor, reqId + "-H", { allow_fallback: false })
    };
  });
}

function getAIProviderHealth() {
  return ApiController.wrap({}, function (_r, actor) {
    return AIController.getAIProviderStatus({}, actor);
  });
}

function getAIUsageStatistics() {
  return ApiController.wrap({}, function (_r, actor) {
    return AIController.getAIUsage({}, actor);
  });
}

function apiGetCurrentUser(req) {
  return ApiController.wrap(req, function (_r, actor) {
    return actor;
  }, { allowUnverifiedPreview: true });
}

function apiGetUserPermissions(req) {
  return ApiController.wrap(req, function (_r, actor) {
    return { role: actor.role, permissions: actor.permissions, verified: actor.verified };
  }, { allowUnverifiedPreview: true });
}

function apiVerifySupabaseSession(req) {
  return ApiController.wrap(req, function (r, actor, reqId) {
    var claims = AuthService.verifySupabaseJwt(r.supabase_token);
    var rec = AuthService.assertAuthorizedUserRecord(claims.email, reqId, "SUPABASE_OAUTH");
    var userObj = actor && actor.verified ? actor : {
      verified: true,
      userId: String(rec.User_ID),
      email: String(rec.Email).toLowerCase(),
      fullName: String(rec.Full_Name || rec.Email),
      role: String(rec.Role || "EMPLOYEE").toUpperCase(),
      active: true,
      identitySource: "SUPABASE_JWT"
    };
    try {
      TelemetryService.recordActivity({
        page_name: "auth",
        action_type: "AUTH_LOGIN",
        target_id: claims.provider || "google",
        status: "SUCCESS",
        details: "Supabase session verified"
      }, userObj);
    } catch (_te) {}
    return {
      jwtVerified: true,
      claims: claims,
      user: userObj
    };
  }, { allowUnverifiedPreview: true });
}

function ensureTriggerAutomatedOnce_() {
  if (ConfigService.getScriptProp("AUTO_TRIGGER_ENSURED_V1", "") === "true") {
    return false;
  }
  if (ConfigService.getEnvironmentFast() === "PRODUCTION") {
    return false;
  }
  try {
    SpreadsheetRepository.preloadAllSheets();
    if (!SpreadsheetRepository.getSheet("Settings", false)) {
      initializeSystem({ seedStarterData: true });
    }
    var trg = TriggerManager.getTriggerStatus();
    if (!trg.installed) {
      TriggerManager.installOperationalTrigger(5);
      Scheduler.runOperationalCycle();
    }
    ConfigService.setScriptProperties({ AUTO_TRIGGER_ENSURED_V1: "true" });
    return true;
  } catch (_e) {
    return false;
  }
}

function apiGetSessionDirectory(req) {
  return ApiController.wrap(req, function (_r, actor) {
    ensureTriggerAutomatedOnce_();
    var demoAllowed = ConfigService.isInterviewerDemoAllowed();
    var users = [];
    if (demoAllowed) {
      var list = UserRepository.listAll();
      for (var i = 0; i < list.length; i++) {
        if (String(list[i].Active).toUpperCase() === "TRUE") {
          users.push({
            email: String(list[i].Email).toLowerCase(),
            fullName: list[i].Full_Name,
            role: list[i].Role
          });
        }
      }
    }
    return {
      user: actor,
      demoModeAllowed: demoAllowed,
      defaultDemoEmail: demoAllowed ? ConfigService.getTestEmail() : "",
      demoUsers: users,
      supabase: AuthService.getSupabasePublicStatus()
    };
  }, { allowUnverifiedPreview: true });
}

function apiSupabaseStatus(req) {
  return ApiController.wrap(req, function () {
    return { supabase: AuthService.getSupabasePublicStatus() };
  }, { allowUnverifiedPreview: true });
}

function apiSupabaseLogin(req) {
  return ApiController.wrap(req, function (r, _actor, reqId) {
    return AuthService.loginWithSupabasePassword(r.email, r.password, reqId);
  }, { allowUnverifiedPreview: true });
}

function apiSupabaseSignup(req) {
  return ApiController.wrap(req, function (r, _actor, reqId) {
    return AuthService.signupWithSupabasePassword(r.email, r.password, reqId);
  }, { allowUnverifiedPreview: true });
}

function apiRenderPage(req) {
  return ApiController.wrap(req, function (r) {
    var page = String((r && r.page) || "employee").toLowerCase();
    var out = renderPage_(page, "Allo Innoware Operations", "SHEET_UI");
    return { html: out.getContent() };
  }, { allowUnverifiedPreview: true });
}

function apiGetMyTasks(req) {
  return ApiController.wrap(req, EmployeeApi.getMyTasks);
}

function apiGetMyTaskHistory(req) {
  return ApiController.wrap(req, EmployeeApi.getMyTaskHistory);
}

function apiSubmitCompletion(req) {
  return ApiController.wrap(req, EmployeeApi.submitCompletion);
}

function apiGetManagerDashboard(req) {
  return ApiController.wrap(req, ManagerApi.getDashboard);
}

function apiGetPendingReviews(req) {
  return ApiController.wrap(req, ManagerApi.getPendingReviews);
}

function apiAcknowledgeIssue(req) {
  return ApiController.wrap(req, ManagerApi.acknowledgeIssue);
}

function apiGetEscalationHistory(req) {
  return ApiController.wrap(req, ManagerApi.getEscalationHistory);
}

function apiGetSystemHealth(req) {
  return ApiController.wrap(req, AdminApi.getSystemHealth);
}

function apiGetConfiguration(req) {
  return ApiController.wrap(req, AdminApi.getConfiguration);
}

function apiUpdateConfiguration(req) {
  return ApiController.wrap(req, AdminApi.updateConfiguration);
}

function apiSaveTaskRule(req) {
  return ApiController.wrap(req, TaskApi.saveTask);
}

function apiSaveUser(req) {
  return ApiController.wrap(req, TaskApi.saveUser);
}

function apiSaveHoliday(req) {
  return ApiController.wrap(req, TaskApi.saveHoliday);
}

function apiDeactivateUser(req) {
  return ApiController.wrap(req, TaskApi.deactivateUser);
}

function apiReassignEmployeeTasks(req) {
  return ApiController.wrap(req, TaskApi.reassignEmployeeTasks);
}

function apiRequestException(req) {
  return ApiController.wrap(req, EmployeeApi.requestException);
}

function apiUploadEvidence(req) {
  return ApiController.wrap(req, EmployeeApi.uploadEvidence);
}

function apiGetEvidenceForCycle(req) {
  return ApiController.wrap(req, EmployeeApi.getEvidenceForCycle);
}

function apiDecideException(req) {
  return ApiController.wrap(req, ManagerApi.decideException);
}

function apiGetPendingExceptions(req) {
  return ApiController.wrap(req, ManagerApi.getPendingExceptions);
}

function apiGetOperationsAnalytics(req) {
  return ApiController.wrap(req, ManagerApi.getOperationsAnalytics);
}

function apiVerifyBackupIntegrity(req) {
  return ApiController.wrap(req, AdminApi.verifyBackupIntegrity);
}

function apiTestBackupRestore(req) {
  return ApiController.wrap(req, AdminApi.testBackupRestore);
}

function apiSendDailyManagerDigest(req) {
  return ApiController.wrap(req, AdminApi.sendDailyManagerDigest);
}

function apiRunSystemCheck(req) {
  return ApiController.wrap(req, AdminApi.runSystemCheck);
}

function apiRunSchedulerNow(req) {
  return ApiController.wrap(req, AdminApi.runSchedulerNow);
}

function apiReconcileNotification(req) {
  return ApiController.wrap(req, AdminApi.reconcileNotification);
}

function apiCreateBackup(req) {
  return ApiController.wrap(req, AdminApi.createBackup);
}

function apiRunTestSuite(req) {
  return ApiController.wrap(req, AdminApi.runTestSuite);
}

function apiAskManagerAssistant(req) {
  return ApiController.wrap(req, AIController.askManagerAssistant);
}

function apiGenerateDailyReport(req) {
  return ApiController.wrap(req, AIController.generateDailyReport);
}

function apiGenerateWeeklyReport(req) {
  return ApiController.wrap(req, AIController.generateWeeklyReport);
}

function apiGetAIProviderStatus(req) {
  return ApiController.wrap(req, AIController.getAIProviderStatus);
}

function apiGetAIUsage(req) {
  return ApiController.wrap(req, AIController.getAIUsage);
}

function apiTestAIProvider(req) {
  return ApiController.wrap(req, AIController.testProvider);
}

function apiRunAssistantWorkflow(req) {
  return ApiController.wrap(req, AssistantApi.runWorkflow);
}

function apiLogClientActivity(req) {
  return ApiController.wrap(req, AssistantApi.logClientActivity, { allowUnverifiedPreview: true });
}

function apiGetDeviceActivity(req) {
  return ApiController.wrap(req, AssistantApi.getDeviceActivity);
}

function apiSeedEvaluatorDemo(req) {
  return ApiController.wrap(req, AdminApi.seedEvaluatorDemo);
}

function apiRunFullAutoSetup(req) {
  return ApiController.wrap(req, AdminApi.runFullAutoSetup);
}
