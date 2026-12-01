const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { AccountsPayableChequePage } = require('../../pages/AccountsPayableChequePage');

const state = makeState('e2e-accounts-payable-cheque-same-unit-state.json');

/**
 * E2E WORKFLOW — ACCOUNTS PAYABLE ADVANCE BY CHEQUE -> CHEQUE REQUEST ->
 * CHEQUE PREPARE -> CHEQUE DELIVERY, all in ONE business unit (Kakkanad).
 * Requested 27-11-2026 ("cheque req, cheque delivery in same business unit,
 * do it in Kakkanad"). The single-unit variant of
 * accounts-payable-cheque-workflow (TC-APC, which prepares at Cochin and
 * transfers / accepts the cheque back): a cheque requested with Prepare At =
 * the requesting unit is "prepared here and delivered without transfer"
 * (Cheque Request form note), so there is no Cheque Transfer / Cheque Accept
 * leg - the prepared cheque goes straight to Cheque Delivery.
 *
 *   TC-APK-01  admin@Kakkanad: Accounts Payable - Payment For Vendor, Sub
 *              Transaction Type Advance Payment, Vendor Category Account
 *              Payable, Vendor RAJA, Advance Amount -> Make Payment -> Cheque
 *              mode (customer bank, cheque number, cheque date, amount) ->
 *              + Add Cheque -> Close -> Submit -> CONFIRM PAYMENT -> Confirm & Pay
 *              (source document "TTTnnRE-")
 *   TC-APK-02  admin@Kakkanad: Bank Management > Cheque Request "+": Prepare At
 *              "KKD · Kakkanad", Payee Type Vendor, Source Form AccountsPayable,
 *              Source Document = the payable -> Send Request (RE-RRnn, Requested)
 *   TC-APK-03  admin@Kakkanad: Bank Management > Cheque Prepare "+": Business Unit
 *              Kakkanad (n pending), Payee Type Vendor, Request No -> pending row
 *              (bank account / next free cheque number / date) -> tick ->
 *              Prepare Cheques (RE-PPnn; list Stage Prepared)
 *   TC-APK-04  admin@Kakkanad: Bank Management > Cheque Delivery "+": Payee Type
 *              "Vendor (n ready)", Vendor RAJA, Source Document = the payable ->
 *              Ready for Delivery grid -> tick -> Issue Cheque (RE-DDDn; the
 *              delivery list shows the vendor, the Cheque Request row reads Delivered)
 *
 * Resumable like TC-APC: an existing request / prepared cheque for the payable
 * is reused. Numbers chain through e2e-accounts-payable-cheque-same-unit-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const UNIT = process.env.CHEQUE_UNIT || 'Kakkanad';

const DATA = {
  payable: {
    paymentFor: 'Vendor',
    subType: 'Advance Payment',
    vendorCategory: 'Account Payable',
    vendor: process.env.VENDOR || 'RAJA', // user decision 26-11-2026
    amount: Number(process.env.ADVANCE_AMOUNT || 1000), // small: stays under the payment approval rules
    cheque: {
      bank: process.env.CUSTOMER_BANK || 'HDFC Bank', // PaymentCollection/GetCustomerBankDropdown
    },
  },
  request: {
    prepareAt: UNIT, // option "KKD · Kakkanad" - matched by the unit name: prepared here, delivered without transfer
    payeeType: 'Vendor',
    sourceForm: 'AccountsPayable',
  },
  prepare: {
    bankAccount: process.env.CHEQUE_BANK_ACCOUNT || '', // '' keeps the row's auto-filled first bank account
    preparedBy: process.env.PREPARED_BY || '', // '' keeps the pre-filled employee
  },
};

test.describe('Accounts Payable - Cheque Mode - Cheque Request - Prepare - Delivery (same business unit) - Workflow', () => {
  test(`TC-APK-01 ${UNIT}: vendor advance paid by cheque (Accounts Payable)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: UNIT });

    await ap.openAccountsPayable();
    const words = await ap.configureAdvance(DATA.payable);
    expect(words, 'amount in words under Advance Amount').toMatch(/Rupees? Only/i);

    const chequeNumber = String(Date.now()).slice(-6);
    const entry = await ap.makeChequePayment({ ...DATA.payable.cheque, chequeNumber, amount: DATA.payable.amount });
    expect(entry, 'cheque entry in the payment grid').toMatch(/cheque/i);

    const saved = await ap.submitAccountsPayable();
    expect(saved, 'accounts payable save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(AccountsPayableChequePage.SAVED);
    const payableNo = AccountsPayableChequePage.docNoFrom(saved);
    state.writeState({ vendor: DATA.payable.vendor, amount: DATA.payable.amount, chequeNumber, payableNo });
    console.log(`Accounts payable saved: ${payableNo || '(no number in the save body)'} - ${DATA.payable.vendor} advance ${DATA.payable.amount} by cheque ${chequeNumber}`);
    expect(payableNo, 'payable document number').toBeTruthy();
  });

  test(`TC-APK-02 ${UNIT}: cheque request for the payable, prepared at ${UNIT} (Bank Management > Cheque Request)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { payableNo, vendor } = state.readState();
    expect(payableNo, 'run TC-APK-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: UNIT });

    await ap.openBankManagementTab('Cheque Request');
    // a request already sent for this payable (an earlier run that died after the save) is reused
    let existing = await ap.requestRowFor(payableNo, 15_000, { widen: false });
    let requestNo;
    if (existing) {
      requestNo = existing.requestNo;
      console.log(`Cheque request already exists for ${payableNo}: ${requestNo} (prepare at ${existing.prepareAt}, stage ${existing.stage}) - reused`);
    } else {
      const { requestNo: sent, body } = await ap.sendChequeRequest({ ...DATA.request, sourceDocument: payableNo });
      expect(JSON.stringify(body)).toMatch(AccountsPayableChequePage.SAVED);
      requestNo = sent;
      console.log(`Cheque request sent: ${requestNo} for ${payableNo} (${vendor}), prepare at ${DATA.request.prepareAt}`);
      await ap.openBankManagementTab('Cheque Request');
      existing = await ap.requestRowFor(payableNo);
    }
    expect(requestNo, 'cheque request number').toMatch(/^RE-/i);
    expect(existing, `${requestNo} listed`).toBeTruthy();
    console.log(`listed: ${existing.row.slice(0, 220)}`);
    expect(existing.prepareAt, `${requestNo} prepare at`).toBe(UNIT);
    expect(existing.row, `${requestNo} stage`).toMatch(/Requested|Prepared/i);
    state.writeState({ requestNo, prepareAt: existing.prepareAt, requestStage: existing.stage });
  });

  test(`TC-APK-03 ${UNIT}: prepare the cheque (Bank Management > Cheque Prepare)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { requestNo, vendor } = state.readState();
    expect(requestNo, 'run TC-APK-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: UNIT });

    await ap.openBankManagementTab('Cheque Prepare');
    // already prepared (an earlier run died after the save)? reuse the list row -
    // same unit, same business date, so the row is in the list
    let prepared = await ap.preparedRowFor(requestNo);
    if (prepared && /Prepared|Delivered/i.test(prepared.stage)) {
      console.log(`Request ${requestNo} is already ${prepared.stage}: cheque ${prepared.chequeNumber} on ${prepared.bank} - reused`);
    } else {
      const fresh = await ap.prepareCheque({ ...DATA.prepare, businessUnit: UNIT, payeeType: 'Vendor', requestNo });
      expect(JSON.stringify(fresh.body)).toMatch(AccountsPayableChequePage.SAVED);
      console.log(`Cheque prepared: ${requestNo} -> cheque ${fresh.chequeNumber} on ${fresh.bankAccount} for ${vendor} (${AccountsPayableChequePage.docNoFrom(fresh.body) || 'no prepare number in the body'})`);
      await ap.openBankManagementTab('Cheque Prepare');
      prepared = await ap.preparedRowFor(requestNo);
      expect(prepared, `${requestNo} listed after Prepare Cheques`).toBeTruthy();
      if (fresh.chequeNumber) expect(prepared.row, `${requestNo} cheque number`).toContain(fresh.chequeNumber);
    }
    console.log(`listed: ${prepared.row.slice(0, 220)}`);
    expect(prepared.chequeNumber, 'prepared cheque number').toMatch(/^\d+$/);
    expect(prepared.stage, `${requestNo} stage`).toMatch(/Prepared|Delivered/i);
    state.writeState({ preparedChequeNumber: prepared.chequeNumber, bankAccount: prepared.bank, prepareStage: prepared.stage });
  });

  test(`TC-APK-04 ${UNIT}: deliver the cheque to the vendor (Bank Management > Cheque Delivery)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { payableNo, requestNo, preparedChequeNumber, vendor } = state.readState();
    expect(payableNo && requestNo && preparedChequeNumber, 'run TC-APK-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: UNIT });

    // already delivered (an earlier run died after the save)? reuse the list row
    await ap.openBankManagementTab('Cheque Delivery');
    const done = await ap.deliveredRowFor(requestNo, preparedChequeNumber);
    let deliveryNo;
    if (done && done.deliveryNo) {
      deliveryNo = done.deliveryNo;
      console.log(`Cheque ${preparedChequeNumber} (${requestNo}) already delivered: ${deliveryNo} - reused`);
      state.writeState({ deliveryNo, deliveredRow: done.row });
    } else {
      const fresh = await ap.deliverCheque({ payeeType: 'Vendor', payee: vendor || DATA.payable.vendor, sourceDocument: payableNo, requestNo, chequeNumber: preparedChequeNumber });
      expect(JSON.stringify(fresh.body)).toMatch(AccountsPayableChequePage.SAVED);
      deliveryNo = fresh.deliveryNo;
      state.writeState({ deliveryNo, deliveredRow: fresh.row });
      console.log(`Cheque delivered: ${deliveryNo} - cheque ${preparedChequeNumber} (${requestNo} / ${payableNo}) to ${vendor || DATA.payable.vendor}`);
      await ap.openBankManagementTab('Cheque Delivery');
    }
    expect(deliveryNo, 'cheque delivery number').toMatch(/^RE-/i);
    const listed = await ap.listRow([deliveryNo]);
    console.log(`listed: ${listed.slice(0, 220)}`);
    expect(listed, `${deliveryNo} listed`).toContain(vendor || DATA.payable.vendor);

    // the request now reads Delivered
    await ap.openBankManagementTab('Cheque Request');
    const req = await ap.requestRowFor(payableNo);
    console.log(`request row: ${req ? req.row.slice(0, 220) : '(not listed)'}`);
    expect(req && req.stage, `${requestNo} stage`).toMatch(/Delivered/i);
  });
});
