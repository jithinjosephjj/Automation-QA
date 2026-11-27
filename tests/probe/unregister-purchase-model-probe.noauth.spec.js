const { test } = require('../../fixtures/test-fixtures');
const sessionCache = require('../../utils/session-cache');

/**
 * READ-ONLY probe (27-11-2026, saves nothing): the Unregistered Purchase
 * metal item form gained a "Model" select (Group Category / Category / Model
 * / Pieces / Gross Weight ...) where the Sub Category used to be. Dumps the
 * Metal Details selects with their controlnames and options, for Category
 * "Ring" and every other category, looking for "Tendulkar".
 */
async function dumpSelects(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}`; });
  });
  console.log(`${label}: ${JSON.stringify(info)}`);
  return info;
}
async function options(page, base, ctl) {
  const host = base.select(ctl);
  if (!(await host.count())) { console.log(`  OPTIONS ${ctl}: (absent)`); return []; }
  if (await page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(2_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 40))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

test('PROBE unregistered purchase metal item form (Model select)', async ({ loginPage, unregisteredPurchase: up, page }) => {
  test.setTimeout(600_000);
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', 'Kakkanad');
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  page.on('request', (q) => { if (/UnregisterPurchase|Article|Model|SubCategory|Category/i.test(q.url()) && !/Get.*Pagination$/i.test(q.url()) && q.method() !== 'GET') console.log(`  API ${q.method()} ${q.url().split('/sioniq/')[1]?.split('?')[0]} ${(q.postData() || '').slice(0, 200)}`); else if (/Article|Model|SubCategory|Category|Resolved/i.test(q.url()) && q.method() === 'GET') console.log(`  API GET ${q.url().split('/sioniq/')[1]?.slice(0, 160)}`); });
  await up.open();
  await up.openAddForm();
  // the customer registered by TC-URP-01 (state file) or any existing one
  const st = require('../../utils/e2e-state').makeState('e2e-unregistered-purchase-state.json').readState();
  await up.fillEntryDetails({ mobile: st.customerMobile || '9750929918', customer: st.customerName || 'SioniqCustomersixty', businessType: 'Retail', salesExecutive: 'Chandu', entryMode: 'Direct', jewelleryItemType: 'Metal' });
  await up.pick('customerPurchaseMode', 'Customer Metal', { exact: true });
  await up.waitForIdle();
  await up.settle(2_000);
  await up.pick('customerPurchaseTypeID', 'OG', { exact: true });
  await up.waitForIdle();
  await up.settle(3_000);
  const sel = await dumpSelects(page, 'ITEM FORM after OG');
  await page.screenshot({ path: 'test-results/adhoc/probe-urp-item-form.png', fullPage: true });
  const ctls = sel.map((s) => s.split(' ')[0]).filter((c) => c !== '?');
  const catCtl = ctls.find((c) => /categor/i.test(c) && !/group|sub/i.test(c)) || ctls.find((c) => /categor/i.test(c));
  const modelCtl = ctls.find((c) => /model|article|subcategor|design/i.test(c));
  console.log(`  category control: ${catCtl}; model-like control: ${modelCtl}`);
  for (const c of ctls) if (/categor|model|article|design/i.test(c)) await options(page, up, c);
  if (catCtl) {
    const cats = await options(page, up, catCtl);
    for (const cat of cats.slice(0, 12)) {
      if (/No items/i.test(cat)) break;
      await up.pick(catCtl, cat, { exact: true }).catch((e) => console.log(`  pick ${cat}: ${String(e).split('\n')[0].slice(0, 100)}`));
      await up.waitForIdle();
      await up.settle(2_000);
      const after = await dumpSelects(page, `after category ${cat}`);
      const m = after.map((s) => s.split(' ')[0]).find((c) => /model|article|subcategor|design/i.test(c));
      if (m) {
        const opts = await options(page, up, m);
        if (opts.some((o) => /tendulkar/i.test(o))) { console.log(`  TENDULKAR found under category "${cat}" in ${m}`); }
      }
    }
  }
});
