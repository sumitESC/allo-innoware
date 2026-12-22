var EscalationService = (function () {
  function evaluateEscalationForCycle(ctx) {
    var cycle = ctx.cycle;
    var task = ctx.task;
    var now = ctx.now;
    var due = ctx.due;
    var ackDeadlineAt = ctx.ackDeadlineAt;
    var resolutionDeadlineAt = ctx.resolutionDeadlineAt;
    var ackStatus = ctx.ackStatus;
    var escStatus = ctx.escStatus;

    var out = { noAckQueued: 0, unresolvedQueued: 0 };

    if (ackStatus === "PENDING" && now.getTime() >= ackDeadlineAt.getTime()) {
      var noAckEventKey = "LEADERSHIP_NO_ACK|" + cycle.Cycle_ID;
      var q1 = NotificationService.reserveOutboxEvent({
        cycle: cycle,
        task: task,
        notificationType: "LEADERSHIP_NO_ACK",
        notificationPriority: "HIGH",
        recipient: task.Leadership_Email,
        uniqueEventKey: noAckEventKey,
        subject: "[Allo Innoware Escalation L2] Missing Manager Acknowledgement: " + cycle.Task_Name + " (" + cycle.Cycle_ID + ")",
        skipLock: Boolean(ctx.skipLock),
        extraContext: {
          managerAlertAt: TimeUtils.formatIsoWithOffset(ctx.managerAlertAt, task.Timezone),
          ackDeadlineAt: TimeUtils.formatIsoWithOffset(ackDeadlineAt, task.Timezone),
          overdueMinutes: TimeUtils.minutesBetween(now, due)
        }
      });
      if (q1.created) out.noAckQueued++;

      if (escStatus === "NONE") {
        CycleRepository.updateCycleByRow(cycle._rowIndex, {
          Escalation_Status: "ESCALATED_NO_ACK",
          Escalation_Reason: "Manager acknowledgement SLA expired without review."
        });
        AuditService.logAction({
          action: "LEADERSHIP_ESCALATION_L2",
          taskId: cycle.Task_ID,
          cycleId: cycle.Cycle_ID,
          oldValue: escStatus,
          newValue: "ESCALATED_NO_ACK",
          description: "Manager did not acknowledge within configured SLA."
        });
      }
      return out;
    }

    if (ackStatus === "ACKNOWLEDGED" && now.getTime() >= resolutionDeadlineAt.getTime()) {
      var unresKey = "LEADERSHIP_UNRESOLVED|" + cycle.Cycle_ID;
      var q2 = NotificationService.reserveOutboxEvent({
        cycle: cycle,
        task: task,
        notificationType: "LEADERSHIP_UNRESOLVED",
        notificationPriority: "HIGH",
        recipient: task.Leadership_Email,
        uniqueEventKey: unresKey,
        subject: "[Allo Innoware Escalation L3] Unresolved Operational Task: " + cycle.Task_Name + " (" + cycle.Cycle_ID + ")",
        skipLock: Boolean(ctx.skipLock),
        extraContext: {
          managerReviewedBy: cycle.Manager_Reviewed_By,
          managerReviewedAt: cycle.Manager_Reviewed_At,
          managerComment: cycle.Manager_Comment,
          overdueMinutes: TimeUtils.minutesBetween(now, due),
          resolutionDeadlineAt: TimeUtils.formatIsoWithOffset(resolutionDeadlineAt, task.Timezone)
        }
      });
      if (q2.created) out.unresolvedQueued++;

      if (escStatus !== "ESCALATED_UNRESOLVED") {
        CycleRepository.updateCycleByRow(cycle._rowIndex, {
          Escalation_Status: "ESCALATED_UNRESOLVED",
          Escalation_Reason: "Task remained incomplete past next working day resolution SLA (" + ConfigService.getSetting("DEFAULT_RESOLUTION_SLA", "10:00") + ")."
        });
        AuditService.logAction({
          action: "LEADERSHIP_ESCALATION_L3",
          taskId: cycle.Task_ID,
          cycleId: cycle.Cycle_ID,
          oldValue: escStatus,
          newValue: "ESCALATED_UNRESOLVED",
          description: "Task unresolved after manager acknowledgement by next working day 10:00 AM."
        });
      }
    }

    return out;
  }

  return {
    evaluateEscalationForCycle: evaluateEscalationForCycle
  };
})();
