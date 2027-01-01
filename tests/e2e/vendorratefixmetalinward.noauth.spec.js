const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueRef } = require('../../utils/unique');

const state = makeState('e2e-metal-inward-rate-fix-state.json');

/**
 * E2E WORKFLOW — METAL INWARD (UnFix) -> VENDOR RATE FIX, at Kakkanad.
 *
 * The sibling TC-VRF chain fixes a GRN inward through its in-stock tags; this
 * one fixes an INVOICE metal inward directly, no lot or barcode in between.
 * The "Rate Fix" checkbox on Basic Details decides it (probed 30-12-2026):
 * ticked = saved with rateFixationType "Fix", never offered for a rate fix;
 * UNTICKED (the default) = "UnFix", offered under Sub Transaction Type
 * UnFixInvoice.
 *
 *   TC-MRF-01  admin: Metal Inward, Invoice / Stock / Direct, vendor Celestia
 *              Jewels, Rate Fix unticked; Tendulkar 91.60, 1 pc, 50 g -> Submit
 *              ("Process with Barcode or Lot?" = No)
 *   TC-MRF-02  admin: Rate Fix > Vendor > "+": UnFixInvoice, vendor, Gold, RC
 *              Number = the inward, new Rate -> Submit
 *   TC-MRF-03  admin: the Vendor list row, and the inward no longer offered as
 *              an unfixed RC Number (nothing pending)
 *
 * Numbers chain through e2e-metal-inward-rate-fix-state.json.
 * Another location: SIONIQ_USER / SIONIQ_PWD (login), CHAIN_BU, VENDOR, INWARD_ARTICLE, PURCHASER.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = process.env.CHAIN_BU || 'Kakkanad';
const VENDOR = process.env.VENDOR || 'Celestia Jewels';

const DATA = {
  item: {
    entryMode: 'SINGLE TAG',
    referenceType: 'Combination',
    article: process.env.INWARD_ARTICLE || 'Tendulkar',
    purity: '91.60',
    noOfPcs: 1,
    grossWeightWithTare: 50,
    rate: 15000,
  },
  rateFix: { groupCategory: 'Gold', rate: 7000 },
};
const num = (text) => Number(String(text || '').replace(/[^0-9.-]/g, '') || NaN);

test.describe('Metal Inward UnFix - Vendor Rate Fix - Workflow', () => {
  test(`TC-MRF-01 ${HEAD_OFFICE}: metal inward with Rate Fix unticked`, async ({ loginPage, metalInward }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await metalInward.open();
    await metalInward.openAddWizard();
    const invoiceNo = uniqueRef('MI-MRF');
    await metalInward.fillBasicDetails({
      subTransactionType: 'Invoice',
      businessUnit: HEAD_OFFICE,
      inwardType: 'Stock',
      purchaseType: 'Direct',
      vendor: VENDOR,
      purchaser: process.env.PURCHASER || 'Ajin G',
      invoiceNo,
    });
    await metalInward.setCheckbox('rateFix', false);
    await expect(metalInward.rateFix).not.toBeChecked();
    await metalInward.clickNext();
    await metalInward.waitForIdle();

    await metalInward.fillItem(DATA.item);
    await metalInward.addItem();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: DATA.item.article })).toHaveCount(1, { timeout: 30_000 });
    // the vendor's own terms decide the payable pure weight - read it, don't compute it
    const summary = (await metalInward.summaryText()).replace(/\s+/g, ' ');
    const pureWeight = num((summary.match(/(?<!Component )Pure Weight : ([\d.,]+)/) || [])[1]);
    expect(pureWeight, 'pure weight in the inward summary').toBeGreaterThan(0);

    const saved = await metalInward.submit();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardNo = (saved.data && (saved.data.receiptNo || saved.data.docNo)) || (await metalInward.voucherNumber().catch(() => ''));
    expect(inwardNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardNo, invoiceNo, vendor: VENDOR, pureWeight });
    console.log(`UnFix metal inward saved: ${inwardNo} (invoice ${invoiceNo}, ${VENDOR}, pure ${pureWeight} g)`);
    await metalInward.closeVisibleDialog();
  });

  test(`TC-MRF-02 ${HEAD_OFFICE}: vendor rate fix of the metal inward`, async ({ loginPage, rateFix }) => {
    test.setTimeout(600_000);
    const { inwardNo, pureWeight } = state.readState();
    expect(inwardNo, 'run TC-MRF-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const result = await rateFix.vendorUnfixInvoiceRateFix({ vendor: VENDOR, rcNumber: inwardNo, ...DATA.rateFix });
    expect(JSON.stringify(result.body)).toMatch(/success/i);
    expect(result.receiptNo, 'generated rate fix receipt number').toBeTruthy();
    state.writeState({ rateFixNo: result.receiptNo, provisionalRate: result.provisionalRate, rateFixNetPayable: result.netPayable });
    console.log(`Vendor rate fix saved: ${result.receiptNo} - ${VENDOR} / ${inwardNo} / ${result.pureWeight} g, ${result.provisionalRate} -> ${DATA.rateFix.rate}`);
    expect(result.pureWeight, 'the whole inward weight is fixed').toBeCloseTo(pureWeight, 2);
  });

  test(`TC-MRF-03 ${HEAD_OFFICE}: list row and pending weight after the rate fix`, async ({ loginPage, rateFix, page }) => {
    test.setTimeout(600_000);
    const { inwardNo, rateFixNo, pureWeight, provisionalRate } = state.readState();
    expect(rateFixNo, 'run TC-MRF-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const row = await rateFix.bullionFixRow(inwardNo, /^Vendor$/);
    console.log(`Vendor rate fix list row: ${JSON.stringify(row)}`);
    expect(row, `rate fix of ${inwardNo} in the Vendor list`).toBeTruthy();
    await page.screenshot({ path: 'test-results/screens/tc-mrf-03-rate-fix-row.png' });
    expect(row['Vendor']).toBe(VENDOR);
    expect(row['Receipt Number']).toBe(String(rateFixNo));
    expect(num(row['Pure Weight'])).toBeCloseTo(pureWeight, 2);
    expect(num(row['Metal Amount'])).toBeCloseTo(pureWeight * DATA.rateFix.rate, 1);
    expect(num(row['Rate'])).toBeCloseTo(DATA.rateFix.rate, 2);
    expect(num(row['Difference Value']), '(inward rate - fixed rate) x pure weight').toBeCloseTo(pureWeight * (provisionalRate - DATA.rateFix.rate), 1);

    const pending = await rateFix.unfixInvoiceOffered({ vendor: VENDOR, rcNumber: inwardNo, groupCategory: DATA.rateFix.groupCategory });
    expect(pending, `${inwardNo} must no longer wait for a rate fix`).toBe(false);
    state.writeState({ rateFixRow: row, pendingAfterFix: pending });
    console.log(`After the fix: ${inwardNo} fixed ${row['Pure Weight']} g @ ${DATA.rateFix.rate} (was ${provisionalRate}), no longer offered as unfixed`);
  });
});
