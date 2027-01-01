const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueRef } = require('../../utils/unique');

const state = makeState('e2e-vendor-rate-fix-state.json');

/**
 * E2E WORKFLOW — VENDOR RATE FIX (Procurement > Operations > Rate Fix, Vendor tab).
 *
 * Goods come in UNPRICED on a GRN metal inward; the Vendor Rate Fix screen
 * (/prc/vendor-rate-fix-setup, probed live 18-11-2026) later fixes the
 * metal rate of that inward's in-stock tags ("GRN Records") and converts it
 * to an invoice (Conversion Type "Convert Invoice"). Everything at the
 * Kakkanad head office:
 *
 *   TC-VRF-01  admin: Metal Inward, Sub Transaction Type GRN (picked FIRST - it
 *              drives the vendor fetch; #invoiceNo is relabelled "Voucher Number")
 *              / Stock / Direct, vendor Coral Jewelry; Tendulkar 91.60, 1 pc, 60 g,
 *              no rate; "Process with Barcode or Lot?" = No
 *   TC-VRF-02  admin: Lot Generation from the inward (employee Ubaid, Location Kakkanad)
 *   TC-VRF-03  suja:  Barcode Generation for the lot (1 pc, 10 g, Additional Charges,
 *              no counter) - the rate fix lists the inward's IN-STOCK TAGS as its
 *              GRN records
 *   TC-VRF-04  admin: Rate Fix > Vendor > "+": Sub Transaction Type GRN, Conversion
 *              Type Convert Invoice, vendor, Group Category Gold, RC Number = the
 *              inward, tick the GRN record(s), Rate -> Submit; the list then shows
 *              Vendor / RC Number / Receipt Number
 *   TC-VRF-05  admin: Rate Fix > Invoice Generation > "+": Invoice Generation Type
 *              Convert Invoice, vendor, Group Category Gold, Invoice Number (dynamic),
 *              Invoice Date (process date) -> "Generate Invoice": the vendor invoice for
 *              the fixed rate; the list keys rows by Invoice No / Vendor
 *
 * Numbers chain through e2e-vendor-rate-fix-state.json; a rerun resumes at the
 * first step whose output is missing (TC-VRF-01 starts a fresh chain).
 * Another location: SIONIQ_USER / SIONIQ_PWD (login), CHAIN_BU, VENDOR, INWARD_ARTICLE, PURCHASER, LOT_EMPLOYEE.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = process.env.CHAIN_BU || 'Kakkanad';
const VENDOR = process.env.VENDOR || 'Coral Jewelry';

const DATA = {
  inward: {
    subTransactionType: 'GRN',
    inwardType: 'Stock',
    purchaseType: 'Direct',
    vendor: VENDOR,
    purchaser: process.env.PURCHASER || 'Ajin G',
    item: {
      entryMode: 'SINGLE TAG',
      referenceType: 'Combination',
      article: process.env.INWARD_ARTICLE || 'Tendulkar',
      purity: '91.60',
      noOfPcs: 1,
      grossWeightWithTare: 60,
      // no rate: GRN goods come in unpriced (the item form has no Rate field)
    },
  },
  lot: { employee: process.env.LOT_EMPLOYEE || 'Ubaid', location: HEAD_OFFICE },
  barcode: {
    user: process.env.CHAIN_BU ? { bu: HEAD_OFFICE } : { user: 'suja', pwd: '123', bu: HEAD_OFFICE }, // another location: its own login does every step. barcode is user-scoped: suja @ Kakkanad (admin sees no vendors)
    stockIdentityType: 'Stock', // purchase inwards land as plain Stock
    grossWeight: 10, // capped to the lot weight by the page object
    descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null, // no counter needed - the rate fix reads the tag from stock
  },
  rateFix: { subType: 'GRN', conversionType: 'Convert Invoice', groupCategory: 'Gold', rate: 7000 },
  invoice: { conversionType: 'Convert Invoice', groupCategory: 'Gold' },
};

async function login(loginPage, creds = {}) {
  await loginPage.ensureLoggedIn({ ...creds, bu: HEAD_OFFICE });
}

test.describe('Vendor Rate Fix - GRN Metal Inward - Lot - Barcode - Rate Fix - Workflow', () => {
  test(`TC-VRF-01 ${HEAD_OFFICE}: GRN metal inward (unpriced) from the vendor`, async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset(); // a new inward starts a new chain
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
      invoiceNo: uniqueRef('MI-VRF'), // the "Voucher Number" on a GRN
    });
    expect(picked.subTransactionType).toContain('GRN');
    await metalInward.clickNext();
    await metalInward.waitForIdle();

    await metalInward.fillItem(DATA.inward.item);
    await metalInward.addItem();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: DATA.inward.item.article })).toHaveCount(1, { timeout: 30_000 });

    const saved = await metalInward.submit(); // answers "Process with Barcode or Lot?" with No
    expect(saved, 'metal inward save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    let inwardVoucherNo = (saved.data && (saved.data.receiptNo || saved.data.docNo)) || '';
    if (!inwardVoucherNo) inwardVoucherNo = await metalInward.voucherNumber().catch(() => '');
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, vendor: DATA.inward.vendor });
    console.log(`GRN metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test(`TC-VRF-02 ${HEAD_OFFICE}: generate a lot from the GRN inward`, async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-VRF-01 first').toBeTruthy();
    await login(loginPage);

    const lotNo = await lotGeneration.generateLot({
      vendor: DATA.inward.vendor,
      inwardNo: inwardVoucherNo,
      employee: DATA.lot.employee,
      location: DATA.lot.location,
      businessUnit: HEAD_OFFICE,
    });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test(`TC-VRF-03 ${HEAD_OFFICE}: generate barcode for the lot (as suja)`, async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-VRF-02 first').toBeTruthy();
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
    if (!/\d{4}-\d{2}-\d{2}\d+|\d+\/\d+/.test(tagNo)) {
      tagNo = await barcodeGeneration.verifyGeneratedTag(DATA.inward.item.article);
    }
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Barcode tag generated: ${tagNo}`);
  });

  test(`TC-VRF-04 ${HEAD_OFFICE}: vendor rate fix of the GRN inward (Convert Invoice)`, async ({ loginPage, rateFix }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo, tagNo } = state.readState();
    expect(inwardVoucherNo && tagNo, 'run TC-VRF-03 first').toBeTruthy();
    await login(loginPage);

    const result = await rateFix.vendorRateFix({
      vendor: DATA.inward.vendor,
      rcNumber: inwardVoucherNo,
      rate: DATA.rateFix.rate,
      subType: DATA.rateFix.subType,
      conversionType: DATA.rateFix.conversionType,
      groupCategory: DATA.rateFix.groupCategory,
    });
    expect(result.body, 'rate fix save response').toBeTruthy();
    expect(JSON.stringify(result.body)).toMatch(/success/i);
    // the fixed pure weight is the tag's: 10 g x 91.60 % = 9.16 g (the inward's 60 g balance stays open)
    expect(result.pureWeight, 'fixed pure weight').toBeGreaterThan(0);
    // the form shows the weight at 3 decimals but prices the unrounded one (30-12-2026
    // Hyderabad: 0.834 g shown, 5833.33 = 0.8333 g x 7000) - allow one display step
    expect(Math.abs(result.metalAmount - result.pureWeight * DATA.rateFix.rate), `metal amount ${result.metalAmount} = pure weight ${result.pureWeight} x rate`)
      .toBeLessThanOrEqual(0.001 * DATA.rateFix.rate + 0.5);
    const rateFixNo = result.receiptNo;
    state.writeState({ rateFixNo, rateFixPureWeight: result.pureWeight, rateFixNetPayable: result.netPayable, rateFixRecords: result.records });
    console.log(`Vendor rate fix saved: receipt ${rateFixNo || '(no number in the save body)'} - ${DATA.inward.vendor} / ${inwardVoucherNo} / ${result.pureWeight} g @ ${DATA.rateFix.rate} = ${result.metalAmount}`);

    // the list keys rows by Vendor / RC Number / Receipt Number
    await rateFix.openRateFix(/^Vendor$/);
    const listed = await rateFix.verifyListed([DATA.inward.vendor, inwardVoucherNo, ...(rateFixNo ? [rateFixNo] : [])]);
    expect(listed, `rate fix of ${inwardVoucherNo} listed on the Vendor tab`).toBeTruthy();
  });
  test(`TC-VRF-05 ${HEAD_OFFICE}: generate the vendor invoice for the fixed rate (Invoice Generation)`, async ({ loginPage, rateFix }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo, rateFixNo, rateFixPureWeight } = state.readState();
    expect(inwardVoucherNo && rateFixPureWeight, 'run TC-VRF-04 first').toBeTruthy();
    await login(loginPage);

    const invoiceNo = uniqueRef('VRF-INV');
    const result = await rateFix.generateVendorInvoice({
      vendor: DATA.inward.vendor,
      invoiceNo,
      conversionType: DATA.invoice.conversionType,
      groupCategory: DATA.invoice.groupCategory,
    });
    expect(result.body, 'invoice generation save response').toBeTruthy();
    expect(JSON.stringify(result.body)).toMatch(/success/i);
    state.writeState({ vendorInvoiceNo: invoiceNo, vendorInvoiceReceiptNo: result.receiptNo, vendorInvoicePureWeight: result.pureWeight });
    console.log(`Vendor invoice generated: ${invoiceNo} (receipt ${result.receiptNo || '-'}) for rate fix ${rateFixNo || inwardVoucherNo}, pure weight ${result.pureWeight}`);

    await rateFix.openRateFix(/Invoice Generation$/);
    const listed = await rateFix.verifyListed([invoiceNo, DATA.inward.vendor]);
    expect(listed, `invoice ${invoiceNo} listed on the Invoice Generation tab`).toBeTruthy();
  });
});
