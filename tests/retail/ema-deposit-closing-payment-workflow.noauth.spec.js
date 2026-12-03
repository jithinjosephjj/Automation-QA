const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { EmaEnrollmentPage } = require('../../pages/EmaEnrollmentPage');
const { registerNewCustomer } = require('../../utils/register-customer');

const state = makeState('e2e-ema-deposit-closing-state.json');

/**
 * E2E WORKFLOW — LAYAWAY / EMA PLANS: EMA ENROLLMENT ON THE CUSTOMER DEPOSIT
 * PLAN -> EMA REPORT CHECK -> ADP CLOSING -> ADP PAYMENT -> EMA REPORT CHECK,
 * all at Kakkanad (admin). Requested 30-11-2026 ("ema enrolment with customer
 * deposit plan - only one available - and do adp closing and adp payment";
 * "after save record, verify ema report in Intelligence Insights > Standard >
 * EMA Report"); screens probed live the same day (tests/probe/ema-cdp-closing-
 * probe, tests/probe/ema-report-probe).
 *
 *   TC-EDC-00  CRM > Customer Registration: a NEW Individual customer for the
 *              enrollment (user 03-12-2026: "ema workflows create with new customers")
 *   TC-EDC-01  Intelligence Insights > Reports > Standard > EMA Report: View with
 *              the default filters (all units, the business date) - the tiles
 *              BEFORE the enrollment (Members in Scope, Opening Fund, New
 *              Enrollments, Installment Collection, Maturity Adjustment, Fund
 *              Outstanding); then Enrollment & Collections > EMA Enrollment "+":
 *              Mobile Number, Customer / Member, Plan Type "Customer Deposit Plan",
 *              EMA Plan "Deposit Plan Test" (the only deposit plan on qa: Duration
 *              1 installment), Amount = the deposit, Salesman Chandu; Make Payment
 *              -> Cash -> Submit; member number from the save
 *   TC-EDC-02  EMA Report again: New Enrollments +1 member / +deposit, Members in
 *              Scope +1, Fund Outstanding +deposit, and the New Enrollments tile
 *              shows the new count and amount
 *   TC-EDC-03  Closing & Payments > ADP Closing "+" (Multiple Member Closing):
 *              Business Unit Type Same Business Unit, Sub Type Closing, Member
 *              Number = the new member -> Add -> Members in this Closing -> Submit
 *              -> Confirmation Ok (Closing ID; the list reads Approved)
 *   TC-EDC-04  Closing & Payments > ADPPayment "+": Closing ID = the closing ->
 *              Load Member -> Payment Modes -> Cash for the payable -> Save &
 *              Disburse -> Disburse Confirmation (the list shows the closing with
 *              the member, Approved)
 *   TC-EDC-05  EMA Report after the payout: the report's own arithmetic holds
 *              (Fund Outstanding = Opening + New Enrollments + Collection -
 *              Adjustment) and the deltas against the pre-enrollment reading are
 *              logged (whether the payout counts as a Maturity Adjustment is the
 *              app's rule - reported, not asserted)
 *
 * Numbers chain through e2e-ema-deposit-closing-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';

const DATA = {
  enrollment: {
    // the customer comes from TC-EDC-00 (a new registration per run); EMA_CUSTOMER + EMA_MOBILE pin an existing one and skip that step
    mobile: process.env.EMA_MOBILE || null,
    customer: { name: process.env.EMA_CUSTOMER || null, code: process.env.EMA_CUSTOMER_CODE || '' },
    planType: 'Customer Deposit Plan',
    plan: process.env.EMA_DEPOSIT_PLAN || 'Deposit Plan Test', // the one deposit plan on qa (30-11-2026)
    amount: Number(process.env.EMA_DEPOSIT_AMOUNT || 10000),
    salesman: 'Chandu',
    payment: { mode: 'Cash' }, // Kakkanad offers "Cash Test Mode" / "Cash Test Mode 2", no plain Cash
  },
  closing: { subType: 'Closing', template: process.env.ADP_TEMPLATE || '' },
  payment: { mode: 'Cash' },
};

const money = (n) => Number(n).toFixed(2);

test.describe('EMA Enrollment (Customer Deposit Plan) - EMA Report - ADP Closing - ADP Payment - Workflow', () => {
  test('TC-EDC-00 Kakkanad: register a new customer for the deposit enrollment (CRM > Customer Registration)', async ({ loginPage, customerRegistration }) => {
    test.setTimeout(600_000);
    state.reset();
    if (DATA.enrollment.customer.name && DATA.enrollment.mobile) {
      state.writeState({ customerName: DATA.enrollment.customer.name, customerMobile: DATA.enrollment.mobile, customerCode: DATA.enrollment.customer.code });
      test.skip(true, `EMA_CUSTOMER / EMA_MOBILE pin the existing customer ${DATA.enrollment.customer.name}`);
    }
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const { customerName, customerMobile, customerCode } = await registerNewCustomer(customerRegistration);
    state.writeState({ customerName, customerMobile, customerCode });
    expect(customerRegistration.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-EDC-01 Kakkanad: EMA report before, then EMA enrollment on the Customer Deposit Plan (cash deposit) - Submit', async ({ loginPage, emaEnrollment, emaReport }) => {
    test.setTimeout(600_000);
    const { customerName, customerMobile, customerCode } = state.readState();
    expect(customerName && customerMobile, 'run TC-EDC-00 first').toBeTruthy();
    const d = { ...DATA.enrollment, mobile: customerMobile, customer: { name: customerName, code: '' } }; // the save returns the customer GUID, not the short code the option shows ("<name> a129") - match the name alone
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    // the report BEFORE the record is saved - the baseline for TC-EDC-02
    const before = await emaReport.read();
    expect(before.dateRange, 'report date bar').toMatch(/\d{2}-\d{2}-\d{4} - \d{2}-\d{2}-\d{4}/);
    state.writeState({ reportBefore: before });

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
      memberNo = (((await row.innerText()) || '').match(/\b[A-Za-z]{1,3}\d{3,}[A-Z]{0,3}\b/) || [''])[0];
    }
    expect(memberNo, 'enrollment member number').toBeTruthy();
    state.writeState({ memberNo, plan: d.plan, deposit: paid, mobile: d.mobile, customer: `${d.customer.name} ${d.customer.code}` });
    console.log(`EMA deposit enrollment saved: member ${memberNo} (${d.plan}, deposit ${paid})`);
    await emaEnrollment.verifyRowInList(memberNo, { which: 'Enrollment' });
  });

  test('TC-EDC-02 Kakkanad: EMA report shows the new enrollment (Intelligence Insights > Standard > EMA Report)', async ({ loginPage, emaReport }) => {
    test.setTimeout(600_000);
    const { memberNo, deposit, reportBefore: before } = state.readState();
    expect(memberNo && before, 'run TC-EDC-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const after = await emaReport.read();
    state.writeState({ reportAfterEnrollment: after });
    console.log(`EMA report delta after enrolling ${memberNo}: new enrollments ${before.newEnrollmentsCount} -> ${after.newEnrollmentsCount} (${money(before.newEnrollmentsAmount)} -> ${money(after.newEnrollmentsAmount)}), members ${before.membersInScope} -> ${after.membersInScope}, fund outstanding ${money(before.fundOutstanding)} -> ${money(after.fundOutstanding)}`);
    expect(after.dateRange, 'the report covers the same date range as the baseline').toBe(before.dateRange);
    expect(after.newEnrollmentsCount, 'New Enrollments count +1').toBe(before.newEnrollmentsCount + 1);
    expect(after.newEnrollmentsAmount, 'New Enrollments amount + deposit').toBeCloseTo(before.newEnrollmentsAmount + deposit, 1);
    expect(after.membersInScope, 'Members in Scope +1').toBe(before.membersInScope + 1);
    expect(after.fundOutstanding, 'Fund Outstanding + deposit').toBeCloseTo(before.fundOutstanding + deposit, 1);
    // the tile on screen says the same
    expect(after.tiles.newEnrollments, 'New Enrollments tile').toContain(`${after.newEnrollmentsCount} enrollment`);
    expect(after.tiles.newEnrollments.replace(/,/g, ''), 'New Enrollments tile amount').toContain(money(after.newEnrollmentsAmount));
    // the report's own arithmetic
    expect(after.fundOutstanding, 'Fund Outstanding = Opening + New + Collection - Adjustment').toBeCloseTo(after.openingFund + after.newEnrollmentsAmount + after.installmentCollectionAmount - after.maturityAdjustmentAmount, 1);
  });

  test('TC-EDC-03 Kakkanad: ADP closing of the deposit member (Closing & Payments > ADP Closing)', async ({ loginPage, emaEnrollment }) => {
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

  test('TC-EDC-04 Kakkanad: ADP payment of the closing (Closing & Payments > ADPPayment, cash)', async ({ loginPage, emaEnrollment }) => {
    test.setTimeout(600_000);
    const { closingId, memberNo } = state.readState();
    expect(closingId, 'run TC-EDC-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { paymentNo, body, payable, paid } = await emaEnrollment.adpPayment({ closingId, ...DATA.payment });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    state.writeState({ paymentNo, payable, adpPaid: paid });
    console.log(`ADP payment saved: ${paymentNo || '(no number in the body)'} - closing ${closingId}, member ${memberNo}, payable ${payable}, paid ${paid}`);

    const listed = await emaEnrollment.paymentRow(String(closingId));
    console.log(`listed: ${listed.slice(0, 250)}`);
    expect(listed, `payment of closing ${closingId} listed`).toContain(String(closingId));
  });

  test('TC-EDC-05 Kakkanad: EMA report after the closing and payout', async ({ loginPage, emaReport }) => {
    test.setTimeout(600_000);
    const { memberNo, deposit, paymentNo, reportBefore: before, reportAfterEnrollment: mid } = state.readState();
    expect(paymentNo !== undefined && before && mid, 'run TC-EDC-04 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const after = await emaReport.read();
    state.writeState({ reportAfterPayout: after });
    console.log(`EMA report after the payout of ${memberNo}: adjustment ${mid.maturityAdjustmentCount} -> ${after.maturityAdjustmentCount} (${money(mid.maturityAdjustmentAmount)} -> ${money(after.maturityAdjustmentAmount)}), fund outstanding ${money(mid.fundOutstanding)} -> ${money(after.fundOutstanding)}, members ${mid.membersInScope} -> ${after.membersInScope} (${after.tiles.membersInScope}); vs before enrollment: outstanding ${money(before.fundOutstanding)} -> ${money(after.fundOutstanding)} (deposit ${deposit})`);
    expect(after.newEnrollmentsCount, 'the enrollment still counts').toBe(mid.newEnrollmentsCount);
    expect(after.fundOutstanding, 'Fund Outstanding = Opening + New + Collection - Adjustment').toBeCloseTo(after.openingFund + after.newEnrollmentsAmount + after.installmentCollectionAmount - after.maturityAdjustmentAmount, 1);
  });
});
