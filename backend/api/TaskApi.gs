var TaskApi = (function () {
  function listTasks(_reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_TEAM_DASHBOARD");
    return { tasks: TaskService.listTasks(false) };
  }

  function saveTask(reqObj, actor, requestId) {
    return { task: TaskService.saveTask(reqObj.task || reqObj, actor, requestId) };
  }

  function listUsers(_reqObj, actor) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    return { users: UserRepository.listAll() };
  }

  function nextUserId() {
    var all = UserRepository.listAll();
    var maxNum = 0;
    for (var i = 0; i < all.length; i++) {
      var m = String(all[i].User_ID || "").match(/^USR-(\d+)$/);
      if (m) {
        var n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
    return "USR-" + String(maxNum + 1).padStart(3, "0");
  }

  function saveUser(reqObj, actor, requestId) {
    AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    var u = InputValidator.ensureObject(reqObj.user || reqObj);
    var userId = HtmlSanitizer.sanitizePlainText(u.User_ID || "", 32) || nextUserId();
    var email = InputValidator.validateEmail(u.Email);
    var existing = UserRepository.findById(userId);
    var now = TimeUtils.nowIso();
    var activeFlag = u.Active === false || String(u.Active).toUpperCase() === "FALSE" ? "FALSE" : "TRUE";
    var obj = {
      User_ID: userId,
      Full_Name: HtmlSanitizer.sanitizePlainText(u.Full_Name || email, 120),
      Email: email,
      Role: String(u.Role || "EMPLOYEE").toUpperCase(),
      Active: activeFlag,
      Manager_ID: HtmlSanitizer.sanitizePlainText(u.Manager_ID || "", 32),
      Manager_Email: u.Manager_Email ? InputValidator.validateEmail(u.Manager_Email) : "",
      Created_At: existing ? existing.Created_At : now,
      Updated_At: now
    };
    UserRepository.upsertUser(obj);
    AuditService.logAction({
      actor: actor,
      action: existing ? "USER_UPDATED" : "USER_CREATED",
      newValue: obj.User_ID + " (" + obj.Role + ", Active=" + obj.Active + ")",
      description: "User directory updated.",
      requestId: requestId
    });
    return { user: obj };
  }

  function saveHoliday(reqObj, actor, requestId) {
    return { holiday: TaskService.saveHoliday(reqObj.holiday || reqObj, actor, requestId) };
  }

  function deactivateUser(reqObj, actor, requestId) {
    return TaskService.deactivateUser(reqObj, actor, requestId);
  }

  function reassignEmployeeTasks(reqObj, actor, requestId) {
    return TaskService.reassignEmployeeTasks(reqObj, actor, requestId);
  }

  return {
    listTasks: listTasks,
    saveTask: saveTask,
    listUsers: listUsers,
    saveUser: saveUser,
    saveHoliday: saveHoliday,
    deactivateUser: deactivateUser,
    reassignEmployeeTasks: reassignEmployeeTasks
  };
})();
