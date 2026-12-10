"""Localhost-only spending refinements/PDF/tooltips regression.
Uses an existing active owner's short-lived private SDK session; never live banking.
Requires python-playwright, Chromium and Poppler (pdftotext/pdfinfo).
"""
import csv
import io
import json
import os
import subprocess
from decimal import Decimal
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3000"
credentials = json.loads(Path(os.environ["SMARTBANK_E2E_SESSION_FILE"]).read_text())
out = Path(os.environ.get("SMARTBANK_E2E_OUTPUT", "/tmp/smartbank-spending-refinements"))
out.mkdir(parents=True, exist_ok=True)
operations = ["banking.prepare", "banking.begin", "banking.switchMethod", "banking.simulateApproval", "banking.dispatch", "banking.cancel", "banking.reconcile", "banking.recoverSandbox"]
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    errors, commands = [], []
    def setup_context(**options):
        context = browser.new_context(accept_downloads=True, **options)
        context.add_cookies([{"name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax"}])
        context.add_init_script("""window.reportUrls = { created: [], revoked: [] };
          const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
          URL.createObjectURL = b => { const u = create(b); window.reportUrls.created.push(u); return u; };
          URL.revokeObjectURL = u => { window.reportUrls.revoked.push(u); revoke(u); };""")
        context.on("page", lambda page: page.on("pageerror", lambda error: errors.append(str(error))))
        context.on("request", lambda request: commands.append(request.url) if any(op in request.url for op in operations) else None)
        return context
    context = setup_context(viewport={"width": 1440, "height": 1100})
    page = context.new_page()
    reads = []
    page.on("request", lambda request: reads.append(request.url) if "/api/trpc/" in request.url else None)
    def query(text):
        page.get_by_label("Find a transaction in your own words").fill(text)
        page.get_by_role("button", name="Apply filter", exact=True).click()
    def count_rows(number):
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(number)
        expect(page.locator(".sb-filter-summary")).to_contain_text(f"{number} of 6")
    def clear():
        page.get_by_role("button", name="Clear filter", exact=True).click()
        count_rows(6)
    def report(tag, number):
        before = len(reads)
        with page.expect_download() as pending:
            page.get_by_role("button", name="Download CSV", exact=True).click()
        csv_download = pending.value
        csv_file = out / f"{tag}.csv"
        csv_download.save_as(str(csv_file))
        raw = csv_file.read_bytes()
        assert raw.startswith(b"\xef\xbb\xbf")
        rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
        assert len(rows) == number
        for row in rows:
            expect(page.get_by_test_id("sample-results").get_by_text(row["description"], exact=True)).to_be_visible()
        total = sum((Decimal(row["principal_ngn"]) for row in rows if row["direction"] == "debit"), Decimal(0))
        shown = page.get_by_test_id("spending-total").inner_text().replace("₦", "").replace("NGN", "").replace(",", "").strip()
        assert Decimal(shown) == total
        with page.expect_download() as pending:
            page.get_by_role("button", name="Download PDF report", exact=True).click()
        pdf_download = pending.value
        assert pdf_download.suggested_filename.startswith("smartbank-sample-spending-")
        assert pdf_download.suggested_filename.endswith(".pdf")
        pdf_file = out / f"{tag}.pdf"
        pdf_download.save_as(str(pdf_file))
        assert pdf_file.read_bytes().startswith(b"%PDF-")
        info = subprocess.check_output(["pdfinfo", str(pdf_file)], text=True)
        assert "JavaScript:      no" in info, info
        text = subprocess.check_output(["pdftotext", "-layout", str(pdf_file), "-"], text=True)
        (out / f"{tag}.txt").write_text(text)
        lower = text.lower()
        assert "smartbank" in lower and "infinity" in lower and "sample" in lower
        assert "utc" in lower and "not live" in lower
        assert f"{total:,.2f}" in text, (total, text)
        for row in rows:
            assert row["description"] in text, (row["description"], text)
        assert not any(secret in lower for secret in ["challengeid", "openid", "privatekey", "signingsecret", "sessiontoken"])
        page.wait_for_function("window.reportUrls.created.every(u => window.reportUrls.revoked.includes(u))")
        assert page.locator("a[download]").count() == 0
        assert len(reads) == before, "Local downloads caused extra backend reads"
        return text
    try:
        page.goto(base + "/banking/transactions")
        expect(page.get_by_test_id("spending-summary")).to_be_visible()
        count_rows(6)
        # Delay the first lazy report import, refine while it loads, and require cancellation.
        held, downloads = [], []
        page.route("**/src/lib/spending-pdf.ts*", lambda route: held.append(route))
        page.on("download", lambda download: downloads.append(download.suggested_filename))
        page.get_by_role("button", name="Download PDF report", exact=True).click()
        expect(page.get_by_role("button", name="Preparing PDF…", exact=True)).to_be_disabled()
        page.get_by_label("Transaction category", exact=True).select_option("Entertainment")
        count_rows(1)
        assert len(held) == 1, "Lazy PDF module was not intercepted"
        held.pop().continue_()
        expect(page.get_by_text("Results changed while preparing the PDF.", exact=False)).to_be_visible(timeout=30000)
        assert not downloads, "Stale snapshot was downloaded"
        page.unroute("**/src/lib/spending-pdf.ts*")
        clear()
        text = report("all-samples", 6)
        assert "450,000.00" in text
        # Inclusive equal-day bounds, open bounds and category AND applied NLP.
        page.get_by_label("From date", exact=True).fill("2026-12-07")
        page.get_by_label("To date", exact=True).fill("2026-12-07")
        count_rows(2)
        text = report("same-day", 2)
        assert "2026-12-07" in text and "inclusive" in text
        assert "Shoprite Ikeja" not in text
        page.get_by_label("Transaction category", exact=True).select_option("Entertainment")
        count_rows(1)
        query("Show debits over ₦10,000")
        count_rows(1)
        text = report("date-category-nlp", 1)
        assert "Entertainment" in text and "DSTV subscription" in text
        assert "MTN airtime" not in text
        page.get_by_label("Find a transaction in your own words").fill("At Shoprite")
        assert "DSTV subscription" in report("unapplied-draft", 1)
        page.get_by_role("button", name="Reset date & category", exact=True).click()
        count_rows(3)
        expect(page.locator(".sb-filter-summary")).to_contain_text("10,000")
        clear()
        page.get_by_label("From date", exact=True).fill("2026-12-08")
        count_rows(2)
        page.get_by_label("From date", exact=True).fill("")
        page.get_by_label("To date", exact=True).fill("2026-12-06")
        count_rows(2)
        page.get_by_label("From date", exact=True).fill("2026-12-09")
        expect(page.get_by_role("alert")).to_contain_text("From date must be on or before")
        expect(page.get_by_label("From date", exact=True)).to_have_attribute("aria-invalid", "true")
        expect(page.get_by_test_id("spending-summary")).to_have_count(0)
        expect(page.get_by_test_id("sample-results")).to_have_count(0)
        expect(page.get_by_role("button", name="Download PDF report", exact=True)).to_be_disabled()
        expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
        clear()
        # Real native segment deletion can leave a blank value with badInput=true.
        # It must not silently broaden results as though the bound was cleared.
        for label in ["From date", "To date"]:
            field = page.get_by_label(label, exact=True)
            field.fill("2026-12-07")
            field.press("ArrowLeft")
            field.press("Delete")
            assert field.evaluate("e => e.value === '' && e.validity.badInput")
            expect(field).to_have_attribute("aria-invalid", "true")
            expect(page.get_by_role("alert")).to_contain_text("incomplete date is not an open bound")
            expect(page.get_by_test_id("spending-summary")).to_have_count(0)
            expect(page.get_by_role("button", name="Download PDF report", exact=True)).to_be_disabled()
            expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
            page.get_by_role("button", name="Reset date & category", exact=True).click()
            assert page.get_by_label(label, exact=True).evaluate("e => e.value === '' && !e.validity.badInput")
            count_rows(6)
        query("Show credits")
        count_rows(1)
        expect(page.get_by_text("No sample debit spending", exact=False)).to_be_visible()
        report("credits-only", 1)
        query("Exactly ₦10,000")
        count_rows(0)
        expect(page.get_by_role("button", name="Download PDF report", exact=True)).to_be_disabled()
        query("Show debits then send ₦10,000 to Ada")
        expect(page.get_by_role("button", name="Download PDF report", exact=True)).to_be_disabled()
        clear()
        # Hover content stays available when pointer moves into it; keyboard dismisses.
        trigger = page.get_by_role("button", name="Transaction details for Groceries", exact=True)
        page.get_by_label("From date", exact=True).focus()
        trigger.hover()
        tooltip = page.get_by_role("tooltip")
        expect(tooltip).to_contain_text("Shoprite Ikeja")
        expect(tooltip).to_contain_text("2026-12-09")
        expect(tooltip).to_contain_text("15,400.00")
        expect(tooltip).not_to_contain_text("Salary payment")
        tooltip.hover()
        expect(tooltip).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        expect(page.get_by_label("From date", exact=True)).to_be_focused()
        trigger.focus()
        expect(trigger).to_have_attribute("aria-expanded", "true")
        page.get_by_role("tooltip").hover()
        trigger.evaluate("e => e.blur()")
        expect(page.get_by_role("tooltip")).to_be_visible()
        page.keyboard.press("Escape")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        trigger.focus()
        trigger.press("Escape")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        expect(trigger).to_be_focused()
        trigger.press("Enter")
        expect(page.get_by_role("tooltip")).to_be_visible()
        page.get_by_role("button", name="Transaction details for Transport", exact=True).hover()
        expect(page.get_by_role("tooltip")).to_have_count(2)
        trigger.press("Escape")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        expect(trigger).to_be_focused()
        page.get_by_role("heading", name="Spending by category", exact=True).hover()
        trigger.press("Enter")
        expect(page.get_by_role("tooltip")).to_have_count(1)
        trigger.press("Enter")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        page.get_by_role("heading", name="Spending by category", exact=True).hover()
        trigger.press("Tab")
        expect(trigger).not_to_be_focused()
        expect(page.get_by_role("tooltip")).to_be_visible()
        page.get_by_label("Transaction category", exact=True).select_option("Groceries")
        expect(page.get_by_role("tooltip")).to_have_count(0)
        trigger = page.get_by_role("button", name="Transaction details for Groceries", exact=True)
        trigger.focus()
        page.screenshot(path=str(out / "spending-desktop-details.png"), full_page=True)
        page.get_by_role("button", name="My approval cases").click()
        expect(page.get_by_role("button", name="Download PDF report", exact=True)).to_be_disabled()
        expect(page.get_by_test_id("spending-summary")).to_have_count(0)
        expect(page.get_by_label("From date", exact=True)).to_have_count(0)
        page.get_by_role("button", name="Sample statement").click()
        expect(page.get_by_label("From date", exact=True)).to_have_value("")
        expect(page.get_by_label("Transaction category", exact=True)).to_have_value("")
        count_rows(6)
        # Failure path after lazy module has loaded is recoverable and read-only.
        page.evaluate("() => { window.originalCreate = URL.createObjectURL; URL.createObjectURL = () => { throw new Error('blocked download'); }; }")
        page.get_by_role("button", name="Download PDF report", exact=True).click()
        expect(page.get_by_text("PDF download could not start.", exact=False)).to_be_visible()
        page.evaluate("() => { URL.createObjectURL = window.originalCreate; }")
        # Touch uses a real touch-enabled context and retains 390px mobile layout.
        mobile = setup_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True)
        touch = mobile.new_page()
        touch.goto(base + "/app/transactions")
        tapper = touch.get_by_role("button", name="Transaction details for Transport", exact=True)
        tapper.tap()
        expect(touch.get_by_role("tooltip")).to_contain_text("Uber Lagos")
        expect(touch.get_by_role("tooltip")).to_contain_text("Marked for review")
        assert touch.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Open details overflow mobile viewport"
        touch.screenshot(path=str(out / "spending-mobile-details.png"), full_page=True)
        tapper.tap()
        expect(touch.get_by_role("tooltip")).to_have_count(0)
        tapper.tap()
        touch.get_by_role("heading", name="Activity & approval cases").tap()
        expect(touch.get_by_role("tooltip")).to_have_count(0)
        touch.get_by_label("From date", exact=True).fill("2026-12-07")
        touch.get_by_label("To date", exact=True).fill("2026-12-07")
        touch.get_by_label("Transaction category", exact=True).select_option("Connectivity")
        expect(touch.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(1)
        with touch.expect_download() as pending:
            touch.get_by_role("button", name="Download PDF report", exact=True).click()
        pending.value.save_as(str(out / "mobile-refined.pdf"))
        touch.wait_for_function("window.reportUrls.created.every(u => window.reportUrls.revoked.includes(u))")
        assert touch.evaluate("document.documentElement.scrollWidth <= window.innerWidth")
        assert not commands, "Read-only refinements/downloads invoked workflow commands"
        assert not errors, errors
        print(json.dumps({"passed": True, "inclusiveAndOpenDates": True, "categoryAndNlpIntersection": True, "pdfMatchesChartListCsv": True, "staleLazySnapshotCancelled": True, "hoverKeyboardTouchDetails": True, "urlCleanup": True, "extraReportReads": 0, "workflowMutations": 0, "mobileOverflow": False, "pageErrors": errors, "evidence": str(out)}))
    except Exception:
        page.screenshot(path=str(out / "failure.png"), full_page=True)
        print(page.locator("body").inner_text()[-6500:])
        raise
    finally:
        browser.close()
