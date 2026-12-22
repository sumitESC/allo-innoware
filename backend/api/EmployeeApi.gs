var EmployeeApi = (function () {
  function getMyTasks(reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_OWN_TASKS");
    var tasks = TaskRepository.listAll();
    var taskMap = {};
    for (var i = 0; i < tasks.length; i++) taskMap[tasks[i].Task_ID] = tasks[i];

    var allCycles = CycleRepository.listAll();
    var now = TimeUtils.now();
    var openTasks = [];
    var completedRecent = [];
    var overdueCount = 0;

    for (var j = 0; j < allCycles.length; j++) {
      var c = allCycles[j];
      if (!AccessControl.canAccessCycleAsEmployee(actor, c) && actor.role !== "ADMIN") continue;
      if (actor.role === "ADMIN" && reqObj && reqObj.employee_email &&
          String(c.Assigned_Employee_Email).toLowerCase() !== String(reqObj.employee_email).toLowerCase()) {
        continue;
      }
      var t = taskMap[c.Task_ID] || {};
      var opState = CycleService.computeOperationalState(c, now);
      var due = TimeUtils.parseTimestamp(c.Due_At);
      var item = {
        Cycle_ID: c.Cycle_ID,
        Task_ID: c.Task_ID,
        Task_Name: c.Task_Name,
        Description: t.Description || "",
        Frequency_Label: t.Frequency_Value ? (t.Frequency_Value + " " + (t.Frequency_Unit || "DAYS")) : "",
        Recurrence_Mode: t.Recurrence_Mode || "",
        Required_Proof_Type: t.Required_Proof_Type || "TICKET_ID",
        Assigned_Employee_ID: c.Assigned_Employee_ID,
        Assigned_Employee_Email: c.Assigned_Employee_Email,
        Due_At: c.Due_At,
        Cycle_Status: c.Cycle_Status,
        Operational_State: opState,
        Minutes_Overdue: opState === "OVERDUE" ? Math.max(0, TimeUtils.minutesBetween(now, due)) : 0,
        Ticket_ID: c.Ticket_ID || "",
        Daily_Confirmation: c.Daily_Confirmation || "FALSE",
        Proof_Link: c.Proof_Link || "",
        Employee_Note: c.Employee_Note || "",
        Completed_At: c.Completed_At || "",
        Exception_Status: c.Exception_Status || "NONE",
        Exception_ID: c.Exception_ID || "",
        Original_Due_At: c.Original_Due_At || c.Due_At,
        SLA_Paused: c.SLA_Paused || "FALSE",
        Evidence_ID: c.Evidence_ID || "",
        Config_Version: c.Config_Version || ""
      };
      if (String(c.Cycle_Status).toUpperCase() === "OPEN") {
        openTasks.push(item);
        if (opState === "OVERDUE") overdueCount++;
      } else {
        completedRecent.push(item);
      }
    }

    openTasks.sort(function (a, b) {
      return String(a.Due_At).localeCompare(String(b.Due_At));
    });
    completedRecent.sort(function (a, b) {
      return String(b.Completed_At || b.Due_At).localeCompare(String(a.Completed_At || a.Due_At));
    });

    return {
      user: actor,
      counts: {
        open: openTasks.length,
        overdue: overdueCount,
        completed: completedRecent.length
      },
      openTasks: openTasks,
      history: completedRecent.slice(0, 30),
      testMode: ConfigService.isTestMode(),
      timezone: TimeUtils.getTimezone()
    };
  }

  function getMyTaskHistory(reqObj, actor) {
    AccessControl.requirePermission(actor, "VIEW_OWN_HISTORY");
    var data = getMyTasks(reqObj, actor);
    return { history: data.history };
  }

  function submitCompletion(reqObj, actor, requestId) {
    return SubmissionService.submitCompletion(reqObj, actor, requestId);
  }

  function requestException(reqObj, actor, requestId) {
    return ExceptionService.requestException(reqObj, actor, requestId);
  }

  function uploadEvidence(reqObj, actor, requestId) {
    return EvidenceService.uploadEvidence(reqObj, actor, requestId);
  }

  function getEvidenceForCycle(reqObj, actor) {
    return { evidence: EvidenceService.getEvidenceForCycle(reqObj.cycle_id || reqObj.Cycle_ID, actor) };
  }

  return {
    getMyTasks: getMyTasks,
    getMyTaskHistory: getMyTaskHistory,
    submitCompletion: submitCompletion,
    requestException: requestException,
    uploadEvidence: uploadEvidence,
    getEvidenceForCycle: getEvidenceForCycle
  };
})();
