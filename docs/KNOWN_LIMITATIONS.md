# Known Limitations & Infrastructure Constraints

1. **Google Sheets Non-Transactional Concurrency**
   - Google Sheets is not an ACID relational database. `LockService.getScriptLock()`, batch range updates, unique `Cycle_ID` / `Occurrence_Key` / `Unique_Event_Key` checks, and append-only event logs mitigate race conditions but remain bounded by Apps Script execution time limits (6 minutes) and `LockService` wait timeouts.

2. **Gmail Exactly-Once Delivery Boundary**
   - Gmail (`MailApp.sendEmail`) does not provide idempotency keys across transient script crashes after mail handoff. If a crash occurs after dispatch before sheet logging completes, `NotificationService` marks the record `UNKNOWN` rather than blindly resending, requiring administrator verification and reconciliation.

3. **Apps Script Trigger Timing Precision**
   - Time-driven 5-minute triggers in Google Apps Script are best-effort rather than exact-second cron timers. SLA evaluations check `now >= threshold` on the first run after eligibility.

4. **Identity Availability (`Session.getActiveUser().getEmail()`)**
   - Outside Google Workspace domains (e.g., consumer `@gmail.com` Web App deployments depending on `executeAs` settings), `Session.getActiveUser().getEmail()` can return blank. `AuthService` intentionally fails closed rather than trusting user-typed emails.

5. **Google OAuth Interactive `clasp login` Pending**
   - As of submission build verification, `@google/clasp` is installed locally and `.clasp.json` is configured with `scriptId: 1L5vIVqeauEYuKVz2oQkgEHFWkt6pHu2Fr5uhCj5zTQYX1vi9Hga9Umgc`, while interactive Google OAuth (`~/.clasprc.json`) has not yet been signed in on this workstation. Running `npx clasp login && npm run clasp:push` completes the live Apps Script push.

6. **Optional Hugging Face Space Cold-Start / Isolation**
   - The optional private Hugging Face Space (`kingsumit/allo-ai-gateway`, running `Qwen/Qwen2.5-0.5B-Instruct` on `zero-a10g`) is live and connected (`HUGGINGFACE_ENABLED=true`). However, Hugging Face Spaces may sleep after extended inactivity or take longer than external APIs on cold wake-up; `huggingface.js` isolates timeouts/sleeping responses (`SERVER_SLEEPING` / `TIMEOUT`) cleanly with fallback to Groq/Gemini so core SLA and task workflows remain unaffected.

7. **WhatsApp Attestation Scope**
   - Daily Operations Update uses an employee attestation checkbox (plus optional message link) rather than live WhatsApp group scraping or bot integration.

