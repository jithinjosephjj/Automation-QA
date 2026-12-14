const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { AccountsPayableChequePage } = require('../../pages/AccountsPayableChequePage');

const state = makeState('e2e-accounts-payable-cheque-state.json');

/**
 * E2E WORKFLOW — ACCOUNTS PAYABLE ADVANCE BY CHEQUE -> CHEQUE REQUEST ->
 * CHEQUE PREPARE -> CHEQUE TRANSFER -> CHEQUE ACCEPT -> CHEQUE DELIVERY
 * (Finance > Operations), probed live 26-11-2026. A vendor advance is paid in Cheque mode at the Kakkanad head
 * office; the cheque itself is requested from, prepared at and transferred
 * back from the Cochin branch (a cheque prepared at the requesting branch
 * needs no transfer - the Cheque Transfer form lists only cheques prepared
 * for ANOTHER branch).
 *
 *   TC-APC-01  admin@Kakkanad: Accounts Payable - Payment For Vendor, Sub
 *              Transaction Type Advance Payment, Vendor Category Account
 *              Payable, Vendor RAJA, Advance Amount -> Make Payment ->
 *              Cheque mode (customer bank, cheque number, cheque date,
 *              amount) -> + Add Cheque -> Close -> Submit
 *              (source document "TTTnnRE-")
 *   TC-APC-02  admin@Kakkanad: Bank Management > Cheque Request "+":
 *              Prepare At "COK · Cochin", Payee Type Vendor, Source Form
 *              AccountsPayable, Source Document = the payable -> Send Request
 *              (RE-RRnn, Stage Requested)
 *   TC-APC-03  admin@Cochin: Bank Management > Cheque Prepare "+": Business
 *              Unit Kakkanad (n pending), Payee Type Vendor, Request No ->
 *              pending row (bank account / next free cheque number / date)
 *              -> tick -> Prepare Cheques (Stage Prepared)
 *   TC-APC-04  admin@Cochin: Bank Management > Cheque Transfer "+": Business
 *              Unit, Payee Type Vendor -> prepared cheque -> Transfer To
 *              Branch (RE-TTTn, Stage "Pending For Accept" - the Kakkanad
 *              Cheque Accept tab then lists it as in transit)
 *   TC-APC-05  admin@Kakkanad: Bank Management > Cheque Accept "+": From
 *              Business Unit Cochin (n in transit), Payee Type Vendor, Transfer
 *              ID -> in-transit grid -> tick -> Submit (skipped when prepared
 *              at Kakkanad - nothing in transit)
 *   TC-APC-06  admin@Kakkanad: Bank Management > Cheque Delivery "+": Payee
 *              Type Vendor (n ready), Vendor RAJA, Source Document = the
 *              payable -> Ready for Delivery grid -> tick -> Issue Cheque
 *              (RE-DDDn; the request reads Delivered)
 *
 * Resumable: TC-APC-02 reuses a request already sent for the payable (the
 * Cheque Request list row gives its number and Prepare At), TC-APC-03 reuses
 * an already-prepared request, TC-APC-04 skips when the request is prepared
 * at the requesting branch ("prepared here and delivered without transfer").
 * 26-11-2026: CreateChequeRequest answers 501 "No currency is set for this
 * business unit" while Finance > Setup > Currency keeps only one location row
 * (qa setup / app defect, reported) - the request was saved by hand that day.
 *
 * Numbers chain through e2e-accounts-payable-cheque-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

// Since Dec 2026 qa saves Accounts Payable with receiptNo "NA" (no number
// series) - every payable then carries the same "NA" source document, so it
// cannot key a list row. docKey() gives '' for such numbers: the chain then
// keys its rows by the cheque Request No (RE-RRnn) instead.
const docKey = (no) => (no && !/^\s*NA\s*$/i.test(no) ? no : '');

const HEAD_OFFICE = 'Kakkanad';
const PREPARE_BRANCH = process.env.CHEQUE_PREPARE_BU || 'Cochin';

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
    prepareAt: PREPARE_BRANCH, // option "COK · Cochin" / "KKD · Kakkanad" - matched by the unit name
    payeeType: 'Vendor',
    sourceForm: 'AccountsPayable',
  },
  prepare: {
    bankAccount: process.env.CHEQUE_BANK_ACCOUNT || '', // '' keeps the row's auto-filled first bank account
    preparedBy: process.env.PREPARED_BY || '', // '' keeps the pre-filled employee
  },
};

test.describe('Accounts Payable - Cheque Mode - Cheque Request - Prepare - Transfer - Accept - Delivery - Workflow', () => {
  test('TC-APC-01 Kakkanad: vendor advance paid by cheque (Accounts Payable)', async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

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
    if (!docKey(payableNo)) console.log(`WARNING: the payable saved as "${payableNo}" (no Accounts Payable number series on qa) - later steps key rows by the cheque Request No`);
  });

  test('TC-APC-02 Kakkanad: cheque request for the payable (Bank Management > Cheque Request)', async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { payableNo, vendor } = state.readState();
    expect(payableNo, 'run TC-APC-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await ap.openBankManagementTab('Cheque Request');
    // a request already sent for this payable (by hand, or by an earlier run
    // that died after the save) is reused - the payable can be requested once
    // an "NA" payable number matches every earlier "NA" request - no reuse then
    let existing = docKey(payableNo) ? await ap.requestRowFor(payableNo, 15_000, { widen: false }) : null; // a fresh payable is dated today - no date widening needed here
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
      existing = await ap.requestRowFor(docKey(payableNo) || requestNo);
    }
    expect(requestNo, 'cheque request number').toMatch(/^RE-/i);
    expect(existing, `${requestNo} listed`).toBeTruthy();
    console.log(`listed: ${existing.row.slice(0, 220)}`);
    expect(existing.row, `${requestNo} stage`).toMatch(/Requested|Prepared/i);
    state.writeState({ requestNo, prepareAt: existing.prepareAt, requestStage: existing.stage });
  });

  test('TC-APC-03 prepare location: prepare the cheque (Bank Management > Cheque Prepare)', async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { requestNo, vendor, prepareAt } = state.readState();
    expect(requestNo, 'run TC-APC-02 first').toBeTruthy();
    const prepareBu = prepareAt || PREPARE_BRANCH; // the request's own Prepare At wins over the env default
    await loginPage.ensureLoggedIn({ bu: prepareBu });

    await ap.openBankManagementTab('Cheque Prepare');
    // already prepared (an earlier run died after the save)? reuse the list row.
    // The list is pinned to the login unit's business date, so a request dated
    // by ANOTHER unit (Kakkanad 03/07 seen from Cochin 01/07) never shows there:
    // the Cheque Transfer form's "Prepared Cheques" grid is the fallback check.
    let prepared = await ap.preparedRowFor(requestNo);
    let stage = prepared ? prepared.stage : '';
    if (prepared && /Prepared|Delivered|Transferred|Pending For Accept/i.test(stage)) {
      console.log(`Request ${requestNo} is already ${stage}: cheque ${prepared.chequeNumber} on ${prepared.bank} - reused`);
    } else {
      let fresh = null;
      try {
        fresh = await ap.prepareCheque({ ...DATA.prepare, businessUnit: HEAD_OFFICE, payeeType: 'Vendor', requestNo });
      } catch (e) {
        if (!/No items found|never appeared/i.test(String(e))) throw e;
        console.log(`Nothing pending to prepare for ${requestNo} (${String(e).split('\n')[0].slice(0, 160)}) - checking whether it is already prepared`);
      }
      if (fresh) {
        expect(JSON.stringify(fresh.body)).toMatch(AccountsPayableChequePage.SAVED);
        console.log(`Cheque prepared: ${requestNo} -> cheque ${fresh.chequeNumber} on ${fresh.bankAccount} for ${vendor} (${AccountsPayableChequePage.docNoFrom(fresh.body) || 'no prepare number in the body'})`);
        await ap.openBankManagementTab('Cheque Prepare');
      }
      prepared = await ap.preparedRowFor(requestNo);
      stage = prepared ? prepared.stage : '';
      if (!prepared && prepareBu !== HEAD_OFFICE) {
        const viaTransfer = await ap.preparedChequeFromTransferForm({ businessUnit: HEAD_OFFICE, payeeType: 'Vendor', requestNo });
        expect(viaTransfer, `${requestNo} among the prepared cheques of the Cheque Transfer form`).toBeTruthy();
        prepared = { chequeNumber: viaTransfer.chequeNumber || (fresh && fresh.chequeNumber) || '', bank: (fresh && fresh.bankAccount) || '', row: viaTransfer.row };
        stage = 'Prepared';
      }
      expect(prepared, `${requestNo} prepared`).toBeTruthy();
      if (fresh && fresh.chequeNumber) expect(prepared.row, `${requestNo} cheque number`).toContain(fresh.chequeNumber);
    }
    console.log(`listed: ${prepared.row.slice(0, 220)}`);
    expect(prepared.chequeNumber, 'prepared cheque number').toMatch(/^\d+$/);
    expect(stage, `${requestNo} stage`).toMatch(/Prepared|Delivered|Transferred|Pending For Accept/i);
    state.writeState({ preparedChequeNumber: prepared.chequeNumber, bankAccount: prepared.bank, prepareStage: stage });
  });

  test(`TC-APC-04 prepare location: transfer the cheque to ${HEAD_OFFICE} (Bank Management > Cheque Transfer)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { requestNo, preparedChequeNumber, prepareAt } = state.readState();
    expect(requestNo && preparedChequeNumber, 'run TC-APC-03 first').toBeTruthy();
    const prepareBu = prepareAt || PREPARE_BRANCH;
    // a cheque prepared at the requesting branch is "delivered without transfer" (form note) - nothing to transfer
    test.skip(prepareBu === HEAD_OFFICE, `request ${requestNo} is prepared at ${HEAD_OFFICE} itself - no branch transfer applies`);
    await loginPage.ensureLoggedIn({ bu: prepareBu });

    await ap.openBankManagementTab('Cheque Transfer');
    const { transferNo, body } = await ap.transferCheque({ businessUnit: HEAD_OFFICE, payeeType: 'Vendor', requestNo, chequeNumber: preparedChequeNumber });
    expect(JSON.stringify(body)).toMatch(AccountsPayableChequePage.SAVED);
    expect(transferNo, 'cheque transfer number').toMatch(/^RE-/i);
    state.writeState({ transferNo });
    console.log(`Cheque transferred: ${transferNo} (${requestNo} / cheque ${preparedChequeNumber}) -> ${HEAD_OFFICE}`);

    await ap.openBankManagementTab('Cheque Transfer');
    const row = await ap.listRow([transferNo]);
    console.log(`listed: ${row.slice(0, 220)}`);
    expect(row, `${transferNo} listed`).toContain(requestNo);
    expect(row, `${transferNo} stage`).toMatch(/Pending For Accept|In Transit|Transferred/i);
  });

  test(`TC-APC-05 ${HEAD_OFFICE}: accept the transferred cheque (Bank Management > Cheque Accept)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { requestNo, preparedChequeNumber, prepareAt, transferNo } = state.readState();
    expect(requestNo && preparedChequeNumber, 'run TC-APC-03 first').toBeTruthy();
    const prepareBu = prepareAt || PREPARE_BRANCH;
    test.skip(prepareBu === HEAD_OFFICE, `request ${requestNo} was prepared at ${HEAD_OFFICE} itself - nothing in transit to accept`);
    expect(transferNo, 'run TC-APC-04 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const { acceptNo, body, row } = await ap.acceptCheque({ fromBusinessUnit: prepareBu, payeeType: 'Vendor', transferNo, requestNo, chequeNumber: preparedChequeNumber });
    expect(JSON.stringify(body)).toMatch(AccountsPayableChequePage.SAVED);
    state.writeState({ acceptNo, acceptedRow: row });
    console.log(`Cheque accepted at ${HEAD_OFFICE}: ${acceptNo || '(no number in the save body)'} - ${transferNo} / ${requestNo} / cheque ${preparedChequeNumber}`);

    // The Cheque Accept list filters by sentOn (the sender's business date) and,
    // since 27-11-2026, shows nothing once the transfer is accepted - so the
    // proof of the accept is the cheque being READY FOR DELIVERY at this branch
    // (the Cheque Delivery form's grid, not date-filtered). The list row is
    // reported when it is there.
    await ap.openBankManagementTab('Cheque Accept');
    const listed = await ap.listRow([transferNo], 20_000);
    console.log(`Cheque Accept list: ${listed ? listed.slice(0, 220) : '(no row for the accepted transfer)'}`);
    if (listed) expect(listed, `${transferNo} no longer pending`).not.toMatch(/Pending For Accept/i);
    const { payableNo, vendor } = state.readState();
    const ready = await ap.readyChequesForDelivery({ payeeType: 'Vendor', payee: vendor || DATA.payable.vendor, sourceDocument: docKey(payableNo) });
    const mine = ready.find((r) => r.includes(requestNo) || r.includes(preparedChequeNumber));
    expect(mine, `cheque ${preparedChequeNumber} (${requestNo}) ready for delivery at ${HEAD_OFFICE} after the accept - rows ${JSON.stringify(ready.slice(0, 4))}`).toBeTruthy();
  });

  test(`TC-APC-06 ${HEAD_OFFICE}: deliver the cheque to the vendor (Bank Management > Cheque Delivery)`, async ({ loginPage, accountsPayableCheque: ap }) => {
    test.setTimeout(600_000);
    const { payableNo, requestNo, preparedChequeNumber, vendor } = state.readState();
    expect(payableNo && requestNo && preparedChequeNumber, 'run TC-APC-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    // already delivered (an earlier run died after the save)? reuse the list row
    await ap.openBankManagementTab('Cheque Delivery');
    const done = await ap.deliveredRowFor(requestNo, preparedChequeNumber);
    let deliveryNo;
    if (done && done.deliveryNo) {
      deliveryNo = done.deliveryNo;
      console.log(`Cheque ${preparedChequeNumber} (${requestNo}) already delivered: ${deliveryNo} - reused`);
      state.writeState({ deliveryNo, deliveredRow: done.row });
    } else {
      const fresh = await ap.deliverCheque({ payeeType: 'Vendor', payee: vendor || DATA.payable.vendor, sourceDocument: docKey(payableNo), requestNo, chequeNumber: preparedChequeNumber });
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
    const req = await ap.requestRowFor(docKey(payableNo) || requestNo);
    console.log(`request row: ${req ? req.row.slice(0, 220) : '(not listed)'}`);
    expect(req && req.stage, `${requestNo} stage`).toMatch(/Delivered/i);
  });
});
