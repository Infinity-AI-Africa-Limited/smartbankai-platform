"""Localhost-only Activity CSV/chart regression using the existing active owner's SDK session.
No account administration, raw credential printing or live bank is used.
"""
import csv
import io
import json
import os
from decimal import Decimal
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = "http://127.0.0.1:3000"
credentials = json.loads(Path(os.environ["SMARTBANK_E2E_SESSION_FILE"]).read_text())
out = Path(os.environ.get("SMARTBANK_E2E_OUTPUT", "/tmp/smartbank-activity-export"))
out.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
    context = browser.new_context(viewport={"width": 1440, "height": 1050}, accept_downloads=True)
    context.add_cookies([{"name": credentials["name"], "value": credentials["value"], "url": base, "httpOnly": True, "sameSite": "Lax"}])
    context.add_init_script("""window.csvUrls = { created: [], revoked: [] };
      const create = URL.createObjectURL.bind(URL), revoke = URL.revokeObjectURL.bind(URL);
      URL.createObjectURL = b => { const u = create(b); window.csvUrls.created.push(u); return u; };
      URL.revokeObjectURL = u => { window.csvUrls.revoked.push(u); revoke(u); };""")
    page = context.new_page()
    errors, commands, reads = [], [], []
    page.on("pageerror", lambda e: errors.append(str(e)))
    operations = ["banking.prepare", "banking.begin", "banking.switchMethod", "banking.simulateApproval", "banking.dispatch", "banking.cancel", "banking.reconcile", "banking.recoverSandbox"]
    page.on("request", lambda r: commands.append(r.url) if any(op in r.url for op in operations) else None)
    page.on("request", lambda r: reads.append(r.url) if "/api/trpc/" in r.url else None)
    def query(text):
        page.get_by_label("Find a transaction in your own words").fill(text)
        page.get_by_role("button", name="Apply filter").click()
    def download(source="samples"):
        count = len(reads)
        with page.expect_download() as pending:
            page.get_by_role("button", name="Download CSV", exact=True).click()
        item = pending.value
        assert item.suggested_filename.startswith("smartbank-sample-statement-" if source == "samples" else "smartbank-simulated-approval-cases-")
        assert item.suggested_filename.endswith(".csv")
        path = out / item.suggested_filename
        item.save_as(str(path))
        raw = path.read_bytes()
        assert raw.startswith(b"\xef\xbb\xbf"), "Missing UTF-8 BOM"
        rows = list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
        page.wait_for_function("window.csvUrls.created.every(u => window.csvUrls.revoked.includes(u))")
        assert len(reads) == count, "CSV triggered a network read"
        assert page.locator("a[download]").count() == 0, "Temporary download anchor retained"
        expect(page.get_by_text("CSV download started", exact=False)).to_be_visible()
        return rows
    def sample_consistency():
        visible = page.get_by_test_id("sample-results").locator(".sb-transaction-row")
        rows = download()
        assert len(rows) == visible.count()
        for row in rows:
            expect(visible.get_by_text(row["description"], exact=True)).to_be_visible()
        debit = [r for r in rows if r["direction"] == "debit"]
        total = sum((Decimal(r["principal_ngn"]) for r in debit), Decimal(0))
        shown = page.get_by_test_id("spending-total").inner_text().replace("₦", "").replace("NGN", "").replace(",", "").strip()
        assert Decimal(shown) == total, (shown, total)
        table = page.locator(".sb-spending-table tbody tr")
        if debit:
            assert sum((Decimal(t.locator("td").last.inner_text().replace("₦", "").replace("NGN", "").replace(",", "").strip()) for t in table.all()), Decimal(0)) == total
        return len(rows)
    try:
        page.goto(base + "/banking/transactions")
        expect(page.get_by_test_id("spending-summary")).to_be_visible()
        assert sample_consistency() == 6
        query("Show debits over ₦10,000")
        expect(page.get_by_test_id("sample-results").locator(".sb-transaction-row")).to_have_count(3)
        assert sample_consistency() == 3
        # An edited but unapplied draft must not change the exported/chart snapshot.
        page.get_by_label("Find a transaction in your own words").fill("At Shoprite")
        assert sample_consistency() == 3
        page.get_by_role("button", name="Apply filter").click()
        assert sample_consistency() == 1
        page.screenshot(path=str(out / "activity-chart-desktop.png"), full_page=True)
        query("Show credits")
        assert sample_consistency() == 1
        expect(page.get_by_text("No sample debit spending", exact=False)).to_be_visible()
        query("Exactly ₦10,000")
        expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
        expect(page.get_by_test_id("spending-total")).to_contain_text("0.00")
        query("Show debits then send ₦10,000 to Ada")
        expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
        expect(page.get_by_test_id("spending-summary")).to_have_count(0)
        page.get_by_role("button", name="Clear filter").click()
        assert sample_consistency() == 6
        page.get_by_role("button", name="My approval cases").click()
        expect(page.get_by_test_id("spending-summary")).to_have_count(0)
        expect(page.get_by_text("Spending chart unavailable for approval cases", exact=False)).to_be_visible()
        case_links = page.get_by_test_id("case-results").locator("a")
        expect(page.locator(".sb-filter-summary")).not_to_contain_text("Loading")
        if case_links.count():
            rows = download("cases")
            assert len(rows) == case_links.count() <= 50
            assert all(r["bank_money_moved"] == "No - disconnected preview" for r in rows)
            assert set(rows[0]) == {"source", "case_id", "created_at_utc", "beneficiary", "status", "currency", "proposed_principal_ngn", "bank_money_moved"}
        else:
            expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
        page.route("**/api/trpc/banking.cases*", lambda route: route.abort())
        page.reload()
        page.get_by_role("button", name="My approval cases").click()
        expect(page.get_by_text("We could not load your cases.", exact=False)).to_be_visible()
        expect(page.get_by_role("button", name="Download CSV", exact=True)).to_be_disabled()
        expect(page.get_by_test_id("spending-summary")).to_have_count(0)
        page.unroute("**/api/trpc/banking.cases*")
        page.get_by_role("button", name="Refresh status").click()
        expect(page.get_by_text("We could not load your cases.", exact=False)).to_have_count(0)
        page.set_viewport_size({"width": 390, "height": 844})
        page.goto(base + "/app/transactions")
        query("Show debits over ₦10,000")
        assert sample_consistency() == 3
        assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "Activity/chart mobile overflow"
        page.screenshot(path=str(out / "activity-chart-mobile.png"), full_page=True)
        # Browser download failure is announced without creating a workflow command.
        page.evaluate("() => { URL.createObjectURL = () => { throw new Error('blocked'); }; }")
        page.get_by_role("button", name="Download CSV", exact=True).click()
        expect(page.get_by_text("CSV download could not start.", exact=False)).to_be_visible()
        assert not commands, "Read-only Activity invoked a workflow command"
        assert not errors, errors
        print(json.dumps({"passed": True, "downloadsMatchVisibleRows": True, "exactChartTotals": True, "filterMutations": 0, "csvExtraReads": 0, "urlCleanup": True, "mobileOverflow": False, "consoleErrors": errors, "screenshots": str(out)}))
    except Exception:
        page.screenshot(path=str(out / "failure.png"), full_page=True)
        print(page.locator("body").inner_text()[-6500:])
        raise
    finally:
        browser.close()
