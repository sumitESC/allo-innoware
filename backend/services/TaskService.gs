var TaskService = (function () {
  function listTasks(activeOnly) {
    return activeOnly ? TaskRepository.listActive() : TaskRepository.listAll();
  }

  function getTaskById(taskId) {
    return TaskRepository.findById(taskId);
  }

  function buildConfigSnapshot(task) {
    if (!task) return {};
    return {
      Task_ID: task.Task_ID,
      Assigned_Employee_ID: task.Assigned_Employee_ID,
      Assigned_Employee_Email: task.Assigned_Employee_Email,
      Manager_ID: task.Manager_ID,
      Manager_Email: task.Manager_Email,
      Leadership_Email: task.Leadership_Email,
      Frequency_Value: parseInt(task.Frequency_Value || 1, 10),
      Frequency_Unit: task.Frequency_Unit,
      Recurrence_Mode: task.Recurrence_Mode,
      Required_Proof_Type: task.Required_Proof_Type,
      Due_Time: task.Due_Time,
      Timezone: task.Timezone,
      Manager_Alert_Delay_Minutes: parseInt(task.Manager_Alert_Delay_Minutes || 15, 10),
      Manager_Acknowledgement_SLA_Minutes: parseInt(task.Manager_Acknowledgement_SLA_Minutes || 120, 10),
      Resolution_SLA_Minutes: parseInt(task.Resolution_SLA_Minutes || 1020, 10)
    };
  }

  function getLatestTaskVersion(taskId) {
    var rows = SpreadsheetRepository.readAllObjects("Task_Master_Versions").filter(function (v) {
      return String(v.Task_ID) === String(taskId);
    });
    var latest = null;
    for (var i = 0; i < rows.length; i++) {
      var vn = parseInt(rows[i].Version_Number || 0, 10);
      if (!latest || vn >= (parseInt(latest.Version_Number || 0, 10))) {
        latest = rows[i];
      }
    }
    return latest;
  }

  function recordTaskVersion(task, actor, summary) {
    var prev = getLatestTaskVersion(task.Task_ID);
    var nextNum = prev ? (parseInt(prev.Version_Number || 0, 10) + 1) : 1;
    var verObj = {
      Version_ID: task.Task_ID + "-V" + String(nextNum).padStart(3, "0"),
      Task_ID: task.Task_ID,
      Version_Number: nextNum,
      Config_Snapshot_JSON: JSON.stringify(buildConfigSnapshot(task)),
      Modified_By: (actor && actor.email) || "system@allo-innoware.internal",
      Modified_At: TimeUtils.nowIso(),
      Change_Summary: HtmlSanitizer.sanitizePlainText(summary || "Configuration saved", 240)
    };
    SpreadsheetRepository.appendObjects("Task_Master_Versions", [verObj]);
    return verObj;
  }

  function nextTaskId() {
    var all = TaskRepository.listAll();
    var maxNum = 0;
    for (var i = 0; i < all.length; i++) {
      var m = String(all[i].Task_ID || "").match(/^TASK-(\d+)$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return "TASK-" + String(maxNum + 1).padStart(3, "0");
  }

  function saveTask(taskInput, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var rawId = HtmlSanitizer.sanitizePlainText(taskInput.Task_ID || "", 32);
    var taskId = rawId || nextTaskId();
    var existing = TaskRepository.findById(taskId);
    var now = TimeUtils.nowIso();

    var taskName = HtmlSanitizer.sanitizePlainText(taskInput.Task_Name || "", 140);
    if (!taskName) throw new Error("VALIDATION_ERROR: Task Name is required.");

    var empEmail = InputValidator.validateEmail(taskInput.Assigned_Employee_Email);
    var empUser = UserRepository.findByEmail(empEmail);
    var empId = HtmlSanitizer.sanitizePlainText(taskInput.Assigned_Employee_ID || (empUser ? empUser.User_ID : ""), 32) || "USR-CUSTOM";

    var mgrEmail = InputValidator.validateEmail(taskInput.Manager_Email || (empUser && empUser.Manager_Email) || "manager@allo-innoware.example");
    var mgrUser = UserRepository.findByEmail(mgrEmail);
    var mgrId = HtmlSanitizer.sanitizePlainText(taskInput.Manager_ID || (mgrUser ? mgrUser.User_ID : "USR-MGR-01"), 32);
    var leadEmail = InputValidator.validateEmail(taskInput.Leadership_Email || "leadership@allo-innoware.example");

    var freqVal = parseInt(taskInput.Frequency_Value || 1, 10);
    if (isNaN(freqVal) || freqVal < 1 || freqVal > 365) {
      throw new Error("VALIDATION_ERROR: Frequency must be between 1 and 365.");
    }

    var tz = HtmlSanitizer.sanitizePlainText(taskInput.Timezone || ConfigService.getSetting("SYSTEM_TIMEZONE", "Asia/Kolkata"), 40) || "Asia/Kolkata";
    var dueTime = HtmlSanitizer.sanitizePlainText(taskInput.Due_Time || ConfigService.getSetting("DEFAULT_DUE_TIME", "17:00"), 10) || "17:00";
    var todayKey = TimeUtils.formatDateKey(TimeUtils.now(), tz);
    var defaultFirstDue = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(todayKey, dueTime, tz), tz);
    var activeFlag = taskInput.Active === false || String(taskInput.Active).toUpperCase() === "FALSE" ? "FALSE" : "TRUE";

    var obj = {
      Task_ID: taskId,
      Task_Name: taskName,
      Description: HtmlSanitizer.sanitizePlainText(taskInput.Description || "", 500),
      Assigned_Employee_ID: empId,
      Assigned_Employee_Email: empEmail,
      Frequency_Value: freqVal,
      Frequency_Unit: String(taskInput.Frequency_Unit || (String(taskInput.Recurrence_Mode).toUpperCase() === "WORKING_DAY" ? "WORKING_DAYS" : "DAYS")).toUpperCase(),
      Recurrence_Mode: String(taskInput.Recurrence_Mode || "COMPLETION_BASED").toUpperCase(),
      First_Due_At: HtmlSanitizer.sanitizePlainText(taskInput.First_Due_At || (existing ? existing.First_Due_At : defaultFirstDue), 40),
      Due_Time: dueTime,
      Timezone: tz,
      Required_Proof_Type: String(taskInput.Required_Proof_Type || "TICKET_ID").toUpperCase(),
      Manager_ID: mgrId,
      Manager_Email: mgrEmail,
      Leadership_Email: leadEmail,
      Manager_Alert_Delay_Minutes: parseInt(taskInput.Manager_Alert_Delay_Minutes || ConfigService.getInt("DEFAULT_MANAGER_ALERT_DELAY", 15), 10),
      Manager_Acknowledgement_SLA_Minutes: parseInt(taskInput.Manager_Acknowledgement_SLA_Minutes || ConfigService.getInt("DEFAULT_MANAGER_ACK_SLA", 120), 10),
      Resolution_SLA_Minutes: parseInt(taskInput.Resolution_SLA_Minutes || 1020, 10),
      Active: activeFlag,
      Created_At: existing ? existing.Created_At : now,
      Updated_At: now
    };

    TaskRepository.upsertTask(obj);
    var version = recordTaskVersion(obj, actor, existing ? "Updated task rule" : "Created task rule");

    AuditService.logAction({
      actor: actor,
      action: existing ? "TASK_UPDATED" : "TASK_CREATED",
      taskId: taskId,
      oldValue: existing ? existing.Task_Name : "",
      newValue: obj.Task_Name + " (" + version.Version_ID + ")",
      description: "Task rule saved & versioned via Settings.",
      requestId: requestId
    });

    if (activeFlag === "TRUE") {
      CycleService.ensureDueCyclesForActiveTasks();
    }
    ReportingService.refreshOperationalViews();
    return obj;
  }

  function deactivateUser(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var data = InputValidator.ensureObject(payload);
    var targetEmail = InputValidator.validateEmail(data.email || data.Email);
    var user = UserRepository.findByEmail(targetEmail);
    if (!user) throw new Error("NOT_FOUND: User " + targetEmail + " not found.");

    var now = TimeUtils.nowIso();
    SpreadsheetRepository.updateRowByIndex("Users", user._rowIndex, {
      Active: "FALSE",
      Updated_At: now
    });

    var reassignedCount = 0;
    if (data.reassign_to_email) {
      reassignedCount = reassignEmployeeTasks({
        from_email: targetEmail,
        to_email: data.reassign_to_email
      }, actor, requestId).reassignedCycles;
    }

    AuditService.logAction({
      actor: actor,
      action: "USER_DEACTIVATED",
      oldValue: user.Active,
      newValue: "FALSE",
      description: "Deactivated " + targetEmail + (reassignedCount ? (" and reassigned " + reassignedCount + " open cycle(s)") : ""),
      requestId: requestId
    });

    return { user: UserRepository.findByEmail(targetEmail), reassignedCycles: reassignedCount };
  }

  function reassignEmployeeTasks(payload, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var data = InputValidator.ensureObject(payload);
    var fromEmail = InputValidator.validateEmail(data.from_email);
    var toEmail = InputValidator.validateEmail(data.to_email);
    var toUser = UserRepository.findByEmail(toEmail);
    if (!toUser || String(toUser.Active).toUpperCase() !== "TRUE") {
      throw new Error("VALIDATION_ERROR: Target user " + toEmail + " must be active.");
    }

    var tasks = TaskRepository.listAll();
    var updatedTasks = 0;
    for (var i = 0; i < tasks.length; i++) {
      if (String(tasks[i].Assigned_Employee_Email).toLowerCase() === fromEmail) {
        var patched = Object.assign({}, tasks[i], {
          Assigned_Employee_ID: toUser.User_ID,
          Assigned_Employee_Email: toUser.Email,
          Updated_At: TimeUtils.nowIso()
        });
        TaskRepository.upsertTask(patched);
        recordTaskVersion(patched, actor, "Employee reassigned from " + fromEmail + " to " + toUser.Email);
        updatedTasks++;
      }
    }

    var openCycles = CycleRepository.listOpenCycles();
    var reassignedCycles = 0;
    for (var j = 0; j < openCycles.length; j++) {
      var c = openCycles[j];
      if (String(c.Assigned_Employee_Email).toLowerCase() === fromEmail) {
        CycleRepository.updateCycleByRow(c._rowIndex, {
          Assigned_Employee_ID: toUser.User_ID,
          Assigned_Employee_Email: toUser.Email
        });
        EventService.emit("TASK_REASSIGNED", {
          actor: actor,
          cycleId: c.Cycle_ID,
          taskId: c.Task_ID,
          details: { fromEmail: fromEmail, toEmail: toUser.Email }
        });
        reassignedCycles++;
      }
    }

    AuditService.logAction({
      actor: actor,
      action: "EMPLOYEE_TASKS_REASSIGNED",
      oldValue: fromEmail,
      newValue: toUser.Email,
      description: "Reassigned " + updatedTasks + " task rule(s) and " + reassignedCycles + " open cycle(s).",
      requestId: requestId
    });
    ReportingService.refreshOperationalViews();
    return { updatedTasks: updatedTasks, reassignedCycles: reassignedCycles };
  }

  function saveHoliday(holidayInput, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var dateStr = HtmlSanitizer.sanitizePlainText(holidayInput.Date || "", 16).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      throw new Error("VALIDATION_ERROR: Holiday Date must use YYYY-MM-DD format.");
    }
    var name = HtmlSanitizer.sanitizePlainText(holidayInput.Holiday_Name || "", 120);
    if (!name) throw new Error("VALIDATION_ERROR: Holiday Name is required.");
    var holId = HtmlSanitizer.sanitizePlainText(holidayInput.Holiday_ID || "", 32) || ("HOL-" + dateStr);
    var activeFlag = holidayInput.Active === false || String(holidayInput.Active).toUpperCase() === "FALSE" ? "FALSE" : "TRUE";

    var obj = {
      Holiday_ID: holId,
      Date: dateStr,
      Holiday_Name: name,
      Active: activeFlag
    };
    SpreadsheetRepository.upsertRowByKey("Holiday_Calendar", "Holiday_ID", holId, obj);
    AuditService.logAction({
      actor: actor,
      action: "HOLIDAY_SAVED",
      newValue: dateStr + " " + name + " (" + activeFlag + ")",
      description: "Holiday calendar updated.",
      requestId: requestId
    });
    return obj;
  }

  return {
    listTasks: listTasks,
    getTaskById: getTaskById,
    buildConfigSnapshot: buildConfigSnapshot,
    getLatestTaskVersion: getLatestTaskVersion,
    recordTaskVersion: recordTaskVersion,
    saveTask: saveTask,
    deactivateUser: deactivateUser,
    reassignEmployeeTasks: reassignEmployeeTasks,
    saveHoliday: saveHoliday
  };
})();
