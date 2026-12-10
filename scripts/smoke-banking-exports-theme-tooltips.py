"""Localhost-only export chooser, exact donut details and scoped theme regressions.
Requires an existing owner's private short-lived SDK session; never live banking.
"""
import csv
import io
import json
import math
import os
import re
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3000"
credentials = json.loads(Path(os.environ["SMARTBANK_E2E_SESSION_FILE"]).read_text())
out = Path(os.environ.get("SMARTBANK_E2E_OUTPUT", "/tmp/smartbank-exports-theme-tooltips"))
out.mkdir(parents=True, exist_ok=True)
key = "smartbank-customer-theme-v1"
operations = ["banking.prepare", "banking.begin", "banking.switchMethod", "banking.simulateApproval", "banking.dispatch", "banking.cancel", "banking.reconcile", "banking.recoverSandbox"]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    errors, commands = [], []
    def context(**options):
        ctx = browser.new_context(accept_downloads=True, **options)
        ctx.add_cookies([{"name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax"}])
        ctx.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
        ctx.on("request", lambda request: commands.append(request.url) if any(op in request.url for op in operations) else None)
        return ctx
    ctx = context(viewport={"width": 1440, "height": 1100})
    page = ctx.new_page()
    reads = []
    page.on("request", lambda request: reads.append(request.url) if "/api/trpc/" in request.url else None)
    def theme(value):
        expect(page.locator(".sb")).to_have_attribute("data-theme", value)
        expect(page.get_by_role("switch", name="Dark mode", exact=True)).to_have_attribute("aria-checked", str(value == "dark").lower())
        assert page.locator(".sb").evaluate("e => getComputedStyle(e).colorScheme") == value
    def chooser():
        menu = page.locator(".sb-export-menu")
        if not menu.evaluate("e => e.open"):
            menu.locator("summary").click()
        return menu
    def csv_download(tag):
        with page.expect_download() as pending:
            chooser().get_by_role("button", name="Export CSV file", exact=True).click()
        file = out / f"{tag}.csv"
        pending.value.save_as(str(file))
        return list(csv.DictReader(io.StringIO(file.read_text(encoding="utf-8-sig"))))
    def pdf_download(tag):
        with page.expect_download() as pending:
            chooser().get_by_role("button", name="Export PDF file", exact=True).click()
        file = out / f"{tag}.pdf"
        pending.value.save_as(str(file))
        return subprocess.check_output(["pdftotext", "-layout", str(file), "-"], text=True)
    def contrast(selector, target=page):
        colors = target.locator(selector).first.evaluate("""e => {
          const backgrounds = []; let p = e;
          while (p) { const bg = getComputedStyle(p).backgroundColor; backgrounds.push(bg); if (bg.startsWith('rgb(')) break; p = p.parentElement; }
          return [getComputedStyle(e).color, backgrounds];
        }""")
        def rgba(color):
            values = [float(v.strip()) for v in color[color.index('(')+1:color.index(')')].split(',')]
            return [v/255 for v in values[:3]], values[3] if len(values) > 3 else 1
        background = [1,1,1]
        for color in reversed(colors[1]):
            rgb, alpha = rgba(color)
            background = [a*alpha+b*(1-alpha) for a,b in zip(rgb,background)]
        text, alpha = rgba(colors[0])
        text = [a*alpha+b*(1-alpha) for a,b in zip(text,background)]
        def luminance(values):
            linear = [v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in values]
            return sum(a*b for a,b in zip(linear, [.2126,.7152,.0722]))
        a,b = [luminance(c) for c in [text,background]]
        assert (max(a,b)+.05)/(min(a,b)+.05) >= 4.5, (selector, colors)
    try:
        page.goto(base + "/banking/dashboard")
        expect(page.get_by_test_id("dashboard-donut")).to_have_attribute("data-total-minor", "7810000")
        theme("dark")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(3)
        before = len(reads)
        report = csv_download("dashboard-all")
        assert len(report) == 6 and "Ada Obi" in [r["description"] for r in report]
        text = pdf_download("dashboard-all")
        assert "78,100.00" in text and "Ada Obi" in text and "Sample" in text
        expect(page.locator(".sb-download-notice")).to_contain_text("6 sample")
        assert len(reads) == before, "Export caused additional backend reads"
        page.get_by_role("switch", name="Dark mode").click()
        theme("light")
        assert page.evaluate("k => localStorage.getItem(k)", key) == "light"
        contrast(".sb")
        contrast(".sb-theme-toggle")
        page.screenshot(path=str(out / "desktop-light.png"), full_page=True)
        page.get_by_label("Quick keyword search", exact=True).fill("DSTV")
        expect(page.get_by_test_id("dashboard-donut")).to_have_attribute("data-total-minor", "2450000")
        page.get_by_role("switch", name="Dark mode").focus()
        page.keyboard.press("Space")
        theme("dark")
        expect(page.get_by_label("Quick keyword search", exact=True)).to_have_value("DSTV")
        before = len(reads)
        assert [r["description"] for r in csv_download("filtered-dark")] == ["DSTV subscription"]
        assert "24,500.00" in pdf_download("filtered-dark")
        assert len(reads) == before
        page.get_by_role("link", name="Activity", exact=True).first.click()
        expect(page.get_by_label("Quick keyword search", exact=True)).to_have_value("DSTV")
        assert [r["description"] for r in csv_download("activity-filtered")] == ["DSTV subscription"]
        page.get_by_role("switch", name="Dark mode").click()
        theme("light")
        for selector in [".sb-spending h3", ".sb-spending-table td", ".sb-spending-table thead th", ".sb-spending figcaption", ".sb-refinement-fields label", "input[type=date]", ".sb-activity-filter > label", ".sb-filter-examples button", ".sb-activity-sources button", ".sb-activity-sources button span", ".sb-filter-chips span", ".sb-filter-summary p"]:
            contrast(selector)
        assert page.locator("input[type=date]").first.evaluate("e => getComputedStyle(e).colorScheme") == "light"
        page.get_by_role("button", name="Transaction details for Entertainment", exact=True).hover()
        expect(page.locator(".sb-chart-tooltip")).to_be_visible()
        contrast(".sb-chart-tooltip li span + span")
        page.keyboard.press("Escape")
        page.screenshot(path=str(out / "activity-light.png"), full_page=True)
        ctx.set_offline(True)
        page.get_by_role("button", name="My approval cases", exact=False).click()
        expect(page.locator(".sb-offline-inline").first).to_be_visible()
        contrast(".sb-offline-inline")
        chooser()
        expect(page.get_by_role("button", name="Export CSV file", exact=True)).to_be_disabled()
        expect(page.locator(".sb-export-menu-options")).to_contain_text("Results unavailable")
        ctx.set_offline(False)
        page.get_by_role("button", name="Sample statement", exact=False).click()
        page.get_by_label("Quick keyword search", exact=True).fill("DSTV")
        page.get_by_role("switch", name="Dark mode").click()
        theme("dark")
        page.get_by_label("From date", exact=True).fill("2026-12-09")
        chooser()
        expect(page.get_by_role("button", name="Export CSV file", exact=True)).to_be_disabled()
        expect(page.get_by_role("button", name="Export PDF file", exact=True)).to_be_disabled()
        page.get_by_role("button", name="Clear filter", exact=True).click()
        assert not page.locator(".sb-export-menu").evaluate("e => e.open"), "Changed snapshot left chooser open"
        chooser().get_by_role("button", name="Export CSV file", exact=True).focus()
        page.keyboard.press("Escape")
        assert not page.locator(".sb-export-menu").evaluate("e => e.open")
        expect(page.locator(".sb-export-menu summary")).to_be_focused()
        page.get_by_role("link", name="Home", exact=True).first.click()
        donut = page.get_by_test_id("dashboard-donut")
        # Native legend buttons expose the same exact details to keyboard/touch users.
        category = donut.get_by_role("button").filter(has_text="Entertainment").first
        category.hover()
        tip = donut.get_by_role("tooltip")
        expect(tip).to_be_visible()
        expect(tip).to_contain_text("24,500.00")
        expect(tip).to_contain_text("31.37%")
        tip.hover()
        expect(tip).to_be_visible()
        page.keyboard.press("Escape")
        expect(donut.get_by_role("tooltip")).to_have_count(0)
        category.focus()
        expect(donut.get_by_role("tooltip")).to_be_visible()
        page.keyboard.press("Escape")
        expect(donut.get_by_role("tooltip")).to_have_count(0)
        page.get_by_role("button", name="Reset to all sample spending").focus()
        expect(donut.get_by_role("tooltip")).to_have_count(0)
        # Mouse hit-test midpoint of every exact cumulative SVG segment.
        svg = donut.locator("svg")
        svg.scroll_into_view_if_needed()
        box = svg.bounding_box()
        for segment in donut.locator("[data-category]").evaluate_all("es => es.map(e => ({category:e.dataset.category,start:Number(e.dataset.start),end:Number(e.dataset.end)}))"):
            angle = ((segment["start"] + segment["end"])/2/1000000) * math.tau - math.pi/2
            x = box["x"] + box["width"]/2 + math.cos(angle)*box["width"]*.4
            y = box["y"] + box["height"]/2 + math.sin(angle)*box["height"]*.4
            page.mouse.move(x,y)
            expect(donut.get_by_role("tooltip")).to_contain_text(segment["category"])
        page.get_by_label("Quick keyword search", exact=True).fill("Salary")
        expect(donut).to_have_attribute("data-total-minor", "0")
        expect(donut.get_by_role("tooltip")).to_have_count(0)
        page.get_by_role("button", name="Reset to all sample spending").click()
        category.focus()
        expect(donut.get_by_role("tooltip")).to_be_visible()
        page.get_by_label("Spending category", exact=True).select_option("Transfers")
        expect(donut).to_have_attribute("data-total-minor", "2500000")
        expect(donut.get_by_role("tooltip")).to_have_count(0)
        page.get_by_role("switch", name="Dark mode").click()
        theme("light")
        page.reload()
        theme("light")
        expect(page.get_by_label("Quick keyword search", exact=True)).to_have_value("")
        page.goto(base + "/tenant/approval-cases")
        assert page.evaluate("document.body.getAttribute('data-smartbank-theme')") is None
        assert page.evaluate("document.documentElement.classList.contains('dark')")
        mobile = context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
        mp = mobile.new_page()
        mp.goto(base + "/app/home")
        expect(mp.get_by_role("switch", name="Dark mode")).to_be_visible()
        mp.get_by_role("switch", name="Dark mode").tap()
        expect(mp.locator(".sb")).to_have_attribute("data-theme", "light")
        mb = mp.get_by_test_id("dashboard-donut").get_by_role("button").filter(has_text="Entertainment").first
        mb.tap()
        expect(mp.get_by_test_id("dashboard-donut").get_by_role("tooltip")).to_contain_text("31.37%")
        mp.keyboard.press("Escape")
        expect(mp.get_by_test_id("dashboard-donut").get_by_role("tooltip")).to_have_count(0)
        assert mp.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Mobile theme/tooltip overflow"
        mp.screenshot(path=str(out / "mobile-light.png"), full_page=True)
        mobile.close()
        blocked = context(viewport={"width": 390, "height": 844})
        # Isolate third-party analytics which has its own unguarded storage assumption.
        blocked.route("**/umami*", lambda route: route.abort())
        blocked.add_init_script("Object.defineProperty(window, 'localStorage', {get(){throw new DOMException('blocked','SecurityError')}})")
        bp = blocked.new_page()
        bp.goto(base + "/app/home")
        expect(bp.get_by_role("switch", name="Dark mode")).to_be_visible()
        bp.get_by_role("switch", name="Dark mode").click()
        expect(bp.locator(".sb")).to_have_attribute("data-theme", "light")
        bp.get_by_role("switch", name="Dark mode").click()
        expect(bp.locator(".sb")).to_have_attribute("data-theme", "dark")
        assert bp.evaluate("document.documentElement.scrollWidth <= innerWidth")
        blocked.close()
        assert not commands, commands
        # Two explicit simulator setup commands provide an active signing screen.
        review_ctx = context(viewport={"width":1440,"height":1050})
        rv = review_ctx.new_page()
        rv.clock.install()
        snapshots = []
        def find_case(value):
            if isinstance(value, dict):
                if "id" in value and "version" in value and "attempts" in value:
                    return value
                for child in value.values():
                    found = find_case(child)
                    if found: return found
            elif isinstance(value, list):
                for child in value:
                    found = find_case(child)
                    if found: return found
            return None
        def capture(response):
            if any(op in response.url for op in ["banking.case", "banking.begin"]):
                found = find_case(response.json())
                if found: snapshots.append(found)
        rv.on("response", capture)
        rv.goto(base + "/banking/dashboard")
        rv.get_by_role("button", name="Send ₦25,000 to Ada", exact=True).click()
        rv.get_by_role("radio", name="AO Ada Obi Access Bank").check()
        rv.get_by_role("button", name="Create transfer review", exact=True).click()
        rv.get_by_role("checkbox", name="I checked the beneficiary, account ending, amount, fee and timing.").check()
        rv.get_by_role("button", name="Review checked · continue").click()
        expect(rv.get_by_role("heading", name="Use your hardware key")).to_be_visible()
        assert snapshots, "Case response snapshot missing"
        before_case = snapshots[-1]
        before_commands = len(commands)
        assert before_commands == 2, commands
        def seconds_left():
            match = re.search(r"(\d+):(\d+)", rv.locator(".sb-expiry").inner_text())
            assert match
            return int(match[1])*60 + int(match[2])
        before_timer = seconds_left()
        rv.get_by_role("switch", name="Dark mode").click()
        expect(rv.locator(".sb")).to_have_attribute("data-theme", "light")
        contrast(".sb-motion-control label", rv)
        contrast(".sb-motion-control select", rv)
        contrast(".sb-journey-step.done strong", rv)
        rv.clock.run_for(2100)
        assert seconds_left() < before_timer, "Theme toggle paused signing deadline"
        rv.get_by_role("switch", name="Dark mode").click()
        assert len(commands) == before_commands, "Theme invoked a banking command"
        assert snapshots[-1] == before_case, "Theme changed the signing case snapshot"
        rv.get_by_role("switch", name="Dark mode").click()
        rv.screenshot(path=str(out / "signing-light.png"), full_page=True)
        review_ctx.close()
        assert not errors, errors
        print(json.dumps({"passed": True, "allMatchingDashboardRows": 6, "exportReads": 0, "presentationCommands": 0, "explicitSimulatorSetupCommands": 2, "themeTimerContinues": True, "representativeContrast": True, "errors": errors, "screenshots": str(out)}))
    finally:
        ctx.close()
        browser.close()
