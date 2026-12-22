import re
import socket
import subprocess
import time
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SCREENSHOT_DIR = ROOT / "tests" / "qa-screenshots"

def free_port():
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]

def main():
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    port = free_port()
    proc = subprocess.Popen(
        ["node", str(ROOT / "scripts" / "preview-server.js"), "--port", str(port), "--host", "127.0.0.1"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
    )

    ready_line = ""
    deadline = time.time() + 15
    while time.time() < deadline:
        line = proc.stdout.readline()
        if "PREVIEW_SERVER_READY" in line:
            ready_line = line.strip()
            break
        if proc.poll() is not None:
            raise RuntimeError(f"Preview server exited prematurely: {proc.stdout.read()}")
    if not ready_line:
        proc.kill()
        raise RuntimeError("Preview server timed out starting up.")

    pages = ["employee.html", "manager.html", "ai-assistant.html", "admin.html", "guide.html"]
    viewports = [("desktop", 1440, 900), ("mobile", 390, 844)]
    failures = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            for vp_name, w, h in viewports:
                page = browser.new_page(viewport={"width": w, "height": h})
                for pg in pages:
                    errors = []
                    page.on("pageerror", lambda err: errors.append(str(err)))
                    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
                    url = f"http://127.0.0.1:{port}/{pg}"
                    page.goto(url, wait_until="networkidle")
                    page.wait_for_timeout(400)

                    metrics = page.evaluate("""() => {
                        const sw = document.documentElement.scrollWidth;
                        const iw = window.innerWidth;
                        const txt = (document.body.innerText || '').trim().length;
                        const dockEl = document.querySelector('.mobile-bottom-dock');
                        const dockVisible = Boolean(dockEl && getComputedStyle(dockEl).display !== 'none');
                        const imgsOrBtns = Array.from(document.querySelectorAll('.btn:not(.btn-sm):not(.hidden)'));
                        const unevenBtns = imgsOrBtns.filter(b => b.offsetParent !== null && Math.abs(b.getBoundingClientRect().height - 40) > 2).length;
                        const clippedTables = Array.from(document.querySelectorAll('.table-wrap')).filter(w => w.offsetParent !== null && w.scrollWidth > w.clientWidth + 2).length;
                        const errorNotices = Array.from(document.querySelectorAll('.notice-error')).filter(el => el.offsetParent !== null && (el.innerText || '').trim().length > 0).length;
                        return { scrollWidth: sw, innerWidth: iw, bodyTextLen: txt, dockVisible, unevenBtns, clippedTables, errorNotices };
                    }""")

                    if metrics["errorNotices"] > 0:
                        failures.append(f"{pg}@{vp_name}: visible UI error banner detected")
                    if metrics["scrollWidth"] > metrics["innerWidth"] + 2:
                        failures.append(f"{pg}@{vp_name}: horizontal overflow {metrics['scrollWidth']} > {metrics['innerWidth']}")
                    if metrics["clippedTables"] > 0:
                        failures.append(f"{pg}@{vp_name}: {metrics['clippedTables']} table(s) have clipped horizontal scroll overflow")
                    if errors:
                        failures.append(f"{pg}@{vp_name}: console/page errors: {errors}")
                    if metrics["bodyTextLen"] < 80:
                        failures.append(f"{pg}@{vp_name}: empty render ({metrics['bodyTextLen']} chars)")
                    if vp_name == "mobile" and not metrics["dockVisible"]:
                        failures.append(f"{pg}@mobile: mobile bottom dock must be visible")
                    if metrics["unevenBtns"] > 0:
                        failures.append(f"{pg}@{vp_name}: {metrics['unevenBtns']} standard buttons deviated from 40px height")

                    if pg == "employee.html":
                        assert page.locator("#employeeTaskList .task-card").count() >= 1, f"{pg}@{vp_name}: task cards failed to render"
                        page.click("button[data-wb-tab='EXCEPTION']")
                        assert not page.locator("#exceptionForm").evaluate("el => el.classList.contains('hidden')")
                        page.click("button[data-wb-tab='COMPLETE']")
                        assert page.locator(".app-footer a[href*='linkedin.com/in/sumit-kushwaha-5a9339327']").count() == 1
                        assert page.locator(".app-footer a[href='https://github.com/sumitESC']").count() == 1
                        assert page.locator(".app-footer a[href='mailto:iamkussumit@gmail.com']").count() == 1
                        page.click("#btnProfileMenu")
                        page.click("#profilePopover button:has-text('Sign In with Supabase')")
                        assert not page.locator("#authModalBackdrop").evaluate("el => el.classList.contains('hidden')")
                        if vp_name == "desktop":
                            ignore_next_403 = len(errors)
                            page.fill("#authEmailInput", "unauthorized.stranger@gmail.com")
                            page.fill("#authPasswordInput", "Secret123!")
                            page.click("#btnAuthPrimarySubmit")
                            page.wait_for_function("() => !document.getElementById('authUnauthorizedPopup').classList.contains('hidden')", timeout=8000)
                            assert "Unauthorized User" in page.locator("#authUnauthorizedPopup").inner_text()
                            errors = [e for i, e in enumerate(errors) if i < ignore_next_403 or "403" not in e]
                            page.click("#authUnauthorizedPopup button:has-text('Try Another Account')")
                            assert page.locator("#authUnauthorizedPopup").evaluate("el => el.classList.contains('hidden')")
                        page.click("#authModalBackdrop button[aria-label='Close sign in']")
                        assert page.locator("#authModalBackdrop").evaluate("el => el.classList.contains('hidden')")
                        if vp_name == "desktop":
                            assert not page.locator("#btnFloatingAssistant").evaluate("el => el.classList.contains('hidden')")
                            page.click("#btnFloatingAssistant")
                            assert not page.locator("#assistantDrawer").evaluate("el => el.classList.contains('hidden')")
                            page.fill("#assistantInput", "complete TASK-002 with ticket TKT-BOT-901")
                            page.click("#btnSendAssistant")
                            page.wait_for_function("() => (document.getElementById('kpiCompletedCount')?.textContent || '').trim() === '1'", timeout=10000)
                            page.wait_for_timeout(250)
                            assert page.locator("#kpiCompletedCount").inner_text().strip() == "1"
                            assert "TASK-002" in page.locator("#assistantMessages").inner_text()
                            page.click("#btnCloseAssistant")
                            assert page.locator("#assistantDrawer").evaluate("el => el.classList.contains('hidden')")
                        else:
                            fab_box = page.locator("#btnFloatingAssistant").bounding_box()
                            dock_box = page.locator(".mobile-bottom-dock").bounding_box()
                            assert fab_box and dock_box and fab_box["y"] + fab_box["height"] < dock_box["y"], f"FAB overlaps dock: {fab_box} vs {dock_box}"
                    elif pg == "manager.html":
                        page.click("#mgrCyclesBody button:has-text('Review') >> nth=0")
                        assert not page.locator("#managerDrawerBackdrop").evaluate("el => el.classList.contains('hidden')")
                        page.click("#managerDrawerBackdrop button[aria-label='Close drawer']")
                    elif pg == "admin.html":
                        page.click("button.subtab:has-text('SLA & Holidays')")
                        assert not page.locator("section[data-admin-tab='sla']").evaluate("el => el.classList.contains('hidden')")
                        page.click("button.subtab:has-text('Health & Backups')")
                        assert not page.locator("section[data-admin-tab='health']").evaluate("el => el.classList.contains('hidden')")
                        page.wait_for_function("() => (document.getElementById('adminDevicesBody')?.innerText || '').includes('Desktop')", timeout=10000)
                        assert "Desktop" in page.locator("#adminDevicesBody").inner_text()
                        assert "PAGE_OPEN" in page.locator("#adminActivityBody").inner_text() or "ASSISTANT_TASK" in page.locator("#adminActivityBody").inner_text()
                        if vp_name == "desktop":
                            page.click("#btnSeedDemoData")
                            page.wait_for_function("() => (document.getElementById('adminOutboxBody')?.innerText || '').includes('TASK-DEMO-101')", timeout=10000)
                        page.click("button.subtab:has-text('Task Rules')")
                    elif pg == "guide.html":
                        assert "What Is WhatsApp Confirmation?" in page.locator("#whatsapp-guide").inner_text()
                        img_status = page.evaluate("""() => {
                            const imgs = Array.from(document.querySelectorAll('.guide-shot-frame img'));
                            return { total: imgs.length, loaded: imgs.filter(i => i.complete && i.naturalWidth > 0).length };
                        }""")
                        assert img_status["total"] == 6 and img_status["loaded"] == 6, f"Guide images failed to load on {vp_name}: {img_status}"
                        page.click("button[data-guide-tab='employee']")
                        assert page.locator(".guide-shot-card:not(.hidden)").count() == 2
                        page.click("button[data-guide-tab='all']")
                        page.click(".guide-shot-frame >> nth=0")
                        assert not page.locator("#guideLightboxBackdrop").evaluate("el => el.classList.contains('hidden')")
                        page.click("#guideLightboxBackdrop button[aria-label='Close zoom preview']")
                        assert page.locator("#guideLightboxBackdrop").evaluate("el => el.classList.contains('hidden')")

                    page.wait_for_timeout(200)
                    page.evaluate("() => { if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); }")
                    shot = SCREENSHOT_DIR / f"{vp_name}_{pg.replace('.html', '')}.png"
                    page.screenshot(path=str(shot), full_page=False)
                    print(f"QA {pg:18s} {vp_name:8s} width={metrics['scrollWidth']}/{metrics['innerWidth']} dock={metrics['dockVisible']} unevenBtns={metrics['unevenBtns']} clippedTables={metrics['clippedTables']} errors={len(errors)}")
                page.close()
            browser.close()
    finally:
        proc.terminate()
        proc.wait(timeout=5)

    if failures:
        print("VISUAL QA FAILURES:")
        for f in failures:
            print(" -", f)
        raise SystemExit(1)
    print("VISUAL QA PASSED across all 5 pages x 2 viewports + interactive smoke checks.")

if __name__ == "__main__":
    main()
