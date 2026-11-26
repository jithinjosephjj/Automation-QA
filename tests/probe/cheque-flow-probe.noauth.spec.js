const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026, saves nothing): the cheque chain's screens at
 * the Kakkanad login.
 *
 *   Accounts Payable /fin/add-accounts-payable  Payment Configuration -> Submit -> payment form
 *   Bank Management  /fin/bank-management-setup  button-tabs Cheque Request | Cheque Prepare | Cheque Transfer (+ Inward / Accept / Delivery)
 *
 * Test 1: Payment For = Vendor, Sub Transaction Type = Advance Payment,
 * vendor -> Submit, then dumps the payment form with every select's options
 * (looking for the Cheque payment mode and what it reveals). No save.
 * Test 2: every cheque button-tab: list, headers, rows, Add form + options.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}${ng?.classList.contains('ng-invalid') ? ' (invalid)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}${i.classList.contains('ng-invalid') ? ' (invalid)' : ''}`).slice(0, 60),
      checks: [...document.querySelectorAll('input[type=checkbox], input[type=radio], .form-switch input, [role=switch]')].filter((c) => c.offsetParent && !c.closest('table')).map((c) => `${c.type}:${c.getAttribute('formcontrolname') || c.id || ''}:${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 8),
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title, .page-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 50),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 80),
      dialog: [...document.querySelectorAll('.modal, [role=dialog], ngb-modal-window, .offcanvas')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 800)).slice(0, 2),
      text: (document.querySelector('.main-content, .page-content, main') || document.body).innerText.replace(/\s+/g, ' ').trim().replace(/^.*?Sioniq QA POWERED BY © 2026 /, '').slice(0, 1800),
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
  for (const s of info.selects) { const c = s.split(' ')[0]; if (c && c !== '?' && !skip.test(c) && !seen.has(c) && !/\(ro\)/.test(s)) { seen.add(c); await options(page, c); } }
}
function watchApi(page, label) {
  const seen = new Set();
  page.on('request', (q) => {
    const u = q.url();
    if (/\.(js|css|png|jpg|svg|woff2?|ico|json|map)(\?|$)/i.test(u) || /KeepAlive|Translation|GetMenu|Notification|google|gstatic|ViewTableSettings|ShortCutKey/i.test(u)) return;
    if (!['GET', 'POST', 'PUT'].includes(q.method())) return;
    const key = `${q.method()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    const post = q.method() !== 'GET' ? ` body=${(q.postData() || '').slice(0, 400)}` : '';
    console.log(`  API[${label}] ${key}${post}`);
  });
  page.on('response', async (r) => {
    const u = r.url();
    if (!/Cheque|Payable|Vendor|PaymentMode|BankAccount|Bank\//i.test(u) || /KeepAlive|Translation|\.js|html/i.test(u)) return;
    const b = await r.text().catch(() => '');
    console.log(`  RESP[${label}] ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${b.slice(0, 700)}`);
  });
}
async function clickAdd(page, base) {
  await base.waitForSpinner();
  const add = page.locator('button:has(i.ri-add-fill)').locator('visible=true').first();
  if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) { await add.click({ timeout: 60_000 }); return true; }
  console.log('  no Add button found');
  return false;
}
async function buttonTab(page, base, name) {
  const b = page.locator('button').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).locator('visible=true').first();
  if (!(await b.isVisible({ timeout: 5_000 }).catch(() => false))) { console.log(`  button-tab "${name}" not found`); return false; }
  await b.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
  return true;
}
async function openBankMgmt(base) {
  await base.goto('/fin/bank-management-setup');
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
}

test('PROBE accounts payable advance payment form (no save)', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'ap');
  const base = logisticsSales;
  await base.goto('/fin/add-accounts-payable');
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);

  await base.pick('masterDataValueID_PayeeType', 'Vendor', { exact: true });
  await base.settle(2_000);
  await base.pick('transactionSubTypeID', 'Advance Payment', { exact: true });
  await base.settle(2_000);
  let info = await dump(page, 'AP after Vendor + Advance Payment');
  await options(page, 'vendorCategoryID');
  // the category list depends on Payment For; pick the first category then look for our vendors
  const cats = await options(page, 'vendorCategoryID');
  if (cats.length && !/No items/i.test(cats[0])) {
    await base.pick('vendorCategoryID', cats[0], { exact: true });
    await base.settle(2_000);
  }
  const vend = await options(page, 'vendorID');
  for (const name of ['Coral Jewelry', 'RAJA']) {
    const ok = await base.pick('vendorID', name, { search: true }).then(() => true).catch((e) => { console.log(`  pick vendor ${name}: ${String(e).split('\n')[0].slice(0, 150)}`); return false; });
    if (ok) break;
  }
  await base.settle(2_000);
  info = await dump(page, 'AP configured');
  await page.screenshot({ path: 'test-results/adhoc/probe-ap-configured.png', fullPage: true });

  await page.locator('button').filter({ hasText: /^\s*Submit\s*$/ }).locator('visible=true').first().click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(4_000);
  info = await dump(page, 'AP payment form');
  await page.screenshot({ path: 'test-results/adhoc/probe-ap-payment-form.png', fullPage: true });
  await allOptions(page, info);

  // pick whatever looks like the payment mode -> Cheque, dump what it reveals
  const modeCtl = (info.selects.map((s) => s.split(' ')[0]).find((c) => /paymentMode|payMode|mode/i.test(c))) || null;
  console.log(`  payment-mode-like control: ${modeCtl}`);
  if (modeCtl) {
    const opts = await options(page, modeCtl);
    const cheque = opts.find((o) => /cheque/i.test(o));
    if (cheque) {
      await base.pick(modeCtl, cheque, { exact: true });
      await base.waitForIdle();
      await base.settle(3_000);
      const after = await dump(page, `AP payment form after ${modeCtl}=${cheque}`);
      await page.screenshot({ path: 'test-results/adhoc/probe-ap-cheque-mode.png', fullPage: true });
      await allOptions(page, after, new RegExp(`^${modeCtl}$`));
    }
  }
  // any "Add" row buttons on the payment form? (payment entries grid)
  const addLike = await page.locator('button').filter({ hasText: /Add/i }).locator('visible=true').allTextContents().catch(() => []);
  console.log(`  add-like buttons: ${JSON.stringify(addLike)}`);
});

test('PROBE bank management cheque tabs', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(900_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'bank');
  const base = logisticsSales;
  for (const t of ['Cheque Inward', 'Cheque Request', 'Cheque Prepare', 'Cheque Transfer', 'Cheque Accept', 'Cheque Delivery']) {
    await openBankMgmt(base);
    if (!(await buttonTab(page, base, t))) continue;
    const info = await dump(page, `BM ${t} list`);
    await page.screenshot({ path: `test-results/adhoc/probe-bm-${t.replace(/\W+/g, '-')}.png`, fullPage: true });
    await allOptions(page, info);
    // widen the date range to see older rows: click the date bar's "All"-like control if there is one - else just note the filter
    if (await clickAdd(page, base)) {
      await base.waitForIdle();
      await base.waitForSpinner().catch(() => {});
      await base.settle(3_000);
      const form = await dump(page, `BM ${t} ADD form`);
      await page.screenshot({ path: `test-results/adhoc/probe-bm-${t.replace(/\W+/g, '-')}-form.png`, fullPage: true });
      await allOptions(page, form);
      // first option of the first empty select, to see the cascade
      for (const s of form.selects) {
        const c = s.split(' ')[0];
        if (c === '?' || /\(ro\)/.test(s) || !/\(empty\)/.test(s)) continue;
        const opts = await options(page, c);
        if (opts.length && !/No items|Type to search/i.test(opts[0])) {
          await base.pick(c, opts[0], { exact: true }).catch((e) => console.log(`  pick ${c}: ${String(e).split('\n')[0].slice(0, 120)}`));
          await base.waitForIdle();
          await base.settle(3_000);
          const after = await dump(page, `BM ${t} ADD form after ${c}=${opts[0]}`);
          await allOptions(page, after, new RegExp(`^${c}$`));
          break;
        }
      }
      await page.screenshot({ path: `test-results/adhoc/probe-bm-${t.replace(/\W+/g, '-')}-form2.png`, fullPage: true });
    }
  }
});
