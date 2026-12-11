#!/usr/bin/env python3
"""Read-only customer dashboard polish regression. Uses validated short-lived
synthetic sessions from test-servicing-sql.ts prepare-browser. No API responses
are mocked: hold and release real bootstrap requests, or abort to test failure.
No payment/servicing mutations, session dumps, HARs or trace exports.
"""
import json
import os
from pathlib import Path
import signal
import sys
import time
from playwright.sync_api import expect, sync_playwright
from importlib import import_module

fixture_tools = import_module("smoke-platform-completion")
BASE = fixture_tools.BASE
OUT = Path("/tmp/smartbank-dashboard-ui-checks")
require = fixture_tools.require


def wait_for_cold_request(page, held, message):
    # The loading region can render before tRPC's batched request reaches the
    # route handler. Pump browser events until that real request is intercepted.
    deadline = time.monotonic() + 15
    while not held and time.monotonic() < deadline:
        page.wait_for_timeout(20)
    require(len(held) == 1, message)


def main():
    os.umask(0o077)
    fixture = fixture_tools.load_fixture()
    require(not OUT.is_symlink(), "Unsafe screenshot directory.")
    OUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(not any(p.is_symlink() for p in OUT.iterdir()), "Unsafe screenshot file.")
    expect.set_options(timeout=15000)
    checks = []
    signal.signal(signal.SIGALRM, lambda *_: (_ for _ in ()).throw(TimeoutError("Dashboard browser test exceeded four minutes.")))
    signal.alarm(240)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
        smoke = fixture_tools.CompletionSmoke(browser, fixture)
        page = smoke.context("customerA")
        context = smoke.contexts["customerA"]
        try:
            held = []
            def hold(route):
                held.append(route)
            context.route("**/api/trpc/*banking.bootstrap*", hold)
            for path, width, theme, reduced in (
                ("/banking/dashboard", 1440, "dark", "no-preference"),
                ("/app/home", 390, "light", "reduce"),
                ("/app/home", 320, "dark", "no-preference"),
            ):
                print(f"[dashboard] delayed real bootstrap: {path}, {width}px, {theme}, {reduced}", flush=True)
                context.add_init_script(f"localStorage.setItem('smartbank-customer-theme-v1', '{theme}');")
                page.emulate_media(reduced_motion=reduced)
                page.set_viewport_size({"width": width, "height": 1000})
                page.goto(BASE + path, wait_until="domcontentloaded")
                skeleton = page.get_by_role("region", name="Recent activity", exact=True)
                expect(skeleton).to_be_visible()
                expect(skeleton).to_have_attribute("aria-busy", "true")
                expect(skeleton.locator(".sb-transaction-skeleton-row")).to_have_count(3)
                expect(skeleton.locator(".sb-transaction-skeletons")).to_have_attribute("aria-hidden", "true")
                expect(skeleton.get_by_role("button")).to_have_count(0)
                expect(skeleton.get_by_role("link")).to_have_count(0)
                expect(page.get_by_role("status").filter(has_text="Loading your banking workspace")).to_have_count(1)
                wait_for_cold_request(page, held, "Expected one held real bootstrap batch.")
                shape = skeleton.locator(".sb-skeleton-shape").first
                animation = shape.evaluate("e => getComputedStyle(e, '::after').animationName")
                if reduced == "reduce":
                    expect(skeleton).to_have_attribute("data-motion", "reduced")
                    require(animation == "none", "OS reduced-motion skeleton still animates.")
                elif width == 320:
                    # Real persisted app preference changes without OS reduction.
                    page.evaluate("localStorage.setItem('smartbank-guidance-motion-v1', 'reduce'); window.dispatchEvent(new StorageEvent('storage', {key:'smartbank-guidance-motion-v1',newValue:'reduce'}));")
                    expect(skeleton).to_have_attribute("data-motion", "reduced")
                    require(shape.evaluate("e => getComputedStyle(e, '::after').animationName") == "none", "App reduced-motion skeleton still animates.")
                    page.evaluate("localStorage.setItem('smartbank-guidance-motion-v1', 'system'); window.dispatchEvent(new StorageEvent('storage', {key:'smartbank-guidance-motion-v1',newValue:'system'}));")
                    expect(skeleton).to_have_attribute("data-motion", "full")
                else:
                    require(animation == "sb-activity-shimmer", "Cold dashboard shimmer is missing.")
                    require(shape.evaluate("e => getComputedStyle(e, '::after').animationIterationCount") == "3", "Shimmer is not finite.")
                    page.wait_for_function("() => [...document.querySelectorAll('.sb-skeleton-shape')].every(e => e.getAnimations().every(a => a.playState === 'finished'))", timeout=7000)
                page.evaluate("document.fonts.ready")
                smoke.no_overflow(page)
                page.screenshot(path=str(OUT / f"loading-{width}-{theme}.png"), full_page=True, animations="disabled")
                held.pop().continue_()
                expect(skeleton).to_have_count(0)
                expect(page.locator('[data-testid="sample-results"] .sb-transaction-row')).to_have_count(3)
                expect(page.get_by_role("heading", name="Recent activity", exact=True)).to_be_visible()
                smoke.no_overflow(page)
                if "--hover" in sys.argv:
                    activity = page.locator("section.sb-activity").filter(has=page.get_by_role("heading", name="Recent activity", exact=True))
                    expect(activity).to_have_attribute("data-motion", "reduced" if reduced == "reduce" else "full")
                    row = activity.locator(".sb-transaction-row").first
                    require(row.get_attribute("role") is None and row.get_attribute("tabindex") is None, "Row falsely implies a row-wide action.")
                    geometry = "e => { const r=e.getBoundingClientRect(); return [r.x+scrollX,r.y+scrollY,r.width,r.height]; }"
                    before = row.evaluate(geometry)
                    page.mouse.move(0, 0)
                    row.hover()
                    if reduced != "reduce":
                        page.wait_for_function("() => getComputedStyle(document.querySelector('.sb-activity-compact .sb-transaction-row'), '::before').opacity === '1'")
                    require(row.evaluate(geometry) == before, "Hover shifted transaction layout.")
                    summary = row.locator("summary")
                    summary.focus()
                    require(row.evaluate("e => getComputedStyle(e, '::before').transitionDuration") == "0s", "Keyboard feedback is animated.")
                    require(row.evaluate("e => getComputedStyle(e, '::before').opacity") == "1", "Keyboard row highlight is missing.")
                    require(row.evaluate("e => getComputedStyle(e.querySelector('.sb-transaction-icon')).transform") == "none", "Keyboard focus retains hover movement.")
                    require(summary.evaluate("e => getComputedStyle(e).outlineStyle") != "none", "Details focus ring is missing.")
                    summary.press("Enter")
                    expect(row.locator("details")).to_have_attribute("open", "")
                    summary.press("Enter")
                    expect(row.locator("details")).not_to_have_attribute("open", "")
                    page.screenshot(path=str(OUT / f"loaded-{width}-{theme}.png"), full_page=True, animations="disabled")
                    activity.screenshot(path=str(OUT / f"transactions-{width}-{theme}.png"), animations="disabled")
                checks.append(f"{path} {width}px {theme}/{reduced}: cold skeleton, finite/static motion, actual loaded rows, no overflow")
            print("[dashboard] offline cold read", flush=True)
            page.goto(BASE + "/banking/dashboard", wait_until="domcontentloaded")
            expect(page.get_by_role("region", name="Recent activity", exact=True)).to_be_visible()
            wait_for_cold_request(page, held, "No cold request captured for offline check.")
            context.set_offline(True)
            page.evaluate("window.dispatchEvent(new Event('offline'))")
            expect(page.locator(".sb-activity-loading")).to_have_count(0)
            expect(page.locator('[data-testid="sample-results"]')).to_have_count(0)
            held.pop().abort("internetdisconnected")
            context.set_offline(False)
            page.evaluate("window.dispatchEvent(new Event('online'))")
            # Requests are held, not replaced: a real transport failure leaves no loading shapes.
            print("[dashboard] cold transport failure", flush=True)
            page.goto(BASE + "/banking/dashboard", wait_until="domcontentloaded")
            expect(page.get_by_role("region", name="Recent activity", exact=True)).to_be_visible()
            wait_for_cold_request(page, held, "No cold request captured for failure check.")
            held.pop().abort("failed")
            expect(page.get_by_role("region", name="Recent activity", exact=True)).to_have_count(0)
            expect(page.get_by_role("alert")).to_be_visible()
            expect(page.locator('[data-testid="sample-results"]')).to_have_count(0)
            # No skeleton on non-dashboard pages even with a delayed cold read.
            for path in ("/banking/transactions", "/banking/help", "/banking/login"):
                page.goto(BASE + path, wait_until="domcontentloaded")
                expect(page.get_by_text("Loading your banking workspace…", exact=True)).to_be_visible()
                expect(page.locator(".sb-activity-loading")).to_have_count(0)
                wait_for_cold_request(page, held, "Expected held non-dashboard read.")
                held.pop().continue_()
                expect(page.get_by_text("Loading your banking workspace…", exact=True)).to_have_count(0)
            checks.append("cold offline/failure/non-dashboard states never infer empty or fabricated transaction content")
            if "--hover" in sys.argv:
                print("[dashboard] genuine touch-only interaction", flush=True)
                touch = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, service_workers="block")
                smoke.contexts["touch"] = touch
                touch.route("**/*", smoke.restrict_network)
                session = fixture["sessions"]["customerA"]
                touch.add_cookies([{"name": session["name"], "value": session["value"], "url": BASE, "httpOnly": True, "sameSite": "Lax"}])
                touch.on("request", smoke.observe_request)
                touch_page = touch.new_page()
                touch_page.on("pageerror", lambda error: smoke.errors.append(("touch", fixture_tools.redact(error))))
                touch_page.goto(BASE + "/app/home", wait_until="domcontentloaded")
                row = touch_page.locator('[data-testid="sample-results"] .sb-transaction-row').first
                expect(row).to_be_visible()
                require(not touch_page.evaluate("matchMedia('(hover: hover) and (pointer: fine)').matches"), "Touch test is not a genuine coarse-pointer environment.")
                row.locator("summary").tap()
                expect(row.locator("details")).to_have_attribute("open", "")
                require(row.locator(".sb-transaction-icon").evaluate("e => getComputedStyle(e).transform") == "none", "Touch inherited hover movement.")
                smoke.no_overflow(touch_page)
                checks.append("touch-only mobile retains details interaction with no sticky hover movement")
            require(not smoke.errors, "Uncaught browser error.")
            require(not smoke.banking_commands, "Presentation triggered a banking mutation.")
            print(json.dumps({"passed": True, "checks": checks, "pageerrors": 0, "bankingMutations": 0, "artifacts": str(OUT)}), flush=True)
        except Exception as error:
            smoke.current = page
            smoke.diagnostics(error)
            return 1
        finally:
            for context in smoke.contexts.values():
                context.close()
            browser.close()
            signal.alarm(0)
    return 0

if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print("[dashboard] " + fixture_tools.redact(type(error).__name__ + ": " + str(error))[:2000], file=sys.stderr)
        sys.exit(1)
