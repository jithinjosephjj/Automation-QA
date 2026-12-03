const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo, businessDate } = require('../../utils/unique');
const { nextCustomerName, uniqueMobileNumber } = require('../../utils/customer-name');
const { DEMO_FILES } = require('../../utils/demo-files');
const { STONE_ARTICLE } = require('../../utils/stone-article');
const sessionCache = require('../../utils/session-cache');
const { RetailInvoicePage } = require('../../pages/RetailInvoicePage');

const state = makeState('e2e-retail-stone-invoice-state.json');

/**
 * E2E WORKFLOW — STONE INWARD (Assorted Stock) -> LOT -> BARCODE -> RETAIL
 * CUSTOMER -> RETAIL SALES INVOICE (Invoice Source "Direct", cash) for a
 * STONE item, everything at the Kakkanad head office. Requested 27-11-2026
 * ("stone item invoice: stone inward -> lot -> barcode -> sales invoice").
 * The stone twin of retail-direct-invoice-workflow (metal) and
 * retail-brand-invoice-workflow (brand); the stone steps follow
 * tests/e2e/stone-inward-lot-barcode-workflow (TC-SLB).
 *
 *   TC-RSD-01  Kakkanad, admin: Procurement > Stock Inward > Stone (Stock / Direct,
 *              vendor RAJA; stone article Black Diamond, Without Tare, Gram, 4 pcs,
 *              6 g, return 5 %, ASSORTED STOCK ticked - the lot-eligibility gate)
 *   TC-RSD-02  Kakkanad, admin: Lot Generation (Item Type Stone, From Transaction
 *              Type Stone Inward, employee Ubaid, Location Kakkanad)
 *   TC-RSD-03  Kakkanad, suja:  Barcode Generation for the lot (Item Type Stone,
 *              the full 6 g, no counter - the retail invoice sells from stock)
 *   TC-RSD-04  Kakkanad, admin: CRM > Customer Registration - a new Individual
 *              RETAIL customer (SioniqCustomer<n>, dynamic mobile number)
 *   TC-RSD-05  Kakkanad, admin: Retail Operation > Operations > Invoice
 *              (/pos/view-sales-invoice), Invoice Source "Direct": the customer by
 *              mobile number, Sales Executive Chandu, scan the stone tag -> Add
 *              Item -> Proceed To Payment (Cash, full balance) -> Submit
 *              (CreateSalesInvoice, receiptNo)
 *
 * Earlier finding (24-09-2026): the B2B Metal Invoice refuses stone tags
 * (tests/not-implemented/stone-inward-sales-invoice-workflow); the RETAIL
 * invoice sold a brand tag on 27-11-2026 - TC-RSD-05 establishes the same for
 * stone and its failure message carries the scan response and toasts.
 *
 * Numbers chain through e2e-retail-stone-invoice-state.json. The POS "+" only
 * opens its form on a session that went through the login FORM - TC-RSD-05
 * clears the session cache. MUST run headed - see README.
 */

const HEAD_OFFICE = 'Kakkanad';
const VENDOR = process.env.VENDOR || 'RAJA';

const DATA = {
  inward: {
    inwardType: 'Stock',
    purchaseType: 'Direct',
    vendor: VENDOR,
    item: {
      refType: 'Combination',
      stoneArticle: STONE_ARTICLE, // "Black Diamond" since 10-11-2026 (the only article on RAJA's stone rate list)
      entryMode: 'Without Tare',
      uom: 'Gram',
      noOfPcs: 4, // under the 2,000,000 Stone Rule approval limit (29-09-2026)
      grossWeight: 6,
      returnPercent: 5, // mandatory per the stone-inward guide
      assortedStock: true, // lot eligibility gate (QA lead 04-09-2026): a plain stone inward cannot be lotted
    },
  },
  lot: { itemType: 'Stone', transactionType: 'Stone Inward', employee: 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: {
    user: { user: 'suja', pwd: '123', bu: HEAD_OFFICE }, // QA lead 23-10-2026: barcode login suja @ Kakkanad
    itemType: 'Stone',
    stockIdentityType: 'Stock',
    grossWeight: 6, // the full 6 g lot
    descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null, // no counter: the retail invoice sells the tag straight from stock (Invoice Source Direct)
  },
  customer: {
    kind: 'Individual',
    title: 'Mr.',
    gender: 'Male',
    dob: '01/12/1996',
    document: { type: 'Aadhar Card', file: DEMO_FILES.image1 },
    address: {},
  },
  invoice: {
    salesman: 'Chandu', // Kakkanad sales executive / helper (QA lead 27-10-2026)
    helper: 'Chandu',
    payment: { mode: 'Cash' }, // the first cash mode ("Cash Test Mode" at Kakkanad), full balance due
  },
};

/** The POS Invoice form needs a FORM login (the replayed session cache lacks the POS counter binding). */
async function freshPosLogin(loginPage, page) {
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

test.describe('Retail Stone Invoice - Stone Inward - Lot - Barcode - Customer - Workflow', () => {
  test('TC-RSD-01 Kakkanad: stone inward (Direct, Stock, Assorted Stock)', async ({ loginPage, stoneInward, page }) => {
    test.setTimeout(600_000);
    state.reset(); // a new inward starts a new chain
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await stoneInward.open();
    await stoneInward.selectTab();
    await stoneInward.openAddWizard();
    const invoiceNo = uniqueInvoiceNo().replace(/[^A-Za-z0-9]/g, '');
    await stoneInward.fillBasicDetails({
      inwardType: DATA.inward.inwardType,
      purchaseType: DATA.inward.purchaseType,
      vendor: DATA.inward.vendor,
      invoiceNo,
      invoiceDate: businessDate(0).replace(/-/g, '/'),
    });
    await stoneInward.clickNext();
    await expect(stoneInward.select('refType')).toBeVisible({ timeout: 30_000 });

    await stoneInward.fillItem(DATA.inward.item);
    await stoneInward.addItem();
    await expect.poll(async () => stoneInward.summaryText(), { timeout: 20_000 }).toMatch(new RegExp(`Vendor Name\\s*:\\s*${DATA.inward.vendor}`));
    if (!(await stoneInward.submitBtn.isVisible({ timeout: 3_000 }).catch(() => false))) await stoneInward.clickNext();
    await expect(stoneInward.submitBtn).toBeVisible({ timeout: 30_000 });
    const saved = await stoneInward.submit();
    expect(saved, 'stone inward save response').toBeTruthy();
    const inwardVoucherNo = await stoneInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tagNo: null, customerName: null, customerMobile: null, invoiceDocNo: null });
    console.log(`Stone inward saved: ${inwardVoucherNo} (invoice ${invoiceNo})`);

    await stoneInward.verifyPrintPreview({ screenshot: 'test-results/screens/tc-rsd-01-print-preview.png' });
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
    await stoneInward.verifyRowInList(inwardVoucherNo);
  });

  test('TC-RSD-02 Kakkanad: generate a lot from the assorted stone inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-RSD-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const lotNo = await lotGeneration.generateLot({
      itemType: DATA.lot.itemType,
      transactionType: DATA.lot.transactionType,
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

  test('TC-RSD-03 Kakkanad: generate the stone barcode for the lot (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-RSD-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);

    const saved = await barcodeGeneration.generateTag({
      itemType: DATA.barcode.itemType,
      stockIdentityType: DATA.barcode.stockIdentityType,
      vendor: DATA.inward.vendor,
      lotNo,
      grossWeight: DATA.barcode.grossWeight,
      descriptions: DATA.barcode.descriptions,
      counter: DATA.barcode.counter,
    });
    expect(saved, 'barcode save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(STONE_ARTICLE);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Stone barcode tag generated: ${tagNo}`);
  });

  test('TC-RSD-04 Kakkanad: register a retail customer (CRM > Customer Registration)', async ({ loginPage, customerRegistration }) => {
    test.setTimeout(600_000);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-RSD-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await customerRegistration.open();
    await customerRegistration.openAddForm();
    const customerName = nextCustomerName();
    const customerMobile = uniqueMobileNumber();
    await customerRegistration.fillCustomer({
      ...DATA.customer,
      name: customerName,
      contactNumber: customerMobile,
      anniversary: businessDate(0).replace(/-/g, '/'),
      email: `qa${Date.now()}@example.com`,
      document: DATA.customer.document, // Aadhar number = the fixed CustomerRegistrationPage default (6622 2350 9284)
    });
    const saved = await customerRegistration.submitCustomer();
    expect(saved, 'customer save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const customerCode = (saved.data && (saved.data.customerCode || saved.data.receiptNo || saved.data.customerID)) || '';
    state.writeState({ customerName, customerMobile, customerCode });
    console.log(`Retail customer registered: ${customerName} (mobile ${customerMobile}, code ${customerCode || '-'})`);
    expect(customerRegistration.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-RSD-05 Kakkanad: retail sales invoice (Invoice Source Direct) for the stone tag, cash', async ({ loginPage, retailInvoice, page }) => {
    test.setTimeout(600_000);
    const { tagNo, customerName, customerMobile } = state.readState();
    expect(tagNo && customerName, 'run TC-RSD-04 first').toBeTruthy();
    await freshPosLogin(loginPage, page);

    const body = await retailInvoice.createDirectInvoice({
      customer: customerName,
      mobile: customerMobile,
      salesman: DATA.invoice.salesman,
      helper: DATA.invoice.helper,
      tagNo,
      payment: DATA.invoice.payment,
    });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    const invoiceDocNo = RetailInvoicePage.numberOf(body);
    expect(invoiceDocNo, `invoice document number in the save body: ${JSON.stringify(body).slice(0, 300)}`).toBeTruthy();
    state.writeState({ invoiceDocNo });
    console.log(`Retail stone invoice saved: ${invoiceDocNo} (tag ${tagNo}, customer ${customerName})`);
    expect(retailInvoice.printPreviewError, 'print template preview').toBeFalsy();
  });
});
