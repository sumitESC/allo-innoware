const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

function createGasContext(options = {}) {
  const spreadsheetId = options.spreadsheetId || "TEST_SS_001";
  const scriptPropsStore = Object.assign(
    {
      SPREADSHEET_ID: spreadsheetId,
      APP_ENV: options.appEnv || "DEVELOPMENT",
      SYSTEM_TIMEZONE: "Asia/Kolkata",
      AI_GATEWAY_URL: options.gatewayUrl || "https://allo-ai-gateway.kingsumit96165550356.workers.dev",
      AI_GATEWAY_SIGNING_SECRET: options.gatewaySecret || "test-secret"
    },
    options.scriptProperties || {}
  );

  const scriptCacheMap = new Map();
  let lockHeld = false;
  let triggers = [];
  let activeEmail = options.activeEmail !== undefined ? options.activeEmail : "imkussumit@gmail.com";
  let scriptTimezone = options.scriptTimezone || "Asia/Kolkata";
  let mailQuota = options.mailQuota !== undefined ? options.mailQuota : 100;
  const mailOutbox = [];
  const copies = [];
  const driveFolders = new Map();
  const driveFiles = new Map();
  const spreadsheetsRegistry = new Map();

  function makeSheet(name, initialGrid) {
    const grid = initialGrid ? initialGrid.map((r) => r.slice()) : [];
    const sheetObj = {
      _name: name,
      _grid: grid,
      getName: () => name,
      getLastRow: () => grid.length,
      getLastColumn: () => (grid[0] ? grid[0].length : 0),
      setFrozenRows: () => {},
      getRange: (row, col, numRows = 1, numCols = 1) => ({
        getSheet: () => sheetObj,
        getRow: () => row,
        getColumn: () => col,
        getValues: () => {
          const out = [];
          for (let r = 0; r < numRows; r++) {
            const rowArr = [];
            const src = grid[row - 1 + r] || [];
            for (let c = 0; c < numCols; c++) {
              const v = src[col - 1 + c];
              rowArr.push(v === undefined ? "" : v);
            }
            out.push(rowArr);
          }
          return out;
        },
        setValues: (values) => {
          for (let r = 0; r < values.length; r++) {
            const targetIdx = row - 1 + r;
            while (grid.length <= targetIdx) grid.push([]);
            for (let c = 0; c < values[r].length; c++) {
              grid[targetIdx][col - 1 + c] = values[r][c];
            }
          }
        },
        clearContent: () => {
          for (let r = 0; r < numRows; r++) {
            const targetIdx = row - 1 + r;
            if (grid[targetIdx]) {
              for (let c = 0; c < numCols; c++) {
                grid[targetIdx][col - 1 + c] = "";
              }
            }
          }
          while (grid.length > 0 && grid[grid.length - 1].every((v) => v === "" || v === undefined || v === null)) {
            grid.pop();
          }
        },
        setFontWeight: function () { return this; },
        setBackground: function () { return this; }
      })
    };
    return sheetObj;
  }

  function makeSpreadsheet(id, ssName) {
    const sheets = new Map();
    let ssTz = options.spreadsheetTimezone || "Asia/Kolkata";
    let activeSheet = null;
    const ssObj = {
      _sheets: sheets,
      getId: () => id,
      getName: () => ssName,
      getUrl: () => `https://docs.google.com/spreadsheets/d/${id}/edit`,
      getSpreadsheetTimeZone: () => ssTz,
      setSpreadsheetTimeZone: (tz) => { ssTz = tz; },
      toast: () => {},
      getSheetByName: (n) => sheets.get(n) || null,
      getSheets: () => Array.from(sheets.values()),
      setActiveSheet: (s) => { activeSheet = s; return s; },
      moveActiveSheet: (pos) => {
        if (!activeSheet) return;
        const arr = Array.from(sheets.entries()).filter(([k]) => k !== activeSheet.getName());
        const idx = Math.max(0, Math.min(arr.length, pos - 1));
        arr.splice(idx, 0, [activeSheet.getName(), activeSheet]);
        sheets.clear();
        for (const [k, v] of arr) sheets.set(k, v);
      },
      deleteSheet: (s) => {
        if (s && s.getName) sheets.delete(s.getName());
      },
      insertSheet: (n) => {
        const s = makeSheet(n);
        sheets.set(n, s);
        return s;
      },
      copy: (newName) => {
        const copyId = `BACKUP_${copies.length + 1}`;
        const cloned = makeSpreadsheet(copyId, newName);
        for (const [k, sh] of sheets.entries()) {
          cloned._sheets.set(k, makeSheet(k, sh._grid));
        }
        copies.push(cloned);
        spreadsheetsRegistry.set(copyId, cloned);
        return cloned;
      }
    };
    spreadsheetsRegistry.set(id, ssObj);
    return ssObj;
  }

  const mainSs = makeSpreadsheet(spreadsheetId, "Allo Innoware Operations");

  function makeFolder(folderId, name) {
    let access = "PRIVATE";
    let perm = "NONE";
    const filesInFolder = [];
    const folder = {
      getId: () => folderId,
      getName: () => name,
      setSharing: (a, p) => { access = a; perm = p; },
      getSharingAccess: () => access,
      getSharingPermission: () => perm,
      createFile: (blob) => {
        const fileId = `DRVFILE-${driveFiles.size + 1}`;
        let fAccess = "PRIVATE";
        let fPerm = "NONE";
        const fileObj = {
          getId: () => fileId,
          getName: () => blob.name,
          getMimeType: () => blob.mimeType,
          getSize: () => blob.bytes.length,
          setSharing: (a, p) => { fAccess = a; fPerm = p; },
          getSharingAccess: () => fAccess,
          getSharingPermission: () => fPerm
        };
        driveFiles.set(fileId, fileObj);
        filesInFolder.push(fileObj);
        return fileObj;
      }
    };
    driveFolders.set(folderId, folder);
    return folder;
  }

  function formatDateTz(date, tz, pattern) {
    const d = date instanceof Date ? date : new Date(date);
    const zone = tz || "Asia/Kolkata";
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      weekday: "short"
    }).formatToParts(d);

    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const hr = map.hour === "24" ? "00" : map.hour;
    const offsetStr = zone === "Asia/Kolkata" ? "+05:30" : "Z";

    if (pattern === "yyyy-MM-dd") return `${map.year}-${map.month}-${map.day}`;
    if (pattern === "yyyy-MM-dd HH:mm") return `${map.year}-${map.month}-${map.day} ${hr}:${map.minute}`;
    if (pattern === "yyyyMMdd_HHmmss") return `${map.year}${map.month}${map.day}_${hr}${map.minute}${map.second}`;
    if (pattern === "EEE") return map.weekday;
    return `${map.year}-${map.month}-${map.day}T${hr}:${map.minute}:${map.second}${offsetStr}`;
  }

  function parseDateTz(str, tz) {
    const s = String(str).trim();
    const offset = (tz || "Asia/Kolkata") === "Asia/Kolkata" ? "+05:30" : "Z";
    const iso = s.replace(" ", "T") + (s.includes("+") || s.endsWith("Z") ? "" : offset);
    return new Date(iso);
  }

  const context = {
    console, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp, Error,
    parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent,
    SpreadsheetApp: {
      flush: () => {},
      getActiveSpreadsheet: () => mainSs,
      openById: (id) => spreadsheetsRegistry.get(id) || makeSpreadsheet(id, "External"),
      getUi: () => ({
        createMenu: () => ({
          addItem: function () { return this; },
          addSeparator: function () { return this; },
          addToUi: () => {}
        }),
        showSidebar: () => {},
        showModalDialog: () => {}
      })
    },
    DriveApp: {
      Access: { PRIVATE: "PRIVATE", ANYONE_WITH_LINK: "ANYONE_WITH_LINK" },
      Permission: { NONE: "NONE", VIEW: "VIEW" },
      getFolderById: (id) => driveFolders.get(id) || makeFolder(id, "Folder"),
      getFoldersByName: (name) => {
        const found = Array.from(driveFolders.values()).filter((f) => f.getName() === name);
        let idx = 0;
        return { hasNext: () => idx < found.length, next: () => found[idx++] };
      },
      createFolder: (name) => makeFolder(`DRVFLD-${driveFolders.size + 1}`, name)
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (Object.prototype.hasOwnProperty.call(scriptPropsStore, k) ? scriptPropsStore[k] : null),
        setProperties: (obj) => Object.assign(scriptPropsStore, obj)
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (scriptCacheMap.has(k) ? scriptCacheMap.get(k) : null),
        put: (k, v) => scriptCacheMap.set(k, v)
      })
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => { if (lockHeld) throw new Error("LOCK_BUSY"); lockHeld = true; },
        tryLock: () => { if (lockHeld) return false; lockHeld = true; return true; },
        releaseLock: () => { lockHeld = false; }
      })
    },
    Utilities: {
      getUuid: () => crypto.randomUUID(),
      formatDate: formatDateTz,
      parseDate: parseDateTz,
      base64Decode: (b64) => Array.from(Buffer.from(String(b64), "base64")),
      newBlob: (bytes, mimeType, name) => ({ bytes, mimeType, name }),
      computeHmacSha256Signature: (msg, secret) => {
        const buf = crypto.createHmac("sha256", String(secret)).update(String(msg)).digest();
        return Array.from(buf).map((b) => (b > 127 ? b - 256 : b));
      }
    },
    Session: {
      getActiveUser: () => ({ getEmail: () => activeEmail }),
      getScriptTimeZone: () => scriptTimezone
    },
    MailApp: {
      getRemainingDailyQuota: () => mailQuota,
      sendEmail: (opts) => {
        mailOutbox.push(opts);
        mailQuota = Math.max(0, mailQuota - 1);
      }
    },
    ScriptApp: {
      newTrigger: (fn) => ({
        timeBased: function () { return this; },
        everyMinutes: function (m) { this._m = m; return this; },
        forSpreadsheet: function (id) { this._ssId = id; return this; },
        onEdit: function () { this._ev = "EDIT"; return this; },
        create: function () {
          const t = { getUniqueId: () => `TRG-${triggers.length + 1}`, getHandlerFunction: () => fn, getEventType: () => this._ev || "CLOCK" };
          triggers.push(t);
          return t;
        }
      }),
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => { triggers = triggers.filter((x) => x.getUniqueId() !== t.getUniqueId()); }
    },
    UrlFetchApp: {
      fetch: options.urlFetchImpl || (() => { throw new Error("UrlFetchApp.fetch mock not configured."); })
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: "ALLOWALL" },
      createHtmlOutputFromFile: (f) => ({ getContent: () => `<!-- ${f} -->` }),
      createTemplateFromFile: () => ({
        evaluate: () => ({ setTitle: function () { return this; }, setXFrameOptionsMode: function () { return this; } })
      })
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (txt) => ({ getContent: () => txt, setMimeType: function () { return this; } })
    }
  };

  vm.createContext(context);

  const backendRoot = path.resolve(__dirname, "..", "backend");
  const loadOrder = [
    "security/HtmlSanitizer.gs",
    "security/InputValidator.gs",
    "security/AccessControl.gs",
    "repositories/SpreadsheetRepository.gs",
    "repositories/UserRepository.gs",
    "repositories/TaskRepository.gs",
    "repositories/CycleRepository.gs",
    "repositories/NotificationRepository.gs",
    "repositories/AuditRepository.gs",
    "services/ConfigService.gs",
    "services/TimeUtils.gs",
    "services/AuthService.gs",
    "services/TelemetryService.gs",
    "services/AuditService.gs",
    "services/EventService.gs",
    "services/TaskService.gs",
    "services/CycleService.gs",
    "services/ExceptionService.gs",
    "services/EvidenceService.gs",
    "services/AnalyticsService.gs",
    "services/SubmissionService.gs",
    "services/ManagerService.gs",
    "services/SlaService.gs",
    "services/EscalationService.gs",
    "services/NotificationService.gs",
    "services/ReportingService.gs",
    "services/AIIntelligenceService.gs",
    "services/AssistantService.gs",
    "automation/TriggerManager.gs",
    "automation/RecoveryService.gs",
    "automation/Scheduler.gs",
    "automation/HealthMonitor.gs",
    "api/ApiController.gs",
    "api/EmployeeApi.gs",
    "api/ManagerApi.gs",
    "api/TaskApi.gs",
    "api/AIController.gs",
    "api/AdminApi.gs",
    "api/AssistantApi.gs",
    "testing/MockClock.gs",
    "testing/MockEmailProvider.gs",
    "testing/MockAIProvider.gs",
    "testing/TestHarness.gs",
    "testing/EvaluatorSeed.gs",
    "Main.gs"
  ];

  for (const rel of loadOrder) {
    const code = fs.readFileSync(path.join(backendRoot, rel), "utf8");
    vm.runInContext(code, context, { filename: rel });
  }

  return {
    ctx: context,
    setActiveEmail: (e) => { activeEmail = e; },
    setScriptTimezone: (tz) => { scriptTimezone = tz; },
    setSpreadsheetTimezone: (tz) => { mainSs.setSpreadsheetTimeZone(tz); },
    setMailQuota: (q) => { mailQuota = q; },
    setScriptProp: (k, v) => { scriptPropsStore[k] = v; },
    getMailOutbox: () => mailOutbox,
    getMainSheet: (name) => mainSs.getSheetByName(name),
    setLockBusy: (busy) => { lockHeld = busy; },
    getCopies: () => copies,
    getDriveFiles: () => Array.from(driveFiles.values()),
    getDriveFolders: () => Array.from(driveFolders.values())
  };
}

module.exports = { createGasContext };
