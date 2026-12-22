# System Architecture

## 1. Layered Design

```text
HtmlService Frontend (frontend/)
  ├── pages/       (employee.html, manager.html, ai-assistant.html, admin.html)
  ├── components/  (navigation, task-card, status-badge, notification-panel)
  ├── styles/      (global.css, employee.css, manager.css, dashboard.css)
  └── scripts/     (api-client.js, ui-state.js, app.js, page controllers)
          │
          │  google.script.run (request_id + server-side session verification)
          ▼
Apps Script API & Security Layer (backend/api/, backend/security/)
  ├── ApiController.gs (standard envelope, sanitized errors)
  ├── AuthService.gs + AccessControl.gs (fail-closed identity & RBAC)
  ├── InputValidator.gs + HtmlSanitizer.gs
  └── EmployeeApi, ManagerApi, TaskApi, AIController, AdminApi
          │
          ▼
Business Logic & Automation Layer (backend/services/, backend/automation/)
  ├── CycleService.gs      (WORKING_DAY & COMPLETION_BASED recurrence)
  ├── SubmissionService.gs (idempotency keys, proof validation, audit, next cycle)
  ├── ManagerService.gs    (team metrics, independent acknowledgement)
  ├── SlaService.gs + EscalationService.gs (L1, L2, L3 evaluation)
  ├── NotificationService.gs (PENDING->CLAIMED->SENT|FAILED|UNKNOWN|CANCELLED)
  ├── ReportingService.gs  (projection refresh & role-scoped AI snapshots)
  └── Scheduler, TriggerManager, RecoveryService, HealthMonitor
          │
          ├──▶ Data Access Layer (backend/repositories/) ──▶ 20 Google Sheets Tabs & Drive + Supabase Telemetry
          ├──▶ Gmail (MailApp with TEST_MODE routing & quota checks)
          │
          │  HTTPS POST + X-Allo-Timestamp + X-Allo-Request-Id + X-Allo-Signature
          ▼
Cloudflare Workers AI Gateway (cloudflare/src/)
  ├── auth.js + GatewayGuardDO (HMAC-SHA256 + durable replay & rate limits)
  ├── router.js (task-based routing) & fallback.js (circuit breaker + Groq<->Gemini)
  ├── groq.js, gemini.js, huggingface.js (optional isolated adapter)
  └── validator.js + usage.js (structured JSON validation & real token/latency reporting)
```

## 2. Build & Synchronization Separation

Local development enforces strict separation between `frontend/` and `backend/`. Because Google Apps Script runs from a project manifest (`appsscript.json`) with `.gs` and `.html` files, `scripts/build.js` packages:
- `backend/**/*.gs` -> `dist/gas/*.gs`
- `frontend/styles/*.css` -> `dist/gas/style_<name>.html` (`<style>...</style>`)
- `frontend/scripts/*.js` -> `dist/gas/script_<name>.html` (`<script>...</script>`)
- `frontend/components/*.html` -> `dist/gas/comp_<name>.html`
- `frontend/pages/*.html` -> `dist/gas/page_<name>.html`
- `appsscript.json` -> `dist/gas/appsscript.json`

`scripts/validate.js` blocks the build if any API key, direct AI provider URL, or Node-only syntax appears in `frontend/` or `dist/gas/`.

