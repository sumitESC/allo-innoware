var SpreadsheetRepository = (function () {
  var _ssCache = null;
  var _sheetCache = {};
  var _sheetsPreloaded = false;
  var _headersCache = {};
  var _rowsCache = {};
  var _lastRowCache = {};

  var SCHEMAS = {
    Employee_Workbench: [
      "Cycle_ID", "Task_ID", "Task_Name", "Assigned_Employee_ID", "Assigned_Employee_Email",
      "Due_At", "Required_Proof_Type", "Cycle_Status", "Operational_State",
      "Ticket_ID", "Daily_Confirmation", "Proof_Link", "Employee_Note", "Completed_At", "Last_Refreshed_At"
    ],
    Manager_Dashboard: [
      "Metric_Key", "Metric_Label", "Metric_Value", "Detail_Scope", "Last_Refreshed_At"
    ],
    Task_Master: [
      "Task_ID", "Task_Name", "Description", "Assigned_Employee_ID", "Assigned_Employee_Email",
      "Frequency_Value", "Frequency_Unit", "Recurrence_Mode", "First_Due_At", "Due_Time",
      "Timezone", "Required_Proof_Type", "Manager_ID", "Manager_Email", "Leadership_Email",
      "Manager_Alert_Delay_Minutes", "Manager_Acknowledgement_SLA_Minutes", "Resolution_SLA_Minutes",
      "Active", "Created_At", "Updated_At"
    ],
    Users: [
      "User_ID", "Full_Name", "Email", "Role", "Active", "Manager_ID", "Manager_Email", "Created_At", "Updated_At"
    ],
    Task_Cycles: [
      "Cycle_ID", "Task_ID", "Cycle_Number", "Occurrence_Key", "Previous_Cycle_ID", "Next_Cycle_ID",
      "Task_Name", "Assigned_Employee_ID", "Assigned_Employee_Email", "Created_At", "Due_At",
      "Cycle_Status", "Ticket_ID", "Daily_Confirmation", "Proof_Link", "Employee_Note",
      "Submitted_By", "Submitted_At", "Completed_By", "Completed_At",
      "Manager_Acknowledgement_Status", "Manager_Reviewed_By", "Manager_Reviewed_At", "Manager_Comment",
      "Escalation_Status", "Escalation_Reason",
      "Exception_Status", "Exception_ID", "Original_Due_At", "SLA_Paused", "SLA_Paused_At", "SLA_Paused_Minutes",
      "Config_Version", "Config_Snapshot_JSON", "Evidence_ID",
      "Last_Updated_At"
    ],
    Task_Master_Versions: [
      "Version_ID", "Task_ID", "Version_Number", "Config_Snapshot_JSON", "Modified_By", "Modified_At", "Change_Summary"
    ],
    Task_Exceptions: [
      "Exception_ID", "Cycle_ID", "Task_ID", "Exception_Type", "Exception_Status",
      "Requested_By_ID", "Requested_By_Email", "Requested_At", "Reason",
      "Original_Due_At", "Requested_Due_At", "Target_Employee_Email",
      "Reviewed_By_Email", "Decision_At", "Manager_Comment", "Pause_Started_At", "Pause_Ended_At"
    ],
    Evidence_Registry: [
      "Evidence_ID", "Cycle_ID", "Task_ID", "Evidence_Type", "File_ID", "Original_Filename",
      "Mime_Type", "Size_Bytes", "Proof_Url", "Uploaded_By", "Uploaded_At", "Storage_Scope"
    ],
    System_Events: [
      "Event_ID", "Event_Type", "Cycle_ID", "Task_ID", "Timestamp", "Actor_ID", "Actor_Email", "Details_JSON"
    ],
    Backup_History: [
      "Backup_ID", "Timestamp", "Trigger_Type", "Spreadsheet_ID", "Backup_File_ID", "Backup_Name",
      "Backup_Url", "Row_Counts_JSON", "Integrity_Verified", "Created_By", "Restore_Tested_At"
    ],
    Holiday_Calendar: [
      "Holiday_ID", "Date", "Holiday_Name", "Active"
    ],
    Settings: [
      "Setting_Key", "Setting_Value", "Updated_At"
    ],
    Notification_Outbox: [
      "Notification_ID", "Cycle_ID", "Unique_Event_Key", "Notification_Type", "Notification_Priority", "Recipient",
      "Subject", "Notification_Status", "Created_At", "Claimed_At", "Sent_At",
      "Retry_Count", "Last_Error", "Delivery_Reference", "Digest_Batch_ID"
    ],
    Audit_Log: [
      "Audit_ID", "Timestamp", "Actor_ID", "Actor_Email", "Actor_Role", "Action",
      "Task_ID", "Cycle_ID", "Old_Value", "New_Value", "Description", "Request_ID"
    ],
    Execution_Log: [
      "Execution_ID", "Started_At", "Completed_At", "Function_Name", "Execution_Status",
      "Duration_MS", "Cycles_Processed", "Alerts_Sent", "Escalations_Sent", "Errors", "Execution_Summary"
    ],
    Dead_Letter_Log: [
      "Dead_Letter_ID", "Timestamp", "Source_Type", "Reference_ID", "Error_Category",
      "Error_Message", "Payload_Snapshot", "Resolved", "Resolution_Note"
    ],
    AI_Usage_Log: [
      "Request_ID", "Timestamp", "Provider", "Model", "Operation", "Requested_By",
      "Input_Tokens", "Output_Tokens", "Total_Tokens", "Latency_MS",
      "Request_Status", "HTTP_Status", "Fallback_Used", "Error_Category"
    ],
    AI_Reports: [
      "Report_ID", "Report_Type", "Generated_At", "Reporting_Period", "Operational_Snapshot",
      "Provider", "Model", "AI_Summary", "Identified_Risks", "Recommendations", "Generation_Status"
    ],
    Test_Control: [
      "Test_Mode", "Simulated_Now", "Test_Email", "Real_Emails_Enabled",
      "Selected_Test_Case", "Last_Test_Result", "Last_Test_Run"
    ],
    Device_Activity_Log: [
      "Event_ID", "Timestamp", "Device_ID", "User_Email", "User_Role",
      "Device_Type", "OS_Name", "Browser_Name", "Viewport", "Runtime_Env",
      "Page_Name", "Action_Type", "Target_ID", "Status", "Details", "Supabase_Synced"
    ]
  };

  function resetCache() {
    _ssCache = null;
    _sheetCache = {};
    _sheetsPreloaded = false;
    _headersCache = {};
    _rowsCache = {};
    _lastRowCache = {};
  }

  function invalidateSheetCache(sheetName) {
    delete _rowsCache[sheetName];
  }

  function preloadAllSheets() {
    var ss = getSpreadsheet();
    var all = ss.getSheets();
    _sheetCache = {};
    for (var i = 0; i < all.length; i++) {
      _sheetCache[all[i].getName()] = all[i];
    }
    _sheetsPreloaded = true;
    return all.length;
  }

  function getSpreadsheet() {
    if (_ssCache) return _ssCache;
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      _ssCache = active;
      return _ssCache;
    }
    var id = ConfigService.getSpreadsheetId();
    _ssCache = SpreadsheetApp.openById(id);
    return _ssCache;
  }

  function getSheet(sheetName, createIfMissing) {
    if (_sheetCache[sheetName]) return _sheetCache[sheetName];
    var ss = getSpreadsheet();
    var sheet = _sheetsPreloaded ? null : ss.getSheetByName(sheetName);
    if (!sheet && createIfMissing) {
      sheet = ss.insertSheet(sheetName);
      sheet._newlyInserted = true;
      delete _headersCache[sheetName];
      delete _rowsCache[sheetName];
      _lastRowCache[sheetName] = 0;
    }
    if (sheet) _sheetCache[sheetName] = sheet;
    return sheet;
  }

  function getCachedHeaders(sheetName, sheet) {
    if (_headersCache[sheetName] && _headersCache[sheetName].length > 0) {
      return _headersCache[sheetName];
    }
    var lastCol = sheet.getLastColumn();
    if (lastCol === 0) return [];
    var headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || "").trim();
    });
    _headersCache[sheetName] = headers;
    return headers;
  }

  var UI_FREEZE_SHEETS = {
    Employee_Workbench: true,
    Manager_Dashboard: true,
    Task_Cycles: true
  };

  function ensureSheetSchema(sheetName) {
    var headers = SCHEMAS[sheetName];
    if (!headers) throw new Error("SCHEMA_ERROR: Unknown sheet " + sheetName);
    var sheet = getSheet(sheetName, true);
    if (sheet._newlyInserted) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (UI_FREEZE_SHEETS[sheetName]) {
        sheet.setFrozenRows(1);
      }
      sheet._newlyInserted = false;
      _headersCache[sheetName] = headers.slice();
      _rowsCache[sheetName] = [];
      _lastRowCache[sheetName] = 1;
      return { created: true, headersAdded: headers.length };
    }
    var lastCol = sheet.getLastColumn();
    var lastRow = sheet.getLastRow();
    if (lastRow === 0 || lastCol === 0) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      if (UI_FREEZE_SHEETS[sheetName]) {
        sheet.setFrozenRows(1);
      }
      _headersCache[sheetName] = headers.slice();
      _rowsCache[sheetName] = [];
      _lastRowCache[sheetName] = 1;
      return { created: true, headersAdded: headers.length };
    }
    _lastRowCache[sheetName] = lastRow;
    var existing = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
      return String(h || "").trim();
    });
    var missing = [];
    for (var i = 0; i < headers.length; i++) {
      if (existing.indexOf(headers[i]) === -1) {
        missing.push(headers[i]);
      }
    }
    if (missing.length > 0) {
      sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
      existing = existing.concat(missing);
      invalidateSheetCache(sheetName);
    }
    _headersCache[sheetName] = existing;
    return { created: false, headersAdded: missing.length };
  }

  function ensureAllSchemasFast(opts) {
    var o = opts || {};
    var ss = getSpreadsheet();
    preloadAllSheets();
    var sheetNames = Object.keys(SCHEMAS);
    var ssId = ss && ss.getId ? String(ss.getId()) : "";
    var expectedSig = sheetNames.length + "_v2:" + ssId;
    var savedSig = ConfigService.getScriptProp("INIT_SCHEMA_SIG", "");

    var missingAny = false;
    for (var m = 0; m < sheetNames.length; m++) {
      if (!_sheetCache[sheetNames[m]]) {
        missingAny = true;
        break;
      }
    }

    if (!missingAny && !o.verifyHeaders && savedSig === expectedSig) {
      return { ok: true, fastSkipped: true, total: sheetNames.length, created: 0 };
    }

    var created = 0;
    for (var i = 0; i < sheetNames.length; i++) {
      if (o.deadlineMs && new Date().getTime() > o.deadlineMs) {
        return {
          ok: false,
          partial: true,
          completedCount: i,
          total: sheetNames.length,
          created: created,
          nextSheet: sheetNames[i]
        };
      }
      var res = ensureSheetSchema(sheetNames[i]);
      if (res.created) created++;
    }

    if (ssId) {
      try {
        ConfigService.setScriptProperties({ INIT_SCHEMA_SIG: expectedSig });
      } catch (_e) {}
    }
    return { ok: true, fastSkipped: false, total: sheetNames.length, created: created };
  }

  function validateSheetHeaders(sheetName) {
    var expected = SCHEMAS[sheetName];
    if (!expected) return { ok: false, error: "Unknown schema: " + sheetName };
    var sheet = getSheet(sheetName, false);
    if (!sheet) return { ok: false, error: "Missing sheet: " + sheetName };
    if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
      return { ok: false, error: "Empty header row in " + sheetName };
    }
    var actual = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0].map(function (v) {
      return String(v || "").trim();
    });
    var missing = [];
    for (var i = 0; i < expected.length; i++) {
      if (actual.indexOf(expected[i]) === -1) missing.push(expected[i]);
    }
    if (missing.length > 0) {
      return { ok: false, error: "Missing columns in " + sheetName + ": " + missing.join(", ") };
    }
    return { ok: true, headers: actual };
  }

  function readAllObjects(sheetName) {
    if (_rowsCache[sheetName]) {
      return _rowsCache[sheetName].slice();
    }
    var sheet = getSheet(sheetName, false);
    if (!sheet) throw new Error("SHEET_MISSING: " + sheetName);
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 1 || lastCol === 0) {
      if (lastRow === 1 && lastCol > 0) {
        getCachedHeaders(sheetName, sheet);
      }
      _lastRowCache[sheetName] = lastRow;
      _rowsCache[sheetName] = [];
      return [];
    }
    _lastRowCache[sheetName] = lastRow;
    var data = sheet.getRange(1, 1, lastRow, lastCol).getValues();
    var headers = data[0].map(function (h) { return String(h || "").trim(); });
    _headersCache[sheetName] = headers;
    var dateTz = ConfigService.getScriptProp("SYSTEM_TIMEZONE", "Asia/Kolkata") || "Asia/Kolkata";
    var out = [];
    for (var r = 1; r < data.length; r++) {
      var row = data[r];
      var empty = true;
      var obj = { _rowIndex: r + 1 };
      for (var c = 0; c < headers.length; c++) {
        var key = headers[c];
        if (!key) continue;
        var val = row[c];
        if (val !== "" && val !== null && val !== undefined) empty = false;
        obj[key] = val instanceof Date ? TimeUtils.formatIsoWithOffset(val, dateTz) : val;
      }
      if (!empty) out.push(obj);
    }
    _rowsCache[sheetName] = out;
    return out.slice();
  }

  function appendObjects(sheetName, objects) {
    if (!objects || objects.length === 0) return 0;
    var sheet = getSheet(sheetName, false);
    if (!sheet) throw new Error("SHEET_MISSING: " + sheetName);
    var headers = getCachedHeaders(sheetName, sheet);
    var rows = objects.map(function (obj) {
      return headers.map(function (h) {
        var val = obj[h];
        return val === undefined || val === null ? "" : val;
      });
    });
    var startRow = (_lastRowCache[sheetName] && _lastRowCache[sheetName] >= 1)
      ? Math.max(2, _lastRowCache[sheetName] + 1)
      : Math.max(2, sheet.getLastRow() + 1);
    sheet.getRange(startRow, 1, rows.length, headers.length).setValues(rows);
    _lastRowCache[sheetName] = startRow + rows.length - 1;
    invalidateSheetCache(sheetName);
    return rows.length;
  }

  function updateRowByIndex(sheetName, rowIndex, patchObj) {
    var sheet = getSheet(sheetName, false);
    if (!sheet) throw new Error("SHEET_MISSING: " + sheetName);
    var headers = getCachedHeaders(sheetName, sheet);
    var lastCol = headers.length;
    var currentRow = sheet.getRange(rowIndex, 1, 1, lastCol).getValues()[0];
    var updated = false;
    for (var c = 0; c < headers.length; c++) {
      var h = headers[c];
      if (Object.prototype.hasOwnProperty.call(patchObj, h)) {
        currentRow[c] = patchObj[h] === undefined || patchObj[h] === null ? "" : patchObj[h];
        updated = true;
      }
    }
    if (updated) {
      sheet.getRange(rowIndex, 1, 1, lastCol).setValues([currentRow]);
      invalidateSheetCache(sheetName);
    }
    return updated;
  }

  function upsertRowByKey(sheetName, keyField, keyVal, obj) {
    var rows = readAllObjects(sheetName);
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i][keyField]) === String(keyVal)) {
        updateRowByIndex(sheetName, rows[i]._rowIndex, obj);
        return { action: "UPDATED", rowIndex: rows[i]._rowIndex };
      }
    }
    appendObjects(sheetName, [obj]);
    return { action: "INSERTED" };
  }

  function replaceProjectionRows(sheetName, objects) {
    if (sheetName !== "Employee_Workbench" && sheetName !== "Manager_Dashboard") {
      throw new Error("SECURITY_ERROR: Cannot bulk-clear canonical sheet " + sheetName);
    }
    var sheet = getSheet(sheetName, true);
    if (!_headersCache[sheetName] || _headersCache[sheetName].length === 0) {
      ensureSheetSchema(sheetName);
    }
    var headers = SCHEMAS[sheetName];
    var lastRow = (_lastRowCache[sheetName] !== undefined) ? _lastRowCache[sheetName] : sheet.getLastRow();
    if (lastRow > 1) {
      sheet.getRange(2, 1, lastRow - 1, Math.max(sheet.getLastColumn(), headers.length)).clearContent();
    }
    if (objects && objects.length > 0) {
      var rows = objects.map(function (obj) {
        return headers.map(function (h) {
          var v = obj[h];
          return v === undefined || v === null ? "" : v;
        });
      });
      sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
    }
    _lastRowCache[sheetName] = objects && objects.length > 0 ? (1 + objects.length) : 1;
    invalidateSheetCache(sheetName);
    return objects ? objects.length : 0;
  }

  return {
    SCHEMAS: SCHEMAS,
    resetCache: resetCache,
    preloadAllSheets: preloadAllSheets,
    getSpreadsheet: getSpreadsheet,
    getSheet: getSheet,
    ensureSheetSchema: ensureSheetSchema,
    ensureAllSchemasFast: ensureAllSchemasFast,
    validateSheetHeaders: validateSheetHeaders,
    readAllObjects: readAllObjects,
    appendObjects: appendObjects,
    updateRowByIndex: updateRowByIndex,
    upsertRowByKey: upsertRowByKey,
    replaceProjectionRows: replaceProjectionRows
  };
})();
