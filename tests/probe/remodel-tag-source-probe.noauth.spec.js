const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (27-11-2026, saves nothing): the Remodel Issue and Remodel
 * Receipt forms at Kakkanad, looking for a TAG-wise stock source. Dumps the
 * Stock Source Type options after Remodel Type + Vendor, picks every
 * tag/barcode-like option and dumps what it reveals (selects with options,
 * inputs, grid headers / rows, buttons); then the receipt form's Receipt
 * Selection Type and Issue Stock Source Type options.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}`).slice(0, 40),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 200)).slice(0, 5),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 60),
      text: (document.querySelector('.main-content, .page-content, main') || document.body).innerText.replace(/\s+/g, ' ').replace(/^.*?Add new record/, '').slice(0, 900),
    };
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
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
async function optionsByLabel(page, label) {
  const sel = page.locator(`label:text-is("${label}")`).last().locator('xpath=following::ng-select[1]');
  if (!(await sel.count())) { console.log(`  OPTIONS [${label}]: (absent)`); return []; }
  await sel.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(2_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS [${label}]: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

test('PROBE remodel issue / receipt tag-wise source', async ({ loginPage, remodelWorkflow: rw, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  page.on('request', (q) => { if (/Remodel|StockSource|Tag|Barcode/i.test(q.url()) && !/\.(js|css)/.test(q.url())) console.log(`  API ${q.method()} ${q.url().split('/sioniq/')[1]?.split('?')[0]} ${(q.postData() || '').slice(0, 200)}`); });

  await rw.openTab('/inv/app-issue-list');
  await rw.clickVisibleAdd();
  await dump(page, 'ISSUE form empty');
  await options(page, rw, 'masterDataValueID_RemodelType');
  await rw.pick('masterDataValueID_RemodelType', 'Bangle size alteration', { exact: true });
  const vendors = await options(page, rw, 'vendorCatalogID');
  await rw.pick('vendorCatalogID', vendors.find((v) => /Luxurio/i.test(v)) || vendors[0], { exact: true });
  await rw.settle(1_500);
  const sources = await options(page, rw, 'masterDataValueID_StockSourceType');
  for (const src of sources) {
    if (/No items/i.test(src)) break;
    await rw.pick('masterDataValueID_StockSourceType', src, { exact: true });
    await rw.waitForIdle();
    await rw.settle(3_000);
    const info = await dump(page, `ISSUE after Stock Source "${src}"`);
    for (const s of info.selects) { const c = s.split(' ')[0]; if (c !== '?' && !/RemodelType|vendorCatalogID|StockSourceType/.test(c) && !/\(ro\)/.test(s)) await options(page, rw, c); }
    await page.screenshot({ path: `test-results/adhoc/probe-remodel-issue-${src.replace(/\W+/g, '-')}.png`, fullPage: true });
  }

  await rw.openTab('/inv/app-receipt-list');
  await rw.clickVisibleAdd();
  await dump(page, 'RECEIPT form empty');
  await rw.pick('vendorCatalogID', 'Luxurio', { exact: true }).catch(() => rw.pickByLabel('Vendor', 'Luxurio', { exact: true }));
  await rw.settle(2_000);
  await rw.pick('masterDataValueID_RemodelType', 'Bangle size alteration', { exact: true });
  await rw.settle(1_500);
  await optionsByLabel(page, 'Receipt Selection Type');
  const rst = page.locator('label:text-is("Receipt Selection Type")').last().locator('xpath=following::ng-select[1]');
  await rst.locator('.ng-select-container').click();
  await page.locator('.ng-dropdown-panel .ng-option').first().click();
  await rw.settle(2_000);
  await optionsByLabel(page, 'Issue Stock Source Type');
  await dump(page, 'RECEIPT after Receipt Selection Type');
  await page.screenshot({ path: 'test-results/adhoc/probe-remodel-receipt.png', fullPage: true });
});
