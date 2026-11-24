const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueRef } = require('../../utils/unique');

const state = makeState('e2e-b2b-vendor-rate-fix-state.json');

/**
 * E2E WORKFLOW — B2B VENDOR RATE FIX (Sales & Distribution > B2B > B2B Vendor Rate Fix).
 *
 * Goods go OUT to a B2B customer on a GRN-type sales invoice (priced later);
 * the B2B Vendor Rate Fix screen (/sls/view-b2b-vendor-rate-fix, probed live
 * 18-11-2026) then fixes the metal rate of that invoice (Source Type Invoice,
 * Sub Transaction Type GRN, Conversion Type Convert Invoice). The open
 * balance is created first, the way the GRN sales chain does it - all at the
 * Kakkanad head office:
 *
 *   TC-B2BRF-01  admin: Metal Inward GRN / Stock / Direct, vendor RAJA, Tendulkar 91.60, 1 pc, 60 g, unpriced
 *   TC-B2BRF-02  admin: Lot Generation (Ubaid, Kakkanad)
 *   TC-B2BRF-03  suja:  Barcode (1 pc, 10 g, Additional Charges, no counter)
 *   TC-B2BRF-04  admin: Counter Allocation of the lot (keeps the tag's RFID)
 *   TC-B2BRF-05  admin: Counter Accept - nothing pending since 03-11-2026, so
 *                "Return to Counter" moves the tag off the Default Stock Accept Counter
 *   TC-B2BRF-06  admin: B2B Metal Sales Invoice, Transaction Sub Type GRN, customer
 *                Luxurio (CUSTOMER env overrides), Counter / Tag Wise, RFID scan,
 *                Dispatch Type In Person
 *   TC-B2BRF-07  admin: B2B Vendor Rate Fix "+": Invoice / GRN / Convert Invoice,
 *                Customer, Group Category Gold, RF Number = the invoice, GRN
 *                record(s) ticked, Fixed Rate -> Submit; the list shows
 *                Customer / Invoice Number / Receipt Number
 *
 * Numbers chain through e2e-b2b-vendor-rate-fix-state.json; a rerun resumes at
 * the first step whose output is missing (TC-B2BRF-01 starts a fresh chain).
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';
const VENDOR = process.env.VENDOR || 'RAJA';
const CUSTOMER = process.env.CUSTOMER || 'Luxurio';

const DATA = {
  inward: {
    subTransactionType: 'GRN',
    inwardType: 'Stock',
    purchaseType: 'Direct',
    vendor: VENDOR,
    purchaser: 'Ajin G',
    item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Tendulkar', purity: '91.60', noOfPcs: 1, grossWeightWithTare: 60 },
  },
  lot: { employee: 'Ubaid', location: HEAD_OFFICE },
  barcode: {
    user: { user: 'suja', pwd: '123', bu: HEAD_OFFICE },
    stockIdentityType: 'Stock',
    grossWeight: 10,
    descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null, // Counter Allocation only offers lots whose tags have no counter yet
  },
  counter: { itemType: 'Metal', groupCategory: 'Gold' },
  invoice: { subType: 'GRN', customer: CUSTOMER, salesman: 'Chandu', helper: 'Chandu' },
  rateFix: { sourceType: 'Invoice', subType: 'GRN', conversionType: 'Convert Invoice', groupCategory: 'Gold', rate: 7000 },
};

async function login(loginPage, creds = {}) {
  await loginPage.ensureLoggedIn({ ...creds, bu: HEAD_OFFICE });
}

test.describe('B2B Vendor Rate Fix - GRN Inward - Lot - Barcode - Counter - GRN Sales Invoice - Rate Fix - Workflow', () => {
  test('TC-B2BRF-01 Kakkanad: GRN metal inward (unpriced)', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await login(loginPage);

    await metalInward.open();
    await metalInward.openAddWizard();
    const picked = await metalInward.fillBasicDetails({
      subTransactionType: DATA.inward.subTransactionType,
      businessUnit: HEAD_OFFICE,
      inwardType: DATA.inward.inwardType,
      purchaseType: DATA.inward.purchaseType,
      vendor: DATA.inward.vendor,
      purchaser: DATA.inward.purchaser,
      invoiceNo: uniqueRef('MI-B2BRF'),
    });
    expect(picked.subTransactionType).toContain('GRN');
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem(DATA.inward.item);
    await metalInward.addItem();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: DATA.inward.item.article })).toHaveCount(1, { timeout: 30_000 });

    const saved = await metalInward.submit();
    expect(saved, 'metal inward save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    let inwardVoucherNo = (saved.data && (saved.data.receiptNo || saved.data.docNo)) || '';
    if (!inwardVoucherNo) inwardVoucherNo = await metalInward.voucherNumber().catch(() => '');
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, vendor: DATA.inward.vendor, customer: DATA.invoice.customer });
    console.log(`GRN metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-B2BRF-02 Kakkanad: lot generation from the GRN inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-B2BRF-01 first').toBeTruthy();
    await login(loginPage);
    const lotNo = await lotGeneration.generateLot({ vendor: DATA.inward.vendor, inwardNo: inwardVoucherNo, employee: DATA.lot.employee, location: DATA.lot.location, businessUnit: HEAD_OFFICE });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test('TC-B2BRF-03 Kakkanad: barcode tag from the lot (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-B2BRF-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);
    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: DATA.barcode.stockIdentityType,
      vendor: DATA.inward.vendor,
      lotNo,
      grossWeight: DATA.barcode.grossWeight,
      pieces: 1,
      descriptions: DATA.barcode.descriptions,
      additionalCharges: true,
      counter: DATA.barcode.counter,
    });
    expect(saved, 'barcode save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    let tagNo = (saved.data && saved.data.receiptNo) || '';
    if (!/\d{4}-\d{2}-\d{2}\d+|\d+\/\d+/.test(tagNo)) tagNo = await barcodeGeneration.verifyGeneratedTag(DATA.inward.item.article);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Barcode tag generated: ${tagNo}`);
  });

  test('TC-B2BRF-04 Kakkanad: counter allocation of the lot', async ({ loginPage, logisticsSales }) => {
    test.setTimeout(600_000);
    const { tagNo, lotNo } = state.readState();
    expect(tagNo, 'run TC-B2BRF-03 first').toBeTruthy();
    await login(loginPage);
    const allocationNo = await logisticsSales.counterAllocation({ ...DATA.counter, tagNo, lotNo, vendor: DATA.inward.vendor });
    const rfidNo = (logisticsSales.lastScan && logisticsSales.lastScan.rfidNo) || '';
    state.writeState({ allocationNo, rfidNo, requiresAcceptance: logisticsSales.lastAllocation && logisticsSales.lastAllocation.requiresAcceptance });
    console.log(`Counter allocation saved (doc: ${allocationNo || 'keyed by lot'}, rfid ${rfidNo || 'not captured'})`);
    expect(logisticsSales.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2BRF-05 Kakkanad: counter accept / return to counter', async ({ loginPage, logisticsSales }) => {
    test.setTimeout(600_000);
    const { tagNo, rfidNo } = state.readState();
    expect(tagNo, 'run TC-B2BRF-04 first').toBeTruthy();
    await login(loginPage);
    const body = await logisticsSales.counterAccept({ itemType: DATA.counter.itemType, tagNo, rfidNo, requiresAcceptance: state.readState().requiresAcceptance });
    expect(body, 'counter accept save response').toBeTruthy();
    let counterTransferNo = null;
    if (body.skipped) {
      // the allocation parked the tag on the Default Stock Accept Counter, which every invoice refuses (17-11-2026)
      const transfer = await logisticsSales.returnToCounter({ tagNo, optional: true });
      counterTransferNo = (transfer && transfer.data && transfer.data.receiptNo) || null;
      console.log(`Counter transfer (Return to Counter): ${counterTransferNo || 'not needed'}`);
    }
    state.writeState({ counterAccepted: true, counterTransferNo });
    expect(logisticsSales.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2BRF-06 Kakkanad: B2B metal sales invoice (GRN) for the tag', async ({ loginPage, logisticsSales }) => {
    test.setTimeout(600_000);
    const { tagNo, rfidNo, counterAccepted } = state.readState();
    expect(tagNo && counterAccepted, 'run TC-B2BRF-05 first').toBeTruthy();
    await login(loginPage);
    const invoiceDocNo = await logisticsSales.b2bSalesInvoice({ ...DATA.invoice, tagNo, rfidNo });
    expect(invoiceDocNo, 'B2B GRN sales invoice number (the rate fix keys on it)').toBeTruthy();
    state.writeState({ invoiceDocNo });
    console.log(`B2B GRN sales invoice saved: ${invoiceDocNo}`);
    expect(logisticsSales.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2BRF-07 Kakkanad: B2B vendor rate fix of the GRN invoice (Convert Invoice)', async ({ loginPage, rateFix }) => {
    test.setTimeout(600_000);
    const { invoiceDocNo } = state.readState();
    expect(invoiceDocNo, 'run TC-B2BRF-06 first').toBeTruthy();
    await login(loginPage);

    const result = await rateFix.b2bVendorRateFix({
      customer: DATA.invoice.customer,
      rfNumber: invoiceDocNo,
      rate: DATA.rateFix.rate,
      sourceType: DATA.rateFix.sourceType,
      subType: DATA.rateFix.subType,
      conversionType: DATA.rateFix.conversionType,
      groupCategory: DATA.rateFix.groupCategory,
    });
    expect(result.body, 'B2B rate fix save response').toBeTruthy();
    expect(JSON.stringify(result.body)).toMatch(/success/i);
    expect(result.pureWeight, 'fixed pure weight').toBeGreaterThan(0);
    const rateFixNo = result.receiptNo;
    state.writeState({ rateFixNo, rateFixPureWeight: result.pureWeight, rateFixNetPayable: result.netPayable });
    console.log(`B2B vendor rate fix saved: receipt ${rateFixNo || '(no number in the save body)'} - ${DATA.invoice.customer} / ${invoiceDocNo} / ${result.pureWeight} g @ ${DATA.rateFix.rate}`);

    await rateFix.openB2B();
    const listed = await rateFix.verifyListed([DATA.invoice.customer, invoiceDocNo]);
    expect(listed, `rate fix of ${invoiceDocNo} listed`).toBeTruthy();
  });
});
