const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo, businessDate } = require('../../utils/unique');
const { nextCustomerName, uniqueMobileNumber } = require('../../utils/customer-name');
const { DEMO_FILES } = require('../../utils/demo-files');
const sessionCache = require('../../utils/session-cache');
const { RetailInvoicePage } = require('../../pages/RetailInvoicePage');

const state = makeState('e2e-retail-brand-invoice-state.json');

/**
 * E2E WORKFLOW — BRAND INWARD -> LOT -> BARCODE -> RETAIL CUSTOMER -> RETAIL
 * SALES INVOICE (Invoice Source "Direct", cash) for a BRAND item, everything
 * at the Kakkanad head office. Requested 27-11-2026 ("brand item invoice:
 * brand inward -> lot -> barcode -> retail sales invoice"). The brand twin of
 * the metal chain retail-direct-invoice-workflow; the brand steps follow
 * tests/e2e/brand-inward-lot-barcode-workflow (TC-BLB).
 *
 *   TC-RBD-01  Kakkanad, admin: Procurement > Stock Inward > Brand (Invoice /
 *              Stock / Direct, vendor RAJA; Gold / Ring / brand Amraa / Tendulkar
 *              91.60, 10 pcs, 20 g, MRP 90000, no discount)
 *   TC-RBD-02  Kakkanad, admin: Lot Generation (Item Type Brand, From Transaction
 *              Type Brand Inward, employee Ubaid, Location Kakkanad)
 *   TC-RBD-03  Kakkanad, suja:  Barcode Generation for the lot (Item Type Brand,
 *              Brand Name + Pricing Amount mandatory, 1 piece, no counter - the
 *              retail invoice sells straight from stock)
 *   TC-RBD-04  Kakkanad, admin: CRM > Customer Registration - a new Individual
 *              RETAIL customer (SioniqCustomer<n>, dynamic mobile number)
 *   TC-RBD-05  Kakkanad, admin: Retail Operation > Operations > Invoice
 *              (/pos/view-sales-invoice), Invoice Source "Direct": the customer by
 *              mobile number, Sales Executive Chandu, scan the brand tag -> Add
 *              Item -> Proceed To Payment (Cash, full balance) -> Submit
 *              (CreateSalesInvoice, receiptNo)
 *
 * Earlier finding (24-09 / 16-11-2026): the B2B Metal Invoice answers "Tag not
 * found" for brand tags (tests/not-implemented/brand-inward-sales-invoice-
 * workflow); whether the RETAIL invoice sells a brand tag is what TC-RBD-05
 * establishes - its failure message carries the scan response and toasts.
 *
 * Numbers chain through e2e-retail-brand-invoice-state.json. The POS "+" only
 * opens its form on a session that went through the login FORM - TC-RBD-05
 * clears the session cache. MUST run headed - see README.
 */

const HEAD_OFFICE = 'Kakkanad';
const VENDOR = process.env.VENDOR || 'RAJA';

const DATA = {
  inward: {
    vendor: VENDOR,
    purchaseType: 'Direct',
    costCenter: HEAD_OFFICE,
    inwardType: 'Stock',
    purchaser: 'Ajin G',
    item: {
      referenceType: 'Combination',
      groupCategory: 'Gold',
      category: 'Ring',
      brand: 'Amraa',
      article: 'Tendulkar',
      purity: '91.60',
      noOfPcs: 10,
      grossWeight: 20,
      mrp: 90000, // inward amount caps at 950000 (Exceeds max) - keep MRP x pcs under it
      discountPercent: 0, // the LOT's amount (MRP x pcs) is capped at the inward's TAXABLE value - any discount blocks Add To Lot
    },
  },
  lot: { itemType: 'Brand', transactionType: 'Brand Inward', employee: 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: {
    user: { user: 'suja', pwd: '123', bu: HEAD_OFFICE }, // QA lead 23-10-2026: barcode login suja @ Kakkanad
    itemType: 'Brand',
    stockIdentityType: 'Stock',
    grossWeight: 10, // within the inward's 20 g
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

test.describe('Retail Brand Invoice - Brand Inward - Lot - Barcode - Customer - Workflow', () => {
  test('TC-RBD-01 Kakkanad: brand inward (Direct, Stock)', async ({ loginPage, brandInward, page }) => {
    test.setTimeout(600_000);
    state.reset(); // a new inward starts a new chain
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await brandInward.open();
    await brandInward.selectTab();
    await brandInward.openAddWizard();
    // Sub Transaction Type defaults to Invoice on the Brand wizard
    await expect.poll(async () => brandInward.selectValue('subTransactionType'), { timeout: 20_000 }).toBe('Invoice');
    await brandInward.fillBasicDetails({
      vendor: DATA.inward.vendor,
      purchaseType: DATA.inward.purchaseType,
      costCenter: DATA.inward.costCenter,
      inwardType: DATA.inward.inwardType,
      purchaser: DATA.inward.purchaser,
      invoiceNo: uniqueInvoiceNo(),
    });
    await brandInward.clickNext();
    await expect(brandInward.select('referenceType')).toBeVisible({ timeout: 30_000 });

    await brandInward.fillItem(DATA.inward.item);
    await brandInward.addItem();
    await expect.poll(async () => brandInward.summaryText(), { timeout: 20_000 }).toContain(`No. of Pieces : ${DATA.inward.item.noOfPcs}`);
    if (!(await brandInward.submitBtn.isVisible({ timeout: 3_000 }).catch(() => false))) await brandInward.clickNext();
    await expect(brandInward.submitBtn).toBeVisible({ timeout: 30_000 });
    const saved = await brandInward.submit();
    expect(saved, 'brand inward save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await brandInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tagNo: null, customerName: null, customerMobile: null, invoiceDocNo: null });
    console.log(`Brand inward saved: ${inwardVoucherNo}`);

    await brandInward.verifyPrintPreview({ screenshot: 'test-results/screens/tc-rbd-01-print-preview.png' });
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
    await brandInward.verifyRowInList(inwardVoucherNo);
  });

  test('TC-RBD-02 Kakkanad: generate a lot from the brand inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-RBD-01 first').toBeTruthy();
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

  test('TC-RBD-03 Kakkanad: generate the brand barcode for the lot (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-RBD-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);

    const saved = await barcodeGeneration.generateTag({
      itemType: DATA.barcode.itemType,
      stockIdentityType: DATA.barcode.stockIdentityType,
      vendor: DATA.inward.vendor,
      lotNo,
      brand: DATA.inward.item.brand, // Brand Name is mandatory for brand tags
      amount: DATA.inward.item.mrp, // so is the Pricing Amount (1 pc x MRP)
      grossWeight: DATA.barcode.grossWeight,
      pieces: 1,
      additionalCharges: true, // every barcode needs Additional Charges (QA lead 26-09-2026)
      descriptions: DATA.barcode.descriptions,
      counter: DATA.barcode.counter,
    });
    expect(saved, 'barcode save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(DATA.inward.item.article);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Brand barcode tag generated: ${tagNo}`);
  });

  test('TC-RBD-04 Kakkanad: register a retail customer (CRM > Customer Registration)', async ({ loginPage, customerRegistration }) => {
    test.setTimeout(600_000);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-RBD-03 first').toBeTruthy();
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

  test('TC-RBD-05 Kakkanad: retail sales invoice (Invoice Source Direct) for the brand tag, cash', async ({ loginPage, retailInvoice, page }) => {
    test.setTimeout(600_000);
    const { tagNo, customerName, customerMobile } = state.readState();
    expect(tagNo && customerName, 'run TC-RBD-04 first').toBeTruthy();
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
    console.log(`Retail brand invoice saved: ${invoiceDocNo} (tag ${tagNo}, customer ${customerName})`);
    expect(retailInvoice.printPreviewError, 'print template preview').toBeFalsy();
  });
});
