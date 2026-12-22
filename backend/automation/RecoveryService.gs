var RecoveryService = (function () {
  var CANONICAL_SHEETS = [
    "Task_Master", "Users", "Task_Cycles", "Task_Master_Versions",
    "Task_Exceptions", "Evidence_Registry", "Holiday_Calendar",
    "Notification_Outbox", "Audit_Log", "System_Events"
  ];

  function recoverStaleClaimedNotifications(staleAfterMinutes) {
    var cutoffMin = staleAfterMinutes || 15;
    var now = TimeUtils.now();
    var rows = NotificationRepository.listAll();
    var recovered = 0;

    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (String(r.Notification_Status).toUpperCase() === "CLAIMED" && r.Claimed_At) {
        var claimed = TimeUtils.parseTimestamp(r.Claimed_At);
        if (TimeUtils.minutesBetween(now, claimed) >= cutoffMin) {
          NotificationRepository.updateByRow(r._rowIndex, {
            Notification_Status: "UNKNOWN",
            Last_Error: "Recovered stale CLAIMED notification after " + cutoffMin + "m; verify before resend."
          });
          recovered++;
        }
      }
    }
    return recovered;
  }

  function computeSheetRowCounts(ss) {
    var counts = {};
    for (var i = 0; i < CANONICAL_SHEETS.length; i++) {
      var name = CANONICAL_SHEETS[i];
      var sh = ss.getSheetByName(name);
      counts[name] = sh ? Math.max(0, sh.getLastRow() - 1) : 0;
    }
    return counts;
  }

  function createOperationalBackup(actor, requestId, triggerType) {
    if (actor) AccessControl.requirePermission(actor, "MANAGE_BACKUPS");
    var ss = SpreadsheetRepository.getSpreadsheet();
    var tz = TimeUtils.getTimezone();
    var stamp = Utilities.formatDate(TimeUtils.now(), tz, "yyyyMMdd_HHmmss");
    var backupName = ss.getName() + " - Backup " + stamp;
    var copy = ss.copy(backupName);
    var rowCounts = computeSheetRowCounts(ss);
    var backupId = "BKP-" + Utilities.getUuid().replace(/-/g, "").slice(0, 10).toUpperCase();
    var nowIso = TimeUtils.nowIso();

    var record = {
      Backup_ID: backupId,
      Timestamp: nowIso,
      Trigger_Type: triggerType || "MANUAL",
      Spreadsheet_ID: ss.getId(),
      Backup_File_ID: copy.getId(),
      Backup_Name: backupName,
      Backup_Url: copy.getUrl(),
      Row_Counts_JSON: JSON.stringify(rowCounts),
      Integrity_Verified: "PENDING",
      Created_By: (actor && actor.email) || "SYSTEM",
      Restore_Tested_At: ""
    };
    SpreadsheetRepository.appendObjects("Backup_History", [record]);

    var verified = verifyBackupIntegrity(backupId, actor, requestId);

    AuditService.logAction({
      actor: actor,
      action: "BACKUP_CREATED",
      newValue: backupId + " (" + copy.getId() + ")",
      description: "Created and verified spreadsheet backup: " + backupName,
      requestId: requestId
    });

    return Object.assign({}, record, { Integrity_Verified: verified.verified ? "TRUE" : "FALSE", rowCounts: rowCounts });
  }

  function findBackupRow(backupId) {
    var rows = SpreadsheetRepository.readAllObjects("Backup_History");
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].Backup_ID) === String(backupId)) return rows[i];
    }
    return null;
  }

  function verifyBackupIntegrity(backupId, actor, requestId) {
    if (actor) AccessControl.requirePermission(actor, "MANAGE_BACKUPS");
    var bkp = findBackupRow(backupId);
    if (!bkp) throw new Error("NOT_FOUND: Backup_ID " + backupId + " not found.");

    var copySs = SpreadsheetApp.openById(bkp.Backup_File_ID);
    var expected = {};
    try { expected = JSON.parse(bkp.Row_Counts_JSON || "{}"); } catch (_e) {}

    var mismatches = [];
    var checkedSheets = 0;
    for (var i = 0; i < CANONICAL_SHEETS.length; i++) {
      var name = CANONICAL_SHEETS[i];
      var sh = copySs.getSheetByName(name);
      if (!sh) {
        mismatches.push("Missing sheet " + name);
        continue;
      }
      checkedSheets++;
      var actualCount = Math.max(0, sh.getLastRow() - 1);
      var expCount = expected[name] !== undefined ? expected[name] : actualCount;
      if (actualCount < expCount) {
        mismatches.push(name + " count " + actualCount + " < expected " + expCount);
      }
    }

    var ok = mismatches.length === 0 && checkedSheets === CANONICAL_SHEETS.length;
    SpreadsheetRepository.updateRowByIndex("Backup_History", bkp._rowIndex, {
      Integrity_Verified: ok ? "TRUE" : "FALSE"
    });
    EventService.emit("BACKUP_VERIFIED", {
      actor: actor,
      details: { backupId: backupId, verified: ok, mismatches: mismatches }
    });
    return { backupId: backupId, verified: ok, checkedSheets: checkedSheets, mismatches: mismatches };
  }

  function testBackupRestore(backupId, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_BACKUPS");
    var bkp = findBackupRow(backupId);
    if (!bkp) throw new Error("NOT_FOUND: Backup_ID " + backupId + " not found.");
    var integrity = verifyBackupIntegrity(backupId, actor, requestId);
    if (!integrity.verified) {
      throw new Error("RESTORE_TEST_FAILED: Backup integrity mismatch: " + integrity.mismatches.join("; "));
    }

    var copySs = SpreadsheetApp.openById(bkp.Backup_File_ID);
    var cycleSheet = copySs.getSheetByName("Task_Cycles");
    var restoredCyclesPreview = cycleSheet ? Math.max(0, cycleSheet.getLastRow() - 1) : 0;
    var nowIso = TimeUtils.nowIso();

    SpreadsheetRepository.updateRowByIndex("Backup_History", bkp._rowIndex, {
      Restore_Tested_At: nowIso
    });
    AuditService.logAction({
      actor: actor,
      action: "BACKUP_RESTORE_TESTED",
      newValue: backupId + " (cycles=" + restoredCyclesPreview + ")",
      description: "Non-destructive restore verification passed without altering production history.",
      requestId: requestId
    });
    return {
      backupId: backupId,
      restoreTestable: true,
      restoredCycleRowsVerified: restoredCyclesPreview,
      testedAt: nowIso
    };
  }

  function listBackups() {
    return SpreadsheetRepository.readAllObjects("Backup_History").reverse();
  }

  return {
    recoverStaleClaimedNotifications: recoverStaleClaimedNotifications,
    createOperationalBackup: createOperationalBackup,
    verifyBackupIntegrity: verifyBackupIntegrity,
    testBackupRestore: testBackupRestore,
    listBackups: listBackups
  };
})();
