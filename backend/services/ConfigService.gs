var ConfigService = (function () {
  var DEFAULTS = {
    APP_ENV: "DEVELOPMENT",
    SYSTEM_TIMEZONE: "Asia/Kolkata",
    WORKING_DAYS: "MON,TUE,WED,THU,FRI",
    DEFAULT_DUE_TIME: "17:00",
    DEFAULT_MANAGER_ALERT_DELAY: "15",
    DEFAULT_MANAGER_ACK_SLA: "120",
    DEFAULT_RESOLUTION_SLA: "10:00",
    AI_ENABLED: "true",
    AI_ROUTING_MODE: "TASK_BASED",
    AI_DAILY_REQUEST_BUDGET: "200",
    AI_CACHE_TTL_SECONDS: "300",
    GROQ_ENABLED: "true",
    GEMINI_ENABLED: "true",
    HUGGINGFACE_ENABLED: "true",
    ENABLE_MANAGER_DIGEST: "false",
    TEST_MODE: "true",
    ALLOW_INTERVIEWER_DEMO: "true",
    TEST_EMAIL: "imkussumit@gmail.com",
    REAL_EMAILS_ENABLED: "false",
    LAST_SUCCESSFUL_SCHEDULER_RUN: ""
  };

  function getScriptProp(key, fallback) {
    try {
      var val = PropertiesService.getScriptProperties().getProperty(key);
      return val !== null && val !== undefined && val !== "" ? val : (fallback || "");
    } catch (_e) {
      return fallback || "";
    }
  }

  function setScriptProperties(map) {
    var allowed = [
      "SPREADSHEET_ID", "PROD_SPREADSHEET_ID", "DEV_SPREADSHEET_ID", "TEST_SPREADSHEET_ID",
      "APP_ENV", "AI_GATEWAY_URL", "AI_GATEWAY_SIGNING_SECRET", "SYSTEM_TIMEZONE",
      "EVIDENCE_DRIVE_FOLDER_ID", "BACKUP_DRIVE_FOLDER_ID", "INIT_SCHEMA_SIG", "AUTO_TRIGGER_ENSURED_V1",
      "SUPABASE_URL", "SUPABASE_JWT_SECRET", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_ANON_KEY"
    ];
    var clean = {};
    for (var i = 0; i < allowed.length; i++) {
      var k = allowed[i];
      if (map[k] !== undefined && map[k] !== null) {
        clean[k] = String(map[k]).trim();
      }
    }
    PropertiesService.getScriptProperties().setProperties(clean, false);
  }

  var _resolvingEnv = false;

  function getEnvironmentFast() {
    var fromProp = getScriptProp("APP_ENV", "");
    var np = String(fromProp || "DEVELOPMENT").toUpperCase();
    return ["DEVELOPMENT", "TESTING", "PRODUCTION"].indexOf(np) === -1 ? "DEVELOPMENT" : np;
  }

  function getEnvironment() {
    var fromProp = getScriptProp("APP_ENV", "");
    if (fromProp) {
      var np = String(fromProp).toUpperCase();
      return ["DEVELOPMENT", "TESTING", "PRODUCTION"].indexOf(np) === -1 ? "DEVELOPMENT" : np;
    }
    if (_resolvingEnv) return "DEVELOPMENT";
    _resolvingEnv = true;
    try {
      var raw = getSetting("APP_ENV", "DEVELOPMENT");
      var norm = String(raw || "DEVELOPMENT").toUpperCase();
      return ["DEVELOPMENT", "TESTING", "PRODUCTION"].indexOf(norm) === -1 ? "DEVELOPMENT" : norm;
    } finally {
      _resolvingEnv = false;
    }
  }

  function getSpreadsheetId() {
    var env = getEnvironment();
    var propId = getScriptProp("SPREADSHEET_ID", "");
    var prodId = getScriptProp("PROD_SPREADSHEET_ID", "");

    if (env !== "PRODUCTION" && prodId && propId && prodId === propId) {
      throw new Error("ISOLATION_VIOLATION: " + env + " environment cannot target PROD_SPREADSHEET_ID.");
    }
    if (propId) return propId;
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) {
      if (env !== "PRODUCTION" && prodId && active.getId() === prodId) {
        throw new Error("ISOLATION_VIOLATION: " + env + " runtime cannot open PROD_SPREADSHEET_ID.");
      }
      return active.getId();
    }
    throw new Error("CONFIG_ERROR: SPREADSHEET_ID is not configured in ScriptProperties.");
  }

  var _readingSettings = false;

  function getAllSettings() {
    var map = {};
    for (var k in DEFAULTS) {
      if (Object.prototype.hasOwnProperty.call(DEFAULTS, k)) {
        map[k] = DEFAULTS[k];
      }
    }
    map.SPREADSHEET_ID = getScriptProp("SPREADSHEET_ID", map.SPREADSHEET_ID || "");
    map.SYSTEM_TIMEZONE = getScriptProp("SYSTEM_TIMEZONE", map.SYSTEM_TIMEZONE || "Asia/Kolkata");
    map.APP_ENV = getScriptProp("APP_ENV", map.APP_ENV || "DEVELOPMENT").toUpperCase();
    if (_readingSettings) return map;
    _readingSettings = true;
    try {
      var rows = SpreadsheetRepository.readAllObjects("Settings");
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        if (r.Setting_Key) {
          map[String(r.Setting_Key).trim()] = r.Setting_Value !== undefined ? String(r.Setting_Value) : "";
        }
      }
    } catch (_e) {
    } finally {
      _readingSettings = false;
    }
    map.SPREADSHEET_ID = getScriptProp("SPREADSHEET_ID", map.SPREADSHEET_ID || "");
    map.SYSTEM_TIMEZONE = getScriptProp("SYSTEM_TIMEZONE", map.SYSTEM_TIMEZONE || "Asia/Kolkata");
    map.APP_ENV = getScriptProp("APP_ENV", map.APP_ENV || "DEVELOPMENT").toUpperCase();
    return map;
  }

  function getSetting(key, fallback) {
    var all = getAllSettings();
    if (Object.prototype.hasOwnProperty.call(all, key) && all[key] !== "") {
      return all[key];
    }
    return fallback !== undefined ? fallback : "";
  }

  function getBool(key, fallback) {
    var val = String(getSetting(key, fallback ? "true" : "false")).toLowerCase();
    return val === "true" || val === "1" || val === "yes";
  }

  function getInt(key, fallback) {
    var n = parseInt(getSetting(key, String(fallback || 0)), 10);
    return isNaN(n) ? (fallback || 0) : n;
  }

  function updateSetting(key, value) {
    var forbidden = ["GROQ_API_KEY", "GEMINI_API_KEY", "HUGGINGFACE_API_TOKEN", "INTERNAL_GATEWAY_SECRET", "AI_GATEWAY_SIGNING_SECRET"];
    if (forbidden.indexOf(String(key).toUpperCase()) !== -1) {
      throw new Error("SECURITY_VIOLATION: Secrets must never be stored in Settings sheet.");
    }
    SpreadsheetRepository.upsertRowByKey("Settings", "Setting_Key", key, {
      Setting_Key: key,
      Setting_Value: String(value),
      Updated_At: TimeUtils.nowIso()
    });
  }

  function isTestMode() {
    if (getEnvironment() === "TESTING") return true;
    return getBool("TEST_MODE", true);
  }

  function isInterviewerDemoAllowed() {
    if (getEnvironment() === "PRODUCTION") return false;
    return isTestMode() && getBool("ALLOW_INTERVIEWER_DEMO", true);
  }

  function getTestEmail() {
    return getSetting("TEST_EMAIL", "imkussumit@gmail.com");
  }

  function isRealEmailsEnabled() {
    if (getEnvironment() !== "PRODUCTION") return false;
    return !isTestMode() && getBool("REAL_EMAILS_ENABLED", false);
  }

  function getGatewayConfig() {
    return {
      url: getScriptProp("AI_GATEWAY_URL", ""),
      secret: getScriptProp("AI_GATEWAY_SIGNING_SECRET", "")
    };
  }

  function getSupabaseConfig() {
    return {
      url: getScriptProp("SUPABASE_URL", "").replace(/\/+$/, ""),
      jwtSecret: getScriptProp("SUPABASE_JWT_SECRET", ""),
      apiKey: getScriptProp("SUPABASE_SERVICE_ROLE_KEY", getScriptProp("SUPABASE_ANON_KEY", ""))
    };
  }

  return {
    DEFAULTS: DEFAULTS,
    getScriptProp: getScriptProp,
    setScriptProperties: setScriptProperties,
    getEnvironmentFast: getEnvironmentFast,
    getEnvironment: getEnvironment,
    getSpreadsheetId: getSpreadsheetId,
    getAllSettings: getAllSettings,
    getSetting: getSetting,
    getBool: getBool,
    getInt: getInt,
    updateSetting: updateSetting,
    isTestMode: isTestMode,
    isInterviewerDemoAllowed: isInterviewerDemoAllowed,
    getTestEmail: getTestEmail,
    isRealEmailsEnabled: isRealEmailsEnabled,
    getGatewayConfig: getGatewayConfig,
    getSupabaseConfig: getSupabaseConfig
  };
})();
