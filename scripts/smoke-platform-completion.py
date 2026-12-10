#!/usr/bin/env python3
"""Bounded, real-UI completion smoke test; NEVER provisions or edits users.

Prerequisites: a separately started sandbox app on http://127.0.0.1:3000 and
fresh, retained fixtures from scripts/test-servicing-sql.ts prepare-browser.
Set SMARTBANK_COMPLETION_FIXTURE_FILE to that harness's private /tmp JSON file.
Sessions expire after ten minutes. This script intentionally writes only those
synthetic fixtures through the UI: one draft, support/reply/read markers, inert
settings, a report, and the 2027-01 prototype invoice (not harness month 2026-12).
Use new fixtures for another run; invoice uniqueness is not silently bypassed.
Fixture cleanup is the harness/operator's responsibility, not this browser test.

No API mocking, login bypass, SQL, real-user administration or live banking.
Separate ephemeral browser contexts hold each principal; no traces, HARs,
storage-state files, cookie dumps, or raw exceptions are written. HTTP traffic
is restricted to this exact loopback origin. Screenshots and actual downloads
are saved privately under /tmp/smartbank-completion-ui-checks.
"""

import base64
import csv
import hashlib
import io
import json
import os
import re
import signal
import stat
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit
from uuid import UUID, uuid4

from playwright.sync_api import expect, sync_playwright


BASE = "http://127.0.0.1:3000"
OUT = Path("/tmp/smartbank-completion-ui-checks")
PRINCIPALS = {
    "owner": ("owner", "platform_owner", "tenantA"),
    "adminA": ("staff-a", "tenant_admin", "tenantA"),
    "adminB": ("staff-b", "tenant_admin", "tenantB"),
    "analyst": ("analyst", "analyst", "tenantA"),
    "customerA": ("customer-a", "user", "tenantA"),
    "customerB": ("customer-b", "user", "tenantB"),
    "inactive": ("inactive", "tenant_admin", "tenantA"),
}
SECRET_VALUES = []


def require(condition, message):
    if not condition:
        raise AssertionError(message)


def redact(value):
    text = str(value)
    for secret in SECRET_VALUES:
        text = text.replace(secret, "[redacted session]")
    text = re.sub(r"\beyJ[A-Za-z0-9_-]*\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", "[redacted JWT]", text)
    text = re.sub(r"(?i)(?:bearer\s+\S+|(?:cookie|authorization|password|token|secret)\s*[:=]\s*[^\s;,]+)", "[redacted credential]", text)
    return text


def load_fixture():
    """Reject unsafe paths and non-harness identities before any network access.

    JWT decoding is ONLY an extra fixture-safety check, not signature validation;
    the app validates the session and auth.me is checked again before UI writes.
    """
    supplied = os.environ.get("SMARTBANK_COMPLETION_FIXTURE_FILE", "")
    require(bool(supplied), "Set SMARTBANK_COMPLETION_FIXTURE_FILE to a fresh harness export under /tmp.")
    path = Path(supplied)
    require(path.is_absolute() and path.is_relative_to("/tmp"), "Fixture must be an absolute /tmp file.")
    require(not path.is_symlink() and path.resolve().is_relative_to("/tmp"), "Fixture must resolve inside /tmp without a file symlink.")
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid(), "Fixture must be a regular file owned by this user.")
        require(stat.S_IMODE(info.st_mode) == 0o600, "Fixture must have mode 0600.")
        require(0 < info.st_size <= 65536, "Fixture size is invalid.")
        with os.fdopen(fd, "r", encoding="utf-8", closefd=False) as stream:
            fixture = json.load(stream)
    finally:
        os.close(fd)
    require(isinstance(fixture, dict), "Invalid harness fixture object.")
    sessions = fixture.get("sessions", {})
    require(isinstance(sessions, dict), "Invalid harness sessions.")
    # Register values immediately, before any potentially diagnostic operation.
    for session in sessions.values():
        if isinstance(session, dict) and isinstance(session.get("value"), str) and session["value"]:
            SECRET_VALUES.append(session["value"])
    ids = fixture.get("createdUsers", [])
    require(isinstance(ids, list) and len(ids) >= len(PRINCIPALS), "Missing harness-created user IDs.")
    require(all(type(x) is int and x > 0 for x in ids) and len(set(ids)) == len(ids), "Invalid harness-created user IDs.")
    require(all(type(fixture.get(k)) is int and fixture[k] > 0 for k in ("tenantA", "tenantB")), "Invalid fixture tenant IDs.")
    require(fixture["tenantA"] != fixture["tenantB"], "Fixture tenants must differ.")
    UUID(fixture.get("requestId", ""))
    prefix = fixture.get("prefix")
    for index, (principal, (suffix, _, _)) in enumerate(PRINCIPALS.items()):
        session = sessions.get(principal)
        require(isinstance(session, dict) and set(session) == {"name", "value"}, "Missing harness session fields.")
        require(isinstance(session["name"], str) and bool(re.fullmatch(r"[A-Za-z0-9_.-]+", session["name"])), "Invalid cookie name.")
        require(isinstance(session["value"], str) and session["value"].count(".") == 2, "Invalid harness session format.")
        part = session["value"].split(".")[1]
        claims = json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)))
        open_id = claims.get("openId", "")
        match = re.fullmatch(r"(completion-e2e-[0-9a-f]{16})-" + re.escape(suffix), open_id)
        require(match is not None, "Refusing a session not belonging to a synthetic completion fixture.")
        prefix = prefix or match[1]
        require(match[1] == prefix, "Sessions do not share a single harness fixture prefix.")
        require(claims.get("name") == "Synthetic " + suffix, "Synthetic identity name does not match the harness.")
        require(type(claims.get("exp")) is int and claims["exp"] > time.time() + 120, "Fixture sessions expired or too near expiry; prepare fresh fixtures.")
        # The harness creates these seven principals in this exact order.
        session["expected_id"] = ids[index]
    fixture["prefix"] = prefix
    return fixture


def error_codes(payload):
    if isinstance(payload, dict):
        found = {payload["code"]} if isinstance(payload.get("code"), str) else set()
        for value in payload.values():
            found.update(error_codes(value))
        return found
    if isinstance(payload, list):
        return set().union(*(error_codes(value) for value in payload))
    return set()


def iso_millis(timestamp):
    return datetime.fromtimestamp(timestamp / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


class CompletionSmoke:
    def __init__(self, browser, fixture):
        self.browser = browser
        self.fixture = fixture
        self.contexts = {}
        self.pages = {}
        self.current = None
        self.phase = "preflight"
        self.errors = []
        self.banking_commands = []
        self.external_requests = 0
        self.checks = []
        # Avoid accidental long digit runs rejected as possible raw identifiers.
        self.nonce = uuid4().hex[:12].translate(str.maketrans("0123456789", "ghijklmnop"))

    def begin(self, phase):
        self.phase = phase
        print(f"[completion] {phase}", flush=True)

    def restrict_network(self, route):
        url = urlsplit(route.request.url)
        if url.scheme in {"data", "blob", "about"} or (
            url.scheme == "http" and url.netloc == "127.0.0.1:3000"
        ):
            route.continue_()
        else:
            # A safety firewall only: local app/API responses are never mocked.
            self.external_requests += 1
            route.abort("blockedbyclient")

    def context(self, principal):
        context = self.browser.new_context(
            viewport={"width": 1440, "height": 1050}, accept_downloads=True,
            service_workers="block", locale="en-GB", timezone_id="UTC",
        )
        self.contexts[principal] = context
        context.set_default_timeout(15000)
        context.set_default_navigation_timeout(25000)
        context.route("**/*", self.restrict_network)
        session = self.fixture["sessions"][principal]
        context.add_cookies([{
            "name": session["name"], "value": session["value"], "url": BASE,
            "httpOnly": True, "sameSite": "Lax",
        }])
        # Only read auth.me; never send provisioning or administration requests.
        response = context.request.get(BASE + "/api/trpc/auth.me", timeout=15000, max_redirects=0)
        require(response.status == 200, "Local auth preflight did not return HTTP 200.")
        data = response.json().get("result", {}).get("data", {})
        actor = data.get("json") if isinstance(data, dict) else None
        if principal == "inactive":
            require(actor is None, "Inactive fixture unexpectedly has an active auth.me identity.")
        else:
            suffix, role, tenant = PRINCIPALS[principal]
            require(isinstance(actor, dict), "Synthetic session is not authenticated; refresh the harness fixtures.")
            require(actor.get("id") == session["expected_id"] and actor.get("name") == "Synthetic " + suffix,
                    "Authenticated identity is not the expected harness-created synthetic user.")
            require(actor.get("role") == role and actor.get("tenantId") == self.fixture[tenant] and actor.get("isActive") is True,
                    "Authenticated fixture role, tenant, or activity does not match the harness.")
        response.dispose()
        page = context.new_page()
        self.pages[principal] = page
        self.current = page
        context.on("page", lambda popup: popup.on("pageerror", lambda error: self.errors.append((principal, redact(error)))))
        page.on("pageerror", lambda error: self.errors.append((principal, redact(error))))
        context.on("request", self.observe_request)
        return page

    def observe_request(self, request):
        parsed = urlsplit(request.url)
        if "/api/trpc/" in parsed.path:
            procedures = unquote(parsed.path.split("/api/trpc/", 1)[1]).split(",")
            if request.method == "POST":
                self.banking_commands.extend(p for p in procedures if p.startswith("banking."))

    def goto(self, principal, path, heading=None):
        require(path.startswith("/") and not path.startswith("//"), "Only local relative UI destinations are allowed.")
        page = self.pages[principal]
        self.current = page
        page.goto(BASE + path, wait_until="domcontentloaded")
        require(urlsplit(page.url).netloc == "127.0.0.1:3000", "Unexpected non-local navigation.")
        if heading:
            expect(page.get_by_role("heading", name=heading, exact=True)).to_be_visible()
        return page

    @staticmethod
    def panel(page, title):
        return page.locator("section").filter(has=page.get_by_role("heading", name=title, exact=True))

    @staticmethod
    def button(scope, name):
        return scope.get_by_role("button", name=name, exact=True)

    def shot(self, page, filename):
        page.screenshot(path=str(OUT / filename), full_page=True, animations="disabled", timeout=15000)

    def download(self, page, button_name, filename, suffix):
        with page.expect_download(timeout=15000) as pending:
            self.button(page, button_name).click()
        item = pending.value
        require(item.suggested_filename.endswith(suffix), "Unexpected download type.")
        path = OUT / filename
        item.save_as(str(path))
        require(item.failure() is None and path.stat().st_size > 0, "Actual browser download failed or was empty.")
        os.chmod(path, 0o600)
        return path.read_text(encoding="utf-8-sig")

    def scoped_path(self, tab, request_id=None, tenant=None):
        path = f"/tenant/workspace?tab={tab}&tenantId={tenant or self.fixture['tenantA']}"
        return path + (f"&requestId={request_id}" if request_id else "")

    def directory(self):
        self.begin("customer owned directory, profile and unverified draft")
        page = self.goto("customerA", "/banking/accounts", "Your sample account directory")
        expect(page.get_by_text(re.compile(r"^Source: sql_prototype"))).to_be_visible()
        expect(page.get_by_role("heading", name="Everyday account", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Savings account", exact=True)).to_be_visible()
        expect(self.button(page, "Account details")).to_have_count(2)
        self.button(page, "Account details").first.click()
        expect(page.get_by_text("Owned copy of server-approved synthetic catalogue, not a live bank feed", exact=True)).to_be_visible()
        page = self.goto("customerA", "/banking/profile", "Your preview profile")
        expected_id = self.fixture["sessions"]["customerA"]["expected_id"]
        expect(page.get_by_text(f"Reference: SYNTH-{self.fixture['tenantA']}-{expected_id}", exact=True)).to_be_visible()
        expect(page.get_by_text("synthetic_not_verified", exact=True)).to_be_visible()
        expect(page.get_by_text("Name: Synthetic customer-a", exact=True)).to_be_visible()
        page = self.goto("customerA", "/banking/beneficiaries", "Beneficiaries, without guessing")
        expect(page.get_by_role("link", name="Use this saved beneficiary", exact=True)).to_have_count(4)
        name = "Synthetic browser draft " + self.nonce
        page.get_by_label("Draft name", exact=True).fill(name)
        page.get_by_label("Draft bank", exact=True).fill("Demonstration bank")
        page.get_by_label("Last four account digits", exact=True).fill("4321")
        self.button(page, "Review unverified draft").click()
        expect(page.get_by_role("heading", name="Review: unverified, non-executable draft", exact=True)).to_be_visible()
        self.button(page, "Save internal unverified draft").click()
        draft = page.locator("article").filter(has=page.get_by_role("heading", name=name, exact=True))
        expect(draft).to_contain_text("unverified_draft")
        expect(draft.get_by_role("link")).to_have_count(0)
        page.reload(wait_until="domcontentloaded")
        expect(draft).to_contain_text("unverified_draft")
        expect(draft).to_contain_text("cannot be used for money movement")
        expect(page.get_by_role("link", name="Use this saved beneficiary", exact=True)).to_have_count(4)
        self.checks.append("owned synthetic directory/profile and persistent non-executable draft")

    def support(self):
        self.begin("reviewed customer consent, staff reply, durable thread and inbox read marker")
        page = self.goto("customerA", f"/banking/support?requestId={self.fixture['requestId']}", "Help, with a clear handoff.")
        expect(page.get_by_role("heading", name="Synthetic integration request", exact=True)).to_be_visible()
        page = self.goto("customerA", "/banking/support", "Help, with a clear handoff.")
        self.subject = "Synthetic browser support " + self.nonce
        self.description = "Please explain this synthetic prototype sample. No bank action or external delivery is requested."
        self.reply = "Synthetic reviewer response " + self.nonce + ": this is an internal explanation, not a bank instruction."
        page.get_by_label("Subject", exact=True).fill(self.subject)
        page.get_by_label("What would you like help understanding?", exact=True).fill(self.description)
        expect(self.button(page, "Confirm internal support record")).to_have_count(0)
        self.button(page, "Review support summary").click()
        expect(page.get_by_role("heading", name="Review — not yet recorded", exact=True)).to_be_visible()
        expect(self.button(page, "Confirm internal support record")).to_be_disabled()
        page.get_by_role("checkbox", name="I understand this saves an internal prototype record only, with no bank action or external delivery.", exact=True).check()
        self.button(page, "Confirm internal support record").click()
        saved_link = page.get_by_role("link", name="Open your internal support thread", exact=True)
        expect(saved_link).to_be_visible()
        self.thread_path = saved_link.get_attribute("href")
        self.request_id = parse_qs(urlsplit(self.thread_path).query)["requestId"][0]
        UUID(self.request_id)
        self.reference = "SR-" + self.request_id.upper()
        expect(page.get_by_role("heading", name="Internal record saved: " + self.reference, exact=True)).to_be_visible()
        saved_link.click()
        expect(page.get_by_role("heading", name=self.subject, exact=True)).to_be_visible()
        expect(page.get_by_text(self.description, exact=True)).to_be_visible()
        page = self.goto("adminA", self.scoped_path("support", self.request_id), "Operations workspace")
        selected = self.panel(page, "Selected internal request")
        expect(selected.get_by_role("heading", name=self.reference + " · " + self.subject, exact=True)).to_be_visible()
        selected.get_by_label("Reason / customer-support reply", exact=True).fill(self.reply)
        self.button(selected, "Send reply").click()
        expect(selected.get_by_text(self.reply, exact=True)).to_have_count(1)
        expect(selected.get_by_role("status")).to_contain_text("version 2")
        page = self.pages["customerA"]
        self.current = page
        page.reload(wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name=self.subject, exact=True)).to_be_visible()
        expect(page.get_by_text(self.reply, exact=True)).to_have_count(1)
        self.shot(page, "customer-support-desktop.png")
        page = self.goto("customerA", "/banking/notifications", "Your internal inbox")
        related = page.locator(f'a[href="/banking/support?requestId={self.request_id}"]')
        updated = page.locator("article").filter(has=related).filter(has=page.get_by_role("heading", name="Internal request updated", exact=True))
        expect(updated).to_have_count(1)
        expect(updated.locator("small")).to_contain_text(re.compile(r"· Unread$"))
        self.button(updated, "Mark read").click()
        expect(self.button(updated, "Mark read")).to_have_count(0)
        expect(updated.locator("small")).to_contain_text(re.compile(r"· Read$"))
        page.reload(wait_until="domcontentloaded")
        expect(updated.locator("small")).to_contain_text(re.compile(r"· Read$"))
        expect(self.button(updated, "Mark read")).to_have_count(0)
        updated.get_by_role("link", name="Open related support record", exact=True).click()
        expect(page.get_by_text(self.reply, exact=True)).to_have_count(1)
        self.checks.append("review/consent support creation, adminA reply, customer reload and persisted inbox mark-read")

    def denial(self, principal, path, customer_surface):
        page = self.pages[principal]
        self.current = page
        with page.expect_response(lambda r: "servicing.requests.get" in unquote(urlsplit(r.url).path), timeout=15000) as pending:
            page.goto(BASE + path, wait_until="domcontentloaded")
        codes = error_codes(pending.value.json())
        require(bool(codes & {"FORBIDDEN", "NOT_FOUND"}), "Direct foreign thread was not rejected by the real API.")
        if customer_surface:
            expect(page.get_by_role("alert")).to_contain_text("This support thread is unavailable for this customer. No private details are displayed.")
        else:
            selected = self.panel(page, "Selected internal request")
            expect(selected.get_by_role("alert")).to_contain_text("Records unavailable")
            expect(selected.get_by_label("Reason / customer-support reply", exact=True)).to_have_count(0)
        for private in (self.subject, self.description, self.reply, self.reference):
            expect(page.get_by_text(private, exact=False)).to_have_count(0)

    def boundaries(self):
        self.begin("direct thread isolation, role gates and unknown routes")
        self.denial("customerB", self.thread_path, True)
        # A same-tenant staff member is still NOT this customer's identity on
        # the customer-facing thread (audience=customer), despite staff access.
        self.denial("analyst", self.thread_path, True)
        self.denial("adminB", self.scoped_path("support", self.request_id, self.fixture["tenantB"]), False)
        page = self.goto("adminA", self.scoped_path("support", self.request_id, self.fixture["tenantB"]), "Tenant operations unavailable")
        expect(page.get_by_role("heading", name="Operations workspace", exact=True)).to_have_count(0)
        for path in ("/dashboard", "/billing", "/users", "/settings"):
            page = self.goto("customerA", path, "Owner access required")
            expect(page.get_by_role("navigation", name="Owner navigation", exact=True)).to_have_count(0)
        for path in ("/tenant/workspace", "/tenant/settings", "/tenant/approval-cases"):
            page = self.goto("customerA", path, "Tenant operations unavailable")
            expect(self.button(page, "Create internal request")).to_have_count(0)
            expect(self.button(page, "Save internal settings")).to_have_count(0)
        self.goto("adminA", "/billing", "Owner access required")
        self.goto("inactive", "/billing", "Owner sign-in required")
        page = self.goto("inactive", "/tenant/workspace")
        expect(self.button(page, "Sign In to Tenant Portal")).to_be_visible()
        for path in ("/banking/completion-unknown", "/app/completion-unknown", "/banking/review/not-a-valid-case"):
            page = self.goto("customerA", path, "This customer page does not exist.")
            expect(self.button(page, "Confirm simulated transfer")).to_have_count(0)
        self.goto("owner", "/completion-unknown-page", "Page Not Found")
        self.checks.append("real-API wrong-tenant/customer thread denials, staff/customer/inactive gates and unknown routes")

    def settings(self):
        self.begin("inert settings persist and reload; analyst remains read-only")
        page = self.goto("adminA", self.scoped_path("settings"), "Operations workspace")
        panel = self.panel(page, "Versioned internal servicing settings")
        version = panel.get_by_text(re.compile(r"^Persisted SQL prototype settings · version \d+"))
        expect(version).to_be_visible()
        before = int(re.search(r"version (\d+)", version.inner_text())[1])
        panel.get_by_label("Internal review threshold (0–100)", exact=True).fill("57")
        panel.get_by_label("Internal escalation threshold (0–100)", exact=True).fill("87")
        panel.get_by_label("Enable internal in-app servicing notifications", exact=True).check()
        panel.get_by_label("Change reason", exact=True).fill("Synthetic browser persistence check; thresholds remain inert.")
        self.button(panel, "Save internal settings").click()
        expect(version).to_contain_text(f"version {before + 1} ·")
        self.button(panel, "Reload settings").click()
        expect(panel.get_by_label("Internal review threshold (0–100)", exact=True)).to_have_value("57")
        page.reload(wait_until="domcontentloaded")
        expect(version).to_contain_text(f"version {before + 1} ·")
        expect(panel.get_by_label("Internal review threshold (0–100)", exact=True)).to_have_value("57")
        expect(panel.get_by_label("Internal escalation threshold (0–100)", exact=True)).to_have_value("87")
        expect(panel.get_by_label("Enable internal in-app servicing notifications", exact=True)).to_be_checked()
        page = self.goto("analyst", self.scoped_path("settings"), "Operations workspace")
        expect(page.get_by_label("Internal review threshold (0–100)", exact=True)).to_have_value("57")
        expect(page.get_by_label("Internal review threshold (0–100)", exact=True)).to_be_disabled()
        expect(self.button(page, "Save internal settings")).to_be_disabled()
        self.checks.append("SQL-backed inert settings version advance/reload and analyst read-only controls")

    def reports(self):
        self.begin("actual scoped report JSON/CSV downloads and immutable snapshot")
        page = self.goto("adminA", self.scoped_path("reports"), "Operations workspace")
        create = self.panel(page, "Create a scoped internal report")
        create.get_by_label("Subject", exact=True).fill("Synthetic browser report " + self.nonce)
        create.get_by_label("Purpose / coverage note", exact=True).fill("Snapshot of synthetic completion fixtures only, not a bank statement or regulatory filing.")
        self.button(create, "Create internal report").click()
        expect(self.button(page, "Download actual report JSON")).to_be_visible()
        report_id = parse_qs(urlsplit(page.url).query)["requestId"][0]
        UUID(report_id)
        raw = self.download(page, "Download actual report JSON", "servicing-report.json", ".json")
        report = json.loads(raw)
        require(set(report) == {"title", "source", "asOf", "scopeTenantId", "coverage", "rows", "disclaimer", "digest"}, "Unexpected report JSON field allowlist.")
        require(report["source"] == "sql_prototype" and report["scopeTenantId"] == self.fixture["tenantA"], "Report source/tenant is not the selected fixture.")
        require(type(report["asOf"]) is int and isinstance(report["rows"], list) and 1 <= len(report["rows"]) <= 100, "Invalid report snapshot coverage.")
        require(all(set(row) == {"reference", "kind", "status", "createdAt"} for row in report["rows"]), "Report row fields are not allowlisted.")
        require(self.reference in {row["reference"] for row in report["rows"]}, "Report omitted the browser-created support record.")
        require("SR-" + self.fixture["requestId"].upper() in {row["reference"] for row in report["rows"]}, "Report omitted its known harness fixture.")
        require(re.fullmatch(r"[0-9a-f]{64}", report["digest"]) is not None, "Report digest missing or malformed.")
        unsigned = {key: value for key, value in report.items() if key != "digest"}
        canonical = json.dumps(unsigned, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
        require(hashlib.sha256(canonical.encode()).hexdigest() == report["digest"], "Downloaded report digest does not match the actual snapshot.")
        csv_text = self.download(page, "Download actual report CSV", "servicing-report.csv", ".csv")
        rows = list(csv.reader(io.StringIO(csv_text)))
        expected_meta = [["Source", "sql_prototype"], ["Tenant", str(self.fixture["tenantA"])],
                         ["Coverage", report["coverage"]], ["As of", iso_millis(report["asOf"])],
                         ["Disclaimer", report["disclaimer"]], ["Digest", report["digest"]]]
        require(rows[:6] == expected_meta and rows[6] == ["Reference", "Kind", "Status", "Created at UTC"], "Report CSV metadata/header differs from JSON.")
        require(rows[7:] == [[row["reference"], row["kind"], row["status"], iso_millis(row["createdAt"])] for row in report["rows"]], "Report CSV rows differ from the persisted JSON snapshot.")
        page.reload(wait_until="domcontentloaded")
        expect(self.button(page, "Download actual report JSON")).to_be_visible()
        reopened = json.loads(self.download(page, "Download actual report JSON", "servicing-report-reloaded.json", ".json"))
        require(reopened == report, "Report snapshot changed on reload.")
        self.shot(page, "tenant-report-desktop.png")
        self.checks.append("actual scoped report JSON/CSV, exact matching metadata/rows, SHA-256 digest and stable reload")

    def reason_change(self, page, row, action, title, reason, previous_status):
        self.button(row, action).click()
        dialog = page.get_by_role("dialog", name=title, exact=True)
        expect(dialog).to_be_visible()
        expect(self.button(dialog, "Review change")).to_be_disabled()
        dialog.get_by_role("textbox", name="Audit reason (8–500 characters)", exact=True).fill(reason)
        self.button(dialog, "Review change").click()
        expect(dialog.get_by_role("textbox", name="Audit reason (8–500 characters)", exact=True)).to_be_disabled()
        # The dialog correctly hides background table roles from accessibility;
        # inspect its unchanged DOM state, not an aria-hidden row role.
        expect(page.locator("tbody tr").filter(has_text=self.invoice_id).locator("td").nth(4)).to_contain_text(previous_status)
        self.button(dialog, "Confirm reviewed change").click()
        expect(dialog).to_have_count(0)

    def billing(self):
        self.begin("owner exact 2027-01 invoice draft, reasoned issue/sample settlement and actual CSV")
        self.billing_path = f"/billing?tenantId={self.fixture['tenantA']}"
        page = self.goto("owner", self.billing_path, "Prototype invoice ledger")
        expect(page.get_by_label("Tenant scope", exact=True)).to_have_value(str(self.fixture["tenantA"]))
        harness_row = page.get_by_role("row").filter(has=page.get_by_role("cell", name="2026-12", exact=True))
        expect(harness_row).to_have_count(1)
        expect(harness_row).to_contain_text("NGN 1,234.56")
        expect(harness_row).to_contain_text("settled_sample")
        page.get_by_label("Period filter", exact=True).fill("2027-01")
        expect(page.get_by_text("No matching stored records in this coverage.", exact=True)).to_be_visible()
        page.get_by_label("Invoice month", exact=True).fill("2027-01")
        page.get_by_label("Amount in NGN (exact decimal)", exact=True).fill("9876.54")
        self.button(page, "Review draft invoice").click()
        review = self.panel(page, "Review new draft")
        expect(review).to_contain_text("2027-01 · NGN 9876.54")
        row = page.get_by_role("row").filter(has=page.get_by_role("cell", name="2027-01", exact=True))
        expect(row).to_have_count(0)
        self.button(review, "Confirm prototype draft").click()
        expect(row).to_have_count(1)
        expect(row.get_by_role("cell").nth(4)).to_have_text(re.compile(r"^draft\s*v1$"))
        expect(row.get_by_role("cell").nth(3)).to_have_text("NGN 9,876.54")
        self.invoice_id = row.get_by_role("cell").first.inner_text().strip()
        UUID(self.invoice_id)
        self.reason_change(page, row, "Review issue", "Review invoice issue", "Issue synthetic browser invoice only; no collection or delivery.", "draft")
        expect(row.get_by_role("cell").nth(4)).to_have_text(re.compile(r"^issued\s*v2$"))
        self.reason_change(page, row, "Record sample settlement", "Review invoice settle_sample", "Record synthetic sample settlement only; no funds collected.", "issued")
        expect(row.get_by_role("cell").nth(4)).to_have_text(re.compile(r"^settled_sample\s*v3$"))
        expect(row.get_by_role("button")).to_have_count(0)
        expect(page.get_by_role("status").filter(has_text="Sample marker only; no funds collected.")).to_be_visible()
        page.reload(wait_until="domcontentloaded")
        page.get_by_label("Period filter", exact=True).fill("2027-01")
        expect(row.get_by_role("cell").nth(4)).to_have_text(re.compile(r"^settled_sample\s*v3$"))
        downloaded = self.download(page, "Export visible invoice CSV", "prototype-invoices-filtered.csv", ".csv")
        records = list(csv.DictReader(io.StringIO(downloaded)))
        columns = {"source", "invoice_id", "tenant_id", "period", "amount_minor", "currency", "status", "version", "created_at_utc", "updated_at_utc"}
        require(len(records) == 1 and set(records[0]) == columns, "Invoice export is not exactly the visible filtered row/allowlist.")
        expected = {"source": "sql_prototype_not_revenue", "invoice_id": self.invoice_id,
                    "tenant_id": str(self.fixture["tenantA"]), "period": "2027-01", "amount_minor": "987654",
                    "currency": "NGN", "status": "settled_sample", "version": "3"}
        require(all(records[0][key] == value for key, value in expected.items()), "Invoice export lost exact amount, scope, period or lifecycle state.")
        for field in ("created_at_utc", "updated_at_utc"):
            datetime.fromisoformat(records[0][field].replace("Z", "+00:00"))
        self.shot(page, "owner-invoice-desktop.png")
        self.checks.append("distinct 2027-01 invoice, exact 987654 minor units, draft/issue/settle_sample v1/v2/v3, ReasonDialog and actual filtered CSV")

    def disconnected_services(self):
        self.begin("bill/card/loan unavailable outcomes and session-only savings")
        page = self.goto("customerA", "/banking/payments", "Bills, prepared but never paid here.")
        page.get_by_label("Synthetic customer reference", exact=True).fill("ELEC-0012")
        funding = page.get_by_role("combobox", name="Sample funding account", exact=True)
        expect(funding.locator("option")).to_have_count(3)
        funding.select_option("everyday")
        self.button(page, "Review sample bill").click()
        expect(page.get_by_role("heading", name="Bill review — no authorisation", exact=True)).to_be_visible()
        self.button(page, "Check bank handoff availability").click()
        expect(page.get_by_role("heading", name="Bank bill-payment unavailable", exact=True)).to_be_visible()
        expect(page.get_by_role("status").filter(has=page.get_by_role("heading", name="Bank bill-payment unavailable", exact=True))).to_contain_text("Not submitted.")
        page = self.goto("customerA", "/banking/cards", "Your synthetic card")
        self.button(page, "Review card request").click()
        self.button(page, "Check issuer handoff availability").click()
        expect(page.get_by_role("heading", name="Bank card servicing unavailable", exact=True)).to_be_visible()
        page = self.goto("customerA", "/banking/loans", "Understand before you borrow.")
        self.button(page, "Explain these assumptions").click()
        expect(page.get_by_role("heading", name="Assumption review, not a lending decision", exact=True)).to_be_visible()
        self.button(page, "Review an adviser request").click()
        self.button(page, "Check adviser handoff availability").click()
        expect(page.get_by_role("heading", name="Bank lending-adviser intake unavailable", exact=True)).to_be_visible()
        page = self.goto("customerA", "/banking/savings", "A savings goal, not a mandate.")
        as_of_text = page.get_by_text(re.compile(r"Session-only, zero-interest planning\. As of "))
        expect(as_of_text).to_be_visible()
        as_of = re.search(r"As of (\d{4}-\d{2}-\d{2})", as_of_text.inner_text())[1]
        future = (datetime.fromisoformat(as_of) + timedelta(days=70)).date().isoformat()
        page.get_by_label("Target amount in NGN", exact=True).fill("100000")
        page.get_by_label("Already saved in NGN", exact=True).fill("0")
        page.get_by_label("Target date", exact=True).fill(future)
        self.button(page, "Review savings suggestion").click()
        plan = page.locator("article").filter(has=page.get_by_role("heading", name="Read-only savings suggestion", exact=True))
        expect(plan).to_contain_text("For 10 weekly contributions")
        expect(plan).to_contain_text("10,000.00 each week")
        expect(plan).to_contain_text("No action taken.")
        page.reload(wait_until="domcontentloaded")
        expect(page.get_by_role("heading", name="A savings goal, not a mandate.", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="Read-only savings suggestion", exact=True)).to_have_count(0)
        expect(page.get_by_label("Target date", exact=True)).to_have_value("")
        self.checks.append("bill/card/loan explicitly unavailable without commands; correct session-only savings arithmetic/reset")

    def no_overflow(self, page):
        page.evaluate("document.fonts.ready")
        page.wait_for_function("""() => {
            const root = document.documentElement;
            const main = document.querySelector('main');
            return root.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth
                && (!main || main.scrollWidth <= main.clientWidth + 1);
        }""", timeout=5000)

    def mobile(self):
        self.begin("390px and 320px mobile layouts, persisted thread, owner ledger and forbidden gates")
        for width in (390, 320):
            for principal in ("customerA", "adminA", "owner"):
                self.pages[principal].set_viewport_size({"width": width, "height": 844})
            for path, heading in (
                ("/app/services", "Your services directory"),
                ("/app/profile", "Your preview profile"),
                ("/app/beneficiaries", "Beneficiaries, without guessing"),
                ("/app" + self.thread_path.removeprefix("/banking"), "Help, with a clear handoff."),
                ("/app/notifications", "Your internal inbox"),
                ("/app/payments", "Bills, prepared but never paid here."),
            ):
                page = self.goto("customerA", path, heading)
                if "/support?" in path:
                    expect(page.get_by_text(self.reply, exact=True)).to_have_count(1)
                    self.no_overflow(page)
                    self.shot(page, f"customer-thread-mobile-{width}.png")
                elif path == "/app/profile":
                    expect(page.get_by_text("synthetic_not_verified", exact=True)).to_be_visible()
                elif path == "/app/beneficiaries":
                    expect(page.get_by_role("heading", name="Synthetic browser draft " + self.nonce, exact=True)).to_be_visible()
                elif path == "/app/notifications":
                    related = page.locator(f'a[href="/app/support?requestId={self.request_id}"]')
                    updated = page.locator("article").filter(has=related).filter(has=page.get_by_role("heading", name="Internal request updated", exact=True))
                    expect(updated).to_have_count(1)
                    expect(updated.locator("small")).to_contain_text(re.compile(r"· Read$"))
                self.no_overflow(page)
            page = self.goto("adminA", self.scoped_path("settings"), "Operations workspace")
            expect(page.get_by_label("Internal review threshold (0–100)", exact=True)).to_have_value("57")
            self.no_overflow(page)
            page = self.goto("owner", self.billing_path, "Prototype invoice ledger")
            page.get_by_label("Period filter", exact=True).fill("2027-01")
            expect(page.get_by_role("cell", name="NGN 9,876.54", exact=True)).to_be_visible()
            self.no_overflow(page)
            self.shot(page, f"owner-invoice-mobile-{width}.png")
            page = self.goto("customerA", "/billing", "Owner access required")
            self.no_overflow(page)
            page = self.goto("customerA", "/tenant/workspace", "Tenant operations unavailable")
            self.no_overflow(page)
        self.checks.append("390/320px customer services/thread/inbox, staff settings, owner ledger and customer forbidden gates without page/main overflow")

    def diagnostics(self, error):
        print(f"[completion] FAILED in {self.phase}: {redact(type(error).__name__ + ': ' + str(error))[:2500]}", file=sys.stderr)
        if self.current is not None:
            try:
                self.shot(self.current, "failure.png")
            except Exception:
                print("[completion] Failure screenshot unavailable.", file=sys.stderr)
            try:
                tail = self.current.locator("body").inner_text(timeout=3000)[-4500:]
                (OUT / "failure-body-tail.txt").write_text(redact(tail) + "\n", encoding="utf-8")
                print("[completion] Sanitized body tail:\n" + redact(tail), file=sys.stderr)
            except Exception:
                print("[completion] Failure body unavailable.", file=sys.stderr)
        if self.errors:
            print("[completion] pageerror: " + redact(json.dumps(self.errors))[:2500], file=sys.stderr)

    def run(self):
        self.begin("private synthetic fixture authentication; isolated principal contexts")
        for principal in PRINCIPALS:
            self.context(principal)
        self.directory()
        self.support()
        self.boundaries()
        self.settings()
        self.reports()
        self.billing()
        self.disconnected_services()
        self.mobile()
        require(not self.banking_commands, "Presentation-only services invoked a banking mutation.")
        require(not self.errors, "Uncaught browser pageerror detected; see sanitized diagnostics.")
        print(json.dumps({"passed": True, "checks": self.checks, "pageerrors": 0,
                          "bankingMutations": 0, "blockedExternalRequests": self.external_requests,
                          "artifacts": str(OUT), "fixtureCleanup": "operator/harness responsibility"}), flush=True)


def main():
    os.umask(0o077)
    fixture = load_fixture()
    require(not OUT.is_symlink(), "Artifact directory must not be a symlink.")
    OUT.mkdir(mode=0o700, parents=True, exist_ok=True)
    require(OUT.resolve() == OUT and OUT.stat().st_uid == os.getuid(), "Unsafe artifact directory.")
    os.chmod(OUT, 0o700)
    # Prevent an old artifact symlink from redirecting a write outside /tmp.
    require(not any(entry.is_symlink() for entry in OUT.iterdir()), "Remove symlink entries from the artifact directory before running.")
    expect.set_options(timeout=15000)
    smoke = None
    browser = None
    def deadline(_signum, _frame):
        raise TimeoutError("Completion smoke exceeded its five-minute total budget.")
    previous = signal.signal(signal.SIGALRM, deadline)
    signal.alarm(300)
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path="/usr/bin/chromium", headless=True, args=["--no-sandbox"])
            smoke = CompletionSmoke(browser, fixture)
            try:
                smoke.run()
            except Exception as error:
                # Capture before leaving the Playwright scope; never print a raw traceback.
                signal.alarm(30)
                smoke.diagnostics(error)
                return 1
            finally:
                for context in smoke.contexts.values():
                    try:
                        context.close()
                    except Exception:
                        pass
                browser.close()
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGALRM, previous)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as error:
        print("[completion] FAILED preflight/runtime: " + redact(type(error).__name__ + ": " + str(error))[:2500], file=sys.stderr)
        sys.exit(1)
