const { test } = require('../../fixtures/test-fixtures');
const sessionCache = require('../../utils/session-cache');

/**
 * READ-ONLY probe (18-11-2026, saves nothing): the screens behind the new
 * rate-fix / unregistered-purchase chains, at the Kakkanad login.
 *
 *   Rate Fix            /prc/vendor-rate-fix-setup   button-tabs Vendor | Bullion | Invoice Generation
 *   B2B Vendor Rate Fix /sls/view-b2b-vendor-rate-fix
 *   Unregister Purchase /pos/view-unregister-purchase (list, Entry Mode "Estimation" rows)
 *                       /pos/app-unregister-purchase  (add form)
 *
 * Dumps each ADD form (every select with its options, every input, grid,
 * buttons) before and after the vendor / customer pick, plus every API call.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}${ng?.classList.contains('ng-invalid') ? ' (invalid)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}${i.classList.contains('ng-invalid') ? ' (invalid)' : ''}`).slice(0, 60),
      checks: [...document.querySelectorAll('input[type=checkbox], .form-switch input, [role=switch]')].filter((c) => c.offsetParent && !c.closest('table')).map((c) => `${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 6),
      summary: [...document.querySelectorAll('app-summary, .summary, [class*="summary"]')].filter(vis).map((s) => s.innerText.replace(/\s+/g, ' ').trim().slice(0, 1200)).slice(0, 1).join(''),
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title, .page-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 50),
      tabs: [...document.querySelectorAll('[role=tab]')].filter(vis).map((t) => t.textContent.trim()).filter(Boolean),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 80),
      dialog: [...document.querySelectorAll('.modal, [role=dialog], ngb-modal-window, .offcanvas')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 500)).slice(0, 2),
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
  await page.waitForTimeout(2_500);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
async function allOptions(page, info, skip = /^$/) {
  for (const s of info.selects) { const c = s.split(' ')[0]; if (c && c !== '?' && !skip.test(c)) await options(page, c); }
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
    if (!/Pending|Unfix|RateFix|Unregister|GetAll|Vendor/i.test(u) || /KeepAlive|Translation|\.js/i.test(u)) return;
    const b = await r.text().catch(() => '');
    console.log(`  RESP[${label}] ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${b.slice(0, 500)}`);
  });
}
async function clickAdd(page, base) {
  await base.waitForSpinner();
  const add = page.locator('button:has(i.ri-add-fill)').locator('visible=true').first();
  if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) { await add.click({ timeout: 60_000 }); return true; }
  console.log('  no Add button found');
  return false;
}
async function pickFirstVendorLike(page, base, info, names) {
  for (const s of info.selects) {
    const c = s.split(' ')[0];
    if (!/vendor|customer|b2b|supplier/i.test(s)) continue;
    for (const name of names) {
      const ok = await base.pick(c, name, { search: true }).then(() => true).catch((e) => { console.log(`  pick ${c} ${name}: ${String(e).split('\n')[0].slice(0, 150)}`); return false; });
      if (ok) { console.log(`  picked ${c} = ${name}`); return c; }
    }
  }
  return null;
}
async function buttonTab(page, base, name) {
  const b = page.locator('button').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).locator('visible=true').first();
  if (!(await b.isVisible({ timeout: 5_000 }).catch(() => false))) { console.log(`  button-tab "${name}" not found`); return false; }
  await b.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.settle(3_000);
  return true;
}

test('PROBE rate fix vendor tab', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(420_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'ratefix');
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await buttonTab(page, logisticsSales, 'Vendor');
  await dump(page, 'RATE FIX Vendor list');
  if (await clickAdd(page, logisticsSales)) {
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const empty = await dump(page, 'RATE FIX Vendor form (empty)');
    await allOptions(page, empty);
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-vendor-form.png', fullPage: true });
    const v = await pickFirstVendorLike(page, logisticsSales, empty, ['Coral Jewelry', 'RAJA']);
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const after = await dump(page, 'RATE FIX Vendor form after vendor');
    await allOptions(page, after, new RegExp(`^${v}$`));
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-vendor-after.png', fullPage: true });
    // the remaining selects: first option each, to see what they reveal (no save)
    for (const s of after.selects) {
      const c = s.split(' ')[0];
      if (c === v || c === '?' || /\(ro\)/.test(s) || !/\(empty\)/.test(s)) continue;
      const opts = await options(page, c);
      if (opts.length && !/No items/i.test(opts[0])) {
        await logisticsSales.pick(c, opts[0], { exact: true }).catch((e) => console.log(`  pick ${c}: ${String(e).split('\n')[0].slice(0, 120)}`));
        await logisticsSales.settle(3_000);
        await dump(page, `RATE FIX Vendor form after ${c}=${opts[0]}`);
      }
    }
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-vendor-filled.png', fullPage: true });
    // second vendor, for the pending list
    if (v) {
      await logisticsSales.pick(v, 'RAJA', { search: true }).catch(() => {});
      await logisticsSales.settle(3_000);
      await dump(page, 'RATE FIX Vendor form with RAJA');
    }
  }
});

test('PROBE rate fix bullion + invoice generation tabs', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(420_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'bullionfix');
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await buttonTab(page, logisticsSales, 'Bullion');
  await dump(page, 'RATE FIX Bullion list');
  if (await clickAdd(page, logisticsSales)) {
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const empty = await dump(page, 'RATE FIX Bullion form (empty)');
    await allOptions(page, empty);
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-bullion-form.png', fullPage: true });
    const v = await pickFirstVendorLike(page, logisticsSales, empty, ['RAJA', 'Coral Jewelry']);
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const after = await dump(page, 'RATE FIX Bullion form after vendor');
    await allOptions(page, after, new RegExp(`^${v}$`));
    for (const s of after.selects) {
      const c = s.split(' ')[0];
      if (c === v || c === '?' || /\(ro\)/.test(s) || !/\(empty\)/.test(s)) continue;
      const opts = await options(page, c);
      if (opts.length && !/No items/i.test(opts[0])) {
        await logisticsSales.pick(c, opts[0], { exact: true }).catch((e) => console.log(`  pick ${c}: ${String(e).split('\n')[0].slice(0, 120)}`));
        await logisticsSales.settle(3_000);
        await dump(page, `RATE FIX Bullion form after ${c}=${opts[0]}`);
      }
    }
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-bullion-filled.png', fullPage: true });
  }
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await buttonTab(page, logisticsSales, 'Invoice Generation');
  await dump(page, 'RATE FIX Invoice Generation list');
  if (await clickAdd(page, logisticsSales)) {
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const empty = await dump(page, 'RATE FIX Invoice Generation form (empty)');
    await allOptions(page, empty);
    await page.screenshot({ path: 'test-results/adhoc/probe-ratefix-invgen-form.png', fullPage: true });
  }
});

test('PROBE b2b vendor rate fix', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(420_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'b2bratefix');
  await logisticsSales.goto('/sls/view-b2b-vendor-rate-fix');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await dump(page, 'B2B RATE FIX list');
  if (await clickAdd(page, logisticsSales)) {
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const empty = await dump(page, 'B2B RATE FIX form (empty)');
    await allOptions(page, empty);
    await page.screenshot({ path: 'test-results/adhoc/probe-b2bratefix-form.png', fullPage: true });
    // type-like selects first (first option), then the customer
    for (const s of empty.selects) {
      const c = s.split(' ')[0];
      if (/type|mode|source/i.test(s) && !/vendor|customer/i.test(s)) {
        const opts = await options(page, c);
        if (opts[0] && !/No items/i.test(opts[0])) await logisticsSales.pick(c, opts[0], { exact: true }).catch(() => {});
        await logisticsSales.settle(2_000);
      }
    }
    const v = await pickFirstVendorLike(page, logisticsSales, empty, ['Luxurio', 'RAJA', 'Coral Jewelry']);
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const after = await dump(page, 'B2B RATE FIX form after customer');
    await allOptions(page, after, new RegExp(`^${v}$`));
    await page.screenshot({ path: 'test-results/adhoc/probe-b2bratefix-after-customer.png', fullPage: true });
    for (const s of after.selects) {
      const c = s.split(' ')[0];
      if (c === v || c === '?' || /\(ro\)/.test(s) || !/\(empty\)/.test(s)) continue;
      const opts = await options(page, c);
      if (opts.length && !/No items/i.test(opts[0])) {
        await logisticsSales.pick(c, opts[0], { exact: true }).catch((e) => console.log(`  pick ${c}: ${String(e).split('\n')[0].slice(0, 120)}`));
        await logisticsSales.settle(3_000);
        await dump(page, `B2B RATE FIX form after ${c}=${opts[0]}`);
      }
    }
    // the other values of every type-like select: what each reveals
    for (const s of empty.selects) {
      const c = s.split(' ')[0];
      if (!/type|mode|source/i.test(s) || /vendor|customer/i.test(s)) continue;
      const opts = await options(page, c);
      for (const o of opts.slice(1, 6)) {
        await logisticsSales.pick(c, o, { exact: true }).catch(() => {});
        await logisticsSales.settle(3_000);
        await dump(page, `B2B RATE FIX form with ${c}=${o}`);
      }
    }
    await page.screenshot({ path: 'test-results/adhoc/probe-b2bratefix-filled.png', fullPage: true });
  }
});

test('PROBE unregister purchase', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(420_000);
  // POS forms open their "+" only on a session that went through the login FORM
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', 'Kakkanad');
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'unreg');
  await logisticsSales.goto('/pos/view-unregister-purchase');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await dump(page, 'UNREGISTER PURCHASE list');
  const added = await clickAdd(page, logisticsSales);
  await logisticsSales.waitForIdle();
  await logisticsSales.settle(3_000);
  const form = await dump(page, `UNREGISTER PURCHASE after Add (clicked=${added})`);
  await allOptions(page, form);
  await page.screenshot({ path: 'test-results/adhoc/probe-unreg-form.png', fullPage: true });
  if (!/app-unregister-purchase/.test(form.url)) {
    await logisticsSales.goto('/pos/app-unregister-purchase');
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    const direct = await dump(page, 'UNREGISTER PURCHASE direct add route');
    await allOptions(page, direct);
    await page.screenshot({ path: 'test-results/adhoc/probe-unreg-form2.png', fullPage: true });
  }
  const now = await dump(page, 'UNREGISTER PURCHASE form (current)');
  for (const s of now.selects) {
    const c = s.split(' ')[0];
    if (!/entry|type|mode|source/i.test(s)) continue;
    const opts = await options(page, c);
    for (const o of opts.slice(0, 4)) {
      await logisticsSales.pick(c, o, { exact: true }).catch(() => {});
      await logisticsSales.settle(3_000);
      const d = await dump(page, `UNREGISTER PURCHASE form with ${c}=${o}`);
      await allOptions(page, d, new RegExp(`^${c}$`));
    }
  }
  await page.screenshot({ path: 'test-results/adhoc/probe-unreg-filled.png', fullPage: true });
  // the Estimations page's "Unregistered Purchase Estimation" tab (the list's Entry Mode is "Estimation")
  await logisticsSales.goto('/pos/app-order-estimation-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  const est = await dump(page, 'ESTIMATIONS page');
  const unregTab = page.getByRole('tab', { name: /Unregister/i }).locator('visible=true').first();
  if (await unregTab.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await unregTab.click({ timeout: 60_000 });
    await logisticsSales.waitForIdle();
    await logisticsSales.settle(3_000);
    await dump(page, 'UNREGISTERED PURCHASE ESTIMATION list');
    if (await clickAdd(page, logisticsSales)) {
      await logisticsSales.waitForIdle();
      await logisticsSales.settle(3_000);
      const f = await dump(page, 'UNREGISTERED PURCHASE ESTIMATION form (empty)');
      await allOptions(page, f);
      await page.screenshot({ path: 'test-results/adhoc/probe-unreg-estimation-form.png', fullPage: true });
    }
  } else {
    console.log(`  no Unregistered Purchase Estimation tab; tabs ${JSON.stringify(est.tabs)}`);
  }
});
