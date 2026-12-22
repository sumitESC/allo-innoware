# SLA & Leadership Escalation Policy

## 1. Default Operational Timings (Asia/Kolkata)
All timings are configurable via `Task_Master` and `Settings`:

| Event | Default Timing | Behavior |
|---|---|---|
| Employee Deadline | `17:00` IST | Task due time in task's timezone (`Asia/Kolkata`). |
| Level 1 — Manager Overdue Alert | `+15 min` (`17:15` IST) | Queues `MANAGER_ALERT|<Cycle_ID>` in `Notification_Outbox`; sets `Manager_Acknowledgement_Status = PENDING`. |
| Level 2 — Leadership Escalation (No Ack) | `+120 min` after alert (`19:15` IST) | If `Manager_Acknowledgement_Status === 'PENDING'`, queues `LEADERSHIP_NO_ACK|<Cycle_ID>` and sets `Escalation_Status = ESCALATED_NO_ACK`. |
| Level 3 — Unresolved Task Escalation | Next Working Day `10:00` AM IST | If `Manager_Acknowledgement_Status === 'ACKNOWLEDGED'` but `Cycle_Status === 'OPEN'`, queues `LEADERSHIP_UNRESOLVED|<Cycle_ID>` and sets `Escalation_Status = ESCALATED_UNRESOLVED`. |

## 2. Independent Completion vs Acknowledgement
- Manager acknowledgement records `Manager_Reviewed_By`, `Manager_Reviewed_At`, and `Manager_Comment`.
- **Acknowledging NEVER marks a task `COMPLETED`.** Only valid employee proof submission closes the cycle.

## 3. Completion Cancellation & Holiday Awareness
- Completing a cycle before an alert or escalation fires calls `NotificationService.cancelPendingForCycle`, cancelling `PENDING`/`FAILED` queued events while preserving historical `SENT` rows.
- `TimeUtils.nextWorkingDayKey()` skips configured non-working weekends (`SAT`, `SUN`) and active dates in `Holiday_Calendar` when computing both daily task cycles and next-working-day 10:00 AM resolution escalations.

## 4. Best-Effort Trigger Semantics & Outbox Reliability
- The Apps Script scheduler (`processOperationalTasks`) runs on a 5-minute time-driven trigger (best-effort per Apps Script runtime scheduling). Threshold evaluations fire on the first scheduler run at or after the SLA timestamp.
- `Notification_Outbox` guarantees deduplicated reservation via `Unique_Event_Key` and `LockService`, handles transient retries up to 3 attempts before `Dead_Letter_Log`, and marks post-handoff uncertain failures `UNKNOWN` (requiring manual admin reconciliation instead of blind duplicate emailing).

