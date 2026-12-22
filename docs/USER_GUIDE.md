# Allo Innoware — User Guide & Visual Walkthrough

This guide explains how to launch, operate, and test the **Allo Innoware Operations Platform** on Desktop, iPhone/Mobile, and Google Sheets/Apps Script, including an in-app visual **Guide** page (`frontend/pages/guide.html`).

---

## 1. Starting the Application

Run one command inside `D:\code\ALLO INNOWARE`:

```bash
python run.py
```

- Automatically rebuilds `dist/gas/` + `dist/preview/`, restarts port `4173` if already active, and prints both:
  - **Local URL:** `http://127.0.0.1:4173/employee.html`
  - **iPhone / LAN URL:** `http://<your-wifi-ip>:4173/employee.html`

---

## 2. What Is WhatsApp Confirmation? (`TASK-001`)

- **Purpose:** **Daily Operations Update** (`TASK-001`) requires Employee A to post a daily status summary in the company's **team WhatsApp group** every working day (automatically skipping weekends and holidays configured in `Holiday_Calendar`).
- **How it works in the UI:**
  1. Post your update message inside the Allo Innoware WhatsApp group before `17:00 IST`.
  2. Open **Workbench**, click **Daily Operations Update**, and check **`"I confirm today's update was shared in the Allo Innoware WhatsApp group."`**
  3. Optionally paste the WhatsApp message link into **Proof URL** or attach a screenshot (`PNG/JPG/PDF`, max 5 MB).
  4. Click **Submit Completion**.
- **Audit Honesty:** The checkbox records an explicit employee attestation (`Daily_Confirmation = TRUE`, `Completed_By`, `Completed_At`) in `Task_Cycles` and generates the next working day's cycle without claiming that the app read WhatsApp servers automatically.

---

## 3. Page-by-Page Visual Walkthrough

### 1. Employee Workbench & WhatsApp Confirmation
![Employee Workbench](../frontend/assets/guide/workbench.jpg)
- Pick any assigned card (`Overdue` or `Pending`), submit either **Ticket ID** (`Portal Task A/B/C`) or **WhatsApp Confirmation** (`Daily Operations Update`), or switch to the **Exception** tab to request an extension, reassignment, or report a blocker.

### 2. Manager Operations Dashboard
![Manager Operations](../frontend/assets/guide/operations.jpg)
- Inspect Total Cycles, Overdue counts, On-Time %, Avg Delay, Cycle Completion gauge, filter by status/employee, and click **Review** to acknowledge overdue items (keeping the task `OPEN` until employee proof is submitted) or decide exception requests.

### 3. Floating Ops Task Assistant
![Floating Ops Assistant](../frontend/assets/guide/assistant.jpg)
- Click the bottom-right orange robot button to run single-task workflows step-by-step (`Show my open tasks`, `Complete TASK-002 with ticket TKT-BOT-901`, `Acknowledge overdue cycle`, `Run scheduler`, `Run health check`, `Show device activity`).

### 4. Insights & Read-Only AI Reports
![Insights & Reports](../frontend/assets/guide/insights.jpg)
- Ask natural-language questions or generate grounded **Daily Summary** (Groq) and **Weekly Analysis** (Gemini) reports backed exclusively by server-computed metrics.

### 5. Settings, Backups & Supabase Telemetry
![Settings & Rules](../frontend/assets/guide/settings.jpg)
- Configure versioned Task Rules, manage Team & Roles, adjust SLAs & Holidays, run Scheduler/Digest manually, click **Seed Demo Data** (or **Allo Innoware Ops → Seed Evaluator Demo Dataset** inside Google Sheets) to load `[DEMO]` evaluator showcase records across all 20 sheets, create backups, and inspect live **Tester Devices & Supabase Telemetry** synced to `app_device_sessions` and `app_activity_logs`.

### 6. Mobile & iPhone Experience
![Mobile Workbench](../frontend/assets/guide/mobile.jpg)
- Full single-column responsive layout with the 5-icon charcoal bottom dock (`Workbench`, `Operations`, `Insights`, `Settings`, `Guide`) and clearance above the floating assistant button.

