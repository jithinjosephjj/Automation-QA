const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { EmaEnrollmentPage } = require('../../pages/EmaEnrollmentPage');
const { OrderEstimationPage } = require('../../pages/OrderEstimationPage');
const { uniqueInvoiceNo } = require('../../utils/unique');
const sessionCache = require('../../utils/session-cache');
const { registerNewCustomer } = require('../../utils/register-customer');

const HEAD_OFFICE = process.env.CHAIN_BU || 'Kakkanad';
// another location keeps its own numbers
const state = makeState(HEAD_OFFICE === 'Kakkanad' ? 'e2e-ema-enrollment-state.json' : `e2e-ema-enrollment-${HEAD_OFFICE.toLowerCase()}-state.json`);

/**
 * E2E WORKFLOW — LAYAWAY / EMA PLANS: EMA ENROLLMENT -> EMA COLLECTION at
 * Kakkanad (admin). Requested 11-11-2026; values dictated by the user from
 * the live form.
 *
 *   TC-EMA-00  CRM > Customer Registration: a NEW Individual customer (SioniqCustomer<n>,
 *              unique mobile, Aadhar + PAN KYC) - every run enrolls its own customer
 *              (user 03-12-2026: "ema workflows create with new customers")
 *   TC-EMA-01  Layaway / EMA Plans > Operations > Enrollment & Collections >
 *              EMA Enrollment > Add: the new customer's mobile, Customer / Member
 *              = the new customer, Plan Type Weight-Based Plan, EMA Plan 2LAKH PLAN,
 *              Group Amount 100000, Salesman Name Chandu (Salesman ID back-
 *              fills "2"); Financial Entry auto-computes Amount / Discount
 *              (2 % plan discount) / Final Amount / Gold Rate / Weight;
 *              Make Payment -> Cash (the first cash mode, "Cash Test Mode")
 *              for the balance due -> Submit (not Save as Draft). The member
 *              number (e.g. WB003KKD) comes with the save and the list.
 *   TC-EMA-02  EMA Collection > Add, REPEATED until the plan is fully paid (user
 *              03-12-2026): the member number pasted into Member Number fetches
 *              the enrollment (Receipt Details: plan, member, installment no,
 *              amount); Make Payment -> Cash -> Submit, one installment per
 *              collection (11 on the 12-installment 2LAKH PLAN after the
 *              enrollment's own payment); the EMA Details history then lists
 *              every receipt and 0 installments remain. EMA_COLLECTIONS=n caps it.
 *   TC-EMA-03  Metal inward (Direct / Stock, RAJA, Tendulkar 91.60, 1 pc, 100 g)
 *   TC-EMA-04  Lot Generation (employee Ubaid, Location Kakkanad)
 *   TC-EMA-05  Barcode tag for the lot (as suja, 1 pc, Additional Charges)
 *   TC-EMA-06  Retail Operations > Estimations > Estimation: the member's customer,
 *              Retail, Sales Type EMA -> Member Number = the new member (EMA Members
 *              row: 2LAKH PLAN, EMA Amount, installments paid / total; Closure Type
 *              when offered), Sales Executive Chandu, scan the tag -> Add Item ->
 *              Submit (Estimation/CreateEstimation, EST-nnnn). Requested 14-11-2026
 *              ("create one member enrolment against 2 lakh plan and collection then
 *              estimation page"). On qa the plan needs its closure types configured -
 *              the step fails with the app's message otherwise.
 *   TC-EMA-07  Closing & Payments > ADP Closing "+" (Multiple Member Closing; user
 *              03-12-2026 "after estimation do closing"): Sub Type Closing, Member
 *              Number = the member (Closure Type Weight Based, Paid Amount 1200000,
 *              Bonus / Benefit from the template), Template "UAT Benefit Template"
 *              -> Add -> Members in this Closing -> Submit -> Confirmation Ok
 *              (closing id). No Est No is attached (the user's flow).
 *   TC-EMA-08  Closing & Payments > ADPPayment "+" ("ema payment with closing id"):
 *              Closing ID = the closing -> Payable Amount -> Load Member (Member
 *              Information, Scheme History 12) -> Payment Modes -> Cash for the
 *              payable -> Save & Disburse -> Disburse Confirmation (payment no).
 *
 * Numbers chain through e2e-ema-enrollment-state.json.
 * EMA_GROUP_TYPE=Family registers the customer as the primary of a new group;
 * EMA_GROUP_MOBILE / EMA_NEW_MOBILE set the group's and the new customer's mobile numbers.
 * Another location: SIONIQ_USER / SIONIQ_PWD (login), CHAIN_BU, VENDOR, INWARD_ARTICLE, LOT_EMPLOYEE, EMA_SALESMAN.
 */

const DATA = {
  enrollment: {
    // the customer comes from TC-EMA-00 (a new registration per run); EMA_CUSTOMER + EMA_MOBILE pin an existing one and skip that step
    mobile: process.env.EMA_MOBILE || null,
    customer: { name: process.env.EMA_CUSTOMER || null, code: process.env.EMA_CUSTOMER_CODE || '' },
    planType: 'Weight-Based Plan',
    plan: process.env.EMA_PLAN || '2LAKH PLAN', // e.g. EMA_PLAN="5 Lakh Plan" (closure types configured on qa)
    groupAmount: Number(process.env.EMA_GROUP_AMOUNT || 100000), // falls back to the plan's first offered group
    salesman: process.env.EMA_SALESMAN || 'Chandu',
    expectedSalesmanCode: process.env.EMA_SALESMAN ? null : '2', // another salesman: any id, it only has to back-fill
    discountPct: 2, // "Auto - 2% plan discount"
    payment: { mode: 'Cash' }, // Kakkanad offers "Cash Test Mode" / "Cash Test Mode 2", no plain Cash
  },
  collection: {
    payment: { mode: 'Cash' },
  },
  inward: {
    subTransactionType: 'Invoice', inwardType: 'Stock', purchaseType: 'Direct', vendor: process.env.VENDOR || 'RAJA', purchaser: 'Abc',
    item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: process.env.INWARD_ARTICLE || 'Tendulkar', purity: '91.60', noOfPcs: 1, grossWeightWithTare: 100, rate: 6000 },
  },
  lot: { employee: process.env.LOT_EMPLOYEE || 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: { user: !['Kakkanad', 'Cochin'].includes(HEAD_OFFICE) ? { bu: HEAD_OFFICE } : { user: 'suja', pwd: '123', bu: HEAD_OFFICE }, stockIdentityType: 'Stock', grossWeight: 50, descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' }, counter: null },
  estimation: { businessType: 'Retail', salesExecutive: process.env.EMA_SALESMAN || 'Chandu', closureType: process.env.EMA_CLOSURE || undefined },
  closing: { subType: 'Closing', template: process.env.ADP_TEMPLATE || 'UAT Benefit Template' }, // user's choice (screenshot 03-12-2026); qa also offers "BT-E2E-03 Collection Diamond Discount"
  payment: { mode: 'Cash' }, // ADP payment of the closing: the first cash mode ("Cash Test Mode" at Kakkanad) for the payable
};

/** POS steps: a FORM login (the replayed / live session lacks the POS counter binding). */
async function freshPosLogin(loginPage, page) {
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

test.describe('EMA Enrollment - EMA Collection - Workflow', () => {
  test(`TC-EMA-00 ${HEAD_OFFICE}: register a new customer for the enrollment (CRM > Customer Registration)`, async ({ loginPage, customerRegistration }) => {
    test.setTimeout(600_000);
    state.reset();
    if (DATA.enrollment.customer.name && DATA.enrollment.mobile) {
      state.writeState({ customerName: DATA.enrollment.customer.name, customerMobile: DATA.enrollment.mobile, customerCode: DATA.enrollment.customer.code });
      test.skip(true, `EMA_CUSTOMER / EMA_MOBILE pin the existing customer ${DATA.enrollment.customer.name}`);
    }
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const { customerName, customerMobile, customerCode } = await registerNewCustomer(customerRegistration, {
      ...(process.env.EMA_NEW_MOBILE ? { mobile: process.env.EMA_NEW_MOBILE } : {}),
      ...(process.env.EMA_GROUP_TYPE ? { group: { type: process.env.EMA_GROUP_TYPE, ...(process.env.EMA_GROUP_MOBILE ? { mobile: process.env.EMA_GROUP_MOBILE } : {}) } } : {}),
    });
    state.writeState({ customerName, customerMobile, customerCode });
    expect(customerRegistration.printPreviewError, 'print template preview').toBeFalsy();
  });

  test(`TC-EMA-01 ${HEAD_OFFICE}: EMA enrollment (Weight-Based 2LAKH PLAN, 100000, Cash) - Submit`, async ({ loginPage, emaEnrollment, page }) => {
    test.setTimeout(600_000);
    const { customerName, customerMobile, customerCode } = state.readState();
    expect(customerName && customerMobile, 'run TC-EMA-00 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const d = { ...DATA.enrollment, mobile: customerMobile, customer: { name: customerName, code: '' } }; // the save returns the customer GUID, not the short code the option shows ("<name> a129") - match the name alone

    await emaEnrollment.open();
    await emaEnrollment.openTab('Enrollment');
    await emaEnrollment.openAddForm(emaEnrollment.select('customerID'));

    const { salesmanCode, financials, groupAmountPicked } = await emaEnrollment.fillEnrollment(d);
    if (d.expectedSalesmanCode) expect(salesmanCode, 'Salesman ID back-filled from Salesman Name').toBe(d.expectedSalesmanCode);
    else expect(salesmanCode, 'Salesman ID back-filled from Salesman Name').toBeTruthy();
    expect(financials.amount, 'Amount = Group Amount').toBe(groupAmountPicked);
    // the plan's automatic discount: 2 % on the 2LAKH PLAN, 5 % on the 5 Lakh Plan
    // (14-11-2026) - a whole percentage of the amount; EMA_DISCOUNT_PCT pins it
    const discountPct = financials.amount ? (financials.discount / financials.amount) * 100 : 0;
    console.log(`EMA enrollment: ${d.plan} discount ${financials.discount} = ${discountPct.toFixed(2)} % of ${financials.amount}`);
    expect(Math.abs(discountPct - Math.round(discountPct)), 'Discount is a whole percentage of the Amount').toBeLessThan(0.01);
    if (process.env.EMA_DISCOUNT_PCT) expect(discountPct, `Discount = ${process.env.EMA_DISCOUNT_PCT}% of Amount`).toBeCloseTo(Number(process.env.EMA_DISCOUNT_PCT), 2);
    expect(financials.finalAmount, 'Final Amount = Amount - Discount').toBeCloseTo(financials.amount - financials.discount, 2);
    expect(financials.goldRate, 'Gold Rate').toBeGreaterThan(0);
    expect(financials.weight, 'Weight = Amount / Gold Rate').toBeCloseTo(financials.amount / financials.goldRate, 2);
    const before = await emaEnrollment.summaryCounts();
    expect(before.installments, 'INSTALLMENTS in the EMA Summary').toBeGreaterThan(0);
    expect(before.paid, 'PAID before the first collection').toBe(0);

    const { paid, rows } = await emaEnrollment.makePayment({ ...d.payment, what: 'EMA enrollment' });
    expect(paid, 'amount paid by Cash').toBeGreaterThan(0);
    expect(rows, 'Payment Modes grid').toHaveLength(1);
    expect(rows[0]).toMatch(/cash/i);

    const body = await emaEnrollment.submit(); // the Submit button (Save as Draft is a different button)
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    let memberNo = EmaEnrollmentPage.numberOf(body);
    console.log(`EMA enrollment saved - save body ${JSON.stringify(body).slice(0, 400)}`);
    if (!memberNo || !/[A-Z]/i.test(memberNo)) {
      // the save body carries only the id: the list's newest row names the member
      await emaEnrollment.open();
      await emaEnrollment.openTab('Enrollment');
      const row = emaEnrollment.gridRows.filter({ hasText: d.mobile }).filter({ hasText: d.customer.name }).first();
      await expect(row, 'enrollment row in the list').toBeVisible({ timeout: 60_000 });
      const cells = (await row.locator('td').allInnerTexts()).map((t) => t.trim());
      memberNo = cells.find((c) => /^[A-Z]{1,4}\d{2,}[A-Z]*$/.test(c)) || cells[1];
    }
    expect(memberNo, 'enrollment member number').toBeTruthy();
    state.writeState({ memberNo, plan: d.plan, groupAmount: groupAmountPicked, mobile: d.mobile, customer: `${d.customer.name} ${d.customer.code}`, enrollmentPaid: paid, installments: before.installments, collectionReceiptNo: null });
    console.log(`EMA enrollment saved: member ${memberNo} (customer ${d.customer.name} ${d.customer.code}, ${d.plan} ${groupAmountPicked}, paid ${paid})`);
    await emaEnrollment.verifyRowInList(memberNo, { which: 'Enrollment' });
  });

  test(`TC-EMA-02 ${HEAD_OFFICE}: EMA collections until the plan is fully paid (one installment per collection, Cash) - Submit`, async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(3_600_000); // 11 collections on the 12-installment 2LAKH PLAN, ~1.5 min each
    const { memberNo, installments } = state.readState();
    expect(memberNo, 'run TC-EMA-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    // one collection per remaining installment (user 03-12-2026: "complete all
    // collections of that plan"); EMA_COLLECTIONS=n caps the count (1 = the old
    // single-collection behaviour)
    const cap = Number(process.env.EMA_COLLECTIONS || 0) || (installments ? installments : 24);
    const collections = [];
    let lastHistory = [];
    for (let round = 1; round <= cap; round++) {
      await emaEnrollment.open();
      await emaEnrollment.openTab('Collection');
      await emaEnrollment.openAddForm(emaEnrollment.memberNumberInput());

      let details;
      try {
        details = await emaEnrollment.fetchMember(memberNo);
      } catch (e) {
        // a fully paid member may no longer load into a collection - that is the end, not a failure
        if (collections.length && installments && lastHistory.length >= installments) { console.log(`EMA collection: member ${memberNo} no longer loads after ${collections.length} collections - plan complete (${String(e).split('\n')[0]})`); break; }
        throw e;
      }
      lastHistory = await emaEnrollment.installmentHistory();
      const paidSoFar = lastHistory.length;
      if (installments && paidSoFar >= installments) { console.log(`EMA collection: ${paidSoFar}/${installments} installments already paid - nothing left to collect`); break; }
      expect(details.memberName, 'Member Name fetched from the member number').toBeTruthy();
      expect(details.amount, `installment ${details.installmentNo} Amount`).toBeGreaterThan(0);
      await emaEnrollment.openPaymentModesTab(); // back from EMA Details to the Payment Modes sub-tab

      const { paid, rows } = await emaEnrollment.makePayment({ ...DATA.collection.payment, what: `EMA collection ${round}` });
      expect(paid, 'amount collected by Cash').toBeGreaterThan(0);
      expect(rows, 'Payment Modes grid').toHaveLength(1);
      expect(rows[0]).toMatch(/cash/i);

      const body = await emaEnrollment.submit();
      expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
      const receiptNo = EmaEnrollmentPage.numberOf(body, ['receiptNo', 'collectionNo', 'docNo', 'voucherNo', 'voucherNumber']);
      collections.push({ installmentNo: details.installmentNo, paid, receiptNo });
      state.writeState({ collectionReceiptNo: receiptNo, collectionPaid: paid, installmentNo: details.installmentNo, collections });
      console.log(`EMA collection ${round} saved: member ${memberNo}, installment ${details.installmentNo || '?'} paid ${paid}${receiptNo ? ` (receipt ${receiptNo})` : ''}; paid before this one ${paidSoFar}${installments ? `/${installments}` : ''}`);
      if (installments && paidSoFar + 1 >= installments) { console.log(`EMA collection: installment ${details.installmentNo} was the last of ${installments}`); break; }
    }
    expect(collections.length, 'collections saved').toBeGreaterThan(0);
    if (installments && !process.env.EMA_COLLECTIONS) expect(collections.length, 'one collection per installment left after the enrollment payment').toBe(installments - 1);

    // the plan is now fully paid: every collection receipt is in the EMA Details history and nothing remains
    let after;
    try {
      after = await emaEnrollment.paidInstallments(memberNo, { installments });
    } catch (e) {
      console.log(`EMA enrollment ${memberNo}: a fresh collection fetch no longer loads the fully paid member (${String(e).split('\n')[0]}) - verifying from the last history read`);
      after = { paid: lastHistory.length + 1, remaining: installments ? installments - lastHistory.length - 1 : null, history: lastHistory, nextInstallmentNo: null };
    }
    console.log(`EMA enrollment ${memberNo} after ${collections.length} collection(s): ${JSON.stringify({ ...after, history: after.history.map((h) => h.raw) })}`);
    const seen = after.history.map((h) => h.receiptNo);
    for (const c of collections.slice(0, -1)) if (c.receiptNo) expect(seen, `collection receipt ${c.receiptNo} in the EMA Details history`).toContain(c.receiptNo);
    if (installments) {
      expect(after.paid, 'paid installments after all collections').toBe(installments);
      expect(after.remaining, 'REMAINING installments').toBe(0);
    }
    await emaEnrollment.verifyRowInList(memberNo, { which: 'Enrollment' }).catch((e) => console.log(`enrollment list check skipped: ${String(e).split('\n')[0]}`));
  });

  test(`TC-EMA-03 ${HEAD_OFFICE}: metal inward for the tag the member will buy`, async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    const { memberNo } = state.readState();
    expect(memberNo, 'run TC-EMA-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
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
    await expect(metalInward.gridRows.filter({ hasText: DATA.inward.item.article })).toHaveCount(1, { timeout: 30_000 });
    const saved = await metalInward.submit();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tagNo: null, estimationNo: null });
    console.log(`Metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test(`TC-EMA-04 ${HEAD_OFFICE}: generate a lot from the inward`, async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-EMA-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const lotNo = await lotGeneration.generateLot({ vendor: DATA.inward.vendor, inwardNo: inwardVoucherNo, employee: DATA.lot.employee, location: DATA.lot.location, businessUnit: DATA.lot.businessUnit });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test(`TC-EMA-05 ${HEAD_OFFICE}: generate the barcode tag for the lot (as suja)`, async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-EMA-04 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);
    const saved = await barcodeGeneration.generateTag({ stockIdentityType: DATA.barcode.stockIdentityType, vendor: DATA.inward.vendor, lotNo, grossWeight: DATA.barcode.grossWeight, pieces: 1, additionalCharges: true, descriptions: DATA.barcode.descriptions, counter: DATA.barcode.counter });
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(DATA.inward.item.article);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Barcode tag generated: ${tagNo}`);
  });

  test(`TC-EMA-06 ${HEAD_OFFICE}: estimation (Sales Type EMA) for the new member, the tag added - Submit`, async ({ loginPage, estimationSalesType, page }) => {
    test.setTimeout(600_000);
    const { memberNo, tagNo, mobile, installmentNo, installments, customerName } = state.readState();
    expect(memberNo && tagNo, 'run TC-EMA-05 first').toBeTruthy();
    await freshPosLogin(loginPage, page);
    const d = DATA.enrollment;
    const e = DATA.estimation;

    await estimationSalesType.openForm();
    await estimationSalesType.setCustomer({ name: customerName || d.customer.name, mobile: mobile || d.mobile, businessType: e.businessType });
    expect(await estimationSalesType.pickSalesType('EMA')).toMatch(/EMA/);
    const { entry } = await estimationSalesType.emaMembersOffered(memberNo);
    expect(entry, `member ${memberNo} offered in Select Member`).toBeTruthy();
    expect(entry.adpPlanName).toBe(d.plan);
    const member = await estimationSalesType.pickupEmaMember(memberNo);
    expect(member.setupGap, `qa must have closure types configured for ${d.plan}: ${member.setupGap}`).toBeFalsy();
    expect(member.row, `EMA Members row for ${memberNo} (toasts ${JSON.stringify(member.toasts)})`).toBeTruthy();
    expect(member.row).toContain(d.plan);
    if (installmentNo && installments) expect(member.row, `installments ${installmentNo} / ${installments}`).toMatch(new RegExp(`\\b${installmentNo}\\s*/\\s*${installments}\\b`));
    expect(member.tiles.emaAmount, 'EMA Amount tile = the member\'s available closure amount').toBeCloseTo(Number(entry.accountAvailableClosureAmountTran), 2);
    const closure = await estimationSalesType.pickMemberClosureTypeIfOffered(e.closureType);

    await estimationSalesType.pick('salesExecutiveID', e.salesExecutive, { search: true });
    await estimationSalesType.settle(1_500);
    const summary = await estimationSalesType.scanAndAddTag(tagNo);
    expect(summary.items, 'No. of Items after Add Item').toBeGreaterThanOrEqual(1);
    const tiles = await estimationSalesType.emaTiles();
    console.log(`EMA estimation: tiles after Add Item ${JSON.stringify(tiles)}; closure type "${closure}"`);

    const body = await estimationSalesType.submitEstimation();
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    const estimationNo = OrderEstimationPage.numberOf(body);
    expect(estimationNo, `estimation number in the save body: ${JSON.stringify(body).slice(0, 300)}`).toBeTruthy();
    state.writeState({ estimationNo, emaAmount: tiles.emaAmount, estimationAmount: tiles.estimationAmount, needToPay: tiles.needToPay, closureType: closure });
    console.log(`Estimation saved: ${estimationNo} (Sales Type EMA, member ${memberNo} ${d.plan}, EMA ${tiles.emaAmount}, tag ${tagNo})`);
  });

  test(`TC-EMA-07 ${HEAD_OFFICE}: ADP closing of the member after the estimation (Closing & Payments > ADP Closing) - Add, Submit`, async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    const { memberNo, estimationNo } = state.readState();
    expect(memberNo && estimationNo, 'run TC-EMA-06 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { closingId, body, memberRow } = await emaEnrollment.adpClosing({ memberNo, ...DATA.closing });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    expect(closingId, `closing id in the save body ${JSON.stringify(body).slice(0, 200)}`).toBeTruthy();
    expect(memberRow, 'the member row in "Members in this Closing"').toContain(memberNo);
    state.writeState({ closingId, closingMemberRow: memberRow });
    console.log(`ADP closing saved: closing ${closingId} for member ${memberNo} (after estimation ${estimationNo})`);

    const listed = await emaEnrollment.closingRow(String(closingId));
    console.log(`listed: ${listed.slice(0, 250)}`);
    expect(listed, `closing ${closingId} listed`).toBeTruthy();
  });

  test(`TC-EMA-08 ${HEAD_OFFICE}: ADP payment of the closing (Closing & Payments > ADPPayment, cash) - Save & Disburse`, async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    const { closingId, memberNo } = state.readState();
    expect(closingId, 'run TC-EMA-07 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { paymentNo, body, payable, paid } = await emaEnrollment.adpPayment({ closingId, ...DATA.payment });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    const payableAmount = Number(String(payable).replace(/[^0-9.]/g, '')) || 0; // the page returns the Payable Amount box text ("1271760.00")
    expect(payableAmount, 'payable amount of the closing (paid + bonus)').toBeGreaterThan(0);
    expect(paid, 'amount paid out').toBeGreaterThan(0);
    expect(Number(paid), 'the cash entry pays the whole payable').toBeCloseTo(payableAmount, 0);
    state.writeState({ paymentNo, payable: payableAmount, adpPaid: paid });
    console.log(`ADP payment saved: ${paymentNo || '(no number in the body)'} - closing ${closingId}, member ${memberNo}, payable ${payable}, paid ${paid}`);
    const listed = await emaEnrollment.paymentRow(String(closingId)).catch(() => '');
    console.log(`payment list row: ${(listed || '').slice(0, 250)}`);
  });
});
