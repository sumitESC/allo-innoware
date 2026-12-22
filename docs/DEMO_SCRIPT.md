# Five-to-Seven Minute Assignment Demonstration Script

1. **System Architecture & Repository Separation (1 min)**
   - Show modular `frontend/` (Stitch-designed HtmlService pages/styles/scripts) vs `backend/` (Apps Script API, Services, Repositories, Security, Automation) vs `cloudflare/` (Worker + Durable Object).
   - Run `npm run build && npm run validate` to demonstrate zero leaked secrets and clean `dist/gas/` packaging.

2. **Google Sheets 19-Tab Architecture & Idempotent Init (1 min)**
   - Inspect `Task_Master`, `Users`, `Task_Cycles`, `Employee_Workbench`, `Manager_Dashboard`, `Notification_Outbox`, and `Audit_Log`.
   - Show `Settings` with `TEST_MODE=true`, `REAL_EMAILS_ENABLED=false`, and zero API keys stored in Sheets.

3. **Employee Single-Point Completion & Recurrence (1.5 min)**
   - Open **Employee Workbench**: select `Daily Operations Update` (`WHATSAPP_CONFIRMATION`) -> confirm attestation checkbox -> submit -> show completion timestamp & next working-day cycle skipping weekends/holidays.
   - Select `Portal Task A` (7-day cycle) -> attempt empty Ticket ID (rejected) -> submit valid Ticket ID -> show single-cycle closure (`COMPLETED`), `Audit_Log` entry, and +7 day next cycle (`TASK-002-CYCLE-000002`).

4. **Manager Dashboard, Acknowledgement & SLA Escalations (1.5 min)**
   - Open **Manager Dashboard**: filter `Overdue` / `Needs Ack` -> click `Review` -> enter comment -> click `Acknowledge Issue`. Show `Manager_Acknowledgement_Status = ACKNOWLEDGED` while `Cycle_Status` stays `OPEN`.
   - Demonstrate `MockClock` / automated `python run.py test` (51/51 passing) proving L1 Manager Alert (+15m), L2 Leadership No-Ack Escalation (+120m), L3 Next-Working-Day 10 AM Escalation, exception pauses, rule versioning, Supabase JWT verification, and `UNKNOWN` outbox reconciliation.

5. **Cloudflare AI Gateway, Groq & Gemini Live Intelligence (1.5 min)**
   - Open **AI Manager Assistant**: ask `"Which tasks are overdue today?"` (routed to **Groq** `openai/gpt-oss-20b`), then click **Weekly Analysis · Gemini** (routed to **Gemini** `gemini-3.5-flash-lite`). Point out real token usage, latency, `Task_ID`/`Cycle_ID` citations, and read-only boundary.
   - Run `npm run test:ai` (14/14 passing) demonstrating live HMAC rejection (`401`), replay guard (`409`), live Groq ↔ Gemini bidirectional fallback, and prompt-injection safety.

