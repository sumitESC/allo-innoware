# API Reference

## 1. Apps Script Browser API Contract (`google.script.run`)

All `api*` functions accept `{ request_id?: string, ...params }` and return:

```json
{
  "success": true,
  "request_id": "REQ-...",
  "data": {},
  "message": "OK",
  "error": null
}
```

### Authentication
- `apiGetCurrentUser(req)` — Resolves active Google identity via `Session.getActiveUser().getEmail()` against `Users`.
- `apiGetUserPermissions(req)` — Returns active role and permission matrix.

### Employee
- `apiGetMyTasks(req)` — Returns open cycles, overdue counts, and personal completion history scoped to authenticated user.
- `apiGetMyTaskHistory(req)` — Returns historical completed cycles for authenticated user.
- `apiSubmitCompletion({ request_id, cycle_id, ticket_id?, daily_confirmation?, proof_link?, employee_note? })` — Validates assignment, open status, required proof, idempotency `request_id`, closes cycle, logs audit, generates next cycle, cancels future alerts.

### Manager
- `apiGetManagerDashboard({ filters })` — Returns team totals, employee performance, consolidated cycle list, recent audits, and outbox items.
- `apiGetPendingReviews(req)` — Lists cycles with `Manager_Acknowledgement_Status === 'PENDING'`.
- `apiAcknowledgeIssue({ request_id, cycle_id, manager_comment })` — Records manager review metadata without marking task completed.
- `apiGetEscalationHistory(req)` — Lists cycles with L1/L2/L3 escalation or acknowledgement records.

### Admin & Reliability
- `apiGetSystemHealth({ includeLiveAIProbes })` — Runs 14-point `HealthMonitor.runSystemHealthCheck` + triggers + logs + outbox + DLQ.
- `apiGetConfiguration(req)` / `apiUpdateConfiguration({ settings })` — Reads/updates non-secret operational settings.
- `apiSaveTaskRule(req)` / `apiSaveUser(req)` — Creates or updates `Task_Master` and `Users` entries.
- `apiRunSystemCheck(req)` / `apiRunSchedulerNow(req)` / `apiRunTestSuite(req)`.
- `apiReconcileNotification({ notification_id, resolution_action })` — Reconciles `UNKNOWN` / stale `CLAIMED` notifications (`MARK_SENT | APPROVE_RESEND | CANCEL`).
- `apiCreateBackup(req)` — Creates timestamped copy of operational spreadsheet.

### AI Intelligence
- `apiAskManagerAssistant({ question })` — Role-scoped read-only operational query routed to Groq (quick) or Gemini (complex/trends).
- `apiGenerateDailyReport(req)` — Generates Groq daily report and appends to `AI_Reports`.
- `apiGenerateWeeklyReport(req)` — Generates Gemini weekly analysis and appends to `AI_Reports`.
- `apiGetAIProviderStatus(req)` / `apiGetAIUsage(req)` / `apiTestAIProvider({ provider, allow_fallback })`.

### Floating Task Assistant & Device Telemetry
- `apiRunAssistantWorkflow({ action?, message?, cycle_id?, ticket_id?, daily_confirmation?, reason?, manager_comment? })` — Executes focused step-by-step operational tasks under strict server-side RBAC, prompts for missing fields via `NEEDS_INPUT`, blocks wildcard bulk injections, and keeps AI insights read-only.
- `apiLogClientActivity({ page_name, action_type, target_id?, status?, details?, device })` — Records real browser/mobile device metadata & user actions into `Device_Activity_Log` and syncs to Supabase Postgres (`app_device_sessions`, `app_activity_logs`).
- `apiGetDeviceActivity(req)` — Admin-scoped query returning tracked devices & recent tester activity from Supabase (or `Device_Activity_Log` fallback).

## 2. Cloudflare AI Gateway HTTP API (`allo-ai-gateway`)

- `GET /health` — Non-secret configuration and readiness check.
- `POST /v1/ai/query` — Signed operational Q&A (`QUICK_QUERY`, `COMPLEX_QUERY`, `COMMENT_SUMMARY`, `TASK_EXPLANATION`).
- `POST /v1/ai/report` — Signed report generation (`DAILY_REPORT`, `WEEKLY_REPORT`, `RISK_ANALYSIS`, `LEADERSHIP_REPORT`).
- `POST /v1/ai/test` — Signed upstream provider ping (`HEALTH_PING_GROQ`, `HEALTH_PING_GEMINI`, `HEALTH_PING_HUGGINGFACE`).

Required headers for all `POST` endpoints:
- `X-Allo-Timestamp`: Epoch ms or seconds (must be within ±300 seconds)
- `X-Allo-Request-Id`: Unique alphanumeric request ID (4–96 chars, enforced once via `GatewayGuardDO`)
- `X-Allo-Signature`: Lowercase hex `HMAC-SHA256(INTERNAL_GATEWAY_SECRET, "${ts}.${reqId}.POST.${pathname}.${rawBody}")`

