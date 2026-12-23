var AssistantService = (function () {
  function buildStep(id, title, status, detail) {
    return { step: id, title: title, status: status || "done", detail: detail || "" };
  }

  function findOpenCycleForText(text, actor) {
    var lower = String(text || "").toLowerCase();
    var all = CycleRepository.listOpenCycles();
    var accessible = all.filter(function (c) {
      return AccessControl.canAccessCycleAsEmployee(actor, c) || AccessControl.canManageCycle(actor, c, TaskRepository.findById(c.Task_ID)) || actor.role === "ADMIN";
    });
    if (accessible.length === 0) return { cycle: null, candidates: [] };

    var cidMatch = String(text || "").match(/TASK-\d+-CYCLE-\d+/i);
    if (cidMatch) {
      var up = cidMatch[0].toUpperCase();
      for (var i = 0; i < accessible.length; i++) {
        if (accessible[i].Cycle_ID === up) return { cycle: accessible[i], candidates: accessible };
      }
    }

    var tidMatch = String(text || "").match(/TASK-\d+/i);
    if (tidMatch) {
      var tid = tidMatch[0].toUpperCase();
      for (var j = 0; j < accessible.length; j++) {
        if (accessible[j].Task_ID === tid) return { cycle: accessible[j], candidates: accessible };
      }
    }

    for (var k = 0; k < accessible.length; k++) {
      if (lower.indexOf(String(accessible[k].Task_Name).toLowerCase()) !== -1) {
        return { cycle: accessible[k], candidates: accessible };
      }
    }
    var aliasTaskId = "";
    if (/\b(daily|whatsapp|operations update)\b/.test(lower)) aliasTaskId = "TASK-001";
    else if (/\b(task\s*a|7\s*-?\s*day|weekly\s*portal)\b/.test(lower)) aliasTaskId = "TASK-002";
    else if (/\b(task\s*b|15\s*-?\s*day|biweekly)\b/.test(lower)) aliasTaskId = "TASK-003";
    else if (/\b(task\s*c|30\s*-?\s*day|monthly)\b/.test(lower)) aliasTaskId = "TASK-004";
    if (aliasTaskId) {
      var aliasMatches = accessible.filter(function (c) { return c.Task_ID === aliasTaskId; });
      if (aliasMatches.length >= 1) return { cycle: aliasMatches[0], candidates: accessible };
    }
    if (accessible.length === 1) {
      return { cycle: accessible[0], candidates: accessible };
    }
    return { cycle: null, candidates: accessible };
  }

  function detectIntent(reqObj, actor) {
    if (reqObj.action) {
      return String(reqObj.action).toUpperCase();
    }
    var msg = String(reqObj.message || "").trim();
    var low = msg.toLowerCase();

    if (/(\bclose all\b|\bcomplete all\b|\bmark all\b|\bapprove all\b)/i.test(low)) {
      return "REJECT_BULK";
    }
    if (/^(open|go to|navigate|switch to)\s+(workbench|employee|operations|manager|dashboard|insights|ai|settings|admin|guide)/i.test(low)) {
      return "NAVIGATE";
    }
    if (/\b(auto setup|auto-setup|setup all|full setup|automate everything|install trigger)\b/i.test(low)) {
      return "FULL_AUTO_SETUP";
    }
    if (/\b(run scheduler|process tasks|trigger scheduler)\b/i.test(low)) {
      return "RUN_SCHEDULER";
    }
    if (/\b(health check|system health|run check|health)\b/i.test(low)) {
      return "SYSTEM_HEALTH_CHECK";
    }
    if (/\b(create backup|backup now|take backup|backup)\b/i.test(low)) {
      return "CREATE_BACKUP";
    }
    if (/\b(seed demo|seed evaluator|load demo data|sample data)\b/i.test(low)) {
      return "SEED_DEMO_DATA";
    }
    if (/\b(device|tester|who opened|usage log|activity log)\b/i.test(low)) {
      return "DEVICE_ACTIVITY_SUMMARY";
    }
    if (/\b(acknowledge|ack issue|review issue|log review|ack\b)\b/i.test(low)) {
      return "ACKNOWLEDGE_ISSUE";
    }
    if (/\b(request extension|extend|extension)\b/i.test(low)) {
      return "REQUEST_EXTENSION";
    }
    if (/\b(block|blocked|blocker)\b/i.test(low)) {
      return "REPORT_BLOCKER";
    }
    if (/\b(complete|submit|finish|done|confirm|whatsapp|shared update|close task|close cycle|mark completed|task\s*[abc]|portal task)\b/i.test(low)) {
      return "COMPLETE_TASK";
    }
    if (/\b(my tasks|open tasks|what.*my tasks|pending tasks|list tasks|show tasks|show pending|open cycles|my work|what is due)\b/i.test(low)) {
      return "LIST_MY_TASKS";
    }
    if (/\b(team status|manager summary|overdue|escalation|summary|report|why|bottleneck|analyze|status|dashboard)\b/i.test(low)) {
      return (actor.role === "EMPLOYEE" && /\bmy\b/i.test(low)) ? "LIST_MY_TASKS" : "ASK_AI_INSIGHTS";
    }
    return "HELP";
  }

  function runWorkflow(reqObj, actor, requestId) {
    var msg = HtmlSanitizer.sanitizePlainText(reqObj.message || "", 800);
    var intent = detectIntent(reqObj, actor);
    var steps = [
      buildStep(1, "Verify user session & permissions", "done", actor.email + " (" + actor.role + ")")
    ];
    var response = {
      intent: intent,
      status: "COMPLETED",
      reply: "",
      steps: steps,
      quickOptions: [],
      needsInput: null,
      refreshView: false,
      navigateTo: null,
      data: {}
    };

    try {
      if (intent === "REJECT_BULK") {
        steps.push(buildStep(2, "Safety policy check", "failed", "Wildcard/bulk completion blocked"));
        throw new Error("SECURITY_GUARD: Assistant executes one explicit task cycle at a time with valid proof.");
      }

      if (intent === "NAVIGATE") {
        var lowNav = msg.toLowerCase();
        var targetPage = "employee";
        if (lowNav.indexOf("operation") !== -1 || lowNav.indexOf("manager") !== -1 || lowNav.indexOf("dashboard") !== -1) targetPage = "manager";
        else if (lowNav.indexOf("insight") !== -1 || lowNav.indexOf("ai") !== -1) targetPage = "ai-assistant";
        else if (lowNav.indexOf("setting") !== -1 || lowNav.indexOf("admin") !== -1) targetPage = "admin";
        else if (lowNav.indexOf("guide") !== -1) targetPage = "guide";
        steps.push(buildStep(2, "Resolve target route", "done", targetPage));
        response.navigateTo = targetPage;
        response.reply = "Opening " + targetPage + ".";
      } else if (intent === "LIST_MY_TASKS") {
        var my = EmployeeApi.getMyTasks({}, actor);
        steps.push(buildStep(2, "Load open cycles", "done", my.counts.open + " open, " + my.counts.overdue + " overdue"));
        steps.push(buildStep(3, "Prepare action shortcuts", "done", "Ready"));
        response.data = { openTasks: my.openTasks };
        if (my.openTasks.length === 0) {
          response.reply = "All assigned cycles are complete.";
        } else {
          response.reply = "Found " + my.openTasks.length + " open task(s). Select one to complete it step-by-step:";
          response.quickOptions = my.openTasks.slice(0, 4).map(function (t) {
            return {
              label: "Complete " + t.Task_Name + " (" + t.Cycle_ID + ")",
              action: "COMPLETE_TASK",
              cycle_id: t.Cycle_ID
            };
          });
        }
      } else if (intent === "COMPLETE_TASK") {
        var targetCycle = reqObj.cycle_id ? CycleRepository.findByCycleId(reqObj.cycle_id) : null;
        var resolved = targetCycle ? { cycle: targetCycle, candidates: [targetCycle] } : findOpenCycleForText(msg, actor);
        if (!resolved.cycle) {
          if (resolved.candidates.length === 0) {
            steps.push(buildStep(2, "Find open cycle", "done", "0 open tasks available"));
            response.reply = "No open tasks assigned to " + actor.email + " right now.";
            return response;
          }
          steps.push(buildStep(2, "Identify task cycle", "pending", "Waiting for cycle selection"));
          response.status = "NEEDS_INPUT";
          response.reply = "Which open task should I complete?";
          response.quickOptions = resolved.candidates.slice(0, 4).map(function (t) {
            return { label: t.Task_Name + " (" + t.Cycle_ID + ")", action: "COMPLETE_TASK", cycle_id: t.Cycle_ID };
          });
          return response;
        }

        var cy = resolved.cycle;
        var task = TaskRepository.findById(cy.Task_ID) || {};
        steps.push(buildStep(2, "Lock target cycle", "done", cy.Cycle_ID + " (" + cy.Task_Name + ")"));

        var reqProof = task.Required_Proof_Type || "TICKET_ID";
        var ticketId = HtmlSanitizer.sanitizePlainText(reqObj.ticket_id || "", 64);
        if (!ticketId && reqProof === "TICKET_ID") {
          var tktKw = msg.match(/\b(?:ticket(?:\s*id)?|tkt|#)\s*[:#-]?\s*([A-Za-z0-9][A-Za-z0-9._\-\/#]{1,32})\b/i);
          if (tktKw && tktKw[1]) {
            var kwCand = String(tktKw[1]).toUpperCase();
            if (kwCand.indexOf("TASK-") !== 0 && kwCand.indexOf("WITH") !== 0 && /\d/.test(kwCand)) {
              ticketId = kwCand;
            }
          }
          if (!ticketId) {
            var tktMatches = msg.match(/\b([A-Za-z]{2,10}[-_]?\d+[A-Za-z0-9_-]*)\b/g) || [];
            for (var tm = 0; tm < tktMatches.length; tm++) {
              var cand = String(tktMatches[tm]).toUpperCase();
              if (cand.indexOf("TASK-") !== 0 && cand.indexOf("CYCLE-") !== 0 && /\d/.test(cand)) {
                ticketId = cand;
                break;
              }
            }
          }
        }
        var waConfirmed = Boolean(reqObj.daily_confirmation) || (reqProof === "WHATSAPP_CONFIRMATION" && /\b(confirm|yes|shared|whatsapp)\b/i.test(msg));

        if (reqProof === "TICKET_ID" && ticketId.length < 3) {
          steps.push(buildStep(3, "Collect required Ticket ID", "pending", "Awaiting user input"));
          response.status = "NEEDS_INPUT";
          response.reply = "Ready to close " + cy.Task_Name + " (" + cy.Cycle_ID + "). Enter the Ticket ID:";
          response.needsInput = {
            action: "COMPLETE_TASK",
            cycle_id: cy.Cycle_ID,
            field: "ticket_id",
            placeholder: "e.g. TKT-7421"
          };
          return response;
        }

        if (reqProof === "WHATSAPP_CONFIRMATION" && !waConfirmed) {
          steps.push(buildStep(3, "Confirm WhatsApp attestation", "pending", "Awaiting confirmation"));
          response.status = "NEEDS_INPUT";
          response.reply = "Confirm you posted today's update for " + cy.Task_Name + " (" + cy.Cycle_ID + ") to complete it:";
          response.quickOptions = [{
            label: "Confirm & Complete " + cy.Cycle_ID,
            action: "COMPLETE_TASK",
            cycle_id: cy.Cycle_ID,
            daily_confirmation: true
          }];
          return response;
        }

        var subRes = SubmissionService.submitCompletion({
          cycle_id: cy.Cycle_ID,
          ticket_id: ticketId,
          daily_confirmation: waConfirmed,
          employee_note: HtmlSanitizer.sanitizePlainText(reqObj.employee_note || "Submitted via Ops Assistant", 300)
        }, actor, requestId);

        steps.push(buildStep(3, "Validate proof & close cycle", "done", subRes.cycle.Cycle_Status));
        steps.push(buildStep(4, "Generate next recurring cycle", "done", subRes.nextCycle ? subRes.nextCycle.Cycle_ID : "None"));
        response.refreshView = true;
        response.data = subRes;
        response.reply = "Completed " + subRes.cycle.Cycle_ID + (subRes.nextCycle ? (". Next cycle created: " + subRes.nextCycle.Cycle_ID + " (Due " + subRes.nextCycle.Due_At.slice(0, 16) + ").") : ".");
      } else if (intent === "REPORT_BLOCKER" || intent === "REQUEST_EXTENSION") {
        var excType = intent === "REPORT_BLOCKER" ? "BLOCKED" : "EXTENSION_REQUESTED";
        var targetExc = reqObj.cycle_id ? { cycle: CycleRepository.findByCycleId(reqObj.cycle_id), candidates: [] } : findOpenCycleForText(msg, actor);
        if (!targetExc.cycle) {
          steps.push(buildStep(2, "Select open cycle", "pending", "Choose target cycle"));
          response.status = "NEEDS_INPUT";
          response.reply = "Select which open cycle needs an exception:";
          response.quickOptions = (targetExc.candidates || []).slice(0, 4).map(function (t) {
            return { label: t.Task_Name + " (" + t.Cycle_ID + ")", action: intent, cycle_id: t.Cycle_ID };
          });
          return response;
        }
        var reasonTxt = HtmlSanitizer.sanitizePlainText(reqObj.reason || "", 500);
        if (reasonTxt.length < 5) {
          steps.push(buildStep(2, "Capture exception reason", "pending", targetExc.cycle.Cycle_ID));
          response.status = "NEEDS_INPUT";
          response.reply = "Provide the reason for " + excType + " on " + targetExc.cycle.Cycle_ID + ":";
          response.needsInput = {
            action: intent,
            cycle_id: targetExc.cycle.Cycle_ID,
            field: "reason",
            placeholder: "Explain blocker or extension need..."
          };
          return response;
        }
        var excRes = ExceptionService.requestException({
          cycle_id: targetExc.cycle.Cycle_ID,
          exception_type: excType,
          requested_due_at: reqObj.requested_due_at || "",
          reason: reasonTxt
        }, actor, requestId);
        steps.push(buildStep(2, "Log exception request", "done", excRes.exception.Exception_ID));
        steps.push(buildStep(3, "Queue manager approval", "done", excType));
        response.refreshView = true;
        response.data = excRes;
        response.reply = "Logged " + excType + " (" + excRes.exception.Exception_ID + ") on " + targetExc.cycle.Cycle_ID + " for manager approval.";
      } else if (intent === "ACKNOWLEDGE_ISSUE") {
        AccessControl.requirePermission(actor, "ACKNOWLEDGE_ISSUE");
        var pendingRevs = ManagerService.getPendingReviews(actor);
        var revCycleId = reqObj.cycle_id || (pendingRevs.length === 1 ? pendingRevs[0].Cycle_ID : "");
        if (!revCycleId) {
          steps.push(buildStep(2, "Check pending reviews", "done", pendingRevs.length + " pending"));
          if (pendingRevs.length === 0) {
            response.reply = "No cycles currently require manager acknowledgement.";
            return response;
          }
          response.status = "NEEDS_INPUT";
          response.reply = "Select which overdue cycle to acknowledge:";
          response.quickOptions = pendingRevs.slice(0, 4).map(function (c) {
            return { label: "Review " + c.Task_Name + " (" + c.Cycle_ID + ")", action: "ACKNOWLEDGE_ISSUE", cycle_id: c.Cycle_ID };
          });
          return response;
        }
        var mgrComment = HtmlSanitizer.sanitizePlainText(reqObj.manager_comment || "", 400);
        if (!mgrComment) {
          steps.push(buildStep(2, "Capture review note", "pending", revCycleId));
          response.status = "NEEDS_INPUT";
          response.reply = "Enter your review comment to acknowledge " + revCycleId + ":";
          response.needsInput = {
            action: "ACKNOWLEDGE_ISSUE",
            cycle_id: revCycleId,
            field: "manager_comment",
            placeholder: "e.g. Following up with owner today"
          };
          return response;
        }
        var ackRes = ManagerService.acknowledgeIssue({ cycle_id: revCycleId, manager_comment: mgrComment }, actor, requestId);
        steps.push(buildStep(2, "Record manager review", "done", revCycleId));
        steps.push(buildStep(3, "Keep cycle open pending proof", "done", ackRes.cycle.Cycle_Status));
        response.refreshView = true;
        response.data = ackRes;
        response.reply = "Acknowledged " + revCycleId + ". Task remains OPEN until employee proof is submitted.";
      } else if (intent === "FULL_AUTO_SETUP") {
        AccessControl.requirePermission(actor, "MANAGE_CONFIG");
        var autoRes = setupAllAutomated({
          actor: actor,
          requestId: requestId,
          seedStarterData: ConfigService.getEnvironment() !== "PRODUCTION"
        });
        steps.push(buildStep(2, "Initialize sheets & recurring config", "done", autoRes.initialization.sheets + " tabs verified"));
        steps.push(buildStep(3, "Install 5-minute background trigger", "done", autoRes.triggerInstalledNow ? "Installed" : "Already active"));
        steps.push(buildStep(4, "Run immediate operational pass", "done", autoRes.scheduler.summary || autoRes.scheduler.status));
        response.refreshView = true;
        response.data = autoRes;
        response.reply = autoRes.message;
      } else if (intent === "RUN_SCHEDULER") {
        AccessControl.requirePermission(actor, "RUN_SCHEDULER");
        var sched = Scheduler.runOperationalCycle();
        steps.push(buildStep(2, "Generate due cycles & evaluate SLA", "done", sched.summary));
        response.refreshView = true;
        response.data = sched;
        response.reply = "Scheduler completed (" + sched.status + "): " + sched.summary;
      } else if (intent === "SYSTEM_HEALTH_CHECK") {
        AccessControl.requirePermission(actor, "VIEW_SYSTEM_HEALTH");
        var hc = HealthMonitor.runSystemHealthCheck(false);
        steps.push(buildStep(2, "Inspect sheets, timezone, quota & gateway", "done", hc.passedCount + "/" + hc.totalChecks + " passed"));
        response.data = hc;
        response.reply = "System Health: " + hc.passedCount + "/" + hc.totalChecks + " checks healthy. Email quota left: " + hc.observability.remainingEmailQuota + ".";
      } else if (intent === "CREATE_BACKUP") {
        var bkp = RecoveryService.createOperationalBackup(actor, requestId, "ASSISTANT");
        steps.push(buildStep(2, "Create & verify workbook snapshot", "done", bkp.Backup_ID));
        response.refreshView = true;
        response.data = bkp;
        response.reply = "Backup " + bkp.Backup_ID + " created and integrity verified (" + bkp.Integrity_Verified + ").";
      } else if (intent === "SEED_DEMO_DATA") {
        var seedRes = EvaluatorSeed.seedEvaluatorDemoData(actor, requestId);
        steps.push(buildStep(2, "Populate evaluator showcase records", "done", seedRes.counts.cycles + " cycles seeded"));
        response.refreshView = true;
        response.data = seedRes;
        response.reply = seedRes.message;
      } else if (intent === "DEVICE_ACTIVITY_SUMMARY") {
        var tel = TelemetryService.listDeviceTelemetry(actor);
        steps.push(buildStep(2, "Query tracked devices & logs", "done", tel.devices.length + " device(s), " + tel.activities.length + " event(s)"));
        response.data = tel;
        response.reply = "Tracked " + tel.devices.length + " unique device(s) and " + tel.activities.length + " recorded activity event(s). Supabase sync: " + tel.supabaseMessage + ".";
      } else if (intent === "ASK_AI_INSIGHTS") {
        var aiRes = AIIntelligenceService.askAssistant(msg, actor, requestId, {});
        steps.push(buildStep(2, "Build role-scoped operational snapshot", "done", "Read-only facts"));
        if (aiRes.success) {
          steps.push(buildStep(3, "Analyze via " + aiRes.provider, "done", (aiRes.latency_ms || 0) + " ms"));
          response.reply = aiRes.text;
          response.data = aiRes;
        } else if (AccessControl.hasPermission(actor, "VIEW_TEAM_DASHBOARD")) {
          var dash = ManagerService.getManagerDashboard(actor, {});
          steps.push(buildStep(3, "Fallback to deterministic metrics", "done", dash.summary.totalCycles + " cycles"));
          response.reply = "Deterministic summary: " + dash.summary.totalCycles + " total cycles (" + dash.summary.completed + " completed, " + dash.summary.pending + " pending, " + dash.summary.overdue + " overdue).";
          response.data = dash.summary;
        } else {
          var mySum = EmployeeApi.getMyTasks({}, actor);
          steps.push(buildStep(3, "Fallback to personal task summary", "done", mySum.counts.open + " open"));
          response.reply = "You have " + mySum.counts.open + " open cycle(s) (" + mySum.counts.overdue + " overdue) and " + mySum.counts.completed + " completed cycle(s).";
          response.data = mySum.counts;
        }
      } else {
        steps.push(buildStep(2, "Ready for instructions", "done", "Focused single-task mode"));
        response.reply = "Tell me a single task to perform — for example: 'Show my open tasks', 'Complete Portal Task A with ticket TKT-101', 'Acknowledge overdue cycle', 'Run scheduler', 'Run health check', or 'Show device activity'.";
        response.quickOptions = [
          { label: "Show my open tasks", action: "LIST_MY_TASKS" },
          { label: "Summarize overdue tasks", action: "ASK_AI_INSIGHTS", message: "Which tasks are overdue today?" }
        ];
      }

      try {
        TelemetryService.recordActivity({
          device: reqObj.device || {},
          page_name: reqObj.page_name || "assistant",
          action_type: "ASSISTANT_TASK",
          target_id: (response.data && response.data.cycle && response.data.cycle.Cycle_ID) || intent,
          status: response.status === "NEEDS_INPUT" ? "PENDING_INPUT" : "SUCCESS",
          details: intent + ": " + String(response.reply || "").slice(0, 140),
          skipSupabaseSync: true
        }, actor);
      } catch (_te) {}

      return response;
    } catch (err) {
      steps.push(buildStep(steps.length + 1, "Task halted cleanly", "failed", err.message));
      response.status = "ERROR";
      response.reply = err.message;
      return response;
    }
  }

  return {
    runWorkflow: runWorkflow
  };
})();
