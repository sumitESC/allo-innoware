# Deterministic Enterprise Workflow Orchestration and Guarded Multi-Provider AI Operations on Serverless Commodity Infrastructure

**Author:** Sumit Kushwaha ([GitHub](https://github.com/sumitESC) &middot; [LinkedIn](https://www.linkedin.com/in/sumit-kushwaha-5a9339327/) &middot; [iamkussumit@gmail.com](mailto:iamkussumit@gmail.com))  
**System:** Allo Innoware Operations Management & Automation Platform  
**Runtime Substrates:** Google Workspace (Sheets + Google Apps Script V8 + HtmlService + Drive) and Cloudflare Workers (`allo-ai-gateway` + `GatewayGuardDO` Durable Object)  
**Timezone Baseline:** `Asia/Kolkata` (IST)  

---

## Abstract

Small and mid-sized operational teams frequently rely on ad-hoc spreadsheets and manual messaging tools to coordinate recurring compliance, portal, and daily attestation workflows. Those informal processes suffer from four recurring structural failure modes: (1) unidempotent cycle creation that yields duplicate or missing task instances across weekends and holidays, (2) conflation of managerial review with employee task completion, (3) non-atomic email notifications that either spam recipients during trigger retries or drop alerts silently after partial execution crashes, and (4) unsafe LLM integrations that either expose API credentials in client code or fabricate ungrounded operational counts.

This paper documents the design, formal state transitions, security model, and empirical evaluation of the **Allo Innoware Operations Platform** — a production-minded system built exclusively on zero-marginal-cost Google Workspace primitives and a lightweight Cloudflare Workers AI gateway. The deterministic Google Apps Script core governs 20 normalized Google Sheets tables (`Task_Cycles` as canonical truth, alongside `Device_Activity_Log` telemetry), role-based access control (`AuthService` / `AccessControl` supporting Google Workspace SSO plus HS256/ES256 Supabase Auth JWT verification), exception workflows (`PAUSED` / `EXTENSION_*` / `REASSIGNMENT_*`), immutable task rule versioning (`Task_Master_Versions`), restricted Google Drive evidence storage, and a 6-state transactional `Notification_Outbox`. An edge AI gateway enforces HMAC-SHA256 request signing, SQLite-backed Durable Object replay/concurrency bounds, bidirectional Groq (`openai/gpt-oss-20b`) $\leftrightarrow$ Gemini (`gemini-3.5-flash-lite`) fallback, and strict read-only factuality grounding. Across verified verification suites, the backend satisfies **55/55** deterministic state-machine, assistant, telemetry, interviewer-mode, demo-seeding, and security tests, **14/14** live authenticated Cloudflare + Groq + Gemini integration tests, and **10/10** responsive Chromium Playwright checks (`1440×900` desktop and `390×844` mobile) with zero static security leaks.

---

## 1. Introduction & Problem Formulation

Recurring business operations combine heterogeneous cadence rules: fixed working-day obligations (where a missed Tuesday task does not suppress Wednesday's cycle) alongside completion-triggered sequences (where closing a $k$-day obligation schedules $T_{\text{completion}} + k$ calendar days ahead). Implementing this reliably without dedicated cloud relational databases introduces subtle distributed-systems hazards:

1. **Non-Transactional Backing Store:** Google Sheets lacks ACID multi-row transactions and row-level read locks. Concurrent employee submissions or overlapping time-driven triggers can corrupt status columns unless guarded explicitly by mutexes (`LockService`), idempotent lookup keys (`Occurrence_Key`, `Cycle_ID`), and request deduplication (`request_id`).
2. **Delivery Uncertainty Over Best-Effort Mail APIs:** Apps Script's `MailApp.sendEmail` provides no application-level idempotency token. A script timeout or quota failure between SMTP handoff and spreadsheet status persistence leaves notification state ambiguous. Blindly retrying risks duplicate executive escalations; marking sent optimistically loses critical alerts.
3. **LLM Prompt Injection & Factuality Drift:** Allowing a language model to query sheets arbitrarily, write operational rows, or synthesize KPI counts from prose risks silent corruption of audit history and metric fabrication via untrusted employee notes.

The platform resolves all three hazards by enforcing a strict architectural invariant: **deterministic code computes all state, dates, counts, and escalations; AI remains strictly a read-only analytical consumer over server-verified snapshots.**

---

## 2. Layered System Architecture

The codebase separates concerns across four layers compiled into Google Apps Script (`dist/gas/`) via a controlled Node packaging pipeline (`scripts/build.js`) and static secret scanner (`scripts/validate.js`):

```text
+-------------------------------------------------------------------------+
| 1. Presentation Layer (frontend/)                                       |
|    employee.html | manager.html | ai-assistant.html | admin.html        |
|    Transport: google.script.run (GAS) | POST /api/* (Local/LAN Test)    |
+------------------------------------+------------------------------------+
                                     | request_id + body
                                     v
+-------------------------------------------------------------------------+
| 2. API, Security & Domain Layer (backend/api, security, services, auto) |
|    AuthService -> AccessControl -> InputValidator -> Domain Services     |
|    Repositories: Batch read/write over 20 Google Sheets tabs + Drive     |
+------------------+-------------------------------------+----------------+
                   | MailApp (TEST_MODE gated)           | HMAC-SHA256
                   v                                     v
+-----------------------------------+  +----------------------------------+
| 3. Notification Outbox State      |  | 4. Cloudflare AI Gateway         |
|    PENDING -> CLAIMED -> SENT     |  |    auth.js + GatewayGuardDO      |
|            -> FAILED / UNKNOWN    |  |    router -> fallback -> Groq/   |
|            -> CANCELLED           |  |    Gemini / optional HF Adapter  |
+-----------------------------------+  +----------------------------------+
```

### 2.1 Data Model Overview (20 Canonical & Operational Tabs)
Initialized idempotently by `initializeSystem()`, data is partitioned across 20 structured sheets (defined in `backend/repositories/SpreadsheetRepository.gs`):
- **Core Operational Tables:** `Task_Master`, `Task_Master_Versions`, `Users`, `Task_Cycles` (canonical cycle truth including immutable `Config_Snapshot_JSON`), `Task_Exceptions`, `Evidence_Registry`, `Holiday_Calendar`, `Settings`.
- **Derived Projections:** `Employee_Workbench`, `Manager_Dashboard` (refreshed deterministically from `Task_Cycles`; never treated as authoritative write targets).
- **Reliability, Observability & Governance:** `Notification_Outbox`, `Audit_Log`, `Execution_Log`, `Dead_Letter_Log`, `System_Events`, `Backup_History`, `AI_Usage_Log`, `AI_Reports`, `Device_Activity_Log` (optionally synced to Supabase `app_device_sessions` and `app_activity_logs`), `Test_Control`.

---

## 3. Formal Recurrence, Exception, and SLA Engine

### 3.1 Dual-Mode Cycle Generation (`CycleService.gs`)
Let $W$ denote the set of configured working days (default `MON..FRI`) excluding active entries in `Holiday_Calendar`:
- **Working-Day Cadence (`WORKING_DAY`):** For each eligible calendar date $d \in W$ within a bounded lookback checkpoint up to today (IST), `CycleService` computes a deterministic `Occurrence_Key = "<Task_ID>|<yyyy-MM-dd>"`. Missing occurrences generate independent `OPEN` cycles so an incomplete prior day never blocks today's generation.
- **Completion-Based Cadence (`COMPLETION_BASED`):** Only one `OPEN` cycle is permitted per active task rule. Upon validated completion at timestamp $t_c$, `Next_Due_At` is computed via timezone-aware calendar addition ($t_c + \text{Frequency\_Value}$ days at configured `Due_Time`, formatted in `Asia/Kolkata`), linking `Previous_Cycle_ID` $\leftrightarrow$ `Next_Cycle_ID`.

### 3.2 Configuration Snapshotting (`Task_Master_Versions`)
Every rule edit appends a monotonically numbered snapshot (`V001`, `V002`, ...) to `Task_Master_Versions` and stamps subsequent `Task_Cycles` rows with `Config_Version` and serialized `Config_Snapshot_JSON`. Historical open or completed cycles remain bound to their creation-time proof requirements and SLAs.

### 3.3 Exception Lifecycle & SLA Clock Pause (`ExceptionService.gs`, `SlaService.gs`)
Exceptions (`BLOCKED`, `EXTENSION_REQUESTED`, `EXTENSION_APPROVED`, `EXTENSION_REJECTED`, `REASSIGNMENT_REQUESTED`, `REASSIGNMENT_APPROVED`, `PAUSED`, `WAIVED`, `CANCELLED`) are tracked separately in `Task_Exceptions` and mirrored concisely onto `Task_Cycles`. Neither employees nor AI endpoints can mutate `Due_At`: deadline shifts (`EXTENSION_APPROVED`), waivers (`WAIVED`), transfers (`REASSIGNMENT_APPROVED`), and SLA suspensions (`PAUSED` until `RESUME_SLA`) require explicit `MANAGER` or `ADMIN` authorization.

### 3.4 Multi-Level SLA Escalation & Outbox Reconciliation
Default IST escalation thresholds are evaluated on 5-minute best-effort scheduler runs (`Scheduler.runOperationalCycle`):
1. **Level 1 ($T_{\text{due}} + 15\text{ min}$):** Reserves `MANAGER_ALERT|<Cycle_ID>` in `Notification_Outbox`, optionally batching multiple overdue alerts for the same manager when `ENABLE_MANAGER_DIGEST=true`, and sets `Manager_Acknowledgement_Status = PENDING`.
2. **Manager Acknowledgement Independence:** Logging `Manager_Comment` sets `Manager_Acknowledgement_Status = ACKNOWLEDGED` while strictly preserving `Cycle_Status = OPEN` until valid employee proof closes the task.
3. **Level 2 ($T_{\text{alert}} + 120\text{ min}$):** Unacknowledged cycles enqueue `LEADERSHIP_NO_ACK|<Cycle_ID>`.
4. **Level 3 (Next working day $10{:}00$ IST):** Acknowledged but still `OPEN` cycles enqueue `LEADERSHIP_UNRESOLVED|<Cycle_ID>`.
5. **Outbox State Transitions:** Before `MailApp.sendEmail`, entries transition `PENDING` $\rightarrow$ `CLAIMED` under `LockService`. Definite mail exceptions mark `FAILED` and retry up to 3 times before creating a `Dead_Letter_Log` row. If execution halts after claim before completion, recovery moves stale `CLAIMED` rows to `UNKNOWN`, forbidding automatic resends until an administrator explicitly inspects mail logs and calls `apiReconcileNotification` (`MARK_SENT`, `APPROVE_RESEND`, or `CANCEL`).

---

## 4. Security Architecture & Multi-Provider AI Gateway

### 4.1 Identity, Evidence Governance & Environment Separation
- **Fail-Closed Identity (`AuthService.gs`):** Operational endpoints resolve `Session.getActiveUser().getEmail()` inside Google Workspace or cryptographically verify Supabase user JWTs (`HS256` against `SUPABASE_JWT_SECRET` or asymmetric `ES256`/`RS256` authoritatively against Supabase GoTrue `/auth/v1/user`), matched against active rows in `Users`. Unverified, tampered, expired, or deactivated accounts fail closed (`AUTH_REQUIRED` / `INVALID_TOKEN` / `TOKEN_EXPIRED` / `AUTH_INACTIVE`). Switching test identities is restricted exclusively to `TEST_MODE=true` outside `PRODUCTION`.
- **Restricted Evidence Storage (`EvidenceService.gs`):** Uploaded screenshots/documents (max 5 MB, allowlisted image/PDF/CSV/text MIME types) are saved with `DriveApp.Access.PRIVATE` and `Permission.NONE`, logged in `Evidence_Registry`, and queried only by the assignee, assigned manager, or administrator.
- **Environment Isolation (`ConfigService.gs`):** Runtime checks block `DEVELOPMENT` or `TESTING` configurations from accessing `PROD_SPREADSHEET_ID` (`ISOLATION_VIOLATION`) or enabling real external email delivery (`isRealEmailsEnabled()` always returns `false` outside `PRODUCTION`).

### 4.2 Cloudflare Edge Gateway (`allo-ai-gateway`)
All AI provider keys (`GROQ_API_KEY`, `GEMINI_API_KEY`, `HUGGINGFACE_API_TOKEN`, `INTERNAL_GATEWAY_SECRET`) are stored solely as encrypted Cloudflare Secrets. Every request from Apps Script passes canonical HMAC-SHA256 authentication over `"${ts}.${reqId}.POST.${pathname}.${rawBody}"`:
- **Durable Replay & Concurrency Guard (`GatewayGuardDO`):** Rejects clock skew outside $\pm 300\text{ s}$ (`HTTP 401`), enforces single-use `request_id` replay prevention (`HTTP 409`), limits per-operation bursts (`30/min`), and caps concurrent upstream calls (`8` active slots) with guaranteed `finally` slot release.
- **Task Routing & Fallback:** Short queries and daily operational summaries route to **Groq** (`openai/gpt-oss-20b`); weekly trend analysis and risk reasoning route to **Gemini** (`gemini-3.5-flash-lite`). Transient HTTP `429`/`5xx`/timeouts — as well as regional edge PoP geo-restrictions on Gemini (`LOCATION_UNSUPPORTED`) — trigger circuit-broken fallback between Groq and Gemini, never masking invalid credentials or policy refusals.
- **Factuality & Prompt-Injection Defense:** Apps Script computes deterministic `verified_facts` counts prior to inference, aliases emails (`EMP-A`, `EMP-B`, ...), wraps employee notes inside untrusted data delimiters, validates output against strict JSON schemas, and verifies cited `Task_ID` / `Cycle_ID` tokens against real repository records (`stripUnverifiedCitations`).

---

## 5. Empirical Evaluation

All results below reflect actual test executions recorded in `tests/last-unit-results.json`, `tests/last-ai-results.json`, and `tests/visual-qa.py`:

| Evaluation Suite | Execution Environment | Outcome | Observed Measurements |
|---|---|---|---|
| **Build & Static Security Scan** (`python run.py build`) | Local Node validator over `frontend/`, `backend/`, `dist/gas/` | **PASS** | `72` compiled Apps Script files, `85` core files checked, `0` secret leaks, `0` Node-in-GAS imports. |
| **Core & Extended Engineering Suite** (`python run.py test`) | Node VM running actual `.gs` files with `MockClock`, `MockEmailProvider`, `MockAIProvider`, in-memory Sheets/Drive | **55 / 55 PASS** | Covered `TC-01`..`TC-55`: recurrence, locks, double-submit idempotency, `UNKNOWN` mail recovery, exception pause/resume, rule versioning, evidence ACLs, daily AI budgets, ENV isolation, backup restore checksums, HS256/ES256 Supabase JWT auth, focus-locked Ops Assistant workflows, device telemetry, interviewer demo mode, unauthorized login rejection, and evaluator demo dataset seeding. |
| **Live Cloudflare + AI Gateway Suite** (`python run.py test-ai`) | Apps Script VM invoking deployed Worker `allo-ai-gateway` via signed HTTPS `fetch` | **14 / 14 PASS** | Measured live upstream latency & token usage: Groq `openai/gpt-oss-20b` ping `494 ms` (`506` tokens: `363` in / `143` out); Gemini `gemini-3.5-flash-lite` ping `915 ms` (`413` tokens: `284` in / `129` out); Hugging Face `Qwen/Qwen2.5-0.5B-Instruct` ZeroGPU ping (`308` tokens: `255` in / `53` out, `3633 ms`); verified bidirectional fallback & prompt-injection containment. *(Note: exceeding Groq's `100` RPD limit triggers automatic live Gemini fallback.)* |
| **Multi-Viewport Browser QA** (`python run.py qa`) | Headless Chromium Playwright over real `scripts/preview-server.js` backend | **10 / 10 PASS** | Verified all 5 views (`employee`, `manager`, `ai-assistant`, `admin`, `guide`) on `1440×900` desktop and `390×844` mobile: `0` console/page errors, `0` horizontal overflow, unified `40px` button heights (`unevenBtns=0`), `0` clipped tables (`clippedTables=0`), working modals, footers, drawers, lightbox zoom, and tabs. |
| **Static Security & Integrity Audit** | SAST, secret leakage & build checks | **Cleared** | `0` SAST findings, `0` leaked credentials, `0` Node-in-GAS violations (`scripts/validate.js` verified). |

---

## 6. Threats to Validity, Limitations & Operational Constraints

1. **Simulated Workspace Substrate in Unit Tests:** `TC-01..TC-50` execute real `.gs` business logic inside an in-memory Apps Script VM with deterministic time/mail/AI stubs rather than live Google Gmail quotas; live Google Sheet write latencies and Workspace `Session.getActiveUser()` behavior require direct verification once the workbook owner completes interactive `npx clasp login`.
2. **Edge PoP Regional Sensitivity on Gemini Free/Standard Endpoints:** During live gateway testing from Cloudflare edge locations, Gemini returned `FAILED_PRECONDITION: User location is not supported for the API use` when routed through restricted PoPs. Classifying that condition as retryable allows seamless fallback to Groq, though multi-region placement remains a platform constraint outside the application layer.
3. **Spreadsheet Privacy Model:** Google Sheets protected ranges prevent accidental cell edits by collaborators but do not enforce database-level read ACLs for spreadsheet editors. Sensitive operational isolation therefore requires serving employees exclusively via deployed `HtmlService` views (`USER_ACCESSING`) with backend repository access separated from direct Sheet sharing.
4. **Optional Inference Server Availability & Quota Bounds:** Hugging Face ZeroGPU inference (`kingsumit/allo-ai-gateway`, `Qwen/Qwen2.5-0.5B-Instruct`) is live with isolated timeout/sleep failover, while Groq's on-demand tier enforces strict daily request limits (`100` RPD on `openai/gpt-oss-20b`). Bidirectional fallback ensures continuity across providers, and all core SLA workflows operate identically even when all external AI APIs are disabled.

---

## 7. Conclusion

The Allo Innoware platform demonstrates that resilient recurring operations — complete with idempotent state recovery, exception governance, multi-tier escalation, immutable rule versioning, and cryptographic multi-provider AI reporting — can be engineered on top of commodity Google Workspace infrastructure paired with a minimal Cloudflare Workers gateway. Separating deterministic operational truth in Apps Script from read-only, budget-capped AI interpretation ensures audit integrity, predictable recovery under partial failures, and zero credential exposure in browser or spreadsheet artifacts.

