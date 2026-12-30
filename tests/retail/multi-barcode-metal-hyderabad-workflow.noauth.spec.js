const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo } = require('../../utils/unique');

const state = makeState('e2e-multi-barcode-metal-hyderabad-state.json');

/**
 * E2E WORKFLOW - MULTI BARCODE AT HYDERABAD: METAL INWARD (100 pcs, 1000 g) -> LOT
 * -> BARCODE with "Multi Barcode" ticked (10 tags of 10 pcs / 100 g).
 * Hyderabad copy of multi-barcode-metal-workflow.noauth.spec.js (30-12-2026).
 *
 *   TC-MBH-01  Procurement > Stock Inward > Metal (Invoice / Stock / Direct, vendor
 *              SS Rajaa Jewelry HYD, Gold,Ring-HYD 91.60), "Barcode or Lot?" = No
 *   TC-MBH-02  Lot Generation (employee Sandbox)
 *   TC-MBH-03  Barcode Generation: Pieces 10, Gross Weight 100, Multi Barcode 10,
 *              no counter -> the save answers with 10 tag references. Hyderabad had
 *              no barcode print configuration on 30-12-2026: recorded as a setup gap
 *
 * One login does all three steps: Sandboxtest, password from HYD_PWD (put it in .env).
 * Numbers chain through e2e-multi-barcode-metal-hyderabad-state.json. MUST run headed.
 *   npm run test:multi-barcode-metal-hyderabad
 */

const HEAD_OFFICE = 'Hyderabad';
const VENDOR = 'SS Rajaa Jewelry HYD';
const LOGIN = { user: process.env.HYD_USER || 'Sandboxtest', pwd: process.env.HYD_PWD, bu: HEAD_OFFICE };

const DATA = {
  inward: {
    subTransactionType: 'Invoice', inwardType: 'Stock', purchaseType: 'Direct', vendor: VENDOR, purchaser: process.env.PURCHASER || 'Abc',
    item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Gold,Ring-HYD', purity: '91.60', noOfPcs: 100, grossWeightWithTare: 1000, rate: 6000 },
  },
  lot: { employee: 'Sandbox', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: {
    user: LOGIN,
    stockIdentityType: 'Stock',
    pieces: 10,
    grossWeight: 100,
    multiBarcode: Number(process.env.MULTI_BARCODE || 10),
    descriptions: { Descriptionttest: 'Test2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null,
    print: { destination: process.env.PRINTER || undefined, copies: Number(process.env.PRINT_COPIES || 1) }, // the post-save Barcode Print dialog: the (first) printer, Copies 1, Print (user 14-11-2026; default 1 copy since 19-11-2026, PRINT_COPIES overrides)
  },
};

test.describe('Multi Barcode Hyderabad - Metal Inward (100 pcs) - Lot - 10 tags - Workflow', () => {
  test.beforeAll(() => {
    if (!LOGIN.pwd) throw new Error('HYD_PWD is not set - add HYD_PWD=<Sandboxtest password> to .env');
  });

  test('TC-MBH-01 Hyderabad: metal inward 100 pcs / 1000 g (Direct, Stock, barcode-or-lot No)', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn(LOGIN);
    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({ subTransactionType: DATA.inward.subTransactionType, businessUnit: HEAD_OFFICE, inwardType: DATA.inward.inwardType, purchaseType: DATA.inward.purchaseType, vendor: DATA.inward.vendor, purchaser: DATA.inward.purchaser, invoiceNo: uniqueInvoiceNo() });
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem(DATA.inward.item);
    await metalInward.addItem();
    await metalInward.waitForIdle();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: new RegExp(DATA.inward.item.article, 'i') })).toHaveCount(1, { timeout: 30_000 });
    const saved = await metalInward.submit();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tags: [] });
    console.log(`Metal inward saved: ${inwardVoucherNo} (${DATA.inward.item.noOfPcs} pcs, ${DATA.inward.item.grossWeightWithTare} g)`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-MBH-02 Hyderabad: generate a lot from the inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-MBH-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn(LOGIN);
    const lotNo = await lotGeneration.generateLot({ vendor: DATA.inward.vendor, inwardNo: inwardVoucherNo, employee: DATA.lot.employee, location: DATA.lot.location, businessUnit: DATA.lot.businessUnit });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test('TC-MBH-03 Hyderabad: multi barcode - 10 tags of 10 pcs / 100 g from the lot', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-MBH-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);
    const b = DATA.barcode;
    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: b.stockIdentityType,
      vendor: DATA.inward.vendor,
      lotNo,
      pieces: b.pieces,
      grossWeight: b.grossWeight,
      multiBarcode: b.multiBarcode,
      additionalCharges: true,
      descriptions: b.descriptions,
      counter: b.counter,
      print: b.print,
    });
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const refs = (saved && saved.data && Array.isArray(saved.data.tagReferences)) ? saved.data.tagReferences : [];
    // Metal / Brand saves list the tags in tagReferences; a Stone save answers with
    // a receiptNo only - the lot's tags then come from the post-save lot-serial call
    const tags = refs.length ? refs.map((r) => r.tagNo).filter(Boolean) : (barcodeGeneration.lastLotTags || []).slice(-b.multiBarcode);
    console.log(`Multi barcode saved: ${tags.length} tag(s) ${JSON.stringify(tags)} (lot ${lotNo}, ${b.multiBarcode} x ${b.pieces} pcs / ${b.grossWeight} g)`);
    expect(tags.length, `the save must return ${b.multiBarcode} tag references (body ${JSON.stringify(saved).slice(0, 400)})`).toBe(b.multiBarcode);
    expect(new Set(tags).size, 'distinct tag numbers').toBe(b.multiBarcode);
    const printed = barcodeGeneration.lastPrint || {};
    if (printed.setupGap) {
      // qa has no barcode print configuration for this item type / location
      // (Brand at Kakkanad, 14-11-2026): the tags are saved, the print cannot be
      test.info().annotations.push({ type: 'setup-gap', description: `Barcode Print: ${printed.setupGap}` });
      console.log(`SETUP-GAP (qa): barcode print not possible - ${printed.setupGap}`);
      state.writeState({ tags, tagNo: tags[0], print: { setupGap: printed.setupGap } });
      return;
    }
    expect(printed.shown, 'the Barcode Print dialog opened after the save').toBe(true);
    expect(printed.destination, 'a print Destination was picked').toBeTruthy();
    expect(Number(printed.copies), 'Copies').toBe(b.print.copies);
    // the app confirms the print with "Done 10 barcode print jobs created." - ONE job per tag, whatever Copies says (14-11-2026 with 10 copies, 19-11-2026 with 1 copy)
    expect((printed.toasts || []).join(' | '), 'print confirmation toast').toMatch(new RegExp(`${tags.length} barcode print jobs? created`, 'i'));
    console.log(`Barcode print: template "${printed.template}", destination "${printed.destination}", copies ${printed.copies}, print answered ${printed.printStatus ?? 'no request'}`);
    state.writeState({ tags, tagNo: tags[0], print: { template: printed.template, destination: printed.destination, copies: printed.copies, status: printed.printStatus } });
  });
});
