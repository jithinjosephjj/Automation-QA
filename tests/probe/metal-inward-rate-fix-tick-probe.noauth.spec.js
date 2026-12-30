const { test } = require('../../fixtures/test-fixtures');
const { uniqueRef } = require('../../utils/unique');

/**
 * Probe (30-12-2026, SAVES one metal inward per run): what the Metal Inward
 * "Rate Fix" checkbox means for the Rate Fix screen (Vendor tab, Sub
 * Transaction Type UnFixInvoice), and the fields of that form. The rate fix
 * itself is never submitted. RATE_FIX=0 saves the inward unticked.
 */
test('PROBE metal inward Rate Fix checkbox vs UnFixInvoice list', async ({ loginPage, metalInward, rateFix, page }) => {
  test.setTimeout(900_000);
  const ticked = process.env.RATE_FIX !== '0';
  const vendor = process.env.VENDOR || 'Celestia Jewels';
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  page.on('request', (q) => { if (/CreateStockInwardMetal/i.test(q.url())) console.log(`SAVE BODY ${(q.postData() || '').match(/"[^"]*(rateFix|unfix)[^"]*":[^,]*/gi)}`); });
  page.on('response', async (r) => {
    if (!/VendorRateFix\//i.test(r.url()) || /VendorWithPagination|FixWithPagination/.test(r.url())) return;
    console.log(`RESP ${r.status()} ${new URL(r.url()).pathname} body=${(r.request().postData() || '').slice(0, 300)} -> ${(await r.text().catch(() => '')).slice(0, 1500)}`);
  });
  await metalInward.open();
  await metalInward.openAddWizard();
  await metalInward.fillBasicDetails({ subTransactionType: 'Invoice', businessUnit: 'Kakkanad', inwardType: 'Stock', purchaseType: 'Direct', vendor, purchaser: 'Ajin G', invoiceNo: uniqueRef('MI-RFX') });
  console.log(`Rate Fix default: ${await metalInward.rateFix.isChecked()}`);
  await metalInward.setCheckbox('rateFix', ticked);
  console.log(`Rate Fix now: ${await metalInward.rateFix.isChecked()}`);
  await metalInward.clickNext();
  await metalInward.waitForIdle();
  await metalInward.fillItem({ entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Tendulkar', purity: '91.60', noOfPcs: 1, grossWeightWithTare: 10, rate: 6000 });
  await metalInward.addItem();
  await metalInward.clickNext();
  await metalInward.waitForIdle();
  await page.screenshot({ path: 'logs/metal-rate-fix-review.png' });
  console.log(`SUMMARY ${(await metalInward.summaryText()).replace(/\s+/g, ' ')}`);
  const saved = await metalInward.submit();
  const no = (saved && saved.data && saved.data.receiptNo) || (await metalInward.voucherNumber().catch(() => ''));
  console.log(`INWARD ${no} ticked=${ticked}`);
  await metalInward.closeVisibleDialog().catch(() => {});

  await rateFix.openRateFix(/^Vendor$/);
  await rateFix.clickVisibleAdd();
  await rateFix.pick('transactionSubType', 'UnFixInvoice');
  await rateFix.settle(2_000);
  await rateFix.pick('vendor', vendor, { search: true });
  await rateFix.settle(2_000);
  await rateFix.pick('groupCategory', 'Gold', { exact: true });
  await rateFix.settle(3_000);
  const host = rateFix.select('rcNumber');
  await host.locator('.ng-select-container').click();
  await host.locator('input[role="combobox"]').fill(no);
  await page.waitForTimeout(4_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
  console.log(`UNFIXINVOICE offers ${no}: ${opts.includes(no)} ${JSON.stringify(opts)}`);
  await page.keyboard.press('Escape');
  if (opts.includes(no)) {
    await rateFix.pick('rcNumber', no, { exact: true, search: true, closePanel: true });
    await rateFix.settle(4_000);
    const info = await page.evaluate(() => {
      const vis = (n) => !!n.offsetParent && !n.closest('header, aside, nav');
      const t = (n) => n.innerText.replace(/\s+/g, ' ').trim();
      return { heads: [...document.querySelectorAll('th')].filter(vis).map(t), rows: [...document.querySelectorAll('tbody tr')].filter(vis).map(t), labels: [...document.querySelectorAll('label')].filter(vis).map(t), selects: [...document.querySelectorAll('sioniq-ng-select')].filter(vis).map((n) => `${n.getAttribute('controlname')}=${t(n)}`), buttons: [...document.querySelectorAll('button')].filter(vis).map(t).filter(Boolean) };
    });
    console.log(`FORM ${JSON.stringify(info)}\nINPUTS ${JSON.stringify(await rateFix.visibleInputs())}`);
    await page.screenshot({ path: 'logs/unfix-invoice-form.png' });
  }
});
