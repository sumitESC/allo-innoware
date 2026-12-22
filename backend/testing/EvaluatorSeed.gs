var EvaluatorSeed = (function () {
  function seedEvaluatorDemoData(actor, requestId) {
    if (ConfigService.getEnvironment() === "PRODUCTION") {
      throw new Error("FORBIDDEN: Evaluator demo seeding is prohibited in PRODUCTION.");
    }
    if (actor) {
      AccessControl.requirePermission(actor, "MANAGE_CONFIG");
    }

    var tSeed = new Date().getTime();
    initializeSystem({ seedStarterData: true });
    console.log("[seed] schema initialized in " + (new Date().getTime() - tSeed) + "ms");

    var tz = TimeUtils.getTimezone();
    var now = TimeUtils.now();
    var nowIso = TimeUtils.formatIsoWithOffset(now, tz);
    var todayKey = TimeUtils.formatDateKey(now, tz);
    var yesterdayKey = TimeUtils.addCalendarDays(todayKey, -1);
    var twoDaysAgoKey = TimeUtils.addCalendarDays(todayKey, -2);
    var plus5DaysKey = TimeUtils.addCalendarDays(todayKey, 5);

    var dueToday = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(todayKey, "17:00", tz), tz);
    var dueYesterday = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "17:00", tz), tz);
    var dueTwoDaysAgo = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(twoDaysAgoKey, "17:00", tz), tz);
    var duePlus5 = TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(plus5DaysKey, "17:00", tz), tz);

    var counts = { tasks: 0, cycles: 0, exceptions: 0, outbox: 0, evidence: 0, aiReports: 0 };

    var demoTasks = [
      {
        Task_ID: "TASK-DEMO-101",
        Task_Name: "[DEMO] Client Compliance Reconciliation",
        Description: "Sample recurring compliance ticket task seeded for evaluator overdue & extension review.",
        Assigned_Employee_ID: "USR-EMP-A",
        Assigned_Employee_Email: "employee.a@allo-innoware.example",
        Frequency_Value: 7,
        Frequency_Unit: "DAYS",
        Recurrence_Mode: "COMPLETION_BASED",
        First_Due_At: dueYesterday,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "TICKET_ID",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      },
      {
        Task_ID: "TASK-DEMO-102",
        Task_Name: "[DEMO] Vendor Portal SLA Audit",
        Description: "Sample 15-day audit demonstrating manager acknowledgement with unresolved escalation L3.",
        Assigned_Employee_ID: "USR-EMP-D",
        Assigned_Employee_Email: "employee.d@allo-innoware.example",
        Frequency_Value: 15,
        Frequency_Unit: "DAYS",
        Recurrence_Mode: "COMPLETION_BASED",
        First_Due_At: dueTwoDaysAgo,
        Due_Time: "17:00",
        Timezone: tz,
        Required_Proof_Type: "TICKET_ID",
        Manager_ID: "USR-MGR-01",
        Manager_Email: "manager@allo-innoware.example",
        Leadership_Email: "leadership@allo-innoware.example",
        Manager_Alert_Delay_Minutes: 15,
        Manager_Acknowledgement_SLA_Minutes: 120,
        Resolution_SLA_Minutes: 1020,
        Active: "TRUE",
        Created_At: nowIso,
        Updated_At: nowIso
      }
    ];

    for (var t = 0; t < demoTasks.length; t++) {
      if (!TaskRepository.findById(demoTasks[t].Task_ID)) {
        SpreadsheetRepository.appendObjects("Task_Master", [demoTasks[t]]);
        TaskService.recordTaskVersion(demoTasks[t], actor || null, "[DEMO] Initialized evaluator showcase task rule");
        counts.tasks++;
      }
    }

    var demoCycles = [
      {
        Cycle_ID: "DEMO-HIST-TASK001-01",
        Task_ID: "TASK-001",
        Cycle_Number: 90,
        Occurrence_Key: "DEMO|TASK-001|" + twoDaysAgoKey,
        Previous_Cycle_ID: "",
        Next_Cycle_ID: "",
        Task_Name: "Daily Operations Update [DEMO History]",
        Assigned_Employee_ID: "USR-EMP-A",
        Assigned_Employee_Email: "employee.a@allo-innoware.example",
        Created_At: dueTwoDaysAgo,
        Due_At: dueTwoDaysAgo,
        Cycle_Status: "COMPLETED",
        Ticket_ID: "",
        Daily_Confirmation: "TRUE",
        Proof_Link: "https://chat.whatsapp.com/demo-attestation-log",
        Employee_Note: "[DEMO] Shared end-of-day operations update on team WhatsApp group.",
        Submitted_By: "employee.a@allo-innoware.example",
        Submitted_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(twoDaysAgoKey, "16:40", tz), tz),
        Completed_By: "employee.a@allo-innoware.example",
        Completed_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(twoDaysAgoKey, "16:40", tz), tz),
        Manager_Acknowledgement_Status: "NOT_REQUIRED",
        Escalation_Status: "NONE",
        Exception_Status: "NONE",
        Original_Due_At: dueTwoDaysAgo,
        SLA_Paused: "FALSE",
        Config_Version: "TASK-001-V001",
        Evidence_ID: "EVD-DEMO-001",
        Last_Updated_At: nowIso
      },
      {
        Cycle_ID: "DEMO-HIST-TASK002-01",
        Task_ID: "TASK-002",
        Cycle_Number: 91,
        Occurrence_Key: "DEMO|TASK-002|" + yesterdayKey,
        Previous_Cycle_ID: "",
        Next_Cycle_ID: "",
        Task_Name: "Portal Task A [DEMO History]",
        Assigned_Employee_ID: "USR-EMP-B",
        Assigned_Employee_Email: "employee.b@allo-innoware.example",
        Created_At: dueTwoDaysAgo,
        Due_At: dueYesterday,
        Cycle_Status: "COMPLETED",
        Ticket_ID: "TKT-DEMO-401",
        Daily_Confirmation: "FALSE",
        Proof_Link: "",
        Employee_Note: "[DEMO] Weekly portal queue reconciled on time.",
        Submitted_By: "employee.b@allo-innoware.example",
        Submitted_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "16:50", tz), tz),
        Completed_By: "employee.b@allo-innoware.example",
        Completed_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "16:50", tz), tz),
        Manager_Acknowledgement_Status: "NOT_REQUIRED",
        Escalation_Status: "NONE",
        Exception_Status: "EXTENSION_APPROVED",
        Exception_ID: "EXC-DEMO-002",
        Original_Due_At: dueTwoDaysAgo,
        SLA_Paused: "FALSE",
        Config_Version: "TASK-002-V001",
        Last_Updated_At: nowIso
      },
      {
        Cycle_ID: "DEMO-HIST-TASK003-01",
        Task_ID: "TASK-003",
        Cycle_Number: 89,
        Occurrence_Key: "DEMO|TASK-003|" + yesterdayKey,
        Previous_Cycle_ID: "",
        Next_Cycle_ID: "",
        Task_Name: "Portal Task B [DEMO History]",
        Assigned_Employee_ID: "USR-EMP-C",
        Assigned_Employee_Email: "employee.c@allo-innoware.example",
        Created_At: dueTwoDaysAgo,
        Due_At: dueYesterday,
        Cycle_Status: "COMPLETED",
        Ticket_ID: "TKT-DEMO-388",
        Daily_Confirmation: "FALSE",
        Proof_Link: "",
        Employee_Note: "[DEMO] Completed 18 minutes after deadline following manager check-in.",
        Submitted_By: "employee.c@allo-innoware.example",
        Submitted_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "17:18", tz), tz),
        Completed_By: "employee.c@allo-innoware.example",
        Completed_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "17:18", tz), tz),
        Manager_Acknowledgement_Status: "ACKNOWLEDGED",
        Manager_Reviewed_By: "manager@allo-innoware.example",
        Manager_Reviewed_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(yesterdayKey, "17:16", tz), tz),
        Manager_Comment: "[DEMO] Owner contacted; resolved cleanly within 2m of alert.",
        Escalation_Status: "NONE",
        Exception_Status: "NONE",
        Original_Due_At: dueYesterday,
        SLA_Paused: "FALSE",
        Config_Version: "TASK-003-V001",
        Last_Updated_At: nowIso
      },
      {
        Cycle_ID: "TASK-DEMO-101-CYCLE-000001",
        Task_ID: "TASK-DEMO-101",
        Cycle_Number: 1,
        Occurrence_Key: "DEMO|TASK-DEMO-101|000001",
        Previous_Cycle_ID: "",
        Next_Cycle_ID: "",
        Task_Name: "[DEMO] Client Compliance Reconciliation",
        Assigned_Employee_ID: "USR-EMP-A",
        Assigned_Employee_Email: "employee.a@allo-innoware.example",
        Created_At: dueTwoDaysAgo,
        Due_At: dueYesterday,
        Cycle_Status: "OPEN",
        Ticket_ID: "",
        Daily_Confirmation: "FALSE",
        Proof_Link: "",
        Employee_Note: "",
        Manager_Acknowledgement_Status: "PENDING",
        Escalation_Status: "NONE",
        Exception_Status: "EXTENSION_REQUESTED",
        Exception_ID: "EXC-DEMO-001",
        Original_Due_At: dueYesterday,
        SLA_Paused: "FALSE",
        Config_Version: "TASK-DEMO-101-V001",
        Last_Updated_At: nowIso
      },
      {
        Cycle_ID: "TASK-DEMO-102-CYCLE-000001",
        Task_ID: "TASK-DEMO-102",
        Cycle_Number: 1,
        Occurrence_Key: "DEMO|TASK-DEMO-102|000001",
        Previous_Cycle_ID: "",
        Next_Cycle_ID: "",
        Task_Name: "[DEMO] Vendor Portal SLA Audit",
        Assigned_Employee_ID: "USR-EMP-D",
        Assigned_Employee_Email: "employee.d@allo-innoware.example",
        Created_At: dueTwoDaysAgo,
        Due_At: dueTwoDaysAgo,
        Cycle_Status: "OPEN",
        Ticket_ID: "",
        Daily_Confirmation: "FALSE",
        Proof_Link: "",
        Employee_Note: "",
        Manager_Acknowledgement_Status: "ACKNOWLEDGED",
        Manager_Reviewed_By: "manager@allo-innoware.example",
        Manager_Reviewed_At: TimeUtils.formatIsoWithOffset(TimeUtils.buildDateTimeInZone(twoDaysAgoKey, "17:45", tz), tz),
        Manager_Comment: "[DEMO] Acknowledged overdue portal task; escalated at 10:00 AM next working day because proof remained pending.",
        Escalation_Status: "ESCALATED_UNRESOLVED",
        Escalation_Reason: "[DEMO] Acknowledged but still incomplete by next working day 10:00 IST.",
        Exception_Status: "NONE",
        Original_Due_At: dueTwoDaysAgo,
        SLA_Paused: "FALSE",
        Config_Version: "TASK-DEMO-102-V001",
        Last_Updated_At: nowIso
      }
    ];

    var newCycles = [];
    for (var c = 0; c < demoCycles.length; c++) {
      if (!CycleRepository.findByCycleId(demoCycles[c].Cycle_ID)) {
        newCycles.push(demoCycles[c]);
      }
    }
    if (newCycles.length > 0) {
      CycleRepository.insertCycles(newCycles);
      counts.cycles = newCycles.length;
    }

    var existingExcs = SpreadsheetRepository.readAllObjects("Task_Exceptions");
    var excIds = {};
    for (var e = 0; e < existingExcs.length; e++) excIds[existingExcs[e].Exception_ID] = true;
    var demoExcs = [
      {
        Exception_ID: "EXC-DEMO-001",
        Cycle_ID: "TASK-DEMO-101-CYCLE-000001",
        Task_ID: "TASK-DEMO-101",
        Exception_Type: "EXTENSION_REQUESTED",
        Exception_Status: "EXTENSION_REQUESTED",
        Requested_By_ID: "USR-EMP-A",
        Requested_By_Email: "employee.a@allo-innoware.example",
        Requested_At: nowIso,
        Reason: "[DEMO] Waiting on bank statement confirmation before closing portal ticket.",
        Original_Due_At: dueYesterday,
        Requested_Due_At: duePlus5,
        Target_Employee_Email: "",
        Reviewed_By_Email: "",
        Decision_At: "",
        Manager_Comment: "",
        Pause_Started_At: "",
        Pause_Ended_At: ""
      },
      {
        Exception_ID: "EXC-DEMO-002",
        Cycle_ID: "DEMO-HIST-TASK002-01",
        Task_ID: "TASK-002",
        Exception_Type: "EXTENSION_REQUESTED",
        Exception_Status: "EXTENSION_APPROVED",
        Requested_By_ID: "USR-EMP-B",
        Requested_By_Email: "employee.b@allo-innoware.example",
        Requested_At: dueTwoDaysAgo,
        Reason: "[DEMO] Vendor maintenance window postponed submission by 1 working day.",
        Original_Due_At: dueTwoDaysAgo,
        Requested_Due_At: dueYesterday,
        Target_Employee_Email: "",
        Reviewed_By_Email: "manager@allo-innoware.example",
        Decision_At: dueTwoDaysAgo,
        Manager_Comment: "[DEMO] Approved extension during portal maintenance.",
        Pause_Started_At: "",
        Pause_Ended_At: ""
      }
    ];
    for (var x = 0; x < demoExcs.length; x++) {
      if (!excIds[demoExcs[x].Exception_ID]) {
        SpreadsheetRepository.appendObjects("Task_Exceptions", [demoExcs[x]]);
        counts.exceptions++;
      }
    }

    var testEmail = ConfigService.getTestEmail();
    var demoNotifs = [
      {
        Notification_ID: "NTF-DEMO-001",
        Cycle_ID: "TASK-DEMO-102-CYCLE-000001",
        Unique_Event_Key: "DEMO_MANAGER_ALERT|TASK-DEMO-102-CYCLE-000001",
        Notification_Type: "MANAGER_ALERT",
        Notification_Priority: "HIGH",
        Recipient: testEmail,
        Subject: "[DEMO][TEST] Manager Alert: Vendor Portal SLA Audit Overdue",
        Notification_Status: "SENT",
        Created_At: dueTwoDaysAgo,
        Claimed_At: dueTwoDaysAgo,
        Sent_At: dueTwoDaysAgo,
        Retry_Count: 0,
        Last_Error: "",
        Delivery_Reference: "DEMO_MSG_001",
        Digest_Batch_ID: ""
      },
      {
        Notification_ID: "NTF-DEMO-002",
        Cycle_ID: "TASK-DEMO-102-CYCLE-000001",
        Unique_Event_Key: "DEMO_LEADERSHIP_UNRESOLVED|TASK-DEMO-102-CYCLE-000001",
        Notification_Type: "LEADERSHIP_UNRESOLVED",
        Notification_Priority: "CRITICAL",
        Recipient: testEmail,
        Subject: "[DEMO][TEST] Leadership Escalation: TASK-DEMO-102 Unresolved",
        Notification_Status: "SENT",
        Created_At: dueYesterday,
        Claimed_At: dueYesterday,
        Sent_At: dueYesterday,
        Retry_Count: 0,
        Last_Error: "",
        Delivery_Reference: "DEMO_MSG_002",
        Digest_Batch_ID: ""
      },
      {
        Notification_ID: "NTF-DEMO-003",
        Cycle_ID: "TASK-DEMO-101-CYCLE-000001",
        Unique_Event_Key: "DEMO_UNKNOWN_RECONCILE|TASK-DEMO-101-CYCLE-000001",
        Notification_Type: "MANAGER_ALERT",
        Notification_Priority: "HIGH",
        Recipient: testEmail,
        Subject: "[DEMO][TEST] Needs Admin Reconciliation (Simulated UNKNOWN State)",
        Notification_Status: "UNKNOWN",
        Created_At: dueYesterday,
        Claimed_At: dueYesterday,
        Sent_At: "",
        Retry_Count: 1,
        Last_Error: "[DEMO] Simulated script interruption post-claim; verify via Settings -> Health & Backups.",
        Delivery_Reference: "",
        Digest_Batch_ID: ""
      }
    ];
    for (var n = 0; n < demoNotifs.length; n++) {
      if (!NotificationRepository.findByEventKey(demoNotifs[n].Unique_Event_Key)) {
        NotificationRepository.insertNotification(demoNotifs[n]);
        counts.outbox++;
      }
    }

    var evRows = SpreadsheetRepository.readAllObjects("Evidence_Registry");
    var hasDemoEv = evRows.some(function (r) { return r.Evidence_ID === "EVD-DEMO-001"; });
    if (!hasDemoEv) {
      SpreadsheetRepository.appendObjects("Evidence_Registry", [{
        Evidence_ID: "EVD-DEMO-001",
        Cycle_ID: "DEMO-HIST-TASK001-01",
        Task_ID: "TASK-001",
        Evidence_Type: "URL_PROOF",
        File_ID: "",
        Original_Filename: "whatsapp-confirmation-link.url",
        Mime_Type: "text/plain",
        Size_Bytes: 0,
        Proof_Url: "https://chat.whatsapp.com/demo-attestation-log",
        Uploaded_By: "employee.a@allo-innoware.example",
        Uploaded_At: nowIso,
        Storage_Scope: "PRIVATE"
      }]);
      counts.evidence++;
    }

    var existingReports = AuditRepository.listAIReports(50);
    var hasDemoRpt = existingReports.some(function (r) { return r.Report_ID === "RPT-DEMO-001"; });
    if (!hasDemoRpt) {
      AuditRepository.appendAIReport({
        Report_ID: "RPT-DEMO-001",
        Report_Type: "DAILY_REPORT",
        Generated_At: nowIso,
        Reporting_Period: "[DEMO] Sample Period (" + todayKey + ")",
        Operational_Snapshot: JSON.stringify({ sample: true, note: "Demo snapshot seeded for evaluator walkthrough" }),
        Provider: "GROQ",
        Model: "openai/gpt-oss-20b",
        AI_Summary: "[DEMO SAMPLE REPORT] Seeded sample summary showing completed daily WhatsApp confirmation (DEMO-HIST-TASK001-01), approved extension history (EXC-DEMO-002), and open escalated items requiring follow-up (TASK-DEMO-101-CYCLE-000001, TASK-DEMO-102-CYCLE-000001).",
        Identified_Risks: JSON.stringify([
          "[DEMO] Pending deadline extension EXC-DEMO-001 awaits manager review on TASK-DEMO-101-CYCLE-000001.",
          "[DEMO] Notification NTF-DEMO-003 is in UNKNOWN state awaiting administrator verification."
        ]),
        Recommendations: JSON.stringify([
          "[DEMO] Approve or reject EXC-DEMO-001 in Operations -> Review.",
          "[DEMO] Reconcile NTF-DEMO-003 in Settings -> Health & Backups -> Notification Outbox."
        ]),
        Generation_Status: "DEMO_SAMPLE"
      });
      counts.aiReports++;
    }

    ReportingService.refreshOperationalViews();
    AuditService.logAction({
      actor: actor || { userId: "SYSTEM", email: "system", role: "ADMIN", verified: true },
      action: "EVALUATOR_DEMO_SEEDED",
      newValue: "tasks=" + counts.tasks + ",cycles=" + counts.cycles + ",exceptions=" + counts.exceptions + ",outbox=" + counts.outbox,
      description: "[DEMO] Idempotently seeded evaluator showcase records across operational & log sheets.",
      requestId: requestId || ""
    });

    return {
      seeded: true,
      alreadyPopulated: counts.cycles === 0 && counts.tasks === 0 && counts.exceptions === 0,
      counts: counts,
      dueToday: dueToday,
      message: "Evaluator demo dataset ready (" + counts.cycles + " new cycle(s), " + counts.exceptions + " exception(s), " + counts.outbox + " outbox alert(s))."
    };
  }

  return {
    seedEvaluatorDemoData: seedEvaluatorDemoData
  };
})();
