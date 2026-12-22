# Operations Governance Brief for Professional Service Firms

**Applicable Practices:** Accounting & Tax Compliance, Legal & Secretarial Retainers, Consulting & Implementation Studios, Managed IT & Finance Operations Teams  
**Platform:** Allo Innoware AI-Powered Operations Management Platform  
**Author & Contact:** Sumit Kushwaha &middot; [GitHub](https://github.com/sumitESC) &middot; [LinkedIn](https://www.linkedin.com/in/sumit-kushwaha-5a9339327/) &middot; [iamkussumit@gmail.com](mailto:iamkussumit@gmail.com)

---

## 1. Executive Summary

Professional service firms manage high volumes of recurring client and internal obligations — daily reconciliation updates, weekly portal filings, fortnightly reviews, and monthly statutory closes — where a single missed deadline creates regulatory or contractual exposure. Traditional spreadsheet trackers break down quickly: overdue rows get overwritten without audit trails, managers lose visibility across team members, email reminders duplicate during manual follow-ups, and external SaaS trackers introduce per-seat subscription overhead alongside sensitive data fragmentation.

Allo Innoware converts **Google Workspace (Google Sheets + Google Apps Script + Gmail + Google Drive)** and an optional **Cloudflare Workers AI Gateway** into a structured internal operations control plane with zero separate database servers and zero per-seat workflow licensing.

---

## 2. Core Operational Capabilities Verified in the Codebase

### 2.1 Deterministic Task Scheduling & Proof Enforcement
- **Dual Cadence Engine (`CycleService`):** Supports both independent **working-day schedules** (automatically skipping configurable weekends and `Holiday_Calendar` entries) and **completion-driven cycles** (`N` calendar days calculated strictly from verified completion timestamps so skipped closures never drift unintentionally).
- **Mandatory Closure Evidence (`SubmissionService` & `EvidenceService`):** Tasks cannot be marked complete without their configured proof (`TICKET_ID`, `WHATSAPP_CONFIRMATION`, proof URLs, or optional restricted Google Drive attachments up to 5 MB verified for MIME type and file size). Double-clicks and duplicate retries are blocked cleanly via request idempotency keys (`request_id`).

### 2.2 Exception Governance Without Silent Deadline Drift
Firms frequently encounter client blockers, partner reassignments, or formal deadline extensions (`Task_Exceptions`):
- Staff can flag `BLOCKED`, request `EXTENSION_REQUESTED`, or propose `REASSIGNMENT_REQUESTED`, **without ever being able to alter their own `Due_At` timestamp**.
- Only authorized managers/admins can approve deadline shifts (`EXTENSION_APPROVED`, preserving `Original_Due_At`), approve handoffs (`REASSIGNMENT_APPROVED`), waive a cycle (`WAIVED`), or explicitly suspend and resume SLA escalation timers (`PAUSED` / `RESUME_SLA`).

### 2.3 Multi-Tier Accountability & Non-Spam Notification Architecture
- **Level 1 (`T + 15 min` default):** Automatically alerts the assigned manager (with optional per-manager digest batching via `ENABLE_MANAGER_DIGEST`) and marks the cycle `PENDING` review.
- **Separation of Review vs. Closure:** Manager acknowledgement logs reviewer identity, timestamp, and commentary (`Manager_Reviewed_By`, `Manager_Comment`) while keeping the underlying task **`OPEN`** until the assignee submits valid proof.
- **Level 2 (`+120 min`) & Level 3 (`Next Working Day 10:00 AM`):** Escalates unacknowledged items or still-open acknowledged items to leadership once per threshold (`LEADERSHIP_NO_ACK`, `LEADERSHIP_UNRESOLVED`).
- **Crash-Safe `Notification_Outbox`:** Every email claim moves `PENDING -> CLAIMED -> SENT | FAILED`. Ambiguous crashes post-handoff quarantine events as `UNKNOWN` for explicit administrator reconciliation rather than double-emailing partners or clients.

### 2.4 Auditability, Configuration Versioning & Evidence Access Control
- **Rule Versioning (`Task_Master_Versions`):** When a partner or operations lead updates a recurring task frequency, assignee, or SLA rule, new cycles receive the updated version snapshot (`Config_Snapshot_JSON`) while historical cycles preserve their original rule obligations intact.
- **Private Evidence Governance (`Evidence_Registry`):** Uploaded files are stored in a private Google Drive directory (`Access.PRIVATE`, `Permission.NONE`) rather than public link shares, and retrieved exclusively for the task assignee, assigned manager, or administrator.
- **Append-Only Governance Logs & Recovery:** `Audit_Log`, `System_Events`, and `Backup_History` support integrity checksum checks and non-destructive restore verification before any production changes.

### 2.5 Read-Only Management Intelligence & Cost Control
- **Server-Calculated KPIs (`AnalyticsService`):** On-time completion rate, average delay, overdue frequency, blocked frequency, and manager response latency are computed deterministically by Apps Script — **never estimated by an LLM**.
- **Privacy-Preserving AI Summaries (`AIIntelligenceService` + `allo-ai-gateway`):** Operational snapshots alias staff emails (`EMP-A`, `EMP-B`, ...) before routing through Cloudflare (`GROQ` for rapid daily digests/Q&A, `GEMINI` for weekly risk trends). Daily request budgets (`AI_DAILY_REQUEST_BUDGET`), response caching (`AI_CACHE_TTL_SECONDS`), per-minute rate limits (`30/min`), concurrent slot limits (`8`), and bidirectional failover ensure both predictable costs and uninterrupted core operations even if external AI APIs are unreachable or disabled (`AI_ENABLED=false`).

---

## 3. Environment Separation for Controlled Firm Adoption

The platform enforces strict logical separation across three lifecycle stages (`ConfigService` & `wrangler.toml`):

| Environment | Spreadsheet Isolation | Notifications | Intended Usage |
|---|---|---|---|
| `DEVELOPMENT` | `DEV_SPREADSHEET_ID` (blocks `PROD_SPREADSHEET_ID`) | Routed strictly to `TEST_EMAIL` (`REAL_EMAILS_ENABLED=false`) | Configuration changes, rule testing, local/LAN UI preview via `run.py preview` |
| `TESTING` | `TEST_SPREADSHEET_ID` (`TEST_MODE=true` forced) | Isolated sandbox (`TEST_EMAIL` only) | Acceptance testing (`TC-01..TC-50`, `AI-01..AI-14`) before rollout |
| `PRODUCTION` | Dedicated `PROD_SPREADSHEET_ID` | Authorized team & manager emails | Live firm operations once Workspace deployment & `clasp push` are verified |

---

## 4. Measured Engineering Readiness & Known Boundaries

All implemented behaviors are backed by automated verification executed against this repository:
- **53 / 53** unit & failure-injection tests (`python run.py test`: recurrence, exceptions, versioning, RBAC, Supabase HS256/ES256 JWT verification, Drive ACLs, digests, quota exhaustion, backup restore integrity, focus-locked Ops Assistant workflows, and device/activity telemetry).
- **14 / 14** live AI gateway integration tests (`python run.py test-ai`: HMAC authentication, Durable Object replay & rate controls, Groq/Gemini routing & fallback, prompt-injection containment).
- **8 / 8** Playwright desktop (`1440×900`) and mobile (`390×844`) responsive checks (`python run.py qa`).

**Honest Pre-Production Adoption Notes for Firm IT Admins:**
1. Run Google Apps Script deployments inside an organizational **Google Workspace domain** with `Execute as: User accessing the web app` so `Session.getActiveUser().getEmail()` resolves verified staff identities automatically.
2. Restrict direct Google Sheet Editor sharing to Administrators only; route day-to-day employees and managers through the deployed web app / bound HtmlService UI so role-based data boundaries are enforced on the server.
3. Replace starter development user rows in `Users` and `Task_Master`, rotate `INTERNAL_GATEWAY_SECRET` to $\ge 32$ random characters, assign distinct `PROD_SPREADSHEET_ID`, and run `initializeSystem({ seedStarterData: false })` before enabling production schedules.

