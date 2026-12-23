# Test Report — Empirical Execution Evidence

All tests below were executed against the implemented codebase and live deployed Cloudflare AI Gateway (`https://allo-ai-gateway.kingsumit96165550356.workers.dev`).

## 1. Summary

| Suite | Scope | Passed | Failed |
|---|---|---|---|
| Build & Static Validation (`python run.py build`) | 73 GAS files (`dist/gas`), 86 core files, 0 secret leaks | PASS | 0 |
| Engineering Unit Suite (`python run.py test`) | `TC-01` through `TC-60` (Apps Script VM + MockClock + MockEmailProvider + MockAIProvider + MockDrive) | 60 / 60 | 0 |
| Live AI & Cloudflare Gateway Suite (`python run.py test-ai`) | `AI-01` through `AI-14` (Live Worker + HMAC + Durable Object + Groq + Gemini) | 14 / 14 | 0 |
| Playwright Mobile & Desktop QA (`python run.py qa`) | 5 pages (`employee`, `manager`, `ai-assistant`, `admin`, `guide`) x Desktop (`1440x900`) & Mobile (`390x844`) + interactive checks | 10 / 10 | 0 |

## 2. Core & Advanced Engineering Tests (TC-01 to TC-50)

| Test ID | Description | Status |
|---|---|---|
| TC-01 | 7-day completion closes cycle, records Ticket ID & timestamp, creates next +7d cycle | PASS |
| TC-02 | Single-point completion updates only target cycle without duplicate rows | PASS |
| TC-03 | Daily WhatsApp confirmation records employee identity, timestamp & next working day | PASS |
| TC-04 | Same-day Manager Alert sends 1 manager email per overdue cycle at 17:15 IST | PASS |
| TC-05 | Manager Acknowledgement records reviewer, timestamp, comment & keeps task OPEN | PASS |
| TC-06 | Leadership Escalation (L2) fires after 120m manager acknowledgement SLA expires | PASS |
| TC-07 | L3 next-day 10:00 AM escalation, completion cancellation & holiday skip | PASS |
| TC-08 | Duplicate cycle & alert prevention across repeated scheduler runs | PASS |
| TC-09 | Double submission idempotent replay & closed-cycle conflict rejection | PASS |
| TC-10 | Concurrent employee submission lock protection (`LOCK_BUSY`) | PASS |
| TC-11 | Unauthorized employee submission rejected (`FORBIDDEN`) & audited | PASS |
| TC-12 | Unauthorized employee manager acknowledgement rejected (`FORBIDDEN`) | PASS |
| TC-13 | Missing Ticket ID rejected (`VALIDATION_ERROR`) | PASS |
| TC-14 | Invalid/Unknown Cycle ID rejected (`NOT_FOUND`) | PASS |
| TC-15 | Uncertain post-handoff script failure marked `UNKNOWN` without blind resend | PASS |
| TC-16 | Transient mail failure retries and routes to `Dead_Letter_Log` after 3 attempts | PASS |
| TC-17 | Invalid/unavailable Groq handled gracefully without impacting core submission | PASS |
| TC-18 | Invalid/unavailable Gemini handled with controlled report failure | PASS |
| TC-19 | Groq-to-Gemini fallback verified | PASS |
| TC-20 | Gemini-to-Groq fallback verified | PASS |
| TC-21 | All-providers-unavailable logs failure while core automation continues | PASS |
| TC-22 | Malformed AI JSON rejected (`MALFORMED_STRUCTURED_OUTPUT`) | PASS |
| TC-23 | Missing spreadsheet column header caught by `runSystemHealthCheck()` | PASS |
| TC-24 | Timezone mismatch caught by `runSystemHealthCheck()` | PASS |
| TC-25 | Holiday (`2026-12-25`) and weekend (`2026-12-26`, `2026-12-27`) skipped | PASS |
| TC-26 | Prompt injection in employee notes cannot mutate `Task_Cycles` | PASS |
| TC-27 | `initializeSystem()` preserves existing cycles and `Audit_Log` | PASS |
| TC-28 | Scheduler recovers stale `CLAIMED` notifications into `UNKNOWN` | PASS |
| TC-29 | `TEST_MODE=true` routes all emails strictly to `imkussumit@gmail.com` | PASS |
| TC-30 | `Settings` rejects secret keys (`SECURITY_VIOLATION`) | PASS |
| TC-31 | Hugging Face timeout isolated from core tasks and Groq/Gemini | PASS |
| TC-32 | AI snapshot restricts `EMPLOYEE` role to own assigned cycles (`Employee_Alias`) | PASS |
| TC-33 | 5-minute trigger installed and verified by `HealthMonitor` | PASS |
| TC-34 | Admin reconciliation transitions `UNKNOWN` -> `PENDING` -> `SENT` | PASS |
| TC-35 | Employee requests deadline extension without modifying `Due_At` | PASS |
| TC-36 | Manager approves deadline extension, updating `Due_At` & saving `Original_Due_At` | PASS |
| TC-37 | Manager rejects deadline extension & keeps original `Due_At` intact | PASS |
| TC-38 | Employee requests reassignment & manager approves transfer to active employee | PASS |
| TC-39 | Blocked task + `PAUSED` exception suppresses SLA alerts until `RESUME_SLA` | PASS |
| TC-40 | Employee deactivation revokes API access (`AUTH_INACTIVE`) & reassigns open cycles | PASS |
| TC-41 | `Task_Master` update versions rules; historical cycles keep `V001` snapshot | PASS |
| TC-42 | Evidence upload validates MIME type/size & stores in restricted `PRIVATE` Drive folder | PASS |
| TC-43 | Evidence access authorization permits assignee/manager & blocks unrelated employee | PASS |
| TC-44 | Manager notification digest aggregates overdue alerts while keeping individual outbox rows | PASS |
| TC-45 | Email quota exhaustion handled safely without crashing scheduler | PASS |
| TC-46 | Notification `UNKNOWN` state reconciled by admin | PASS |
| TC-47 | AI provenance attaches deterministic `verified_facts`, uses employee aliases & verifies citations | PASS |
| TC-48 | AI daily request budget enforcement (`BUDGET_EXCEEDED`) leaves core operations intact | PASS |
| TC-49 | `DEVELOPMENT`/`TESTING` environment refuses `PROD_SPREADSHEET_ID` and real company emails | PASS |
| TC-50 | Backup integrity checksum verification & non-destructive restore test verified | PASS |
| TC-51 | Supabase HS256 & ES256 JWT cryptographic authentication verified & tampered/expired tokens rejected | PASS |
| TC-52 | Ops Assistant executes step-by-step tasks under RBAC, locks focus for missing proof, and blocks bulk injections | PASS |
| TC-53 | TelemetryService logs visitor device & actions to `Device_Activity_Log` and syncs Supabase tables cleanly | PASS |
| TC-54 | Interviewer no-login demo works in `TEST_MODE`, is rejected in `PRODUCTION`, and unauthorized logins fail closed (`UNAUTHORIZED_USER`) | PASS |
| TC-55 | `EvaluatorSeed.seedEvaluatorDemoData()` populates demo cycles, exceptions, outbox & AI report idempotently and refuses `PRODUCTION` | PASS |
| TC-56 | `Settings` Date objects skip redundant lookups and ISO `Due_Time` strings parse accurately in `Asia/Kolkata` | PASS |
| TC-57 | `setupAllAutomated` runs idempotent init, demo seed, 5-minute trigger install & initial scheduler pass in one call | PASS |
| TC-58 | Direct single-point edit in `Employee_Workbench` closes cycle, creates next cycle & refreshes `Manager_Dashboard` formulas | PASS |
| TC-59 | Signed Apps Script `doPost` RPC bridge verifies HMAC, rejects replays & powers native Cloudflare/iPhone UI | PASS |
| TC-60 | Assistant completes tasks via natural aliases & ticket IDs in 1 step without blocking telemetry & dashboard bundles analytics | PASS |

## 3. Live AI Provider & Gateway Tests (AI-01 to AI-14)
Executed live against `https://allo-ai-gateway.kingsumit96165550356.workers.dev` routing to Groq (`openai/gpt-oss-20b`), Gemini (`gemini-3.5-flash-lite`), and Hugging Face ZeroGPU (`kingsumit/allo-ai-gateway`, `Qwen/Qwen2.5-0.5B-Instruct`), verifying real connectivity, task-based routing, bidirectional fallback, read-only guards, prompt-injection defense, and real token/latency logging (`AI-14` verified HTTP 200 live Hugging Face response with `308` tokens / `3633 ms`, while preserving safe `PROVIDER_DISABLED`/`TIMEOUT`/`UNAVAILABLE` isolation when offline).
