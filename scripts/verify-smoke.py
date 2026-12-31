#!/usr/bin/env python3
"""
Playwright Live Browser Smoke & Diagnostics Verification for Raft2D.
Starts the freshly built Node server on an isolated port with debug tools enabled,
joins a room under simulated ~105ms RTT +/- 22ms jitter, walks around, warps to
Radio Tower island, boards dry land, tests transient hint clearing, captures
screenshots to artifacts/smoke/, and asserts zero console/page errors and zero
telemetry/invariant violations.
"""
import json
import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "artifacts" / "smoke"
PORT = int(os.environ.get("SMOKE_PORT", "3199"))
BASE_URL = f"http://127.0.0.1:{PORT}"


def wait_for_health(timeout_s: float = 15.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"{BASE_URL}/health", timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError(f"Server did not become healthy at {BASE_URL}/health within {timeout_s}s")


def _post_json(url: str, payload: dict) -> dict:
    data = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=8.0) as resp:
        return json.loads(resp.read().decode("utf-8"))


def hold_key(page, key: str, duration_s: float) -> None:
    page.keyboard.down(key)
    time.sleep(duration_s)
    page.keyboard.up(key)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    server_entry = ROOT / "dist-server" / "server" / "index.js"
    if not server_entry.exists():
        print("[FAIL] dist-server/server/index.js not found. Run `npm run build` first.", file=sys.stderr)
        return 1

    env = os.environ.copy()
    env["PORT"] = str(PORT)
    env["ENABLE_DEBUG_TOOLS"] = "true"
    env["NODE_ENV"] = "development"
    outbox_path = ROOT / "artifacts" / "smoke" / "smtp-outbox.jsonl"
    if outbox_path.exists():
        outbox_path.unlink()
    env["SMTP_MOCK_OUTBOX"] = str(outbox_path)

    srv = subprocess.Popen(
        ["node", str(server_entry)],
        cwd=str(ROOT),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
    )

    console_errors = []
    page_errors = []

    try:
        wait_for_health()
        email = f"smoke{int(time.time() * 1000)}@example.com"
        password = "SmokePass9"
        _post_json(
            f"{BASE_URL}/api/auth/register",
            {"email": email, "password": password, "displayName": "冒烟船长"},
        )
        code = None
        deadline = time.time() + 8.0
        while time.time() < deadline and not code:
            time.sleep(0.1)
            if outbox_path.exists():
                for line in outbox_path.read_text(encoding="utf-8").splitlines():
                    try:
                        mail = json.loads(line)
                    except Exception:
                        continue
                    if mail.get("to") != email:
                        continue
                    import re as _re

                    m = _re.search(r"(\d{6})", str(mail.get("text", "")))
                    if m:
                        code = m.group(1)
                        break
        if not code:
            raise RuntimeError("Verification code was not written to SMTP mock outbox")
        verify_data = _post_json(
            f"{BASE_URL}/api/auth/verify-email",
            {"email": email, "code": code},
        )
        session = verify_data["session"]
        room_code = f"SMK{int(time.time()) % 900 + 100}"
        url = f"{BASE_URL}/?room={room_code}&debug=1&telemetry=1&simRtt=105&simJitter=22"

        with sync_playwright() as p:
            browser = p.chromium.launch(
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                ],
            )
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            session_json = json.dumps(session)
            context.add_init_script(
                "try { window.localStorage.setItem('raft2d_account_session_v1', "
                + json.dumps(session_json)
                + "); } catch (e) {}"
            )
            page = context.new_page()

            page.on(
                "console",
                lambda msg: console_errors.append(msg.text)
                if msg.type == "error"
                else None,
            )
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(url, wait_until="domcontentloaded", timeout=20000)
            # Wait for lobby start button & enter gameplay
            start_btn = page.locator("#lobby-start-btn, button.primary").first
            start_btn.wait_for(state="visible", timeout=15000)
            start_btn.click()

            # Wait for playing state + initial snapshots
            page.wait_for_function(
                "() => window.__raftDiagnostics && window.__raftDiagnostics().phase === 'playing'",
                timeout=15000,
            )
            time.sleep(0.8)

            # 1. Walk around on drifting raft under ~105ms RTT + jitter
            hold_key(page, "KeyD", 0.75)
            time.sleep(0.35)
            hold_key(page, "KeyA", 0.75)
            time.sleep(0.35)
            hold_key(page, "KeyW", 0.45)
            time.sleep(0.4)
            page.screenshot(path=str(OUT_DIR / "01-raft-walk.png"))

            # 2. Open Debug panel -> warp near next story island (Radio Tower!) with godMode & autoAnchor=false
            dbg_toggle = page.locator("#raft-debug-panel .debug-toggle-btn")
            dbg_toggle.wait_for(state="visible", timeout=8000)
            dbg_toggle.click()
            time.sleep(0.2)

            # Enable godMode so shark never kills smoke runner while swimming ashore
            god_btn = page.locator("#raft-debug-panel button", has_text="无敌").first
            god_btn.click()
            time.sleep(0.15)

            # Select story island (Radio Tower) and minimum distance (18m)
            page.locator("#raft-debug-panel select.dbg-select").select_option("story")
            page.locator("#raft-debug-panel input[type='range']").fill("18")
            # Check autoAnchor so raft docks cleanly at 18m while player swims straight North onto Radio Tower
            page.locator("#raft-debug-panel input[type='checkbox']").first.check()
            page.locator("#raft-debug-panel .dbg-full-btn").click()
            time.sleep(0.6)
            # Collapse debug panel so screenshots are clean
            dbg_toggle.click()
            time.sleep(0.2)

            # 3. Swim North onto Radio Tower island until surface === 'island' (max 12s)
            boarded = False
            page.keyboard.down("KeyW")
            try:
                deadline = time.time() + 12.0
                while time.time() < deadline:
                    diag = page.evaluate("() => window.__raftDiagnostics()")
                    pl = diag.get("player") or {}
                    if pl.get("surface") == "island":
                        # Step a bit deeper onto dry land
                        time.sleep(0.8)
                        boarded = True
                        break
                    time.sleep(0.15)
            finally:
                page.keyboard.up("KeyW")

            time.sleep(0.6)
            page.screenshot(path=str(OUT_DIR / "02-island-boarded.png"))

            # 4. Walk around on island, press Shift (transient hint), verify 1.5s auto-clear & observe seagulls
            hold_key(page, "KeyD", 0.7)
            time.sleep(0.25)
            hold_key(page, "KeyA", 0.7)
            time.sleep(0.25)
            page.keyboard.press("ShiftLeft")
            time.sleep(0.4)
            hints_right_after_shift = page.evaluate("() => window.__raftDiagnostics().activeHints")
            # Wait 2.0s -> transient hint MUST be auto-cleared (< 1.5s TTL) & seagulls keep cruising
            time.sleep(2.1)
            hints_after_ttl = page.evaluate("() => window.__raftDiagnostics().activeHints")
            page.screenshot(path=str(OUT_DIR / "03-island-after-wait.png"))

            diag = page.evaluate("() => window.__raftDiagnostics()")
            browser.close()

        tel = diag["telemetry"]
        inv = tel["invariants"]
        report = {
            "url": url,
            "screenshots": [
                str((OUT_DIR / "01-raft-walk.png").relative_to(ROOT)),
                str((OUT_DIR / "02-island-boarded.png").relative_to(ROOT)),
                str((OUT_DIR / "03-island-after-wait.png").relative_to(ROOT)),
            ],
            "boardedIsland": boarded,
            "playerEnd": diag["player"],
            "birdsCount": len(diag.get("birds", [])),
            "hintsRightAfterShift": hints_right_after_shift,
            "hintsAfterTtl": hints_after_ttl,
            "consoleErrors": console_errors,
            "pageErrors": page_errors,
            "telemetry": {
                "pullbackCount": tel["pullbackCount"],
                "smoothCorrectionCount": tel["smoothCorrectionCount"],
                "hardPullbackCount": tel["hardPullbackCount"],
                "maxPullbackPx": tel["maxPullbackPx"],
                "maxSeqLag": tel["maxSeqLag"],
                "avgSeqLag": tel["avgSeqLag"],
                "coordSwitchCount": tel["coordSwitchCount"],
                "backwardJumpAlerts": inv["backwardJumpAlerts"],
                "birdStuckAlerts": inv["birdStuckAlerts"],
                "birdObstacleOverlaps": inv["birdObstacleOverlaps"],
                "hintViolations": inv["hintViolations"],
            },
            "samplePullbacks": tel.get("recentPullbacks", [])[:6],
            "violations": inv["violations"],
        }
        print(json.dumps(report, ensure_ascii=False, indent=2))

        failures = []
        if console_errors:
            failures.append(f"Console errors: {console_errors}")
        if page_errors:
            failures.append(f"Page errors: {page_errors}")
        if not boarded:
            failures.append("Player failed to board Radio Tower island within 12s")
        if len(hints_after_ttl) > 0:
            failures.append(f"Transient hints failed to auto-clear after 2.1s: {hints_after_ttl}")
        if tel["hardPullbackCount"] > 0:
            failures.append(f"Hard pullbacks (>48px) detected: {tel['hardPullbackCount']}")
        if inv["backwardJumpAlerts"] > 0:
            failures.append(f"Backward rubberband jumps detected: {inv['backwardJumpAlerts']}")
        if inv["birdStuckAlerts"] > 0:
            failures.append(f"Bird stuck alerts detected: {inv['birdStuckAlerts']}")
        if inv["birdObstacleOverlaps"] > 0:
            failures.append(f"Bird obstacle overlaps detected: {inv['birdObstacleOverlaps']}")
        if inv["hintViolations"] > 0:
            failures.append(f"Transient hint violations detected: {inv['hintViolations']}")

        if failures:
            print("\n[FAIL] Playwright smoke verification failed:", file=sys.stderr)
            for f in failures:
                print(f"  - {f}", file=sys.stderr)
            return 1

        print("\n[PASS] Playwright live smoke & telemetry verification PASSED.")
        return 0
    finally:
        srv.terminate()
        try:
            srv.wait(timeout=5)
        except Exception:
            srv.kill()


if __name__ == "__main__":
    sys.exit(main())
