const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { EmaEnrollmentPage } = require('../../pages/EmaEnrollmentPage');

const state = makeState('e2e-ema-deposit-closing-state.json');

/**
 * E2E WORKFLOW — LAYAWAY / EMA PLANS: EMA ENROLLMENT ON THE CUSTOMER DEPOSIT
 * PLAN -> ADP CLOSING -> ADP PAYMENT, all at Kakkanad (admin). Requested
 * 30-11-2026 ("ema enrolment with customer deposit plan - only one available
 * - and do adp closing and adp payment"); screens probed live the same day
 * (tests/probe/ema-cdp-closing-probe).
 *
 *   TC-EDC-01  Enrollment & Collections > EMA Enrollment "+": Mobile Number,
 *              Customer / Member, Plan Type "Customer Deposit Plan", EMA Plan
 *              "Deposit Plan Test" (the only deposit plan on qa: Duration 1
 *              installment, maturity +10 days), Salesman Chandu; Make Payment ->
 *              Cash (the deposit amount) -> Submit; member number from the save
 *   TC-EDC-02  Closing & Payments > ADP Closing "+" (Multiple Member Closing):
 *              Business Unit Type Same Business Unit, Sub Type Closing, Member
 *              Number = the new member -> Add -> Members in this Closing ->
 *              Submit (Closing ID; the list reads Approved)
 *   TC-EDC-03  Closing & Payments > ADPPayment "+": Closing ID = the closing ->
 *              Load Member -> Payment Modes -> Cash for the payable -> Save &
 *              Disburse (the list shows the closing with the member, Approved)
 *
 * Numbers chain through e2e-ema-deposit-closing-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';

const DATA = {
  enrollment: {
    mobile: process.env.EMA_MOBILE || '1234567890',
    customer: { name: process.env.EMA_CUSTOMER || 'Anu', code: process.env.EMA_CUSTOMER_CODE || 'aa11' }, // option "Anu aa11"
    planType: 'Customer Deposit Plan',
    plan: process.env.EMA_DEPOSIT_PLAN || 'Deposit Plan Test', // the one deposit plan on qa (30-11-2026)
    amount: Number(process.env.EMA_DEPOSIT_AMOUNT || 10000),
    salesman: 'Chandu',
    payment: { mode: 'Cash' }, // Kakkanad offers "Cash Test Mode" / "Cash Test Mode 2", no plain Cash
  },
  closing: { subType: 'Closing', template: process.env.ADP_TEMPLATE || '' },
  payment: { mode: 'Cash' },
};

test.describe('EMA Enrollment (Customer Deposit Plan) - ADP Closing - ADP Payment - Workflow', () => {
  test('TC-EDC-01 Kakkanad: EMA enrollment on the Customer Deposit Plan (cash deposit) - Submit', async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    state.reset();
    const d = DATA.enrollment;
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await emaEnrollment.open();
    await emaEnrollment.openTab('Enrollment');
    await emaEnrollment.openAddForm(emaEnrollment.select('customerID'));
    const { salesmanCode, amountBoxFilled } = await emaEnrollment.fillDepositEnrollment(d);
    console.log(`EMA deposit enrollment: salesman code "${salesmanCode}", amount box ${amountBoxFilled || '-'}`);

    const { paid, rows } = await emaEnrollment.makePayment({ ...d.payment, amount: d.amount, what: 'EMA deposit enrollment' });
    expect(paid, 'deposit paid').toBeGreaterThan(0);
    expect(rows.length, 'payment grid row').toBeGreaterThan(0);

    const body = await emaEnrollment.submit();
    expect(body, 'enrollment save body').toBeTruthy();
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    let memberNo = EmaEnrollmentPage.numberOf(body);
    if (!memberNo) {
      await emaEnrollment.open();
      await emaEnrollment.openTab('Enrollment');
      const row = emaEnrollment.gridRows.filter({ hasText: d.mobile }).filter({ hasText: d.customer.name }).first();
      await expect(row, 'enrollment row in the list').toBeVisible({ timeout: 60_000 });
      memberNo = (((await row.innerText()) || '').match(/\b[A-Z]{2,3}\d{3,}[A-Z]{0,3}\b/) || [''])[0];
    }
    expect(memberNo, 'enrollment member number').toBeTruthy();
    state.writeState({ memberNo, plan: d.plan, deposit: paid, mobile: d.mobile, customer: `${d.customer.name} ${d.customer.code}` });
    console.log(`EMA deposit enrollment saved: member ${memberNo} (${d.plan}, deposit ${paid})`);
    await emaEnrollment.verifyRowInList(memberNo, { which: 'Enrollment' });
  });

  test('TC-EDC-02 Kakkanad: ADP closing of the deposit member (Closing & Payments > ADP Closing)', async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    const { memberNo } = state.readState();
    expect(memberNo, 'run TC-EDC-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { closingId, body, memberRow } = await emaEnrollment.adpClosing({ memberNo, ...DATA.closing });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    expect(closingId, `closing id in the save body ${JSON.stringify(body).slice(0, 200)}`).toBeTruthy();
    state.writeState({ closingId, closingMemberRow: memberRow });
    console.log(`ADP closing saved: closing ${closingId} for member ${memberNo}`);

    const listed = await emaEnrollment.closingRow(String(closingId));
    console.log(`listed: ${listed.slice(0, 250)}`);
    expect(listed, `closing ${closingId} listed`).toBeTruthy();
  });

  test('TC-EDC-03 Kakkanad: ADP payment of the closing (Closing & Payments > ADPPayment, cash)', async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    const { closingId, memberNo } = state.readState();
    expect(closingId, 'run TC-EDC-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { paymentNo, body, payable, paid } = await emaEnrollment.adpPayment({ closingId, ...DATA.payment });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    state.writeState({ paymentNo, payable, adpPaid: paid });
    console.log(`ADP payment saved: ${paymentNo || '(no number in the body)'} - closing ${closingId}, member ${memberNo}, payable ${payable}, paid ${paid}`);

    const listed = await emaEnrollment.paymentRow(String(closingId));
    console.log(`listed: ${listed.slice(0, 250)}`);
    expect(listed, `payment of closing ${closingId} listed`).toContain(String(closingId));
  });
});
