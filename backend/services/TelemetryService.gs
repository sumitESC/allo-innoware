var TelemetryService = (function () {
  function sanitizeStr(val, maxLen) {
    return HtmlSanitizer.sanitizePlainText(String(val || ""), maxLen || 160);
  }

  function supabaseHeaders(apiKey, extra) {
    var h = {
      "apikey": apiKey,
      "Authorization": "Bearer " + apiKey,
      "Content-Type": "application/json"
    };
    if (extra) {
      for (var k in extra) {
        if (Object.prototype.hasOwnProperty.call(extra, k)) h[k] = extra[k];
      }
    }
    return h;
  }

  function syncToSupabase(record) {
    var cfg = ConfigService.getSupabaseConfig();
    if (!cfg.url || !cfg.apiKey) {
      return { synced: false, reason: "SUPABASE_NOT_CONFIGURED" };
    }
    try {
      var deviceBody = {
        device_id: record.Device_ID,
        last_seen_at: record.Timestamp,
        last_user_email: record.User_Email,
        last_user_role: record.User_Role,
        auth_source: record.Auth_Source || "",
        device_type: record.Device_Type,
        os_name: record.OS_Name,
        browser_name: record.Browser_Name,
        viewport: record.Viewport,
        timezone: record.Timezone || "",
        language: record.Language || "",
        runtime_env: record.Runtime_Env,
        user_agent: record.User_Agent || ""
      };
      var devRes = UrlFetchApp.fetch(
        cfg.url + "/rest/v1/app_device_sessions?on_conflict=device_id",
        {
          method: "post",
          muteHttpExceptions: true,
          headers: supabaseHeaders(cfg.apiKey, {
            "Prefer": "resolution=merge-duplicates,return=minimal"
          }),
          payload: JSON.stringify(deviceBody)
        }
      );
      var dc = devRes.getResponseCode();
      if (dc >= 400) {
        return { synced: false, reason: "HTTP_" + dc + ": " + String(devRes.getContentText() || "").slice(0, 140) };
      }

      var logBody = {
        device_id: record.Device_ID,
        user_email: record.User_Email,
        user_role: record.User_Role,
        page_name: record.Page_Name,
        action_type: record.Action_Type,
        target_id: record.Target_ID,
        status: record.Status,
        details: record.Details,
        runtime_env: record.Runtime_Env
      };
      var actRes = UrlFetchApp.fetch(
        cfg.url + "/rest/v1/app_activity_logs",
        {
          method: "post",
          muteHttpExceptions: true,
          headers: supabaseHeaders(cfg.apiKey, { "Prefer": "return=minimal" }),
          payload: JSON.stringify(logBody)
        }
      );
      var ac = actRes.getResponseCode();
      if (ac >= 400) {
        return { synced: false, reason: "HTTP_" + ac };
      }
      return { synced: true, reason: "OK" };
    } catch (err) {
      return { synced: false, reason: sanitizeStr(err && err.message ? err.message : String(err), 140) };
    }
  }

  function recordActivity(reqObj, actor) {
    var dev = InputValidator.ensureObject(reqObj.device || {});
    var nowIso = TimeUtils.nowIso();
    var devId = sanitizeStr(dev.device_id || reqObj.device_id || "DEV-SERVER", 64);
    var rec = {
      Event_ID: "ACT-" + String(Utilities.getUuid()).slice(0, 10).toUpperCase(),
      Timestamp: nowIso,
      Device_ID: devId,
      User_Email: actor && actor.verified ? actor.email : sanitizeStr(actor && actor.email ? actor.email : "anonymous", 120),
      User_Role: actor && actor.role ? actor.role : "NONE",
      Auth_Source: actor && actor.identitySource ? actor.identitySource : "",
      Device_Type: sanitizeStr(dev.device_type || "Server/API", 32),
      OS_Name: sanitizeStr(dev.os_name || "Server", 32),
      Browser_Name: sanitizeStr(dev.browser_name || "AppsScript", 48),
      Viewport: sanitizeStr(dev.viewport || "-", 24),
      Timezone: sanitizeStr(dev.timezone || TimeUtils.getTimezone(), 48),
      Language: sanitizeStr(dev.language || "en", 24),
      Runtime_Env: sanitizeStr(dev.runtime_env || ConfigService.getEnvironment(), 32),
      User_Agent: sanitizeStr(dev.user_agent || "", 220),
      Page_Name: sanitizeStr(reqObj.page_name || "", 40),
      Action_Type: sanitizeStr(reqObj.action_type || "PAGE_OPEN", 48).toUpperCase(),
      Target_ID: sanitizeStr(reqObj.target_id || "", 80),
      Status: sanitizeStr(reqObj.status || "SUCCESS", 24).toUpperCase(),
      Details: sanitizeStr(reqObj.details || "", 240),
      Supabase_Synced: "FALSE"
    };

    var sbSync = { synced: false, reason: "SKIPPED" };
    if (!reqObj.skipSupabaseSync) {
      sbSync = syncToSupabase(rec);
    }
    rec.Supabase_Synced = sbSync.synced ? "TRUE" : "FALSE";

    try {
      SpreadsheetRepository.appendObjects("Device_Activity_Log", [rec]);
    } catch (_e) {}

    return {
      logged: true,
      eventId: rec.Event_ID,
      deviceId: rec.Device_ID,
      supabaseSynced: sbSync.synced,
      supabaseStatus: sbSync.reason
    };
  }

  function listDeviceTelemetry(actor) {
    AccessControl.requirePermission(actor, "VIEW_SYSTEM_HEALTH");
    var cfg = ConfigService.getSupabaseConfig();
    var sheetRows = [];
    try {
      sheetRows = SpreadsheetRepository.readAllObjects("Device_Activity_Log").slice(-80).reverse();
    } catch (_e) {}

    var sbDevices = [];
    var sbLogs = [];
    var supabaseTablesReady = false;
    var supabaseMessage = cfg.url ? "Configured" : "Not configured";

    if (cfg.url && cfg.apiKey) {
      try {
        var devRes = UrlFetchApp.fetch(
          cfg.url + "/rest/v1/app_device_sessions?select=*&order=last_seen_at.desc&limit=50",
          { method: "get", muteHttpExceptions: true, headers: supabaseHeaders(cfg.apiKey) }
        );
        var actRes = UrlFetchApp.fetch(
          cfg.url + "/rest/v1/app_activity_logs?select=*&order=created_at.desc&limit=80",
          { method: "get", muteHttpExceptions: true, headers: supabaseHeaders(cfg.apiKey) }
        );
        if (devRes.getResponseCode() === 200 && actRes.getResponseCode() === 200) {
          sbDevices = JSON.parse(devRes.getContentText() || "[]");
          sbLogs = JSON.parse(actRes.getContentText() || "[]");
          supabaseTablesReady = true;
          supabaseMessage = "Live Supabase sync active";
        } else {
          var errTxt = String(devRes.getContentText() || actRes.getContentText() || "");
          supabaseMessage = errTxt.indexOf("PGRST205") !== -1
            ? "Run supabase/schema.sql in Supabase SQL Editor to create app_device_sessions & app_activity_logs"
            : ("Supabase HTTP " + devRes.getResponseCode());
        }
      } catch (err) {
        supabaseMessage = sanitizeStr(err && err.message ? err.message : String(err), 140);
      }
    }

    var devices = sbDevices.length > 0 ? sbDevices : deriveDevicesFromSheet(sheetRows);
    var activities = sbLogs.length > 0 ? sbLogs : sheetRows.map(function (r) {
      return {
        created_at: r.Timestamp,
        device_id: r.Device_ID,
        user_email: r.User_Email,
        user_role: r.User_Role,
        page_name: r.Page_Name,
        action_type: r.Action_Type,
        target_id: r.Target_ID,
        status: r.Status,
        details: r.Details,
        runtime_env: r.Runtime_Env
      };
    });

    return {
      supabaseConfigured: Boolean(cfg.url && cfg.apiKey),
      supabaseTablesReady: supabaseTablesReady,
      supabaseMessage: supabaseMessage,
      devices: devices,
      activities: activities
    };
  }

  function deriveDevicesFromSheet(rows) {
    var byDev = {};
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var id = r.Device_ID || "UNKNOWN";
      if (!byDev[id]) {
        byDev[id] = {
          device_id: id,
          last_seen_at: r.Timestamp,
          last_user_email: r.User_Email,
          last_user_role: r.User_Role,
          device_type: r.Device_Type,
          os_name: r.OS_Name,
          browser_name: r.Browser_Name,
          viewport: r.Viewport,
          runtime_env: r.Runtime_Env,
          visit_count: 1
        };
      } else {
        byDev[id].visit_count++;
      }
    }
    return Object.keys(byDev).map(function (k) { return byDev[k]; });
  }

  return {
    recordActivity: recordActivity,
    listDeviceTelemetry: listDeviceTelemetry
  };
})();
