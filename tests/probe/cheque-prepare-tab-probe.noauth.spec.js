const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (27-11-2026, saves nothing): at Cochin the TC-APC-03 run
 * clicked the "ChequePrepare" tab, then "+", and the form that opened was the
 * CHEQUE TRANSFER one (Business Unit "Kakkanad (3 prepared)", Prepared
 * Cheques grid, "Transfer To Branch"). Dumps, for each cheque tab: the tab
 * button text + the list heading after the click, then the heading, selects
 * and buttons of the form its "+" opens.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title, .page-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60),
      activeTab: [...document.querySelectorAll('button, [role=tab]')].filter(vis).filter((b) => /active|selected/.test(b.className) || b.getAttribute('aria-selected') === 'true').map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40),
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}`; }),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40 && !/^(Bank Transfer|Bank Transfer Accept|Cheque Inward|Cheque Request|ChequePrepare|Cheque Prepare|ChequeTransfer|Cheque Transfer|Cheque Accept|ChequeDelivery|Cheque Delivery|Setup|Operations|Bank Deposit|Account Receivable|Cash Management|Cash Counter Denomination|Bank Management|Accounts Payable)$/.test(t)),
      text: (document.querySelector('.main-content, .page-content, main') || document.body).innerText.replace(/\s+/g, ' ').replace(/^.*?ChequeDelivery /, '').slice(0, 400),
    };
  });
  console.log(`${label}: ${JSON.stringify(info)}`);
  return info;
}

test('PROBE cheque tabs and their Add forms at Cochin', async ({ loginPage, accountsPayableCheque: ap, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Cochin' });
  page.on('request', (q) => { if (/sioniq\/Cheque(Prepare|Transfer)\//i.test(q.url())) console.log(`  API ${q.method()} ${q.url().split('/sioniq/')[1].split('?')[0]}`); });
  await ap.goto('/fin/bank-management-setup');
  await ap.waitForIdle();
  await ap.settle(3_000);
  const tabs = await page.locator('button').locator('visible=true').allInnerTexts();
  console.log(`TAB BUTTONS: ${JSON.stringify(tabs.map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /cheque|transfer/i.test(t)))}`);
  for (const name of ['Cheque Prepare', 'Cheque Transfer']) {
    await ap.goto('/fin/bank-management-setup');
    await ap.waitForIdle();
    await ap.settle(2_000);
    const btn = ap.textButton(name);
    console.log(`"${name}" matches ${await page.locator('button').filter({ hasText: new RegExp(`^\\s*${name.split(/\s+/).join('\\s*')}\\s*$`, 'i') }).locator('visible=true').count()} visible button(s): ${JSON.stringify(await page.locator('button').filter({ hasText: new RegExp(`^\\s*${name.split(/\s+/).join('\\s*')}\\s*$`, 'i') }).locator('visible=true').allInnerTexts())}`);
    await btn.click({ timeout: 30_000 });
    await ap.waitForIdle();
    await ap.waitForSpinner().catch(() => {});
    await ap.settle(3_000);
    await dump(page, `after tab "${name}" (list)`);
    await page.screenshot({ path: `test-results/adhoc/probe-tab-${name.replace(/\W+/g, '-')}-list.png` });
    await page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: 30_000 });
    await ap.waitForIdle();
    await ap.settle(3_000);
    await dump(page, `after tab "${name}" + Add`);
    await page.screenshot({ path: `test-results/adhoc/probe-tab-${name.replace(/\W+/g, '-')}-form.png` });
  }
});
