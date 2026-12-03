const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { businessDate } = require('../../utils/unique');
const { nextCustomerName, uniqueMobileNumber } = require('../../utils/customer-name');
const { DEMO_FILES } = require('../../utils/demo-files');
const sessionCache = require('../../utils/session-cache');

const state = makeState('e2e-unregistered-purchase-state.json');

/**
 * E2E WORKFLOW — UNREGISTERED PURCHASE (Retail Operations > Operations > Unregister Purchase).
 *
 * A walk-in seller's old gold is bought over the POS counter: the seller is
 * registered as a retail customer first (the purchase form looks the
 * customer up by mobile number), then the purchase is entered and paid out.
 * Screen /pos/view-unregister-purchase, probed live 18-11-2026. Everything at
 * the Kakkanad head office:
 *
 *   TC-URP-01  admin: CRM > Customer Registration - a new Individual RETAIL
 *              customer (SioniqCustomer<n>, dynamic mobile number)
 *   TC-URP-02  admin (FORM login - the POS "+" needs the counter binding):
 *              Unregister Purchase "+": Entry Mode Direct, the customer's mobile
 *              number -> Customer / Member, Business Type Retail, Sales Executive
 *              Chandu, Jewellery Item Type Metal; item: Customer Purchase Mode
 *              "Customer Metal", Customer Purchase Type "OG" (Gold / 22 Karat -
 *              resolves the day's metal rate into Rate), Category Ring (pre-filled),
 *              Model Tendulkar (the former Sub Category select), 1 pc,
 *              10 g, purity 91.6 -> Add Item -> Payment (first cash mode, the
 *              whole payable) -> Save (CreateUnregisterPurchase); the list then
 *              shows Receipt Number / Customer Name / Mobile Number
 *
 * Numbers chain through e2e-unregistered-purchase-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';

const DATA = {
  customer: {
    kind: 'Individual',
    title: 'Mr.',
    gender: 'Male',
    dob: '01/12/1996',
    document: { type: 'Aadhar Card', file: DEMO_FILES.image1 },
    address: {},
  },
  purchase: {
    entryMode: 'Direct',
    businessType: 'Retail',
    salesExecutive: 'Chandu', // Kakkanad sales executive (QA lead 27-10-2026)
    jewelleryItemType: 'Metal',
    item: { purchaseMode: 'Customer Metal', purchaseType: 'OG', subCategory: process.env.URP_MODEL || 'Tendulkar', pieces: 1, grossWeight: 10, purity: 91.6 }, // subCategory = the "Model" select (productSubCategoryID, captioned Model since 27-11-2026; Ring offers Dhoni / Tendulkar - user: model Tendulkar)
    payment: { mode: 'Cash' }, // the first cash mode offered ("Cash Test Mode" at Kakkanad), the whole payable
  },
};

/** The POS forms need a FORM login (the replayed session cache lacks the POS counter binding). */
async function freshPosLogin(loginPage, page) {
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

test.describe('Unregistered Purchase - Retail Customer - POS Purchase - Workflow', () => {
  test('TC-URP-01 Kakkanad: register the seller as a retail customer (CRM > Customer Registration)', async ({ loginPage, customerRegistration }) => {
    test.setTimeout(600_000);
    state.reset();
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

  test('TC-URP-02 Kakkanad: unregistered purchase from the customer (Direct entry, cash payout)', async ({ loginPage, unregisteredPurchase, page }) => {
    test.setTimeout(600_000);
    const { customerName, customerMobile } = state.readState();
    expect(customerName && customerMobile, 'run TC-URP-01 first').toBeTruthy();
    await freshPosLogin(loginPage, page);

    await unregisteredPurchase.open();
    await unregisteredPurchase.openAddForm();
    await unregisteredPurchase.fillEntryDetails({
      mobile: customerMobile,
      customer: customerName,
      businessType: DATA.purchase.businessType,
      salesExecutive: DATA.purchase.salesExecutive,
      entryMode: DATA.purchase.entryMode,
      jewelleryItemType: DATA.purchase.jewelleryItemType,
    });
    const row = await unregisteredPurchase.addMetalItem(DATA.purchase.item);
    expect(row, 'added item row').toBeTruthy();
    const payable = await unregisteredPurchase.summaryNumber('Payable Amount');
    expect(payable, 'payable amount after Add Item').toBeGreaterThan(0);

    const paid = await unregisteredPurchase.disbursePayment(DATA.purchase.payment);
    console.log(`payout ${paid} against payable ${payable}`);

    const saved = await unregisteredPurchase.save();
    expect(saved, 'unregistered purchase save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const receiptNo = (saved.data && (saved.data.receiptNo || saved.data.docNo)) || '';
    state.writeState({ receiptNo, payable, paid });
    console.log(`Unregistered purchase saved: receipt ${receiptNo || '(no number in the save body)'} - ${customerName} / ${customerMobile} / payable ${payable}`);

    // the list keys rows by Receipt Number / Customer Name / Mobile Number
    await unregisteredPurchase.open();
    await unregisteredPurchase.waitForSpinner();
    const listed = page.getByRole('row').filter({ hasText: customerMobile }).first();
    await expect(listed, `purchase of ${customerName} listed`).toBeVisible({ timeout: 60_000 });
    console.log(`listed: ${((await listed.innerText()) || '').replace(/\s+/g, ' ').slice(0, 200)}`);
  });
});
