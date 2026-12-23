# Final Submission Packet — Allo Innoware Operations Platform

## 1. Deliverables Summary
- **Repository Root**: `D:\code\ALLO INNOWARE`
- **Separated Source Layers**:
  - `frontend/` — Stitch-designed minimalistic HtmlService UI (`employee`, `manager`, `ai-assistant`, `admin`, `guide` with embedded UI screenshots), stylesheets, reusable components, and `google.script.run` API client.
  - `backend/` — Modular Google Apps Script backend (`Main.gs`, `api/`, `services/`, `repositories/`, `security/`, `automation/`, `testing/`).
  - `cloudflare/` — Live Cloudflare Workers AI Gateway (`allo-ai-gateway`) with `GatewayGuardDO` Durable Object, HMAC-SHA256 verification, Groq (`openai/gpt-oss-20b`), Gemini (`gemini-3.5-flash-lite`), optional Hugging Face isolation, and bidirectional fallback.
  - `scripts/` — Build (`build.js`) and secret/syntax validator (`validate.js`).
  - `tests/` — 60-case unit suite (`run-suite.js`), 14-case live AI gateway suite (`run-ai-tests.js`), and multi-viewport Playwright QA (`visual-qa.py`).
  - `supabase/` — Idempotent Postgres telemetry schema (`schema.sql`) for `app_device_sessions` and `app_activity_logs`.
  - `docs/` — 13 technical, research, professional-firm, operational, security, SLA, and evaluation guides.

## 2. Live Deployed Endpoints & Identifiers
- **Google Apps Script Web App**: https://script.google.com/macros/s/AKfycbwbN7Dvx6Jmi_nDObwwEe5fqMqPKEvgC3-4T4b0VtkX0KSYDC7lZtjQ5nwzrZ5_6S7p/exec
- **Cloudflare Portal & AI Gateway (Desktop + iPhone Safari Native UI)**: `https://allo-ai-gateway.kingsumit96165550356.workers.dev` (Serves `/`, `/dashboard`, `/employee`, `/ai-assistant`, `/admin`, `/guide` via Workers Static Assets + HMAC-signed Apps Script `doPost` RPC bridge alongside Groq + Gemini + Durable Object replay protection)
- **Primary Google Spreadsheet (`SPREADSHEET_ID`)**: https://docs.google.com/spreadsheets/d/1Ix0aOdQ5TAA0bOLY2Y30Nz3Qj7X2j92XSYwBNAg7DjU/edit (`1Ix0aOdQ5TAA0bOLY2Y30Nz3Qj7X2j92XSYwBNAg7DjU`)
- **Development Scratch Spreadsheet (`DEV_SPREADSHEET_ID`)**: `1IHpaRuEEmnV6YHsPU607n_OTh4PEBu5MY79VBYpslr8`
- **Target Apps Script Project ID**: `1L5vIVqeauEYuKVz2oQkgEHFWkt6pHu2Fr5uhCj5zTQYX1vi9Hga9Umgc`
- **Google Stitch Project**: `projects/8617761028438691768` (Design system `assets/ed16539a9f4a47f589b94c3a4facb61e`)
- **Supabase Project**: `https://zebykgtnsqaomeworagc.supabase.co` (HS256 JWT verified against `SUPABASE_JWT_SECRET`)

## Author & Submitter Details
- **Developer**: Sumit Kushwaha
- **GitHub**: https://github.com/sumitESC
- **LinkedIn**: https://www.linkedin.com/in/sumit-kushwaha-5a9339327/
- **Contact Email**: iamkussumit@gmail.com

## 3. Verification Status Snapshot
- **Build & Secret Scan**: PASS (`73` Apps Script files packaged into `dist/gas/`, `86` core files verified, `0` leaked secrets).
- **Automated Engineering Suite (`TC-01..TC-60`)**: `60/60 PASS` under deterministic `MockClock` + `MockEmailProvider` + `MockAIProvider` (covering 1-step natural-language chatbot completion, DO read cache & async telemetry, signed Apps Script `doPost` RPC bridge for iPhone/Cloudflare UI, Apps Script `Date`/timezone parsing, single-click `setupAllAutomated`, live Sheets `COUNTIF`/`COUNTIFS` dashboard formulas, installable `handleSpreadsheetEdit` single-point in-sheet completion, live Supabase `ES256` GoTrue verification, device/activity telemetry, interviewer no-login mode, unauthorized login blocking, and idempotent evaluator demo dataset seeding).
- **Live AI & Cloudflare Suite (`AI-01..AI-14`)**: `14/14 PASS` against live Cloudflare Worker + Groq + Gemini.
- **Playwright Responsive Visual QA**: `10/10 PASS` (`0` console errors, `0` error banners, `0` horizontal overflow across `1440x900` and `390x844` on all 5 pages including `guide.html`, uniform button height verification, floating assistant completion flow, and telemetry inspector checks).
- **Static Security Audit**: `0` SAST findings, `0` leaked secrets across source and build bundles.

## 4. Evaluator Quick-Start Steps (After `clasp login`)
1. Run `npx clasp login` in `D:\code\ALLO INNOWARE` and confirm Apps Script API is enabled.
2. Run `npm run clasp:push` to sync `dist/gas/` to Apps Script project `1L5vIVqeauEYuKVz2oQkgEHFWkt6pHu2Fr5uhCj5zTQYX1vi9Hga9Umgc`.
3. In Apps Script **Project Settings → Script Properties**, add `SPREADSHEET_ID`, `AI_GATEWAY_URL`, `AI_GATEWAY_SIGNING_SECRET`, and `SYSTEM_TIMEZONE = Asia/Kolkata`.
4. Run `initializeSystem()` once (creates/verifies all 20 tabs & non-secret settings idempotently; pass `{ seedStarterData: false }` in `PRODUCTION` or ensure `APP_ENV=PRODUCTION` to skip dev starter users).
5. Run `installDefaultTrigger()` for automated 5-minute SLA scheduling, and open **Allo Innoware Ops** from the Spreadsheet menu (or deploy as Web App with `Execute as: User accessing`).
6. *(Supabase Device Telemetry Already Active)* `public.app_device_sessions` and `public.app_activity_logs` from `supabase/schema.sql` are deployed on project `zebykgtnsqaomeworagc` with RLS enabled so tester devices & actions sync alongside `Device_Activity_Log`.

