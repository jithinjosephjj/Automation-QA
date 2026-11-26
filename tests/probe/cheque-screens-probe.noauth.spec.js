const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026, saves nothing): the Finance screens behind
 * the cheque chain, at the Kakkanad login.
 *
 *   Accounts Payable /fin/add-accounts-payable
 *   Bank Management  /fin/bank-management-setup
 *   Payment Mode     /fin/view-payment-mode
 *
 * Dumps every page (tabs, button-tabs, selects with options, inputs, grid,
 * buttons, dialogs), clicks each tab / button-tab and dumps again, opens the
 * Add form where one exists and dumps it with every select's options, plus
 * every API call.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}${ng?.classList.contains('ng-invalid') ? ' (invalid)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}${i.classList.contains('ng-invalid') ? ' (invalid)' : ''}`).slice(0, 60),
      checks: [...document.querySelectorAll('input[type=checkbox], input[type=radio], .form-switch input, [role=switch]')].filter((c) => c.offsetParent && !c.closest('table')).map((c) => `${c.type}:${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 8),
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title, .page-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 50),
      tabs: [...document.querySelectorAll('[role=tab], .nav-tabs a, .nav-tabs button, .nav-pills a, .nav-pills button, .btn-group button')].filter(vis).map((t) => t.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 80),
      dialog: [...document.querySelectorAll('.modal, [role=dialog], ngb-modal-window, .offcanvas')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 600)).slice(0, 2),
      text: (document.querySelector('.main-content, .page-content, main') || document.body).innerText.replace(/\s+/g, ' ').trim().slice(0, 1800),
    };
  });
  console.log(`${label}: ${JSON.stringify(info)}`);
  return info;
}
async function options(page, ctl) {
  const host = page.locator(`sioniq-ng-select[controlname="${ctl}"] ng-select, ng-select[formcontrolname="${ctl}"], ng-select#${ctl}`).locator('visible=true').first();
  if (!(await host.count())) { console.log(`  OPTIONS ${ctl}: (absent)`); return []; }
  if (await page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(2_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
async function allOptions(page, info, skip = /^$/) {
  const seen = new Set();
  for (const s of info.selects) { const c = s.split(' ')[0]; if (c && c !== '?' && !skip.test(c) && !seen.has(c)) { seen.add(c); await options(page, c); } }
}
function watchApi(page, label) {
  const seen = new Set();
  page.on('request', (q) => {
    const u = q.url();
    if (/\.(js|css|png|jpg|svg|woff2?|ico|json|map)(\?|$)/i.test(u) || /KeepAlive|Translation|GetMenu|Notification|google|gstatic/i.test(u)) return;
    if (!['GET', 'POST', 'PUT'].includes(q.method())) return;
    const key = `${q.method()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    const post = q.method() !== 'GET' ? ` body=${(q.postData() || '').slice(0, 300)}` : '';
    console.log(`  API[${label}] ${key}${post}`);
  });
  page.on('response', async (r) => {
    const u = r.url();
    if (!/Cheque|Payable|Bank|PaymentMode/i.test(u) || /KeepAlive|Translation|\.js/i.test(u)) return;
    const b = await r.text().catch(() => '');
    console.log(`  RESP[${label}] ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${b.slice(0, 600)}`);
  });
}
async function clickAdd(page, base) {
  await base.waitForSpinner();
  const add = page.locator('button:has(i.ri-add-fill)').locator('visible=true').first();
  if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) { await add.click({ timeout: 60_000 }); return true; }
  console.log('  no Add button found');
  return false;
}
async function clickTab(page, base, name) {
  const b = page.locator('[role=tab], .nav-tabs a, .nav-tabs button, .nav-pills a, .nav-pills button, .btn-group button, button').filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).locator('visible=true').first();
  if (!(await b.isVisible({ timeout: 5_000 }).catch(() => false))) { console.log(`  tab "${name}" not found`); return false; }
  await b.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.settle(3_000);
  return true;
}
async function visit(page, base, route, label) {
  await base.goto(route);
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
  const info = await dump(page, `${label} landing`);
  await page.screenshot({ path: `test-results/adhoc/probe-${label.replace(/\W+/g, '-')}-landing.png`, fullPage: true });
  return info;
}

test('PROBE accounts payable screens', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(900_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'ap');

  const ap = await visit(page, logisticsSales, '/fin/add-accounts-payable', 'AP');
  await allOptions(page, ap);
  // every tab / button-tab on the landing page
  const tabs = [...new Set(ap.tabs)];
  console.log(`AP tabs: ${JSON.stringify(tabs)}`);
  for (const t of tabs) {
    if (!(await clickTab(page, logisticsSales, t))) continue;
    const info = await dump(page, `AP tab ${t}`);
    await page.screenshot({ path: `test-results/adhoc/probe-AP-tab-${t.replace(/\W+/g, '-')}.png`, fullPage: true });
    await allOptions(page, info);
    if (await clickAdd(page, logisticsSales)) {
      await logisticsSales.waitForIdle();
      await logisticsSales.settle(3_000);
      const form = await dump(page, `AP tab ${t} ADD form`);
      await page.screenshot({ path: `test-results/adhoc/probe-AP-tab-${t.replace(/\W+/g, '-')}-form.png`, fullPage: true });
      await allOptions(page, form);
      // back to the list without saving
      await page.keyboard.press('Escape').catch(() => {});
      await logisticsSales.goto('/fin/add-accounts-payable');
      await logisticsSales.waitForIdle();
      await logisticsSales.waitForSpinner().catch(() => {});
      await logisticsSales.settle(2_000);
    }
  }
  if (!tabs.length && await clickAdd(page, logisticsSales)) {
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const form = await dump(page, 'AP ADD form');
    await page.screenshot({ path: 'test-results/adhoc/probe-AP-form.png', fullPage: true });
    await allOptions(page, form);
  }
});

test('PROBE bank management + payment mode screens', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'bank');
  const bm = await visit(page, logisticsSales, '/fin/bank-management-setup', 'BANKMGMT');
  await allOptions(page, bm);
  for (const t of [...new Set(bm.tabs)]) {
    if (!(await clickTab(page, logisticsSales, t))) continue;
    const info = await dump(page, `BANKMGMT tab ${t}`);
    await page.screenshot({ path: `test-results/adhoc/probe-BANKMGMT-tab-${t.replace(/\W+/g, '-')}.png`, fullPage: true });
    await allOptions(page, info);
  }
  const pm = await visit(page, logisticsSales, '/fin/view-payment-mode', 'PAYMODE');
  await allOptions(page, pm);
});
