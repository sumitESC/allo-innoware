"""
scripts/capture-guide-shots.py
Captures fresh real UI screenshots (including the interactive Ops Task Assistant drawer)
and optimizes them as lightweight JPEGs in frontend/assets/guide/*.jpg for both
dist/preview/ and Apps Script HtmlService Guide compilation.
"""
import io
import socket
import subprocess
import time
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "frontend" / "assets" / "guide"

def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

def save_optimized_jpeg(png_bytes, out_path, max_width=1120, quality=84):
    im = Image.open(io.BytesIO(png_bytes)).convert("RGB")
    if im.width > max_width:
        ratio = max_width / float(im.width)
        im = im.resize((max_width, int(im.height * ratio)), Image.Resampling.LANCZOS)
    im.save(out_path, format="JPEG", quality=quality, optimize=True, progressive=True)

def main():
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    port = free_port()
    proc = subprocess.Popen(
        ["node", str(ROOT / "scripts" / "preview-server.js"), "--port", str(port), "--host", "127.0.0.1"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    deadline = time.time() + 15
    ready = False
    while time.time() < deadline:
        line = proc.stdout.readline()
        if "PREVIEW_SERVER_READY" in line:
            ready = True
            break
    if not ready:
        proc.kill()
        raise RuntimeError("Preview server timed out.")

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)

            page = browser.new_page(viewport={"width": 1440, "height": 900})

            page.goto(f"http://127.0.0.1:{port}/employee.html", wait_until="networkidle")
            page.wait_for_timeout(400)
            save_optimized_jpeg(page.screenshot(full_page=False), OUT_DIR / "workbench.jpg")

            page.click("#btnFloatingAssistant")
            page.fill("#assistantInput", "complete TASK-002 with ticket TKT-105")
            page.click("#btnSendAssistant")
            page.wait_for_function("() => (document.getElementById('kpiCompletedCount')?.textContent || '').trim() === '1'", timeout=10000)
            page.wait_for_timeout(250)
            save_optimized_jpeg(page.screenshot(full_page=False), OUT_DIR / "assistant.jpg")
            page.click("#btnCloseAssistant")

            page.goto(f"http://127.0.0.1:{port}/manager.html", wait_until="networkidle")
            page.wait_for_timeout(400)
            save_optimized_jpeg(page.screenshot(full_page=False), OUT_DIR / "operations.jpg")

            page.goto(f"http://127.0.0.1:{port}/ai-assistant.html", wait_until="networkidle")
            page.wait_for_timeout(400)
            save_optimized_jpeg(page.screenshot(full_page=False), OUT_DIR / "insights.jpg")

            page.goto(f"http://127.0.0.1:{port}/admin.html", wait_until="networkidle")
            page.wait_for_timeout(400)
            save_optimized_jpeg(page.screenshot(full_page=False), OUT_DIR / "settings.jpg")
            page.close()

            mpage = browser.new_page(viewport={"width": 390, "height": 844})
            mpage.goto(f"http://127.0.0.1:{port}/employee.html", wait_until="networkidle")
            mpage.wait_for_timeout(400)
            save_optimized_jpeg(mpage.screenshot(full_page=False), OUT_DIR / "mobile.jpg", max_width=780, quality=84)
            mpage.close()

            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=5)

    for f in sorted(OUT_DIR.glob("*.jpg")):
        print(f"Captured {f.name:16s} {f.stat().st_size:7d} bytes")

if __name__ == "__main__":
    main()
