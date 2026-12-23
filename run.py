#!/usr/bin/env python3
"""
Allo Innoware Operations Platform — Unified Project Runner (`run.py`)

Usage:
  python run.py               # Default: restart preview server on port 4173 (Local + iPhone LAN)
  python run.py preview       # Kill existing listener on port if running, rebuild, and start server
  python run.py env-check     # Inspect .env configuration & report missing keys (redacts secrets)
  python run.py build         # Build dist/gas + dist/preview and run static validation
  python run.py test          # Run 51-case unit & engineering test suite (TC-01..TC-51)
  python run.py test-ai       # Run 14-case live Cloudflare + Groq + Gemini suite (AI-01..AI-14)
  python run.py qa            # Run Playwright mobile & desktop responsive QA
  python run.py deploy-cf     # Deploy Cloudflare Worker allo-ai-gateway and secrets
  python run.py deploy-hf     # Upload huggingface-space/ files to Hugging Face Space
  python run.py deploy-gas    # Push dist/gas/ to Google Apps Script via clasp (requires clasp login)
  python run.py all           # Run env-check, build, test, test-ai, and qa sequentially
"""

import argparse
import ipaddress
import json
import os
import re
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(line_buffering=True)

ROOT = Path(__file__).resolve().parent
ENV_PATH = ROOT / ".env"
CF_DIR = ROOT / "cloudflare"
PREVIEW_DIR = ROOT / "dist" / "preview"

SECRET_HINTS = ("KEY", "TOKEN", "SECRET")
RECOMMENDED_ENV_KEYS = [
    ("APP_ENV", "Environment mode: DEVELOPMENT | TESTING | PRODUCTION"),
    ("SPREADSHEET_ID", "Active operational/test spreadsheet ID"),
    ("DEV_SPREADSHEET_ID", "Optional separate Development spreadsheet ID"),
    ("TEST_SPREADSHEET_ID", "Optional separate Testing spreadsheet ID"),
    ("PROD_SPREADSHEET_ID", "Production spreadsheet ID (isolated from DEV/TESTING)"),
    ("APPS_SCRIPT_ID", "Target Google Apps Script project ID"),
    ("EVIDENCE_DRIVE_FOLDER_ID", "Optional restricted Google Drive folder ID for evidence uploads"),
    ("BACKUP_DRIVE_FOLDER_ID", "Optional Google Drive folder ID for scheduled backups"),
    ("CLOUDFLARE_ACCOUNT_ID", "Cloudflare account ID"),
    ("CLOUDFLARE_API_TOKEN", "Cloudflare Workers deploy API token"),
    ("AI_GATEWAY_URL", "Deployed Cloudflare Worker URL"),
    ("INTERNAL_GATEWAY_SECRET", "Shared HMAC-SHA256 gateway signing secret (recommend >= 32 chars)"),
    ("GROQ_API_KEY", "Groq API key (stored in Cloudflare Secrets)"),
    ("GROQ_MODEL", "Groq model identifier (e.g. openai/gpt-oss-20b)"),
    ("GEMINI_API_KEY", "Google Gemini API key (stored in Cloudflare Secrets)"),
    ("GEMINI_MODEL", "Gemini model identifier (e.g. gemini-3.5-flash-lite)"),
    ("HUGGINGFACE_ENABLED", "Optional Hugging Face toggle (true/false)"),
    ("HUGGINGFACE_BASE_URL", "Optional Hugging Face Space/Inference endpoint"),
    ("HUGGINGFACE_MODEL", "Optional Hugging Face model identifier"),
    ("HUGGINGFACE_API_TOKEN", "Optional Hugging Face API token"),
    ("SUPABASE_URL", "Supabase project URL for Auth"),
    ("SUPABASE_SERVICE_ROLE_KEY", "Supabase server service role JWT"),
    ("SUPABASE_JWT_SECRET", "Supabase JWT signing secret"),
    ("SUPABASE_AUTH_GOOGLE_CLIENT_ID", "Google OAuth Client ID configured in Supabase"),
    ("SUPABASE_AUTH_GOOGLE_CLIENT_SECRET", "Google OAuth Client Secret configured in Supabase"),
    ("SUPABASE_AUTH_GOOGLE_CALLBACK_URL", "Supabase Google OAuth callback URL"),
    ("TEST_MODE", "Safety toggle (true in dev/test)"),
    ("TEST_EMAIL", "Recipient inbox for isolated test notifications"),
    ("REAL_EMAILS_ENABLED", "Must remain false in dev/test"),
    ("STITCH_API_KEY", "Google Stitch UI design API key"),
]


def load_env_file():
    env = {}
    if not ENV_PATH.exists():
        return env
    for line in ENV_PATH.read_text(encoding="utf-8").splitlines():
        s = line.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        env[k.strip()] = v.strip()
    return env


def get_lan_ipv4():
    candidates = []
    try:
        sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        sock.settimeout(0.2)
        sock.connect(("8.8.8.8", 80))
        ip = sock.getsockname()[0]
        sock.close()
        if ip and not ip.startswith("127.") and not ip.startswith("169.254."):
            candidates.append(ip)
    except OSError:
        pass

    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            addr = info[4][0]
            if not addr.startswith("127.") and not addr.startswith("169.254.") and addr not in candidates:
                candidates.append(addr)
    except OSError:
        pass

    for c in candidates:
        try:
            obj = ipaddress.IPv4Address(c)
            if obj.is_private and (c.startswith("192.168.") or c.startswith("10.")):
                return c
        except ValueError:
            continue
    return candidates[0] if candidates else None


def find_listening_pids(port):
    my_pid = os.getpid()
    pids = set()
    if os.name == "nt":
        proc = subprocess.run(["netstat", "-ano", "-p", "TCP"], capture_output=True, text=True)
        pattern = re.compile(rf"^\s*TCP\s+\S+:{port}\s+\S+\s+LISTENING\s+(\d+)\s*$", re.IGNORECASE)
        for line in proc.stdout.splitlines():
            m = pattern.match(line)
            if m:
                pid = int(m.group(1))
                if pid > 0 and pid != my_pid:
                    pids.add(pid)
    else:
        proc = subprocess.run(["lsof", "-ti", f"tcp:{port}"], capture_output=True, text=True)
        for tok in proc.stdout.split():
            if tok.isdigit():
                pid = int(tok)
                if pid > 0 and pid != my_pid:
                    pids.add(pid)
    return sorted(pids)


def is_port_in_use(port):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.25)
        return s.connect_ex(("127.0.0.1", port)) == 0


def kill_port_listeners(port):
    pids = find_listening_pids(port)
    if not pids:
        return
    print(f"Port {port} is busy (PID {', '.join(map(str, pids))}); stopping previous server before restart...")
    for pid in pids:
        if os.name == "nt":
            subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"], capture_output=True, text=True)
        else:
            try:
                os.kill(pid, signal.SIGTERM)
            except OSError:
                pass
    deadline = time.time() + 4.0
    while time.time() < deadline and is_port_in_use(port):
        time.sleep(0.15)


def run_cmd(cmd, cwd=ROOT, extra_env=None, stdin_text=None):
    merged_env = os.environ.copy()
    if extra_env:
        merged_env.update(extra_env)
    proc = subprocess.run(
        cmd,
        cwd=str(cwd),
        env=merged_env,
        input=stdin_text,
        text=True,
    )
    if proc.returncode != 0:
        raise SystemExit(proc.returncode)


def cmd_env_check():
    env = load_env_file()
    clasprc = Path.home() / ".clasprc.json"
    print("=== Allo Innoware .env & Environment Check ===")
    missing = []
    warnings = []
    for key, desc in RECOMMENDED_ENV_KEYS:
        val = env.get(key, "")
        is_secret = any(h in key for h in SECRET_HINTS)
        if not val:
            status = "EMPTY/MISSING"
            missing.append((key, desc))
        elif is_secret:
            status = f"SET (len={len(val)})"
            if key == "INTERNAL_GATEWAY_SECRET" and len(val) < 32:
                warnings.append(f"{key} is {len(val)} chars; recommend rotating to >= 32 random chars for production.")
        else:
            status = val
        print(f"  {key:<34} : {status}")

    print(f"  {'CLASP_AUTH (~/.clasprc.json)':<34} : {'AUTHENTICATED' if clasprc.exists() else 'NOT LOGGED IN (run: npx clasp login)'}")
    if missing:
        print("\nMissing/Empty Keys:")
        for k, d in missing:
            print(f"  - {k}: {d}")
    if warnings:
        print("\nSecurity Recommendations:")
        for w in warnings:
            print(f"  - {w}")


def npm_exe():
    return "npm.cmd" if os.name == "nt" else "npm"


def npx_exe():
    return "npx.cmd" if os.name == "nt" else "npx"


def cmd_build():
    run_cmd([npm_exe(), "run", "build"])
    run_cmd([npm_exe(), "run", "validate"])


def cmd_test():
    run_cmd(["node", "tests/run-suite.js"])


def cmd_test_ai():
    run_cmd(["node", "tests/run-ai-tests.js"])


def cmd_qa():
    qa_script = ROOT / "tests" / "visual-qa.py"
    if not qa_script.exists():
        print("tests/visual-qa.py not found; build preview first.")
        raise SystemExit(1)
    run_cmd([sys.executable, str(qa_script)])


def cmd_preview(port, host):
    kill_port_listeners(port)
    cmd_build()
    lan_ip = get_lan_ipv4()
    print("=== Allo Innoware Live Backend Preview Server ===")
    print(f"  Local URL   : http://127.0.0.1:{port}/employee.html")
    if lan_ip:
        print(f"  iPhone / LAN: http://{lan_ip}:{port}/employee.html")
        print(f"  Other Pages : http://{lan_ip}:{port}/manager.html | /ai-assistant.html | /admin.html")
        print("  Note        : Connect your iPhone to the same Wi-Fi/Hotspot. Allow Node.js in Windows Firewall if prompted.")
    else:
        print("  iPhone / LAN: Unable to auto-detect LAN IPv4 (check Wi-Fi connection or pass --host).")
    print("  Runtime     : Executes real backend/*.gs services + Supabase Auth + Cloudflare AI Gateway (when .env is set).")
    print("  Press Ctrl+C to stop.\n")
    try:
        subprocess.run(
            ["node", str(ROOT / "scripts" / "preview-server.js"), "--port", str(port), "--host", host],
            cwd=str(ROOT),
        )
    except KeyboardInterrupt:
        print("\nPreview server stopped.")


def cmd_deploy_cf():
    cmd_build()
    env = load_env_file()
    for req in ("CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID", "GROQ_API_KEY", "GEMINI_API_KEY", "INTERNAL_GATEWAY_SECRET"):
        if not env.get(req):
            print(f"Missing required key in .env: {req}")
            raise SystemExit(1)
    cf_env = {
        "CLOUDFLARE_API_TOKEN": env["CLOUDFLARE_API_TOKEN"],
        "CLOUDFLARE_ACCOUNT_ID": env["CLOUDFLARE_ACCOUNT_ID"],
    }
    run_cmd([npx_exe(), "wrangler", "deploy"], cwd=CF_DIR, extra_env=cf_env)
    secrets = {
        "GROQ_API_KEY": env["GROQ_API_KEY"],
        "GEMINI_API_KEY": env["GEMINI_API_KEY"],
        "INTERNAL_GATEWAY_SECRET": env["INTERNAL_GATEWAY_SECRET"],
    }
    if env.get("HUGGINGFACE_API_TOKEN"):
        secrets["HUGGINGFACE_API_TOKEN"] = env["HUGGINGFACE_API_TOKEN"]
    run_cmd([npx_exe(), "wrangler", "secret", "bulk"], cwd=CF_DIR, extra_env=cf_env, stdin_text=json.dumps(secrets))


def cmd_deploy_hf():
    import base64
    import urllib.request
    import urllib.error

    env = load_env_file()
    tok = env.get("HUGGINGFACE_API_TOKEN", "")
    base_url = env.get("HUGGINGFACE_BASE_URL", "")
    m = re.search(r"huggingface\.co/spaces/([^/]+/[^/?#]+)", base_url)
    if not tok or not m:
        print("Missing HUGGINGFACE_API_TOKEN or valid Space HUGGINGFACE_BASE_URL in .env")
        raise SystemExit(1)

    space_id = m.group(1)
    space_dir = ROOT / "huggingface-space"
    ops = []
    for fname in ("README.md", "requirements.txt", "app.py"):
        fpath = space_dir / fname
        if not fpath.exists():
            print(f"Missing {fpath}")
            raise SystemExit(1)
        b64 = base64.b64encode(fpath.read_bytes()).decode("ascii")
        ops.append(json.dumps({
            "key": "file",
            "value": {"path": fname, "encoding": "base64", "content": b64}
        }))
    ndjson_body = (
        json.dumps({"key": "header", "value": {"summary": "Deploy Allo Innoware Hugging Face inference service"}})
        + "\n"
        + "\n".join(ops)
        + "\n"
    ).encode("utf-8")

    req = urllib.request.Request(
        f"https://huggingface.co/api/spaces/{space_id}/commit/main",
        data=ndjson_body,
        method="POST",
        headers={
            "Authorization": f"Bearer {tok}",
            "Content-Type": "application/x-ndjson",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            res = json.loads(r.read().decode("utf-8"))
            print(f"Hugging Face Space deployed: https://huggingface.co/spaces/{space_id}")
            print("Commit URL:", res.get("commitUrl") or res.get("commitOid") or "committed")
    except urllib.error.HTTPError as e:
        print(f"Hugging Face deploy HTTP {e.code}: {e.read().decode('utf-8', 'replace')}")
        raise SystemExit(1)


def cmd_deploy_gas():
    clasprc = Path.home() / ".clasprc.json"
    if not clasprc.exists():
        print("Google clasp is not authenticated. Run 'npx clasp login' first, then re-run 'python run.py deploy-gas'.")
        raise SystemExit(1)
    cmd_build()
    run_cmd([npx_exe(), "clasp", "push", "--force"])


def main():
    parser = argparse.ArgumentParser(description="Allo Innoware Operations Platform Runner")
    parser.add_argument(
        "command",
        nargs="?",
        default="preview",
        choices=["env-check", "build", "test", "test-ai", "qa", "preview", "deploy-cf", "deploy-hf", "deploy-gas", "all"],
        help="Task to execute (defaults to 'preview')",
    )
    parser.add_argument("--port", type=int, default=4173, help="Local preview port (default: 4173)")
    parser.add_argument("--host", default="0.0.0.0", help="Preview bind address (default: 0.0.0.0 for LAN/iPhone testing)")
    args = parser.parse_args()

    if args.command == "env-check":
        cmd_env_check()
    elif args.command == "build":
        cmd_build()
    elif args.command == "test":
        cmd_test()
    elif args.command == "test-ai":
        cmd_test_ai()
    elif args.command == "qa":
        cmd_qa()
    elif args.command == "preview":
        cmd_preview(args.port, args.host)
    elif args.command == "deploy-cf":
        cmd_deploy_cf()
    elif args.command == "deploy-hf":
        cmd_deploy_hf()
    elif args.command == "deploy-gas":
        cmd_deploy_gas()
    elif args.command == "all":
        cmd_env_check()
        cmd_build()
        cmd_test()
        cmd_test_ai()
        cmd_qa()


if __name__ == "__main__":
    main()
