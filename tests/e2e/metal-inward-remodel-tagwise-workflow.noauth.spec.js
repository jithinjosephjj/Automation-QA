const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { businessDate, uniqueInvoiceNo } = require('../../utils/unique');

const state = makeState('e2e-remodel-tagwise-state.json');

/**
 * E2E WORKFLOW — METAL INWARD -> LOT -> BARCODE -> REMODEL ISSUE (TAG WISE)
 * -> REMODEL RECEIPT, everything at Kakkanad. Requested 27-11-2026 ("tag wise
 * remodel issue and receipt flow"); the tag-wise twin of
 * metal-inward-remodel-workflow (TC-RMD, Stock Source "Inward").
 *
 *   TC-RMT-01  Metal Inward (Invoice / Stock / Direct, vendor RAJA; Tendulkar 91.60,
 *              1 pc, 10 g), "Process with Barcode or Lot?" = No
 *   TC-RMT-02  Lot Generation (employee Ubaid, Location Kakkanad)
 *   TC-RMT-03  Barcode for the lot as suja (1 pc, Additional Charges, no counter)
 *   TC-RMT-04  Inventory > Issue > Remodel Issue "+": Remodel Type "Bangle size
 *              alteration", Vendor Luxurio (the remodel screens list CATALOG vendors
 *              only), Stock Source Type "TagWise" -> Scan Type Tag Number -> the tag
 *              scanned into the grid -> Dispatch Type Our Employee -> Submit (RR##)
 *   TC-RMT-05  Inventory > Receipt > Remodel Receipt "+": Vendor Luxurio FIRST, Remodel
 *              Type, random invoice no + date + credit days, Receipt Selection Type,
 *              Issue Stock Source Type TagWise when offered, the tag scanned (or the
 *              issued row ticked) -> Remodel Details popup Submit -> Add -> Submit
 *
 * Numbers chain through e2e-remodel-tagwise-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';

const DATA = {
  inward: {
    subTransactionType: 'Invoice',
    inwardType: 'Stock',
    purchaseType: 'Direct',
    vendor: process.env.VENDOR || 'RAJA',
    purchaser: 'Abc',
    item: {
      entryMode: 'SINGLE TAG',
      referenceType: 'Combination',
      article: 'Tendulkar',
      purity: '91.60',
      noOfPcs: 1,
      grossWeightWithTare: 10,
      rate: 6000,
    },
  },
  lot: { employee: 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: {
    user: { user: 'suja', pwd: '123', bu: HEAD_OFFICE }, // QA lead 23-10-2026: barcode login suja @ Kakkanad
    stockIdentityType: 'Stock',
    grossWeight: 10,
    descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null, // the remodel issue scans the tag straight from stock
  },
  remodel: {
    type: 'Bangle size alteration',
    vendor: process.env.REMODEL_VENDOR || 'Luxurio', // catalog vendor (the remodel screens never list RAJA)
    scanType: 'Tag Number',
    creditDays: 20,
  },
};

test.describe('Metal Inward - Lot - Barcode - Remodel Issue (Tag Wise) - Remodel Receipt - Workflow', () => {
  test('TC-RMT-01 Kakkanad: metal inward (Direct, Stock, barcode-or-lot No)', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({
      subTransactionType: DATA.inward.subTransactionType,
      businessUnit: HEAD_OFFICE,
      inwardType: DATA.inward.inwardType,
      purchaseType: DATA.inward.purchaseType,
      vendor: DATA.inward.vendor,
      purchaser: DATA.inward.purchaser,
      invoiceNo: uniqueInvoiceNo(),
    });
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem(DATA.inward.item);
    await metalInward.addItem();
    await metalInward.waitForIdle();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: DATA.inward.item.article })).toHaveCount(1, { timeout: 30_000 });

    const saved = await metalInward.submit();
    expect(saved, 'metal inward save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tagNo: null, issueNo: null, receiptNo: null });
    console.log(`Metal inward saved: ${inwardVoucherNo}`);
    await metalInward.verifyPrintPreview({ screenshot: 'test-results/screens/tc-rmt-01-print-preview.png' });
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
    await metalInward.verifyRowInList(inwardVoucherNo);
  });

  test('TC-RMT-02 Kakkanad: generate a lot from the inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-RMT-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const lotNo = await lotGeneration.generateLot({
      vendor: DATA.inward.vendor,
      inwardNo: inwardVoucherNo,
      employee: DATA.lot.employee,
      location: DATA.lot.location,
      businessUnit: DATA.lot.businessUnit,
    });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
    expect(lotGeneration.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-RMT-03 Kakkanad: generate the barcode for the lot (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-RMT-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);

    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: DATA.barcode.stockIdentityType,
      vendor: DATA.inward.vendor,
      lotNo,
      grossWeight: DATA.barcode.grossWeight,
      pieces: 1,
      additionalCharges: true,
      descriptions: DATA.barcode.descriptions,
      counter: DATA.barcode.counter,
    });
    expect(saved, 'barcode save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(DATA.inward.item.article);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Barcode tag generated: ${tagNo}`);
  });

  test('TC-RMT-04 Kakkanad: remodel issue, tag wise (scan the tag)', async ({ loginPage, remodelWorkflow }) => {
    test.setTimeout(600_000);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-RMT-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const issueNo = await remodelWorkflow.remodelIssueTagWise({
      remodelType: DATA.remodel.type,
      vendor: DATA.remodel.vendor,
      tagNo,
      scanType: DATA.remodel.scanType,
    });
    expect(issueNo, 'generated remodel issue number (RR## series)').toBeTruthy();
    state.writeState({ issueNo });
    console.log(`Remodel issued (tag wise): ${issueNo} for tag ${tagNo}`);
    expect(remodelWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-RMT-05 Kakkanad: remodel receipt against the tag-wise issue', async ({ loginPage, remodelWorkflow }) => {
    test.setTimeout(600_000);
    const { issueNo, tagNo } = state.readState();
    expect(issueNo && tagNo, 'run TC-RMT-04 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const receiptNo = await remodelWorkflow.remodelReceiptTagWise({
      remodelType: DATA.remodel.type,
      vendor: DATA.remodel.vendor,
      invoiceNo: uniqueInvoiceNo(),
      invoiceDate: businessDate(0).replace(/-/g, '/'),
      creditDays: DATA.remodel.creditDays,
      issueNo,
      tagNo,
    });
    state.writeState({ receiptNo });
    console.log(`Remodel received (doc: ${receiptNo || 'keyed by issue no'}) for ${issueNo} / tag ${tagNo}`);
    expect(remodelWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });
});
