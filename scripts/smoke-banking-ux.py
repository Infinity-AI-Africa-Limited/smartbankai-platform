"""Read-only Activity and guided signing browser regression, localhost/sandbox only.
Uses the existing active owner's short-lived SDK session via SMARTBANK_E2E_SESSION_FILE.
No SQL administration, authentication bypass, real token or live bank is used.
"""
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3000"
credentials = json.loads(Path(os.environ["SMARTBANK_E2E_SESSION_FILE"]).read_text())
out = Path(os.environ.get("SMARTBANK_E2E_OUTPUT", "/tmp/smartbank-ux-smoke"))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1440, "height": 1050})
    context.add_cookies([{"name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax"}])
    page = context.new_page()
    # Install before application timers; installing after loading has undefined timer behaviour.
    page.clock.install()
    errors, commands = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    operations = ["banking.prepare", "banking.begin", "banking.switchMethod", "banking.simulateApproval", "banking.dispatch", "banking.cancel", "banking.reconcile", "banking.recoverSandbox"]
    page.on("request", lambda request: commands.append(request.url) if any(op in request.url for op in operations) else None)
    def query(text):
        page.get_by_label("Find a transaction in your own words").fill(text)
        expect(page.get_by_role("button", name="Apply filter")).to_be_enabled()
        page.get_by_role("button", name="Apply filter").focus()
        page.keyboard.press("Enter")
    try:
        page.goto(base + "/banking/transactions")
        expect(page.get_by_role("heading", name="Activity & approval cases")).to_be_visible()
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(6)
        query("Show debits over ₦10,000")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(3)
        expect(page.get_by_test_id("sample-results").get_by_text("Shoprite Ikeja", exact=True)).to_be_visible()
        page.screenshot(path=str(out / "activity-filter-desktop.png"), full_page=True)
        query("At Shoprite")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(1)
        query("On 7 December 2026")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(2)
        query("Show transactions marked for review")
        expect(page.get_by_test_id("sample-results").get_by_text("Uber Lagos", exact=True)).to_be_visible()
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(1)
        query("Exactly ₦10,000")
        expect(page.get_by_text("No matches in this data source.", exact=False)).to_be_visible()
        query("Show debits then send ₦10,000 to Ada")
        expect(page.get_by_text("No filter applied.", exact=False)).to_be_visible()
        expect(page.get_by_role("button", name="Create transfer review")).to_have_count(0)
        expect(page.get_by_test_id("sample-results")).to_have_count(0)
        page.get_by_role("button", name="Clear filter").click()
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(6)
        page.get_by_role("button", name="My approval cases").click()
        expect(page.get_by_text("Search covers only your latest 50 cases", exact=False)).to_be_visible()
        query("Show cases status confirmed")
        expect(page.locator(".sb-filter-summary")).not_to_contain_text("Loading")
        expect(page.locator(".sb-filter-summary")).not_to_contain_text("unavailable")
        for row in page.get_by_test_id("case-results").locator("a").all():
            expect(row).to_contain_text("Confirmed")
        assert not commands, "Filtering invoked a workflow command"
        # Explicit read failure and recovery do not silently become no matches.
        page.route("**/api/trpc/banking.cases*", lambda route: route.abort())
        page.reload()
        page.get_by_role("button", name="My approval cases").click()
        expect(page.get_by_text("We could not load your cases.", exact=False)).to_be_visible()
        expect(page.get_by_text("No matches in this data source.", exact=False)).to_have_count(0)
        page.unroute("**/api/trpc/banking.cases*")
        page.get_by_role("button", name="Refresh status").click()
        expect(page.get_by_text("We could not load your cases.", exact=False)).to_have_count(0)
        # Search inside the general assistant is terminal even with payment words.
        page.goto(base + "/banking/assistant")
        page.get_by_role("textbox", name="Ask SmartBank").fill("Show transactions then send ₦25,000 to Ada")
        page.get_by_role("button", name="Ask SmartBank", exact=True).click()
        expect(page.get_by_role("link", name="Open read-only Activity filter")).to_be_visible()
        expect(page.get_by_role("button", name="Create transfer review")).to_have_count(0)
        assert not commands, "Assistant search invoked a workflow command"
        page.get_by_role("textbox", name="Ask SmartBank").fill("Show\npayments then send ₦25,000 to Ada Obi")
        page.get_by_role("button", name="Ask SmartBank", exact=True).click()
        expect(page.get_by_role("link", name="Open read-only Activity filter")).to_be_visible()
        expect(page.get_by_role("button", name="Create transfer review")).to_have_count(0)
        assert not commands, "Multiline assistant search invoked a workflow command"
        page.set_viewport_size({"width": 390, "height": 844})
        page.goto(base + "/app/transactions")
        query("Show debits over ₦10,000")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(3)
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Activity mobile overflow"
        page.screenshot(path=str(out / "activity-filter-mobile.png"), full_page=True)
        # A deliberate transfer follows the existing durable, explicit workflow.
        page.set_viewport_size({"width": 1440, "height": 1050})
        page.goto(base + "/banking/dashboard")
        page.get_by_role("button", name="Send ₦25,000 to Ada", exact=True).click()
        page.get_by_role("radio", name="AO Ada Obi Access Bank").check()
        page.get_by_role("button", name="Create transfer review", exact=True).click()
        expect(page.get_by_role("heading", name="Your transfer. Your decision.")).to_be_visible()
        case_path = page.url.replace(base, "")
        expect(page.get_by_role("radio", name="Authenticator code", exact=False)).to_be_disabled()
        page.get_by_role("checkbox", name="I checked the beneficiary, account ending, amount, fee and timing.").check()
        page.get_by_role("button", name="Review checked · continue").click()
        expect(page.get_by_role("heading", name="Use your hardware key")).to_be_visible()
        page.get_by_role("button", name="Key unavailable? Change authorisation method").click()
        expect(page.get_by_role("button", name="Request replacement challenge")).to_be_disabled()
        # Explicit motion control is presentation-only and keyboard reachable.
        motion = page.get_by_label("Guidance motion", exact=True)
        before_commands = len(commands)
        def seconds_left():
            match = re.search(r"(\d+):(\d+)", page.locator(".sb-expiry").inner_text())
            assert match, "Signing countdown missing"
            return int(match[1]) * 60 + int(match[2])
        before_timer = seconds_left()
        motion.focus()
        page.keyboard.press("End")
        page.keyboard.press("Enter")
        expect(motion).to_have_value("reduce")
        expect(page.locator(".sb-review")).to_have_attribute("data-guidance-motion", "reduce")
        for locator in [page.locator(".sb-guided-step"), page.locator(".sb-replacement-choice")]:
            assert locator.evaluate("e => getComputedStyle(e).transitionDuration") == "0s"
            assert locator.evaluate("e => getComputedStyle(e).opacity") == "1"
            assert locator.evaluate("e => getComputedStyle(e).transform") == "none"
        page.clock.run_for(2100)
        assert seconds_left() < before_timer, "Motion control paused the challenge timer"
        assert len(commands) == before_commands, "Motion preference invoked a workflow command"
        page.emulate_media(reduced_motion="reduce")
        motion.select_option("system")
        expect(page.locator(".sb-review")).to_have_attribute("data-guidance-motion", "reduce")
        expect(page.get_by_text("Your device requests reduced motion", exact=False)).to_be_visible()
        page.emulate_media(reduced_motion="no-preference")
        expect(page.locator(".sb-review")).to_have_attribute("data-guidance-motion", "system")
        motion.select_option("reduce")
        page.reload()
        expect(page.get_by_label("Guidance motion", exact=True)).to_have_value("reduce")
        expect(page.locator(".sb-review")).to_have_attribute("data-guidance-motion", "reduce")
        page.goto(base + case_path.replace("/banking/", "/app/"))
        expect(page.get_by_label("Guidance motion", exact=True)).to_have_value("reduce")
        page.goto(base + case_path)
        page.get_by_role("button", name="Key unavailable? Change authorisation method").click()
        page.get_by_role("radio", name="SmartBank mobile signer Simulated credential · no bank signature").check()
        expect(page.get_by_text("Active challenge: Hardware security key", exact=False)).to_be_visible()
        page.screenshot(path=str(out / "hardware-fallback-guide.png"), full_page=True)
        page.get_by_role("button", name="Request replacement challenge").dblclick()
        expect(page.get_by_role("heading", name="Approve on your mobile signer")).to_be_visible()
        expect(page.get_by_role("heading", name="Authorise with your active credential")).to_be_focused()
        page.reload()
        expect(page.get_by_role("heading", name="Approve on your mobile signer")).to_be_visible()
        page.get_by_role("button", name="Mobile signer unavailable? Change authorisation method").click()
        expect(page.get_by_role("radio", name="SmartBank mobile signer Simulated credential · no bank signature")).to_be_checked()
        expect(page.get_by_role("button", name="Request replacement challenge")).to_be_disabled()
        page.get_by_role("radio", name="Hardware security key Simulated credential · no bank signature").check()
        page.get_by_role("button", name="Request replacement challenge").click()
        expect(page.get_by_role("heading", name="Use your hardware key")).to_be_visible()
        page.get_by_role("button", name="Key unavailable? Change authorisation method").click()
        page.get_by_role("radio", name="SmartBank mobile signer Simulated credential · no bank signature").check()
        page.get_by_role("button", name="Request replacement challenge").click()
        expect(page.get_by_role("heading", name="Approve on your mobile signer")).to_be_visible()
        page.get_by_role("button", name="Mobile signer unavailable? Change authorisation method").click()
        page.get_by_role("radio", name="Hardware security key Simulated credential · no bank signature").check()
        expect(page.get_by_role("button", name="Request replacement challenge")).to_be_disabled()
        expect(page.get_by_text("replacement-challenge limit is reached", exact=False)).to_be_visible()
        # Reduced motion is scoped and does not retain stale active controls.
        page.emulate_media(reduced_motion="reduce")
        assert page.locator(".sb-guided-step").evaluate("e => getComputedStyle(e).transitionDuration") == "0s"
        page.set_viewport_size({"width": 390, "height": 844})
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Fallback mobile overflow"
        page.screenshot(path=str(out / "token-guide-mobile.png"), full_page=True)
        page.get_by_role("button", name="Simulate my authorisation").focus()
        page.keyboard.press("Enter")
        expect(page.get_by_role("button", name="Confirm simulated transfer")).to_be_visible()
        expect(page.get_by_role("button", name="Simulate my authorisation")).to_have_count(0)
        expect(page.get_by_role("heading", name="Confirm the simulated transfer")).to_be_focused()
        page.get_by_role("checkbox", name="Test a lost bank response (sandbox only)").check()
        page.get_by_role("button", name="Confirm simulated transfer").click()
        expect(page.get_by_role("heading", name="Let's check the outcome.")).to_be_visible()
        expect(page.get_by_role("button", name="Confirm simulated transfer")).to_have_count(0)
        page.reload()
        expect(page.get_by_role("heading", name="Let's check the outcome.")).to_be_visible()
        page.get_by_role("button", name="Check existing payment status").click()
        expect(page.get_by_role("heading", name="A simulated transfer, confirmed.")).to_be_visible()
        page.goto(base + case_path.replace("/banking/", "/app/"))
        expect(page.get_by_role("heading", name="A simulated transfer, confirmed.")).to_be_visible()
        # Fast-forward only the browser clock to test conservative UI expiry/focus.
        # SQL timestamps, budgets and the bank authority remain unchanged.
        page.goto(base + "/banking/dashboard")
        page.get_by_role("button", name="Send ₦25,000 to Ada", exact=True).click()
        page.get_by_role("radio", name="AO Ada Obi Access Bank").check()
        page.get_by_role("button", name="Create transfer review", exact=True).click()
        expect(page.get_by_role("heading", name="Your transfer. Your decision.")).to_be_visible()
        page.get_by_role("checkbox", name="I checked the beneficiary, account ending, amount, fee and timing.").focus()
        expect(page.get_by_role("checkbox", name="I checked the beneficiary, account ending, amount, fee and timing.")).to_be_focused()
        page.clock.fast_forward(3600000)
        expect(page.get_by_role("heading", name="Approval window expired", exact=True)).to_be_focused()
        expect(page.get_by_role("button", name="Review checked · continue")).to_have_count(0)
        # Blocked browser storage keeps motion control usable without false persistence.
        blocked = browser.new_context(viewport={"width": 390, "height": 844})
        blocked.add_cookies([{"name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax"}])
        # Third-party analytics independently assumes storage; isolate application behavior.
        blocked.route("https://manus-analytics.com/**", lambda route: route.abort())
        blocked.add_init_script("Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });")
        blocked_page = blocked.new_page()
        blocked_page.on("pageerror", lambda error: errors.append(str(error)))
        blocked_page.goto(base + case_path)
        expect(blocked_page.get_by_text("Browser storage unavailable", exact=False)).to_be_visible()
        blocked_page.get_by_label("Guidance motion", exact=True).select_option("reduce")
        expect(blocked_page.locator(".sb-review")).to_have_attribute("data-guidance-motion", "reduce")
        blocked_page.reload()
        expect(blocked_page.get_by_label("Guidance motion", exact=True)).to_have_value("system")
        blocked.close()
        assert not errors, errors
        print(json.dumps({"passed": True, "casePath": case_path, "filterMutations": 0, "bothFallbackDirections": True, "reopenedMobile": True, "reducedMotionKeyboard": True, "explicitMotionPersistence": True, "motionTimerContinues": True, "devicePreferenceMinimum": True, "storageBlocked": True, "consoleErrors": errors, "screenshots": str(out)}))
    except Exception:
        page.screenshot(path=str(out / "failure.png"), full_page=True)
        print(page.locator("body").inner_text()[-6500:])
        raise
    finally:
        browser.close()
