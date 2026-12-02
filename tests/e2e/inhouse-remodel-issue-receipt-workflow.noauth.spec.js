const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo } = require('../../utils/unique');

const state = makeState('e2e-inhouse-remodel-state.json');

/**
 * E2E WORKFLOW — INHOUSE REMODEL ISSUE (both stock sources) and RECEIPT (tag wise), at Kakkanad.
 * Requested 02-12-2026 ("create inhouse remodel workflow, like remodel
 * issue"): the employee twin of the vendor Remodel Issue chains (TC-RMD
 * Stock Source "Inward", TC-RMT "TagWise"). The screen is the first tab of
 * Inventory > Operations > Issue (tab "Bandini Issue", heading "Inhouse
 * Remodel Issue"); the receipt is the fourth tab of the Receipt list (since 02-12-2026).
 *
 *   TC-IRM-01  Metal Inward A (Invoice / Stock / Direct, vendor RAJA; Tendulkar
 *              91.60, 1 pc, 10 g), "Process with Barcode or Lot?" = No
 *   TC-IRM-02  Inhouse Remodel Issue from inward A: Issue For Employee, Inhouse
 *              Remodel Type "Resize", Employee Noah, Stock Source Type "Inward"
 *              -> transaction type "Metal Inward" -> inward A's row -> Add ->
 *              Dispatch Details when offered -> Submit
 *   TC-IRM-03  Metal Inward B (same data) for the tag-wise route
 *   TC-IRM-04  Lot Generation from inward B (employee Ubaid, Location Kakkanad)
 *   TC-IRM-05  Barcode for the lot as suja (1 pc, Additional Charges, no counter)
 *   TC-IRM-06  Inhouse Remodel Issue TAG WISE: same header, Stock Source Type
 *              "TagWise" -> Scan Type Tag Number -> the tag scanned -> Add ->
 *              Dispatch Details when offered -> Submit
 *   TC-IRM-07  Inhouse Remodel RECEIPT (fourth tab of Inventory > Operations >
 *              Receipt, added 02-12-2026; Receipt Selection Type locked to
 *              "Tag Wise" - the only mode implemented): Receipt From Employee,
 *              Employee Noah, Inhouse Remodel Type, Entry Mode Add Weight, Scan
 *              Type Tag Number -> the issued tag scanned -> Add -> Submit
 *
 * Numbers chain through e2e-inhouse-remodel-state.json.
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
    counter: null, // the inhouse remodel issue scans the tag straight from stock
  },
  remodel: {
    type: process.env.INHOUSE_REMODEL_TYPE || 'Resize',
    employee: process.env.INHOUSE_REMODEL_EMPLOYEE || 'Noah', // the only employee the select offers on qa (02-12-2026)
    transactionType: 'Metal Inward',
    scanType: 'Tag Number',
    receiptEntryMode: 'Add Weight', // Inhouse Remodel Receipt Entry Mode: Add Weight | Detail Entry
  },
};

async function createInward(metalInward, page, screenshot) {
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
  const voucherNo = await metalInward.voucherNumber();
  expect(voucherNo, 'generated inward voucher number').toBeTruthy();
  await metalInward.verifyPrintPreview({ screenshot });
  await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  await metalInward.verifyRowInList(voucherNo);
  return voucherNo;
}

test.describe('Inhouse Remodel Issue (Inward, Tag Wise) - Receipt (Tag Wise) - Workflow', () => {
  test('TC-IRM-01 Kakkanad: metal inward A (Direct, Stock, barcode-or-lot No)', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const inwardVoucherNo = await createInward(metalInward, page, 'test-results/screens/tc-irm-01-print-preview.png');
    state.writeState({ inwardVoucherNo, issueNo: null, inwardVoucherNoB: null, lotNo: null, tagNo: null, tagIssueNo: null });
    console.log(`Metal inward A saved: ${inwardVoucherNo}`);
  });

  test('TC-IRM-02 Kakkanad: inhouse remodel issue from inward A (Stock Source Inward)', async ({ loginPage, inhouseRemodel }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-IRM-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const issueNo = await inhouseRemodel.inhouseRemodelIssue({
      remodelType: DATA.remodel.type,
      employee: DATA.remodel.employee,
      transactionType: DATA.remodel.transactionType,
      inwardNo: inwardVoucherNo,
    });
    expect(issueNo, 'generated inhouse remodel issue number').toBeTruthy();
    state.writeState({ issueNo });
    console.log(`Inhouse remodel issued from inward: ${issueNo} for ${inwardVoucherNo}`);
    expect(inhouseRemodel.printPreviewError, 'print template preview').toBeFalsy();
    expect(await inhouseRemodel.verifyIssueInList(issueNo), `issue ${issueNo} listed on the Inhouse Remodel tab`).toBeTruthy();
  });

  test('TC-IRM-03 Kakkanad: metal inward B for the tag-wise route', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const inwardVoucherNoB = await createInward(metalInward, page, 'test-results/screens/tc-irm-03-print-preview.png');
    state.writeState({ inwardVoucherNoB });
    console.log(`Metal inward B saved: ${inwardVoucherNoB}`);
  });

  test('TC-IRM-04 Kakkanad: generate a lot from inward B', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNoB } = state.readState();
    expect(inwardVoucherNoB, 'run TC-IRM-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const lotNo = await lotGeneration.generateLot({
      vendor: DATA.inward.vendor,
      inwardNo: inwardVoucherNoB,
      employee: DATA.lot.employee,
      location: DATA.lot.location,
      businessUnit: DATA.lot.businessUnit,
    });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
    expect(lotGeneration.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-IRM-05 Kakkanad: generate the barcode for the lot (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-IRM-04 first').toBeTruthy();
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

  test('TC-IRM-06 Kakkanad: inhouse remodel issue, tag wise (scan the tag)', async ({ loginPage, inhouseRemodel }) => {
    test.setTimeout(600_000);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-IRM-05 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const tagIssueNo = await inhouseRemodel.inhouseRemodelIssueTagWise({
      remodelType: DATA.remodel.type,
      employee: DATA.remodel.employee,
      tagNo,
      scanType: DATA.remodel.scanType,
    });
    expect(tagIssueNo, 'generated inhouse remodel issue number (tag wise)').toBeTruthy();
    state.writeState({ tagIssueNo });
    console.log(`Inhouse remodel issued (tag wise): ${tagIssueNo} for tag ${tagNo}`);
    expect(inhouseRemodel.printPreviewError, 'print template preview').toBeFalsy();
    expect(await inhouseRemodel.verifyIssueInList(tagIssueNo), `issue ${tagIssueNo} listed on the Inhouse Remodel tab`).toBeTruthy();
  });

  test('TC-IRM-07 Kakkanad: inhouse remodel receipt, tag wise (scan the issued tag)', async ({ loginPage, inhouseRemodel }) => {
    test.setTimeout(600_000);
    const { tagNo, tagIssueNo } = state.readState();
    expect(tagNo && tagIssueNo, 'run TC-IRM-06 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const receiptNo = await inhouseRemodel.inhouseRemodelReceiptTagWise({
      remodelType: DATA.remodel.type,
      employee: DATA.remodel.employee,
      tagNo,
      scanType: DATA.remodel.scanType,
      entryMode: DATA.remodel.receiptEntryMode,
    });
    expect(receiptNo, 'generated inhouse remodel receipt number').toBeTruthy();
    state.writeState({ receiptNo });
    console.log(`Inhouse remodel received (tag wise): ${receiptNo} for tag ${tagNo} / issue ${tagIssueNo}`);
    expect(inhouseRemodel.printPreviewError, 'print template preview').toBeFalsy();
    expect(await inhouseRemodel.verifyReceiptInList(receiptNo), `receipt ${receiptNo} listed on the Inhouse Remodel Receipt tab`).toBeTruthy();
  });
});
