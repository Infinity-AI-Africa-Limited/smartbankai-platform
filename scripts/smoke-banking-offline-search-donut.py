"""Localhost-only customer offline/search/donut regression using an existing private session."""
import csv
import io
import json
import os
import subprocess
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

base = 'http://127.0.0.1:3000'
credentials = json.loads(Path(os.environ['SMARTBANK_E2E_SESSION_FILE']).read_text())
out = Path(os.environ.get('SMARTBANK_E2E_OUTPUT', '/tmp/smartbank-offline-search-donut'))
out.mkdir(parents=True, exist_ok=True)
operations = ['banking.prepare', 'banking.begin', 'banking.switchMethod', 'banking.simulateApproval', 'banking.dispatch', 'banking.cancel', 'banking.reconcile', 'banking.recoverSandbox', 'banking.intent']
with sync_playwright() as p:
    browser = p.chromium.launch(executable_path='/usr/bin/chromium', headless=True, args=['--no-sandbox'])
    errors, commands = [], []
    def context(**options):
        ctx = browser.new_context(accept_downloads=True, **options)
        ctx.add_cookies([{'name': credentials['name'], 'value': credentials['value'], 'url': base, 'httpOnly': True, 'sameSite': 'Lax'}])
        ctx.on('page', lambda page: page.on('pageerror', lambda error: errors.append(str(error))))
        ctx.on('request', lambda request: commands.append(request.url) if any(op in request.url for op in operations) else None)
        return ctx
    ctx = context(viewport={'width': 1440, 'height': 1100})
    page = ctx.new_page()
    reads = []
    page.on('request', lambda request: reads.append(request.url) if '/api/trpc/' in request.url else None)
    def names():
        return page.get_by_test_id('sample-results').locator('.sb-transaction-row > span:nth-child(2) strong').all_text_contents()
    def rows(n):
        expect(page.get_by_test_id('sample-results').locator('.sb-transaction-row')).to_have_count(n)
    def donut(total):
        expect(page.get_by_test_id('dashboard-donut')).to_have_attribute('data-total-minor', str(total))
        data = page.locator('.sb-donut-slice').evaluate_all('(nodes) => nodes.map(n => ({start:Number(n.dataset.start),end:Number(n.dataset.end),amount:n.dataset.amountMinor}))')
        if total:
            assert data[0]['start'] == 0 and data[-1]['end'] == 1000000, data
            assert sum(int(item['amount']) for item in data) == total
            assert all(data[i]['end'] == data[i+1]['start'] for i in range(len(data)-1))
        else:
            assert not data
    try:
        page.goto(base + '/banking/dashboard')
        donut(7810000)
        expect(page.get_by_text('Live ML advice', exact=True)).to_be_visible()
        before = len(reads)
        page.get_by_label('Quick keyword search', exact=True).fill('sHoPrItE')
        donut(1540000)
        rows(1)
        assert names() == ['Shoprite Ikeja']
        page.get_by_role('link', name='Date & natural-language filters').click()
        rows(1)
        expect(page.get_by_label('Quick keyword search', exact=True)).to_have_value('sHoPrItE')
        page.get_by_label('Find a transaction in your own words').fill('Show debits over ₦20,000')
        page.get_by_role('button', name='Apply filter', exact=True).click()
        rows(0)
        page.get_by_label('Quick keyword search', exact=True).fill('')
        rows(2)
        page.get_by_label('Transaction category', exact=True).select_option('Entertainment')
        rows(1)
        page.get_by_role('link', name='Home', exact=True).first.click()
        donut(2450000)
        rows(1)
        page.get_by_role('button', name='Reset to all sample spending').click()
        donut(7810000)
        page.get_by_label('Quick keyword search', exact=True).fill('Income')
        donut(0)
        expect(page.get_by_text('No sample spending in these results.', exact=False)).to_be_visible()
        page.get_by_role('button', name='Reset to all sample spending').click()
        page.get_by_role('link', name='Activity', exact=True).first.click()
        rows(6)
        page.get_by_label('Sort transactions', exact=True).select_option('amount-asc')
        assert names() == ['MTN airtime', 'Uber Lagos', 'Shoprite Ikeja', 'DSTV subscription', 'Ada Obi', 'Salary payment']
        page.get_by_label('Sort transactions', exact=True).select_option('amount-desc')
        assert names() == ['Salary payment', 'Ada Obi', 'DSTV subscription', 'Shoprite Ikeja', 'Uber Lagos', 'MTN airtime']
        page.get_by_label('Sort transactions', exact=True).select_option('date-asc')
        assert names() == ['Ada Obi', 'Uber Lagos', 'DSTV subscription', 'MTN airtime', 'Salary payment', 'Shoprite Ikeja']
        page.get_by_label('Sort transactions', exact=True).select_option('date-desc')
        assert names() == ['Shoprite Ikeja', 'Salary payment', 'DSTV subscription', 'MTN airtime', 'Uber Lagos', 'Ada Obi']
        page.get_by_label('Quick keyword search', exact=True).fill('[.*]')
        rows(0)
        page.get_by_role('button', name='Clear filter', exact=True).click()
        rows(6)
        expect(page.get_by_label('Sort transactions', exact=True)).to_have_value('original')
        page.get_by_label('From date', exact=True).fill('2026-12-07')
        page.get_by_label('To date', exact=True).fill('2026-12-07')
        page.get_by_label('Quick keyword search', exact=True).fill('subscription')
        page.get_by_label('Sort transactions', exact=True).select_option('amount-desc')
        rows(1)
        with page.expect_download() as pending:
            page.get_by_role('button', name='Download CSV', exact=True).click()
        file = out / 'keyword.csv'
        pending.value.save_as(str(file))
        report = list(csv.DictReader(io.StringIO(file.read_text(encoding='utf-8-sig'))))
        assert [row['description'] for row in report] == names()
        with page.expect_download() as pending:
            page.get_by_role('button', name='Download PDF report', exact=True).click()
        file = out / 'keyword.pdf'
        pending.value.save_as(str(file))
        text = subprocess.check_output(['pdftotext', '-layout', str(file), '-'], text=True)
        assert 'subscription' in text and '24,500.00' in text and 'highest first' in text, text
        page.get_by_role('link', name='Home', exact=True).first.click()
        donut(2450000)
        page.get_by_role('button', name='Reset to all sample spending').click()
        ctx.set_offline(True)
        expect(page.get_by_role('heading', name="You're offline", exact=True)).to_be_visible()
        page.get_by_label('Quick keyword search', exact=True).fill('Uber')
        donut(820000)
        page.get_by_role('link', name='Ask SmartBank', exact=True).click()
        page.get_by_role('textbox', name='Ask SmartBank', exact=True).fill('Send ₦25,000 to Ada')
        expect(page.get_by_role('button', name='Ask SmartBank', exact=True)).to_be_disabled()
        page.get_by_role('textbox', name='Ask SmartBank', exact=True).press('Enter')
        ctx.set_offline(False)
        expect(page.get_by_role('heading', name='Live bank and ML services are unavailable')).to_be_visible()
        page.wait_for_timeout(400)
        assert not commands, commands
        page.get_by_role('link', name='Transfer', exact=True).first.click()
        ctx.set_offline(True)
        expect(page.get_by_role('button', name='Create transfer review')).to_be_disabled()
        ctx.set_offline(False)
        page.wait_for_timeout(300)
        assert not commands, commands
        page.goto(base + '/app/home')
        page.set_viewport_size({'width': 390, 'height': 844})
        donut(7810000)
        page.get_by_label('Spending category', exact=True).select_option('Transfers')
        donut(2500000)
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Mobile overflow'
        page.screenshot(path=str(out / 'mobile.png'), full_page=True)
        page.set_viewport_size({'width': 1440, 'height': 1100})
        page.goto(base + '/banking/dashboard')
        donut(7810000)
        page.screenshot(path=str(out / 'dashboard.png'), full_page=True)
        # Real bootstrap response, amended only inside this isolated browser as a disconnected fixture.
        disconnected = context(viewport={'width': 390, 'height': 844})
        def fixture(route):
            response = route.fetch()
            payload = response.json()
            for item in payload if isinstance(payload, list) else [payload]:
                data = item.get('result', {}).get('data', {}).get('json')
                if data and 'integration' in data:
                    data.update({'mode': 'disconnected', 'notice': 'Bank integration is not configured.'})
                    for key in ['accounts', 'activity', 'beneficiaries', 'credentials', 'bills']:
                        data[key] = []
            route.fulfill(response=response, json=payload)
        disconnected.route('**/api/trpc/*banking.bootstrap*', fixture)
        dp = disconnected.new_page()
        dp.goto(base + '/app/home')
        expect(dp.get_by_role('heading', name='Your live banking workspace is unavailable.')).to_be_visible()
        assert dp.get_by_test_id('dashboard-donut').count() == 0
        assert dp.locator('.sb-balance').count() == 0
        expect(dp.get_by_text('Balances and spending are unavailable, not zero.', exact=False)).to_be_visible()
        assert dp.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
        dp.get_by_role('link', name='Help', exact=True).click()
        expect(dp.get_by_role('heading', name='A little clarity goes a long way.')).to_be_visible()
        # Failed read response must never expose raw server detail; refresh is read-only.
        failure = context()
        fail_count = []
        def fail(route):
            fail_count.append(1)
            response = route.fetch()
            payload = response.json()
            procedures = route.request.url.split('/api/trpc/', 1)[1].split('?', 1)[0].split(',')
            rows = payload if isinstance(payload, list) else [payload]
            for index, procedure in enumerate(procedures):
                if procedure == 'banking.bootstrap':
                    rows[index] = {'error': {'json': {'message': 'PRIVATE_SQL_STACK_SERVICE_TOKEN', 'code': -32603, 'data': {'code': 'INTERNAL_SERVER_ERROR', 'httpStatus': 500}}}}
            route.fulfill(response=response, status=207, json=rows if isinstance(payload, list) else rows[0])
        failure.route('**/api/trpc/*banking.bootstrap*', fail)
        fp = failure.new_page()
        fp.goto(base + '/banking/dashboard')
        expect(fp.get_by_text('We could not load your banking workspace.', exact=False)).to_be_visible()
        assert 'PRIVATE_SQL_STACK_SERVICE_TOKEN' not in fp.locator('body').inner_text()
        assert len(fail_count) == 1
        fp.get_by_role('button', name='Refresh status', exact=False).click()
        fp.wait_for_timeout(300)
        assert len(fail_count) == 2
        assert not commands, commands
        # No-data paused case history must not masquerade as an empty account.
        cold = context()
        cp = cold.new_page()
        cp.goto(base + '/banking/transactions')
        expect(cp.get_by_test_id('sample-results')).to_be_visible()
        cold.set_offline(True)
        cp.get_by_role('button', name='My approval cases', exact=False).click()
        expect(cp.locator('.sb-filter-summary')).to_contain_text('no history or result count is available')
        assert 'No approval cases yet' not in cp.locator('body').inner_text()
        assert '0 of 0' not in cp.locator('.sb-filter-summary').inner_text()
        cold.set_offline(False)
        expect(cp.get_by_test_id('case-results')).to_be_visible()
        cp.get_by_label('Quick keyword search', exact=True).fill('Ada')
        cp.get_by_label('Sort transactions', exact=True).select_option('amount-desc')
        expect(cp.get_by_test_id('case-results')).to_be_visible()
        cp.get_by_role('button', name='Sample statement', exact=False).click()
        expect(cp.get_by_label('Quick keyword search', exact=True)).to_have_value('')
        expect(cp.get_by_label('Sort transactions', exact=True)).to_have_value('original')
        # Offline sign-out closes content now, but does not defer cookie clearing.
        # Emulate the HTTPS ingress so SameSite=None session deletion is accepted.
        signout = context(extra_http_headers={"x-forwarded-proto": "https"})
        sp = signout.new_page()
        logout_requests = []
        sp.on('request', lambda request: logout_requests.append(request.url) if 'auth.logout' in request.url else None)
        sp.goto(base + '/banking/dashboard')
        expect(sp.get_by_test_id('dashboard-donut')).to_be_visible()
        signout.set_offline(True)
        sp.get_by_role('button', name='Sign out', exact=True).click()
        expect(sp.get_by_role('heading', name='Your workspace is closed on this screen')).to_be_visible()
        assert sp.get_by_test_id('dashboard-donut').count() == 0
        expect(sp.get_by_role('button', name='Finish signing out')).to_be_disabled()
        signout.set_offline(False)
        sp.wait_for_timeout(300)
        assert not logout_requests
        assert sp.get_by_test_id('dashboard-donut').count() == 0
        sp.get_by_role('button', name='Finish signing out').click()
        expect(sp.get_by_role('button', name='Sign in to SmartBank', exact=False)).to_be_visible()
        assert len(logout_requests) == 1
        # Cold authentication failure is offline/session-unverified, never raw errors.
        auth_failure = context()
        auth_failure.route('**/api/trpc/auth.me*', lambda route: route.abort('internetdisconnected'))
        ap = auth_failure.new_page()
        ap.goto(base + '/banking/dashboard')
        expect(ap.get_by_role('heading', name="We couldn't check your session")).to_be_visible()
        auth_failure.set_offline(True)
        expect(ap.get_by_role('heading', name="You're offline", exact=True)).to_be_visible()
        # Create only one simulator review, then prove offline signing is not queued.
        review = context()
        rp = review.new_page()
        rp.goto(base + '/banking/transfer')
        rp.get_by_text('Ada Obi', exact=True).click()
        rp.get_by_label('Amount in Naira', exact=True).fill('25.00')
        rp.get_by_role('button', name='Create transfer review').click()
        rp.get_by_role('checkbox', name='I checked the beneficiary', exact=False).check()
        expect(rp.get_by_role('button', name='Review checked · continue')).to_be_enabled()
        before_commands = len(commands)
        review.set_offline(True)
        expect(rp.get_by_role('button', name='Review checked · continue')).to_be_disabled()
        expect(rp.get_by_text('Signing deadlines keep running.', exact=False)).to_be_visible()
        review.set_offline(False)
        rp.wait_for_timeout(400)
        assert len(commands) == before_commands
        assert sum('banking.prepare' in url for url in commands) == 1
        assert not any('banking.begin' in url or 'banking.dispatch' in url for url in commands)
        print('PASS: shared dashboard/list filters, exact stable sorts, CSV/PDF snapshot, donut full/single/empty/credit-only, mobile, offline no queued commands, unread case history, explicit signout, offline auth/review, disconnected and private read failure/manual refresh.')
        assert not errors, errors
    except Exception:
        page.screenshot(path=str(out / 'failure.png'), full_page=True)
        raise
    finally:
        browser.close()
