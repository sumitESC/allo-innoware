var TimeUtils = (function () {
  var _mockNowMs = null;

  function setMockNow(dateOrMsOrIso) {
    if (dateOrMsOrIso === null || dateOrMsOrIso === undefined || dateOrMsOrIso === "") {
      _mockNowMs = null;
      return;
    }
    if (typeof dateOrMsOrIso === "number") {
      _mockNowMs = dateOrMsOrIso;
    } else if (dateOrMsOrIso instanceof Date) {
      _mockNowMs = dateOrMsOrIso.getTime();
    } else {
      _mockNowMs = parseTimestamp(String(dateOrMsOrIso)).getTime();
    }
  }

  function clearMockNow() {
    _mockNowMs = null;
  }

  var _resolvingTz = false;

  function getTimezone() {
    var fromProp = "";
    try {
      fromProp = ConfigService.getScriptProp("SYSTEM_TIMEZONE", "");
    } catch (_ep) {}
    if (fromProp) return fromProp;
    if (_resolvingTz) return "Asia/Kolkata";
    _resolvingTz = true;
    try {
      return ConfigService.getSetting("SYSTEM_TIMEZONE", "Asia/Kolkata") || "Asia/Kolkata";
    } catch (_e) {
      return "Asia/Kolkata";
    } finally {
      _resolvingTz = false;
    }
  }

  function now() {
    if (_mockNowMs !== null) {
      return new Date(_mockNowMs);
    }
    return new Date();
  }

  function nowIso(tz) {
    return formatIsoWithOffset(now(), tz || getTimezone());
  }

  function formatDateKey(date, tz) {
    return Utilities.formatDate(date, tz || getTimezone(), "yyyy-MM-dd");
  }

  function formatIsoWithOffset(date, tz) {
    var zone = tz || getTimezone();
    var base = Utilities.formatDate(date, zone, "yyyy-MM-dd'T'HH:mm:ssXXX");
    return base;
  }

  function formatDisplay(date, tz) {
    return Utilities.formatDate(date, tz || getTimezone(), "yyyy-MM-dd HH:mm");
  }

  function getWeekdayCode(date, tz) {
    var dayStr = Utilities.formatDate(date, tz || getTimezone(), "EEE").toUpperCase();
    return dayStr.slice(0, 3);
  }

  function parseTimestamp(str, tz) {
    if (str instanceof Date) return str;
    var s = String(str || "").trim();
    if (!s) throw new Error("TIME_PARSE_ERROR: Empty timestamp");
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
      return Utilities.parseDate(s + " 00:00:00", tz || getTimezone(), "yyyy-MM-dd HH:mm:ss");
    }
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(s)) {
      return Utilities.parseDate(s + ":00", tz || getTimezone(), "yyyy-MM-dd HH:mm:ss");
    }
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s)) {
      return Utilities.parseDate(s, tz || getTimezone(), "yyyy-MM-dd HH:mm:ss");
    }
    var d = new Date(s);
    if (isNaN(d.getTime())) {
      throw new Error("TIME_PARSE_ERROR: Invalid timestamp: " + s);
    }
    return d;
  }

  function addCalendarDays(dateKey, deltaDays) {
    var parts = String(dateKey).split("-");
    var y = parseInt(parts[0], 10);
    var m = parseInt(parts[1], 10) - 1;
    var d = parseInt(parts[2], 10);
    var utc = new Date(Date.UTC(y, m, d + deltaDays, 12, 0, 0));
    var yy = utc.getUTCFullYear();
    var mm = String(utc.getUTCMonth() + 1).padStart(2, "0");
    var dd = String(utc.getUTCDate()).padStart(2, "0");
    return yy + "-" + mm + "-" + dd;
  }

  function buildDateTimeInZone(dateKey, hhmm, tz) {
    var timeStr = String(hhmm || "17:00").trim();
    var isoMatch = timeStr.match(/T(\d{2}:\d{2}(?::\d{2})?)/);
    if (isoMatch) timeStr = isoMatch[1];
    if (/^\d{2}:\d{2}$/.test(timeStr)) timeStr += ":00";
    return Utilities.parseDate(dateKey + " " + timeStr, tz || getTimezone(), "yyyy-MM-dd HH:mm:ss");
  }

  function addMinutes(date, minutes) {
    return new Date(date.getTime() + Number(minutes || 0) * 60000);
  }

  function minutesBetween(laterDate, earlierDate) {
    return Math.floor((laterDate.getTime() - earlierDate.getTime()) / 60000);
  }

  function getWorkingDaysSet() {
    var raw = "MON,TUE,WED,THU,FRI";
    try {
      raw = ConfigService.getSetting("WORKING_DAYS", "MON,TUE,WED,THU,FRI");
    } catch (_e) {}
    var arr = String(raw).split(",");
    var set = {};
    for (var i = 0; i < arr.length; i++) {
      var code = arr[i].trim().toUpperCase().slice(0, 3);
      if (code) set[code] = true;
    }
    return set;
  }

  function getActiveHolidayMap() {
    var map = {};
    try {
      var rows = SpreadsheetRepository.readAllObjects("Holiday_Calendar");
      for (var i = 0; i < rows.length; i++) {
        var r = rows[i];
        var active = String(r.Active).toLowerCase();
        if (active === "true" || active === "1" || active === "yes") {
          var key = String(r.Date || "").trim().slice(0, 10);
          if (key) map[key] = r.Holiday_Name || "Holiday";
        }
      }
    } catch (_e) {}
    return map;
  }

  function isWorkingDayKey(dateKey, tz, workingSet, holidayMap) {
    var zone = tz || getTimezone();
    var wset = workingSet || getWorkingDaysSet();
    var hmap = holidayMap || getActiveHolidayMap();
    if (hmap[dateKey]) return false;
    var noon = buildDateTimeInZone(dateKey, "12:00:00", zone);
    var code = getWeekdayCode(noon, zone);
    return Boolean(wset[code]);
  }

  function nextWorkingDayKey(dateKey, tz, workingSet, holidayMap) {
    var zone = tz || getTimezone();
    var wset = workingSet || getWorkingDaysSet();
    var hmap = holidayMap || getActiveHolidayMap();
    var cur = dateKey;
    for (var i = 0; i < 60; i++) {
      cur = addCalendarDays(cur, 1);
      if (isWorkingDayKey(cur, zone, wset, hmap)) {
        return cur;
      }
    }
    return addCalendarDays(dateKey, 1);
  }

  return {
    setMockNow: setMockNow,
    clearMockNow: clearMockNow,
    getTimezone: getTimezone,
    now: now,
    nowIso: nowIso,
    formatDateKey: formatDateKey,
    formatIsoWithOffset: formatIsoWithOffset,
    formatDisplay: formatDisplay,
    getWeekdayCode: getWeekdayCode,
    parseTimestamp: parseTimestamp,
    addCalendarDays: addCalendarDays,
    buildDateTimeInZone: buildDateTimeInZone,
    addMinutes: addMinutes,
    minutesBetween: minutesBetween,
    getWorkingDaysSet: getWorkingDaysSet,
    getActiveHolidayMap: getActiveHolidayMap,
    isWorkingDayKey: isWorkingDayKey,
    nextWorkingDayKey: nextWorkingDayKey
  };
})();
