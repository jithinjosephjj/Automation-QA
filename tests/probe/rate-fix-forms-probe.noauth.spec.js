const { test } = require('../../fixtures/test-fixtures');
const sessionCache = require('../../utils/session-cache');

/**
 * READ-ONLY probe (18-11-2026, saves nothing) - second pass after
 * rate-fix-screens-probe: the forms PAST their first picks.
 *
 *   Rate Fix > Vendor tab:  Sub Transaction Type GRN -> Conversion Type -> vendor /
 *                           group category / RC number lists -> GRN records grid + rate inputs
 *   Rate Fix > Bullion Vendor tab, > Vendor Rate Fix Invoice Generation tab: the same walk
 *   Unregister Purchase:    customer by mobile, every header select's options, Jewellery
 *                           Item Type -> item entry fields -> Payment dialog (closed again)
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}${ng?.classList.contains('ng-invalid') ? ' (invalid)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}${i.classList.contains('ng-invalid') ? ' (invalid)' : ''}`).slice(0, 70),
      checks: [...document.querySelectorAll('input[type=checkbox], .form-switch input, [role=switch]')].filter((c) => c.offsetParent).map((c) => `${(c.closest('label') || c.closest('tr') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`).slice(0, 20),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 6),
      summary: [...document.querySelectorAll('app-summary, .summary, [class*="summary"]')].filter(vis).map((s) => s.innerText.replace(/\s+/g, ' ').trim().slice(0, 800)).slice(0, 1).join(''),
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60).slice(0, 30),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 50 && !/^\[icon ri-arrow/.test(t)),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 80),
      dialog: [...document.querySelectorAll('.modal, [role=dialog], ngb-modal-window, .offcanvas')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 900)).slice(0, 2),
      alerts: [...document.querySelectorAll('.toast, .toast-message, [role=alert], .alert, .invalid-feedback, .text-danger')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 200)).filter(Boolean).slice(0, 6),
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
  let opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  if (opts.length === 1 && /Type to search/i.test(opts[0])) {
    await host.locator('input[role="combobox"]').fill('a').catch(() => {});
    await page.waitForTimeout(2_500);
    opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
    opts.unshift('(typed "a")');
  }
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 40))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
async function allOptions(page, info, skip = /^$/) {
  for (const s of info.selects) { const c = s.split(' ')[0]; if (c && c !== '?' && c !== 'undefined' && !skip.test(c) && !/\(ro\)/.test(s)) await options(page, c); }
}
function watchApi(page, label) {
  const seen = new Set();
  page.on('request', (q) => {
    const u = q.url();
    if (!/\/sioniq\//.test(u) || /KeepAlive|Translation|GetMenu|Notification|MasterDataValueByMasterDataValueID|ViewTableSettings|ShortCut|DateRangePresets/i.test(u)) return;
    const key = `${q.method()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    const post = q.method() !== 'GET' ? ` body=${(q.postData() || '').slice(0, 400)}` : '';
    console.log(`  API[${label}] ${key}${post}`);
  });
  page.on('response', async (r) => {
    const u = r.url();
    if (!/RateFix|Unregister|GetVendor|Bullion|CustomerPurchase|PurchaseType|Employee|Payment/i.test(u) || /KeepAlive|Translation|\.js|Address/i.test(u)) return;
    const b = await r.text().catch(() => '');
    console.log(`  RESP[${label}] ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${b.slice(0, 600)}`);
  });
}
async function clickAdd(page, base) {
  await base.waitForSpinner();
  const add = page.locator('button:has(i.ri-add-fill)').locator('visible=true').first();
  await add.waitFor({ state: 'visible', timeout: 60_000 });
  await add.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.settle(3_000);
}
async function roleTab(page, base, name) {
  const t = page.getByRole('tab', { name }).locator('visible=true').first();
  await t.waitFor({ state: 'visible', timeout: 60_000 });
  await t.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.settle(3_000);
}
async function pickLog(base, ctl, value, opts = {}) {
  return base.pick(ctl, value, opts).then(() => { console.log(`  picked ${ctl} = ${value}`); return true; })
    .catch((e) => { console.log(`  pick ${ctl} "${value}": ${String(e).split('\n')[0].slice(0, 160)}`); return false; });
}

async function walkRateFixForm(page, base, label, { vendors, subType = 'GRN' }) {
  const empty = await dump(page, `${label} form (empty)`);
  await allOptions(page, empty);
  for (const [i, s] of empty.selects.entries()) {
    const c = s.split(' ')[0];
    if (/transactionSubType/i.test(c)) { await pickLog(base, c, subType, { exact: true }); break; }
    if (i > 2) break;
  }
  await base.settle(2_500);
  let now = await dump(page, `${label} after sub type ${subType}`);
  // conversion type (first option), then the vendor
  for (const s of now.selects) {
    const c = s.split(' ')[0];
    if (/conversion/i.test(c) && /\(empty\)/.test(s)) {
      const o = await options(page, c);
      if (o[0] && !/No items/i.test(o[0])) await pickLog(base, c, o[0], { exact: true });
      await base.settle(2_500);
    }
  }
  now = await dump(page, `${label} after conversion type`);
  await allOptions(page, now, /transactionSubType|conversion/i);
  const vendorCtl = (now.selects.map((s) => s.split(' ')[0]).find((c) => /vendor|customer|supplier/i.test(c))) || null;
  if (!vendorCtl) { console.log(`  ${label}: no vendor select on the form`); return; }
  let picked = null;
  for (const v of vendors) { if (await pickLog(base, vendorCtl, v, { search: true })) { picked = v; break; } }
  await base.waitForIdle();
  await base.settle(3_000);
  now = await dump(page, `${label} after vendor ${picked}`);
  await allOptions(page, now, new RegExp(`transactionSubType|conversion|${vendorCtl}`, 'i'));
  // the rest: first option each (group category, RC / RF number ...)
  for (let round = 0; round < 4; round++) {
    const cur = await dump(page, `${label} fill round ${round}`);
    const next = cur.selects.find((s) => /\(empty\)/.test(s) && !/\(ro\)/.test(s) && !new RegExp(`transactionSubType|conversion|${vendorCtl}`, 'i').test(s.split(' ')[0]));
    if (!next) break;
    const c = next.split(' ')[0];
    const o = await options(page, c);
    const first = o.find((x) => !/No items|Type to search|typed/i.test(x));
    if (!first) { console.log(`  ${label}: "${c}" offers nothing`); break; }
    await pickLog(base, c, first, { exact: true, search: /typed/.test(o[0]) });
    await base.waitForIdle();
    await base.settle(3_000);
  }
  const filled = await dump(page, `${label} filled`);
  console.log(`  ${label}: invalid now ${JSON.stringify(await base.invalidControls())}`);
  // tick the first grid row if the grid has unchecked rows, and see what the rate inputs do
  const rowBox = page.locator('tbody tr').locator('visible=true').first().getByRole('checkbox').first();
  if (await rowBox.isVisible({ timeout: 2_000 }).catch(() => false) && !(await rowBox.isChecked().catch(() => true))) {
    await rowBox.click({ force: true }).catch(() => {});
    await base.settle(2_500);
    await dump(page, `${label} after ticking the first grid row`);
  }
  const rate = page.locator('input[id*="Rate" i], input[formcontrolname*="rate" i], input[id*="rate" i]').locator('visible=true').filter({ hasNot: page.locator('[readonly]') }).first();
  if (await rate.isVisible({ timeout: 2_000 }).catch(() => false) && !(await rate.isDisabled().catch(() => true))) {
    await rate.fill('7000');
    await rate.blur();
    await base.settle(3_000);
    await dump(page, `${label} after rate 7000`);
    console.log(`  ${label}: invalid after rate ${JSON.stringify(await base.invalidControls())}`);
  }
  return filled;
}

test('PROBE rate fix Vendor tab form', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(480_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'vendorfix');
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await roleTab(page, logisticsSales, 'Vendor');
  await clickAdd(page, logisticsSales);
  await walkRateFixForm(page, logisticsSales, 'VENDOR FIX', { vendors: ['Coral Jewelry', 'RAJA', 'Luxurio'] });
  await page.screenshot({ path: 'test-results/adhoc/probe-vendorfix-filled.png', fullPage: true });
  // Cancel - never save
  await page.getByRole('button', { name: 'Cancel' }).locator('visible=true').first().click({ timeout: 5_000 }).catch(() => {});
});

test('PROBE rate fix Bullion Vendor tab form', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(480_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'bullionfix');
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await roleTab(page, logisticsSales, 'Bullion Vendor');
  await dump(page, 'BULLION FIX list');
  await clickAdd(page, logisticsSales);
  await walkRateFixForm(page, logisticsSales, 'BULLION FIX', { vendors: ['RAJA', 'Coral Jewelry', 'Luxurio'] });
  await page.screenshot({ path: 'test-results/adhoc/probe-bullionfix-filled.png', fullPage: true });
  await page.getByRole('button', { name: 'Cancel' }).locator('visible=true').first().click({ timeout: 5_000 }).catch(() => {});
});

test('PROBE rate fix Invoice Generation tab form', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(480_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'invgen');
  await logisticsSales.goto('/prc/vendor-rate-fix-setup');
  await logisticsSales.waitForIdle();
  await logisticsSales.waitForSpinner();
  await logisticsSales.settle(3_000);
  await roleTab(page, logisticsSales, 'Vendor Rate Fix Invoice Generation');
  await dump(page, 'INVGEN list');
  await clickAdd(page, logisticsSales);
  await walkRateFixForm(page, logisticsSales, 'INVGEN', { vendors: ['Coral Jewelry', 'RAJA', 'Celestia Jewels'] });
  await page.screenshot({ path: 'test-results/adhoc/probe-invgen-filled.png', fullPage: true });
  await page.getByRole('button', { name: 'Cancel' }).locator('visible=true').first().click({ timeout: 5_000 }).catch(() => {});
});

test('PROBE unregister purchase form', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(480_000);
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', 'Kakkanad');
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'unreg');
  const base = logisticsSales;
  // the POS list pages keep hidden filter selects with the form's controlnames - only the visible one counts
  base.select = function (controlname) {
    return this.page.locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`).locator('visible=true').first();
  };
  await base.goto('/pos/view-unregister-purchase');
  await base.waitForIdle();
  await base.waitForSpinner();
  await base.settle(3_000);
  await clickAdd(page, base);
  const empty = await dump(page, 'UNREG form (empty)');
  await options(page, 'entryMode');
  await options(page, 'businessType');
  await options(page, 'rateEntryType');
  await options(page, 'salesmanEmployeeID');
  await options(page, 'jewelleryItemType');
  // customer by mobile number (an existing customer of the list: 8778894889)
  const mobile = page.locator('input[formcontrolname="mobileNumber"], input#mobileNumber, [controlname="mobileNumber"] input').locator('visible=true').first();
  await mobile.fill('8778894889');
  await mobile.press('Enter').catch(() => {});
  await mobile.blur().catch(() => {});
  await base.settle(3_000);
  await dump(page, 'UNREG after mobile');
  await options(page, 'customerID');
  await pickLog(base, 'customerID', 'Abhilash', { search: true });
  await base.settle(3_000);
  await dump(page, 'UNREG after customer');
  await options(page, 'businessType');
  await pickLog(base, 'businessType', 'Retail', { exact: true }).catch(() => {});
  await base.settle(2_000);
  const se = await options(page, 'salesmanEmployeeID');
  const seWanted = se.find((o) => /Chandu/i.test(o)) || se.find((o) => !/No items|Type/i.test(o));
  if (seWanted) await pickLog(base, 'salesmanEmployeeID', seWanted, { exact: true });
  await base.settle(2_000);
  await dump(page, 'UNREG after sales executive');
  const jit = await options(page, 'jewelleryItemType');
  const metal = jit.find((o) => /metal/i.test(o)) || jit[0];
  if (metal) await pickLog(base, 'jewelleryItemType', metal, { exact: true });
  await base.waitForIdle();
  await base.settle(3_000);
  const item = await dump(page, 'UNREG item entry after Jewellery Item Type');
  await allOptions(page, item, /entryMode|businessType|rateEntryType|salesmanEmployeeID|salesmanCode|customerID|jewelleryItemType|undefined/);
  // fill the item selects first-option (purchase type etc.) and weights, then look at the row + totals
  for (let round = 0; round < 6; round++) {
    const cur = await dump(page, `UNREG item fill round ${round}`);
    const next = cur.selects.find((s) => /\(empty\)/.test(s) && !/\(ro\)/.test(s) && !/entryMode|businessType|rateEntryType|salesmanEmployeeID|salesmanCode|customerID|jewelleryItemType|undefined|helper|supervisor/i.test(s.split(' ')[0]));
    if (!next) break;
    const c = next.split(' ')[0];
    const o = await options(page, c);
    const pref = o.find((x) => /Tendulkar|Gold|Ring|91\.6|22/i.test(x)) || o.find((x) => !/No items|Type to search|typed/i.test(x));
    if (!pref) { console.log(`  "${c}" offers nothing`); break; }
    await pickLog(base, c, pref, { exact: true, search: /typed/.test(o[0]) });
    await base.waitForIdle();
    await base.settle(2_500);
  }
  await dump(page, 'UNREG item selects filled');
  const inputs = page.locator('input:not([type=checkbox]):not([readonly]):not([disabled]):not([role=combobox])').locator('visible=true');
  console.log(`  UNREG editable inputs: ${JSON.stringify(await inputs.evaluateAll((els) => els.map((e) => `${e.getAttribute('formcontrolname') || e.id || e.placeholder || '-'}=${e.value}`)))}`);
  for (const [name, val] of [['noOfPcs', '1'], ['pcs', '1'], ['grossWeight', '10'], ['grossWt', '10'], ['purity', '91.6'], ['rate', '6000']]) {
    const inp = page.locator(`input[formcontrolname="${name}"], input#${name}, [controlname="${name}"] input`).locator('visible=true').first();
    if (await inp.count() && !(await inp.isDisabled().catch(() => true))) { await inp.fill(val); await inp.blur(); await base.settle(1_500); console.log(`  filled ${name}=${val}`); }
  }
  await dump(page, 'UNREG after weights');
  const addItem = page.getByRole('button', { name: /Add Item|Add$/i }).locator('visible=true').last();
  if (await addItem.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await addItem.click({ timeout: 10_000 }).catch(() => {});
    await base.settle(3_000);
    await dump(page, 'UNREG after Add Item');
  } else {
    console.log('  no Add Item button; buttons: ' + JSON.stringify((await dump(page, 'UNREG buttons')).buttons));
  }
  await page.screenshot({ path: 'test-results/adhoc/probe-unreg-item.png', fullPage: true });
  // the Payment dialog - opened and closed, nothing saved
  const pay = page.getByRole('button', { name: /^Payment$/i }).locator('visible=true').first();
  if (await pay.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await pay.click({ timeout: 10_000 }).catch(() => {});
    await base.settle(3_000);
    await dump(page, 'UNREG Payment dialog');
    await page.screenshot({ path: 'test-results/adhoc/probe-unreg-payment.png', fullPage: true });
    await page.keyboard.press('Escape').catch(() => {});
    const close = page.locator('.modal, [role=dialog], ngb-modal-window').locator('visible=true').last().getByRole('button', { name: /Close|Cancel/i }).last();
    if (await close.isVisible({ timeout: 1_000 }).catch(() => false)) await close.click().catch(() => {});
  }
  // Entry Mode = Estimation: what changes
  await pickLog(base, 'entryMode', 'Estimation', { exact: true });
  await base.settle(3_000);
  const est = await dump(page, 'UNREG Entry Mode Estimation');
  await allOptions(page, est, /entryMode|undefined/);
});
