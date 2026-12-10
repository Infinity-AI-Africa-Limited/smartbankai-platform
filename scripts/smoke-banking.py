"""Local developer smoke test. Requires python-playwright, Chromium and an existing short-lived preview session.
Never accepts a non-local target and never tests live bank money movement.
SMARTBANK_E2E_SESSION_FILE points to a private JSON cookie file created with the existing SDK by an authorised developer.
"""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3000"
session_file = os.environ["SMARTBANK_E2E_SESSION_FILE"]
credentials = json.loads(Path(session_file).read_text())
out = Path(os.environ.get("SMARTBANK_E2E_OUTPUT", "/tmp/smartbank-ui-checks"))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1440, "height": 1000})
    context.add_cookies([{ "name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax" }])
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    try:
        page.goto(base + "/banking/dashboard")
        expect(page.get_by_role("heading", name="Your money. A little more understood.")).to_be_visible()
        page.screenshot(path=str(out / "desktop-home.png"), full_page=True)
        page.get_by_role("button", name="Send ₦25,000 to Ada", exact=True).click()
        expect(page.get_by_text("Which beneficiary did you mean?", exact=False)).to_be_visible()
        expect(page.get_by_role("radio")).to_have_count(2)
        page.get_by_role("radio", name="AO Ada Obi Access Bank").check()
        page.get_by_role("button", name="Create transfer review", exact=True).click()
        expect(page.get_by_role("heading", name="Your transfer. Your decision.")).to_be_visible()
        expect(page.get_by_text("₦25,052.50", exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="Review checked · continue")).to_be_disabled()
        page.screenshot(path=str(out / "desktop-review.png"), full_page=True)
        case_path = page.url.replace(base, "")
        page.get_by_role("checkbox", name="I checked the beneficiary, account ending, amount, fee and timing.").check()
        page.get_by_role("button", name="Review checked · continue").click()
        expect(page.get_by_role("button", name="Simulate my authorisation")).to_be_visible()
        page.get_by_text("Key unavailable? Change authorisation method", exact=True).click()
        page.get_by_role("radio", name="SmartBank mobile signer Simulated credential · no bank signature").check()
        page.get_by_role("button", name="Request replacement challenge").click()
        expect(page.get_by_role("heading", name="Approve on your mobile signer")).to_be_visible()
        page.get_by_role("button", name="Simulate my authorisation").click()
        expect(page.get_by_role("button", name="Confirm simulated transfer")).to_be_visible()
        page.get_by_role("checkbox", name="Test a lost bank response (sandbox only)").check()
        page.get_by_role("button", name="Confirm simulated transfer").click()
        expect(page.get_by_role("heading", name="Let's check the outcome.")).to_be_visible()
        expect(page.get_by_role("button", name="Check existing payment status")).to_be_visible()
        page.screenshot(path=str(out / "outcome-unknown.png"), full_page=True)
        page.reload()
        expect(page.get_by_role("heading", name="Let's check the outcome.")).to_be_visible()
        page.get_by_role("button", name="Check existing payment status").click()
        expect(page.get_by_role("heading", name="A simulated transfer, confirmed.")).to_be_visible()
        page.screenshot(path=str(out / "simulated-receipt.png"), full_page=True)
        page.goto(base + "/tenant/approval-cases")
        page.get_by_role("button").filter(has_text=case_path.rsplit("/", 1)[1]).click()
        expect(page.get_by_role("heading", name="Local chain verified")).to_be_visible()
        expect(page.get_by_text("not_witnessed", exact=True)).to_be_visible()
        page.screenshot(path=str(out / "operations-evidence.png"), full_page=True)
        page.set_viewport_size({"width": 390, "height": 844})
        page.goto(base + "/app/home")
        expect(page.get_by_role("navigation", name="Mobile banking navigation")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Mobile horizontal overflow"
        page.screenshot(path=str(out / "mobile-home.png"), full_page=True)
        page.goto(base + case_path.replace("/banking/", "/app/"))
        expect(page.get_by_role("heading", name="A simulated transfer, confirmed.")).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Review horizontal overflow"
        page.screenshot(path=str(out / "mobile-receipt.png"), full_page=True)
        assert not errors, errors
        print(json.dumps({"passed": True, "casePath": case_path, "screenshots": str(out), "consoleErrors": errors}))
    except Exception:
        page.screenshot(path=str(out / "failure.png"), full_page=True)
        print(page.locator("body").inner_text()[-5000:])
        raise
    browser.close()
