const { test, expect } = require('../../fixtures/test-fixtures');
const { businessDate, uniqueInvoiceNo } = require('../../utils/unique');
const { STONE_ARTICLE } = require('../../utils/stone-article');

/**
 * PROBE (WRITES one stone inward, 01-12-2026): exercises
 * StockInwardBasePage.recoverFromListAfter5xx. The stone inward save is let
 * through to the backend (route.fetch) but the page is handed a fake 504 with
 * qa's gateway HTML, exactly what CreateStockInwardStone did at 15:49 today
 * (TC-MBS-01). submit() must then find the inward at the top of the Stone
 * list (same vendor, same gross weight, created seconds ago) and return its
 * receipt number instead of throwing.
 */
const DATA = {
  inwardType: 'Stock',
  purchaseType: 'Direct',
  vendor: 'RAJA',
  item: { refType: 'Combination', stoneArticle: STONE_ARTICLE, entryMode: 'Without Tare', uom: 'Gram', noOfPcs: 100, grossWeight: 1000, returnPercent: 5, assortedStock: true },
};

test('PROBE stone inward: forced 504 on the save is recovered from the list', async ({ loginPage, stoneInward, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });

  let forwarded = null;
  await page.route(/StockInwardStone\/CreateStockInwardStone/i, async (route) => {
    const real = await route.fetch(); // the backend saves for real
    forwarded = { status: real.status(), body: await real.text().catch(() => '') };
    console.log(`probe: backend answered ${forwarded.status} ${forwarded.body.slice(0, 160)} - handing the page a fake 504`);
    await route.fulfill({ status: 504, contentType: 'text/html', body: '<html><body><h1>504 Gateway Time-out</h1><p>The server did not respond in time.</p></body></html>' });
  });

  await stoneInward.open();
  await stoneInward.selectTab();
  await stoneInward.openAddWizard();
  const invoiceNo = uniqueInvoiceNo().replace(/[^A-Za-z0-9]/g, '');
  await stoneInward.fillBasicDetails({ inwardType: DATA.inwardType, purchaseType: DATA.purchaseType, vendor: DATA.vendor, invoiceNo, invoiceDate: businessDate(0).replace(/-/g, '/') });
  await stoneInward.clickNext();
  await expect(stoneInward.select('refType')).toBeVisible({ timeout: 30_000 });
  await stoneInward.fillItem(DATA.item);
  await stoneInward.addItem();
  await expect.poll(async () => stoneInward.summaryText(), { timeout: 20_000 }).toMatch(/Vendor Name\s*:\s*RAJA/);
  if (!(await stoneInward.submitBtn.isVisible({ timeout: 3_000 }).catch(() => false))) await stoneInward.clickNext();
  await expect(stoneInward.submitBtn).toBeVisible({ timeout: 30_000 });

  const saved = await stoneInward.submit();
  console.log(`probe: submit() returned ${JSON.stringify(saved)}`);
  expect(forwarded && forwarded.status, 'the real save reached the backend').toBe(200);
  expect(saved && saved.data && saved.data.receiptNo, 'receipt number recovered from the list').toMatch(/^S\d+$/);
  const realNo = ((forwarded.body.match(/"receiptNo"\s*:\s*"([^"]+)"/) || [])[1]) || '';
  console.log(`probe: real save receipt ${realNo || '(not in the body)'} vs recovered ${saved.data.receiptNo}`);
  if (realNo) expect(saved.data.receiptNo, 'recovered number is the saved inward').toBe(realNo);
  const voucher = await stoneInward.voucherNumber();
  expect(voucher, 'voucherNumber() after the recovery').toBe(saved.data.receiptNo);
});
