var EvidenceService = (function () {
  var MAX_FILE_BYTES = 5 * 1024 * 1024;
  var ALLOWED_MIME_TYPES = {
    "image/png": true,
    "image/jpeg": true,
    "image/webp": true,
    "application/pdf": true,
    "text/plain": true,
    "text/csv": true
  };

  function getOrCreateRestrictedFolder() {
    var folderId = ConfigService.getScriptProp("EVIDENCE_DRIVE_FOLDER_ID", "");
    if (folderId) {
      return DriveApp.getFolderById(folderId);
    }
    var name = "Allo Innoware Restricted Evidence (" + ConfigService.getEnvironment() + ")";
    var iter = DriveApp.getFoldersByName(name);
    var folder = iter.hasNext() ? iter.next() : DriveApp.createFolder(name);
    try {
      folder.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
    } catch (_e) {}
    return folder;
  }

  function uploadEvidence(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "SUBMIT_OWN_TASK");
    var data = InputValidator.ensureObject(payload);
    var cycleId = InputValidator.requireCycleId(data.cycle_id || data.Cycle_ID);
    var cycle = CycleRepository.findByCycleId(cycleId);
    if (!cycle) throw new Error("NOT_FOUND: Unknown Cycle_ID " + cycleId + ".");
    if (!AccessControl.canAccessCycleAsEmployee(actor, cycle)) {
      throw new Error("FORBIDDEN: Cannot upload evidence for another employee's cycle.");
    }

    var filename = HtmlSanitizer.sanitizePlainText(data.filename || data.Original_Filename || "", 120);
    var mimeType = HtmlSanitizer.sanitizePlainText(data.mime_type || data.Mime_Type || "", 80).toLowerCase();
    var base64Data = String(data.base64_data || "");
    var proofUrl = InputValidator.validateOptionalUrl(data.proof_url || data.Proof_Url || "");
    var evidenceType = String(data.evidence_type || (proofUrl && !base64Data ? "URL_PROOF" : "FILE_UPLOAD")).toUpperCase();

    if (!base64Data && !proofUrl) {
      throw new Error("VALIDATION_ERROR: Either a file upload or a valid proof URL is required.");
    }

    var fileId = "";
    var sizeBytes = 0;

    if (base64Data) {
      if (!filename) throw new Error("VALIDATION_ERROR: Original filename is required for uploaded evidence.");
      if (!ALLOWED_MIME_TYPES[mimeType]) {
        throw new Error("VALIDATION_ERROR: Unsupported evidence MIME type '" + mimeType + "'. Allowed: PNG, JPEG, WEBP, PDF, TXT, CSV.");
      }
      var decoded = Utilities.base64Decode(base64Data);
      sizeBytes = decoded.length;
      if (sizeBytes === 0 || sizeBytes > MAX_FILE_BYTES) {
        throw new Error("VALIDATION_ERROR: Evidence file must be between 1 byte and 5 MB (" + MAX_FILE_BYTES + " bytes).");
      }

      var blob = Utilities.newBlob(decoded, mimeType, cycleId + "_" + filename);
      var folder = getOrCreateRestrictedFolder();
      var file = folder.createFile(blob);
      try {
        file.setSharing(DriveApp.Access.PRIVATE, DriveApp.Permission.NONE);
      } catch (_e2) {}
      fileId = file.getId();
    }

    var evidenceId = "EVD-" + Utilities.getUuid().replace(/-/g, "").slice(0, 10).toUpperCase();
    var nowIso = TimeUtils.nowIso();
    var rec = {
      Evidence_ID: evidenceId,
      Cycle_ID: cycleId,
      Task_ID: cycle.Task_ID,
      Evidence_Type: evidenceType,
      File_ID: fileId,
      Original_Filename: filename || "external-url",
      Mime_Type: mimeType || "text/uri-list",
      Size_Bytes: sizeBytes,
      Proof_Url: proofUrl,
      Uploaded_By: actor.email,
      Uploaded_At: nowIso,
      Storage_Scope: fileId ? "PRIVATE_DRIVE_FOLDER" : "URL_REFERENCE"
    };
    SpreadsheetRepository.appendObjects("Evidence_Registry", [rec]);
    CycleRepository.updateCycleByRow(cycle._rowIndex, {
      Evidence_ID: evidenceId,
      Proof_Link: proofUrl || (fileId ? ("drive://private/" + fileId) : cycle.Proof_Link)
    });

    AuditService.logAction({
      actor: actor,
      action: "EVIDENCE_UPLOADED",
      taskId: cycle.Task_ID,
      cycleId: cycleId,
      newValue: evidenceId + " (" + rec.Mime_Type + ", " + sizeBytes + "B)",
      description: "Evidence attached under restricted storage scope.",
      requestId: requestId
    });

    return rec;
  }

  function getEvidenceForCycle(cycleId, actor) {
    var cleanCycleId = InputValidator.requireCycleId(cycleId);
    var cycle = CycleRepository.findByCycleId(cleanCycleId);
    if (!cycle) throw new Error("NOT_FOUND: Unknown Cycle_ID " + cleanCycleId + ".");
    var task = TaskRepository.findById(cycle.Task_ID);

    var isAssignee = AccessControl.canAccessCycleAsEmployee(actor, cycle);
    var isMgrOrLead = AccessControl.canManageCycle(actor, cycle, task);
    if (!isAssignee && !isMgrOrLead) {
      throw new Error("FORBIDDEN: You are not authorized to access evidence for cycle " + cleanCycleId + ".");
    }

    return SpreadsheetRepository.readAllObjects("Evidence_Registry").filter(function (e) {
      return String(e.Cycle_ID) === String(cleanCycleId);
    });
  }

  return {
    MAX_FILE_BYTES: MAX_FILE_BYTES,
    ALLOWED_MIME_TYPES: ALLOWED_MIME_TYPES,
    uploadEvidence: uploadEvidence,
    getEvidenceForCycle: getEvidenceForCycle
  };
})();
