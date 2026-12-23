# Allo Innoware Operations Management & AI Automation Platform

An internal recurring operations management, multi-tier SLA escalation, and read-only AI reporting platform built on **Google Sheets**, **Google Apps Script (V8 + HtmlService)**, **Supabase**, and a **Cloudflare Workers AI Gateway** (`allo-ai-gateway`) routing across **Groq**, **Google Gemini**, and an optional inference backend.

---

## Live URLs

| Service | Live URL / Identifier |
|---|---|
| **Google Apps Script Web App** | https://script.google.com/macros/s/AKfycbwbN7Dvx6Jmi_nDObwwEe5fqMqPKEvgC3-4T4b0VtkX0KSYDC7lZtjQ5nwzrZ5_6S7p/exec |
| **Google Apps Script Project ID** | `1L5vIVqeauEYuKVz2oQkgEHFWkt6pHu2Fr5uhCj5zTQYX1vi9Hga9Umgc` |
| **Google Apps Script Editor** | https://script.google.com/home/projects/1L5vIVqeauEYuKVz2oQkgEHFWkt6pHu2Fr5uhCj5zTQYX1vi9Hga9Umgc/edit |
| **Cloudflare AI Gateway** | https://allo-ai-gateway.kingsumit96165550356.workers.dev |
| **Cloudflare Health Endpoint** | https://allo-ai-gateway.kingsumit96165550356.workers.dev/health |

---

## Key Capabilities

| Module | Implementation Summary |
|---|---|
| **Deterministic Operations Engine** | Modular Google Apps Script backend (`backend/`) enforcing RBAC, `LockService` concurrency safety, idempotent `Request_ID` replay protection, and immutable `Audit_Log` + `System_Events` trails. |
| **Dual Recurrence Scheduler** | `WORKING_DAY` mode creates one independent cycle per working day skipping weekends and `Holiday_Calendar` (`Daily Operations Update`). `COMPLETION_BASED` mode schedules `Completion_Date + Frequency_Days` (`7`, `15`, and `30` days) with zero competing active cycles. |
| **Single-Point Proof & Evidence** | Employees submit `Ticket_ID`, `WHATSAPP_CONFIRMATION` attestation, URL proof, or restricted Google Drive attachments (`Evidence_Registry`) from one unified **Workbench** or via the floating **Ops Assistant**. |
| **Exceptions & Rule Versioning** | Supports `BLOCKED`, deadline extension, reassignment, and manager `PAUSED` / `WAIVED` exception workflows. Every cycle stores its `Task_Master_Versions` configuration snapshot (`Config_Snapshot_JSON`). |
| **SLA Engine & Notification Outbox** | 3-tier escalation workflow (`+15m` Manager Alert, `+120m` Missing Ack Leadership Escalation, next working day `10:00 AM` Unresolved Escalation) backed by a transactional outbox (`PENDING -> CLAIMED -> SENT | FAILED | UNKNOWN | CANCELLED`) and daily manager digests. |
| **Cloudflare AI Gateway** | Edge Worker (`allo-ai-gateway`) enforcing HMAC-SHA256 request signing, timestamp freshness, and Durable Object (`GatewayGuardDO`) replay prevention, per-operation rate limits, concurrency bounds, bidirectional Groq <-> Gemini failover, and strict JSON validation. |
| **Minimalist Responsive UI** | Modular `frontend/` pages (`Workbench`, `Operations`, `Insights`, `Settings`, `Guide`) compiled into Apps Script `HtmlService` templates with desktop sidebar + mobile bottom dock layouts, SVG sprite iconography, and zero client-side mock metrics. |
| **Auth & Device Telemetry** | Google Workspace / Supabase Auth with Fail-Closed RBAC, controlled non-production interviewer preview mode, and non-blocking Supabase + `Device_Activity_Log` session/activity telemetry. |

---

## Agents Overview (4 Total)

| # | Agent Name |
|---|---|
| 1 | Ops Task Assistant |
| 2 | AI Manager Assistant |
| 3 | AI Daily & Weekly Reporter |
| 4 | Autonomous SLA & Outbox Scheduler |

---

## Architecture Layout

```text
allo-innoware/
|-- backend/            Apps Script APIs, services, repositories, security, scheduler & test harness
|-- frontend/           Separated HTML pages, SVG components, CSS stylesheets & browser scripts
|-- cloudflare/         Cloudflare Workers AI Gateway (Groq, Gemini, Hugging Face, Durable Objects)
|-- huggingface-space/  Optional isolated Qwen inference service for experimental text analysis
|-- supabase/           Postgres device & activity telemetry schema with service-role RLS
|-- scripts/            Build bundler (dist/gas & dist/preview), static secret validator & local server
|-- tests/              58-case unit/engineering suite, 14-case live AI suite & Playwright visual QA
|-- docs/               Architecture, data dictionary, security model, SLA policy & user guides
|-- run.py              Unified CLI runner for build, test, QA, preview & deployment
```

---

## CLI Workflow (`run.py`)

| Command | Purpose |
|---|---|
| `python run.py env-check` | Inspect `.env` configuration keys and `clasp` login state (redacts all secrets). |
| `python run.py build` | Bundle `backend/` and `frontend/` into `dist/gas/` + `dist/preview/` and scan for secret leaks. |
| `python run.py test` | Run the `TC-01..TC-58` deterministic Apps Script VM engineering & exception suite. |
| `python run.py test-ai` | Execute `AI-01..AI-14` live authenticated tests against Cloudflare, Groq, Gemini, and Hugging Face. |
| `python run.py qa` | Run Playwright UI, overflow, dock alignment, and workflow checks across desktop (`1440px`) and mobile (`390px`). |
| `python run.py preview` | Restart the local backend + UI preview server with LAN IP output for iPhone testing. |
| `python run.py deploy-cf` | Deploy the Cloudflare Worker (`allo-ai-gateway`) and sync encrypted Worker Secrets. |
| `python run.py deploy-hf` | Sync `huggingface-space/` files to the Hugging Face Space via API. |
| `python run.py deploy-gas` | Build and push `dist/gas/` to Google Apps Script via `clasp push --force`. |

---

## Live Setup & Automation

1. Copy `.env.example` to `.env` (and `cloudflare/.dev.vars.example` to `cloudflare/.dev.vars` if developing locally). Never commit credentials.
2. Deploy Cloudflare secrets and worker via `python run.py deploy-cf`.
3. Configure non-secret deployment IDs and `AI_GATEWAY_URL` / `AI_GATEWAY_SIGNING_SECRET` / `SPREADSHEET_ID` in **Google Apps Script Project Settings -> Script properties**.
4. In Apps Script (`Main.gs`), run **`setupAllAutomated`** once (or open the deployed Web App URL and click **Settings -> Health & Backups -> Auto-Setup All**) to:
   - Idempotently initialize all 20 Google Sheets tabs and starter/demo datasets (blocked automatically in `PRODUCTION`).
   - Install the 5-minute time-driven scheduler trigger (`processOperationalTasks`).
   - Execute the initial SLA evaluation and dashboard refresh immediately.

---

## Verification & Documentation

- **Engineering Unit Tests:** `58 / 58 PASSED` (`TC-01..TC-58`)
- **Live AI Gateway Tests:** `14 / 14 PASSED` (`AI-01..AI-14`)
- **Static & Security Audit:** `0` secret leaks, `0` Node-in-GAS violations, `0` SAST findings
- **Responsive UI QA:** `10 / 10 PASSED` across Desktop (`1440x900`) and Mobile (`390x844`)

Further technical references:
- [Documentation Index](docs/README.md)
- [System Architecture](docs/ARCHITECTURE.md)
- [Data Dictionary](docs/DATA_DICTIONARY.md)
- [API Reference](docs/API_REFERENCE.md)
- [Security Architecture](docs/SECURITY.md)
- [SLA Policy](docs/SLA_POLICY.md)
- [User Guide](docs/USER_GUIDE.md)
- [Test Report](docs/TEST_REPORT.md)

---

## Author & Contact

- **Author:** Sumit Kushwaha
- **GitHub:** https://github.com/sumitESC
- **LinkedIn:** https://www.linkedin.com/in/sumit-kushwaha-5a9339327/
- **Email:** iamkussumit@gmail.com
