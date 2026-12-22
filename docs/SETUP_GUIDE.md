# Setup Guide

## Prerequisites
- Node.js 20+ and npm
- Google account with access to Google Sheets (`SPREADSHEET_ID`) and Apps Script (`APPS_SCRIPT_ID`)
- Cloudflare account with Workers enabled

## 1. Local Environment Setup
1. Copy `.env.example` to `.env` and populate values (`.env` is gitignored).
2. Install workspace dependencies:
   ```bash
   npm install
   cd cloudflare && npm install
   ```
3. Build, validate, and test locally via `run.py`:
   ```bash
   python run.py env-check
   python run.py build
   python run.py test
   python run.py preview     # Prints both http://127.0.0.1:4173 and http://<LAN_IP>:4173 for iPhone testing
   ```

## 2. Cloudflare Worker Secrets & Configuration
Non-secret defaults live in `cloudflare/wrangler.toml`:
- `GROQ_MODEL = "openai/gpt-oss-20b"`
- `GEMINI_MODEL = "gemini-3.5-flash-lite"`
- `HUGGINGFACE_ENABLED = "true"`
- `HUGGINGFACE_MODEL = "Qwen/Qwen2.5-0.5B-Instruct"`

Secrets are stored exclusively in Cloudflare Worker Secrets (never committed or saved in Google Sheets):
- `GROQ_API_KEY`
- `GEMINI_API_KEY`
- `INTERNAL_GATEWAY_SECRET`
- `HUGGINGFACE_API_TOKEN` (optional)

## 3. Google Apps Script Properties
After pushing code via `clasp push`, configure `ScriptProperties` in Apps Script (**Project Settings → Script Properties**):
- `SPREADSHEET_ID`: Operational Google Sheet ID
- `AI_GATEWAY_URL`: Deployed Cloudflare Worker URL (`https://allo-ai-gateway.kingsumit96165550356.workers.dev`)
- `AI_GATEWAY_SIGNING_SECRET`: Shared `INTERNAL_GATEWAY_SECRET`
- `SYSTEM_TIMEZONE`: `Asia/Kolkata`

## 4. Initialize Data Store & Trigger
1. Run `initializeSystem()` once in Apps Script (safe to re-run without overwriting history).
2. Run `installDefaultTrigger()` (or use the Spreadsheet menu **Allo Innoware Ops → Install 5-Minute Trigger**).
3. Keep `TEST_MODE = true` and `REAL_EMAILS_ENABLED = false` until ready for production rollout.

## 5. Supabase Device Telemetry Schema
The telemetry tables `public.app_device_sessions` and `public.app_activity_logs` (defined in `supabase/schema.sql`, with `service_role`-only grants, Row Level Security enabled, and automatic visit counter trigger) are migrated onto project `zebykgtnsqaomeworagc`. If setting up a brand-new Supabase project later, run `supabase/schema.sql` once in its SQL Editor.

