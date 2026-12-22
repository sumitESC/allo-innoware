# Deployment Guide

## 1. Cloudflare Worker Deployment (`allo-ai-gateway`)
1. Authenticate Wrangler via `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
2. Deploy Worker + `GatewayGuardDO` Durable Object migration:
   ```bash
   cd cloudflare
   npx wrangler deploy
   ```
3. Upload encrypted Worker Secrets:
   ```bash
   npx wrangler secret put GROQ_API_KEY
   npx wrangler secret put GEMINI_API_KEY
   npx wrangler secret put INTERNAL_GATEWAY_SECRET
   npx wrangler secret put HUGGINGFACE_API_TOKEN
   ```
4. Verify `GET https://allo-ai-gateway.kingsumit96165550356.workers.dev/health` returns HTTP 200 without revealing secrets.

## 2. Google Apps Script & Sheets Deployment (`clasp`)
1. Ensure the Google Apps Script API is enabled at `https://script.google.com/home/usersettings`.
2. Authenticate `clasp` interactively:
   ```bash
   npx clasp login
   ```
3. Confirm `.clasp.json` points to the target `scriptId` and `rootDir: "dist/gas"`.
4. Build, validate, and push:
   ```bash
   npm run clasp:push
   ```
5. In the Apps Script editor:
   - Verify Script Timezone is `Asia/Kolkata` (`appsscript.json`).
   - Add Script Properties (`SPREADSHEET_ID`, `AI_GATEWAY_URL`, `AI_GATEWAY_SIGNING_SECRET`, `SYSTEM_TIMEZONE`, `SUPABASE_URL`, `SUPABASE_JWT_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`).
   - Execute `initializeSystem()` and approve Google OAuth scopes (Sheets, Drive, Mail, External Request, Script Triggers, UI).
   - Execute `installDefaultTrigger()` to enable the 5-minute `processOperationalTasks` trigger.
   - Deploy as Web App: for **Interviewer Evaluation (`TEST_MODE=true`)**, use the manifest defaults (**Execute as: Me (`USER_DEPLOYING`)**, **Who has access: Anyone (`ANYONE_ANONYMOUS`)**) so evaluators can open `/exec` immediately without login; for **Enterprise Production (`APP_ENV=PRODUCTION`)**, switch `appsscript.json` to `USER_ACCESSING` + `DOMAIN`.

## 3. Supabase Telemetry Schema (Cloud Device Tracking)
1. `public.app_device_sessions`, `public.app_activity_logs`, indexes, RLS policies, and the `bump_device_visit_count` trigger (`supabase/schema.sql`) are deployed on Supabase project `zebykgtnsqaomeworagc`.
2. `TelemetryService` mirrors page visits, logins, assistant task completions, and device details (`OS`, `Browser`, `Viewport`, `Language`) to Supabase via `service_role` while continuing to persist records in Google Sheets `Device_Activity_Log`.
3. For any fresh Supabase instance, execute `supabase/schema.sql` once in its SQL Editor.

## 4. Operational Backup & Recovery Procedure
- **Backup**: Run `apiCreateBackup` from Admin Console (or `RecoveryService.createOperationalBackup`) to snapshot the entire 20-sheet workbook into Google Drive with integrity verification (`Backup_History`).
- **Partial Run Recovery**: `Scheduler.runOperationalCycle()` automatically moves stale `CLAIMED` notifications older than 15 minutes to `UNKNOWN` so they are never silently lost or blindly double-sent.
- **UNKNOWN Notification Reconciliation**: Inspect actual Gmail Sent folder first, then resolve in Admin Console (`MARK_SENT`, `APPROVE_RESEND`, or `CANCEL`), logged in `Audit_Log`.

