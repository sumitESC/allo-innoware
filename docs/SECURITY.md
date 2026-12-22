# Security Architecture & Access Control

## 1. Authentication & Fail-Closed Identity
- `AuthService.getCurrentUser()` resolves identity from `Session.getActiveUser().getEmail()` and matches against active records in `Users`.
- User-typed emails or query parameters are **never trusted** as authentication.
- If `Session.getActiveUser().getEmail()` returns empty (e.g., consumer `@gmail.com` or `Execute as: Me` contexts without Workspace identity), operational endpoints fail closed with `AUTH_REQUIRED` rather than silently falling back to `getEffectiveUser()`.

### Deployment Model Tradeoff (`USER_DEPLOYING` + Interviewer Demo vs Workspace `USER_ACCESSING`)
- For assignment/interviewer evaluation on consumer Gmail accounts (`TEST_MODE=true`, `ALLOW_INTERVIEWER_DEMO=true`, `APP_ENV!=PRODUCTION`), `appsscript.json` uses `"executeAs": "USER_DEPLOYING"` and `"access": "ANYONE_ANONYMOUS"` so external evaluators can open and test the deployed Web App URL without hitting `Error 403: org_internal` or OAuth unverified-app prompts.
- Every login attempt (Supabase Email/Password or Google OAuth) strictly checks `UserRepository.findByEmail(email)` + `Active=TRUE`, rejecting unauthorized/unregistered users (`UNAUTHORIZED_USER`) and displaying the blocked-login popup (`#authUnauthorizedPopup`).
- In **PRODUCTION** (`APP_ENV=PRODUCTION`), `ConfigService.isInterviewerDemoAllowed()` hard-returns `false`, rejecting any `demo_session_email` parameter (`FORBIDDEN`), and production Workspace deployments should switch `appsscript.json` to `"executeAs": "USER_ACCESSING"` + `"access": "DOMAIN"` so `Session.getActiveUser().getEmail()` authenticates Workspace users natively.

## 2. Server-Side RBAC & Assignment Enforcement
- `AccessControl.gs` validates role permissions (`EMPLOYEE`, `MANAGER`, `LEADERSHIP`, `REVIEWER`, `ADMIN`) on every API entrypoint via `ApiController.wrap()`.
- `SubmissionService` enforces `AccessControl.canAccessCycleAsEmployee(actor, cycle)` so one employee cannot complete another employee's cycle.
- `ManagerService` enforces `AccessControl.canManageCycle(actor, cycle, task)` so unauthorized users cannot acknowledge issues.

## 3. Spreadsheet Data Privacy Limitations
- Google Sheets filter views and protected ranges prevent accidental UI edits, **not** true row-level read isolation for editors of the same workbook.
- Therefore, sensitive provider keys are **never** stored in Sheets or Apps Script frontend code, and employee-isolated HtmlService Web App views enforce server-side scoping.

## 4. Secret Management & Cloudflare AI Gateway Auth
- `GROQ_API_KEY`, `GEMINI_API_KEY`, `HUGGINGFACE_API_TOKEN`, and `INTERNAL_GATEWAY_SECRET` are stored exclusively in encrypted Cloudflare Worker Secrets (`wrangler secret bulk`).
- Apps Script signs every gateway request using `Utilities.computeHmacSha256Signature` over `${timestamp}.${requestId}.POST.${pathname}.${rawBody}`.
- `cloudflare/src/auth.js` verifies constant-time HMAC equality, checks ±300s timestamp freshness, and invokes `GatewayGuardDO` (Cloudflare SQLite-backed Durable Object) for durable atomic `request_id` replay rejection (`HTTP 409`) and sliding-window rate limiting (`HTTP 429`).

## 5. AI Read-Only & Prompt Injection Defenses
- AI endpoints receive only minimized, role-scoped operational snapshots (`ReportingService.buildScopedOperationalSnapshot`).
- Employee notes and descriptions are wrapped inside explicit untrusted-data boundaries (`OPERATIONAL_DATA_JSON (UNTRUSTED DATA BOUNDARY START/END)`) with strict read-only system instructions.
- Structured JSON outputs are independently validated (`cloudflare/src/validator.js`) before rendering or saving. AI never receives write tools for `Task_Master`, `Task_Cycles`, `Notification_Outbox`, or `MailApp`.

