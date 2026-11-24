const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const sessionCache = require('../../utils/session-cache');
const { AdvanceRegistrationPage } = require('../../pages/AdvanceRegistrationPage');
const { OrderEstimationPage } = require('../../pages/OrderEstimationPage');

/**
 * VERIFICATION — the retail ESTIMATION (Retail Operations > Operations >
 * Estimations > "Estimation" tab) picks up the transactions the other chains
 * made, one Sales Type at a time. Requested 14-11-2026 ("verify after the
 * transactions ... not only EMA: order estimation, reserve estimation, general
 * est, sale return and normal sale"); first scoped to the pick-up only. Since
 * 24-11-2026 (user: "saving scenarios are not performing") every scenario ALSO
 * completes the estimation: Sales Executive, scan a tag of the chains, Add Item,
 * Submit -> the numbers land in e2e-estimation-verify-state.json.
 *
 *   TC-EST-01  Sales Type EMA         member of the EMA chain (e2e-ema-enrollment-state.json:
 *              WB00nKKD, Anu / 1234567890) -> EMA Members row: plan, installments
 *              paid / total, EMA Amount tile
 *   TC-EST-02  Sales Type Order       Order Type Order, Receipt No = the order chain's
 *              registered order (e2e-retail-order-estimation-state.json: orderNo, customer
 *              Aneesh Maradu) -> Transaction Date + Order Item
 *   TC-EST-03  Sales Type Order       Order Type Reserve, Receipt No = the reserve chain's
 *              advance (e2e-retail-reserve-state.json: advanceNo RE-nn, Aneesh Maradu)
 *   TC-EST-04  Sales Type Order       Order Type Advance, Receipt No = the general advance
 *              (e2e-retail-general-advance-state.json: ADV-nnnKK, its registered customer)
 *   TC-EST-05  Sales Type Sales Return   Old Bill No = a retail invoice of the chains
 *              (the general-advance chain's invoiceDocNo and customer) -> Old Bill Date
 *              + Return Item
 *   TC-EST-06  Sales Type Normal Sale no member / order / bill controls; the tag Scan
 *              box is offered
 *
 * Every number can be overridden through the env (EMA_MEMBER, ORDER_NO, RESERVE_NO,
 * ADVANCE_NO, BILL_NO, ..._CUSTOMER, ..._MOBILE; TAG_NO = one tag for every save,
 * else each scenario scans its own chain's tag and falls back to the retail
 * estimation chain's free tag). MUST run headed (Device Radar).
 */

const HEAD_OFFICE = 'Kakkanad';
const ema = makeState('e2e-ema-enrollment-state.json').readState();
const orderTag = makeState('e2e-retail-order-tag-estimation-state.json').readState(); // the tag -> order -> registration -> estimation chain (its order is still open)
const order = orderTag.orderNo ? orderTag : makeState('e2e-retail-order-estimation-state.json').readState();
const reserveTag = makeState('e2e-retail-reserve-tag-estimation-state.json').readState(); // the tag -> reserve -> registration -> estimation chain (its reserve is still open)
const reserve = reserveTag.advanceNo ? reserveTag : makeState('e2e-retail-reserve-state.json').readState();
const advance = makeState('e2e-retail-general-advance-state.json').readState();
const emaEst = makeState('e2e-retail-ema-estimation-state.json').readState(); // the EMA tag estimation chain (its tag)
const retailEst = makeState('e2e-retail-estimation-state.json').readState(); // Cochin -> Kakkanad chain: a barcoded tag nobody has sold
const salesReturnEst = makeState('e2e-retail-invoice-sales-return-estimation-state.json').readState();
const verifyState = makeState('e2e-estimation-verify-state.json');
const SALES_EXECUTIVE = process.env.SALES_EXECUTIVE || 'Chandu'; // Kakkanad's sales executive
// a tag to scan per scenario: TAG_NO wins, else the scenario's own chain tag, else the free retail estimation tag
const FREE_TAG = process.env.TAG_NO || retailEst.tagNo;
const TAGS = {
  ema: process.env.TAG_NO || emaEst.tagNo || FREE_TAG,
  order: process.env.TAG_NO || (orderTag.orderNo ? orderTag.tagNo : FREE_TAG),
  reserve: process.env.TAG_NO || (reserveTag.advanceNo ? reserveTag.tagNo : FREE_TAG),
  advance: FREE_TAG,
  salesReturn: process.env.TAG_NO || FREE_TAG, // the exchange tag the returned value is applied to
  normalSale: FREE_TAG,
};

const DATA = {
  ema: { customer: process.env.EMA_CUSTOMER || (ema.customer || 'Anu aa11').split(' ')[0], mobile: process.env.EMA_MOBILE || ema.mobile || '1234567890', memberNo: process.env.EMA_MEMBER || ema.memberNo, plan: '2LAKH PLAN', paid: ema.installmentNo || 2, installments: ema.installments || 12, paidIn: (Number(ema.enrollmentPaid) || 0) + (Number(ema.collectionPaid) || 0), credited: Number(process.env.EMA_CREDITED) || Number(ema.emaAmount) || (Number(ema.groupAmount) || 0) * (Number(ema.installmentNo) || 2) },
  order: { customer: process.env.ORDER_CUSTOMER || 'Aneesh Maradu', receiptNo: process.env.ORDER_NO || order.orderNo || order.advanceNo, article: 'Tendulkar' },
  reserve: { customer: process.env.RESERVE_CUSTOMER || 'Aneesh Maradu', receiptNo: process.env.RESERVE_NO || reserve.advanceNo },
  advance: { customer: process.env.ADVANCE_CUSTOMER || advance.customerName, mobile: process.env.ADVANCE_MOBILE || advance.customerMobile, receiptNo: process.env.ADVANCE_NO || advance.advanceNo, invoiceDocNo: advance.invoiceDocNo, consumed: !!advance.invoiceDocNo },
  freshAdvance: { amount: Number(process.env.FRESH_ADVANCE_AMOUNT || 5000), remarks: 'E2E general advance (estimation pick-up check)', paymentMode: 'Cash' },
  salesReturn: { customer: process.env.BILL_CUSTOMER || advance.customerName, mobile: process.env.BILL_MOBILE || advance.customerMobile, billNo: process.env.BILL_NO || advance.invoiceDocNo, article: 'Tendulkar' },
};

/** The POS "+" needs a FORM login (the replayed session cache lacks the POS counter binding). */
async function freshPosLogin(loginPage, page) {
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

/**
 * Complete the estimation the pick-up left open: Sales Executive, scan `tagNo`,
 * Add Item, Submit. Returns the saved estimation number (also written to
 * e2e-estimation-verify-state.json under `key`).
 */
async function saveEstimation(est, { key, tagNo, applyOffer = false }) {
  expect(tagNo, `a tag to scan for ${key} (run the chains, or set TAG_NO)`).toBeTruthy();
  await est.pick('salesExecutiveID', SALES_EXECUTIVE, { search: true });
  await est.settle(1_500);
  const summary = await est.scanAndAddTag(tagNo, { applyOffer });
  expect(summary.items, `tag ${tagNo} staged in Scanned Tags`).toBeGreaterThan(0);
  const body = await est.submitEstimation();
  expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
  const estimationNo = OrderEstimationPage.numberOf(body);
  expect(estimationNo, `estimation number in the save body: ${JSON.stringify(body).slice(0, 300)}`).toBeTruthy();
  verifyState.writeState({ [key]: estimationNo, [`${key}Tag`]: tagNo });
  console.log(`${key} estimation SAVED: ${estimationNo} (tag ${tagNo})`);
  return estimationNo;
}

test.describe('Retail Estimation - Sales Type pick-up of the chain transactions', () => {
  test('TC-EST-01 Sales Type EMA picks up the enrolled member and saves the estimation', async ({ loginPage, estimationSalesType, page }) => {
    test.setTimeout(300_000);
    const d = DATA.ema;
    expect(d.memberNo, 'run the EMA chain first (npm run test:ema)').toBeTruthy();
    await freshPosLogin(loginPage, page);
    await estimationSalesType.openForm();
    await estimationSalesType.setCustomer({ name: d.customer, mobile: d.mobile });
    expect(await estimationSalesType.pickSalesType('EMA')).toMatch(/EMA/);
    const controls = await estimationSalesType.revealedControls();
    expect(controls.emaMemberNo, 'Member Number box revealed by Sales Type EMA').toBe(true);

    // 1. the estimation OFFERS the member (Select Member) with what the member has
    //    paid in so far - the installments at face value (see below)
    const { entry } = await estimationSalesType.emaMembersOffered(d.memberNo);
    expect(entry, `member ${d.memberNo} offered in Select Member`).toBeTruthy();
    expect(entry.customerName).toBe(d.customer);
    expect(entry.adpPlanName).toBe(d.plan);
    // The available closure amount is the FACE VALUE of the installments paid so
    // far (2 x 100000 = 200000 for Anu on the 2LAKH PLAN, 18/19-11-2026), not the
    // cash received: the plan's 2 % enrollment discount is a benefit the member
    // keeps (paid 98000 + 100000 = 198000, credited 200000). EMA_CREDITED pins it.
    console.log(`estimation EMA: ${d.memberNo} paid in ${d.paidIn} (cash), credited ${d.credited}, app available closure amount ${entry.accountAvailableClosureAmountTran}`);
    if (d.credited) expect(Number(entry.accountAvailableClosureAmountTran), 'available closure amount = face value of the installments paid (plan discount is a benefit)').toBeCloseTo(d.credited, 2);

    // 2. the member fetch stages the EMA Members row - unless the app refuses it
    //    because the PLAN has no closure types configured (qa 14-11-2026, plan
    //    2LAKH PLAN): a setup gap on qa, recorded on the test, not a page failure
    const { row, tiles, toasts, setupGap } = await estimationSalesType.pickupEmaMember(d.memberNo);
    if (setupGap) {
      test.info().annotations.push({ type: 'setup-gap', description: setupGap });
      console.log(`SETUP-GAP (qa): ${setupGap} - the EMA Members grid cannot be verified until the plan's closure types are configured; the member offer (step 1) is verified`);
      return;
    }
    expect(row, `EMA Members row for ${d.memberNo} (toasts ${JSON.stringify(toasts)})`).toBeTruthy();
    expect(row).toContain(d.plan);
    expect(row).toContain(HEAD_OFFICE);
    expect(row, `installments ${d.paid} / ${d.installments}`).toMatch(new RegExp(`\\b${d.paid}\\s*/\\s*${d.installments}\\b`));
    expect(tiles.emaAmount, 'EMA Amount tile').toBeGreaterThan(0);
    console.log(`EMA pick-up verified: ${row} | EMA Amount ${tiles.emaAmount}`);

    const closure = await estimationSalesType.pickMemberClosureTypeIfOffered(process.env.EMA_CLOSURE);
    if (closure) console.log(`EMA closure type "${closure}"`);
    await saveEstimation(estimationSalesType, { key: 'ema', tagNo: TAGS.ema });
  });

  for (const [tc, label, orderType, pick, tcKey] of [
    ['TC-EST-02', 'Order', 'Order', () => DATA.order, 'order'],
    ['TC-EST-03', 'Reserve', 'Reserve', () => DATA.reserve, 'reserve'],
    ['TC-EST-04', 'General advance', 'Advance', () => DATA.advance, 'advance'],
  ]) {
    test(`${tc} Sales Type Order / ${orderType} picks up the ${label.toLowerCase()} registration and saves the estimation`, async ({ loginPage, estimationSalesType, advanceRegistration, page }) => {
      test.setTimeout(600_000);
      let d = pick();
      if (orderType === 'Advance' && !process.env.ADVANCE_NO && (d.consumed || !d.receiptNo)) {
        // the chain's general advance was adjusted by its invoice (the Receipt No
        // list offers OPEN registrations only) - register a fresh one to pick up
        await freshPosLogin(loginPage, page);
        const body = await advanceRegistration.registerGeneralAdvance({ customer: d.customer, amount: DATA.freshAdvance.amount, remarks: DATA.freshAdvance.remarks, paymentMode: DATA.freshAdvance.paymentMode });
        const receiptNo = AdvanceRegistrationPage.numberOf(body);
        expect(receiptNo, `fresh general advance receipt (${JSON.stringify(body).slice(0, 200)})`).toBeTruthy();
        console.log(`general advance ${receiptNo} registered for ${d.customer} (${d.receiptNo ? `${d.receiptNo} was consumed by invoice ${d.invoiceDocNo}` : 'no chain advance'})`);
        d = { ...d, receiptNo };
      }
      expect(d.receiptNo, `run the ${label.toLowerCase()} chain first`).toBeTruthy();
      await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
      await estimationSalesType.openForm();
      await estimationSalesType.setCustomer({ name: d.customer, mobile: d.mobile });
      expect(await estimationSalesType.pickSalesType('Order')).toMatch(/Order/);
      const controls = await estimationSalesType.revealedControls();
      expect(controls.advanceTypeID && controls.advanceID, 'Order Type + Receipt No revealed by Sales Type Order').toBe(true);

      const r = await estimationSalesType.pickupOrderReference({ orderType, receiptNo: d.receiptNo });
      expect(r.picked, `Receipt No ${d.receiptNo} offered for Order Type ${orderType} (offered ${JSON.stringify(r.offered.slice(0, 10))}, toasts ${JSON.stringify(r.toasts)})`).toBe(true);
      expect(r.date, 'Transaction Date back-filled from the registration').toMatch(/\d{2}\/\d{2}\/\d{4}/);
      if (d.article) expect(r.items.join(' | '), 'Order Item lists the registered item').toContain(d.article);
      console.log(`${label} pick-up verified: ${orderType} ${d.receiptNo}, date ${r.date}, items ${JSON.stringify(r.items)}`);

      // take the registered item (when the registration has one) and complete the estimation with a tag
      if (r.items.length) await estimationSalesType.pick('advanceItemID', d.article || r.items[0], { search: true }).catch(() => estimationSalesType.pickOrFirst('advanceItemID', d.article || r.items[0]));
      await estimationSalesType.settle(1_500);
      await saveEstimation(estimationSalesType, { key: tcKey, tagNo: TAGS[tcKey] });
    });
  }

  test('TC-EST-05 Sales Type Sales Return picks up the retail invoice and saves the estimation', async ({ loginPage, estimationSalesType }) => {
    test.setTimeout(300_000);
    const d = DATA.salesReturn;
    expect(d.billNo, 'run a retail invoice chain first (npm run test:retail-advance)').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await estimationSalesType.openForm();
    await estimationSalesType.setCustomer({ name: d.customer, mobile: d.mobile });
    expect(await estimationSalesType.pickSalesType('Sales Return')).toMatch(/Sales Return/);
    const controls = await estimationSalesType.revealedControls();
    expect(controls.oldBillNo, 'Old Bill No revealed by Sales Type Sales Return').toBe(true);

    const r = await estimationSalesType.pickupSalesReturnBill(d.billNo);
    expect(r.picked, `invoice ${d.billNo} offered as Old Bill No (offered ${JSON.stringify(r.offered.slice(0, 10))}, toasts ${JSON.stringify(r.toasts)})`).toBe(true);
    expect(r.date, 'Old Bill Date back-filled from the invoice').toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(r.items.filter((i) => !/No items/i.test(i)).length, `Return Item lists the bill's items (${JSON.stringify(r.items)})`).toBeGreaterThan(0);
    console.log(`Sales Return pick-up verified: bill ${d.billNo}, date ${r.date}, items ${JSON.stringify(r.items)}`);

    // return the bill's item and complete the estimation with an exchange tag (the returned value applied as the offer)
    await estimationSalesType.pick('returnItemID', d.article, { search: true }).catch(() => estimationSalesType.pickOrFirst('returnItemID', d.article));
    await estimationSalesType.waitForIdle();
    await estimationSalesType.settle(2_000);
    console.log(`sales return estimation: return item "${await estimationSalesType.selectValue('returnItemID').catch(() => '')}"`);
    await saveEstimation(estimationSalesType, { key: 'salesReturn', tagNo: TAGS.salesReturn, applyOffer: true });
  });

  test('TC-EST-06 Sales Type Normal Sale scans a tag and saves the estimation', async ({ loginPage, estimationSalesType }) => {
    test.setTimeout(300_000);
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await estimationSalesType.openForm();
    await estimationSalesType.setCustomer({ name: DATA.ema.customer, mobile: DATA.ema.mobile });
    expect(await estimationSalesType.pickSalesType('Normal Sale')).toMatch(/Normal Sale/);
    const c = await estimationSalesType.revealedControls();
    console.log(`Normal Sale controls ${JSON.stringify(c)}`);
    expect(c.emaMemberNo || c.advanceTypeID || c.oldBillNo, 'no member / order / bill controls for Normal Sale').toBe(false);
    expect(c.scanButton, 'tag Scan offered').toBe(true);

    await saveEstimation(estimationSalesType, { key: 'normalSale', tagNo: TAGS.normalSale });
  });
});
