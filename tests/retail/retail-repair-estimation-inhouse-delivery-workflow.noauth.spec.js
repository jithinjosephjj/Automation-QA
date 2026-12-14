const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

const state = makeState('e2e-retail-repair-state.json');

/**
 * E2E WORKFLOW - RETAIL REPAIR WITH COCHIN INHOUSE PRODUCTION
 * (user request 11-12-2026, replaces the 10-12 receipt-based order):
 *
 *   TC-RRP-01  Repair Estimation, Estimation Type Booking            (Kakkanad)
 *   TC-RRP-02  Retail Repair Registration, Entry Mode Estimation     (Kakkanad)
 *   TC-RRP-03  Transfer Out, Transaction Mode Repair -> Cochin        (Kakkanad)
 *   TC-RRP-04  Transfer In, Transaction Mode Repair from Kakkanad     (Cochin)
 *   TC-RRP-05  Repair Issue, mode Inhouse, Production Unit Cochin     (Cochin)
 *   TC-RRP-06  Inhouse production: job assignment (source Repair, Retail) ->
 *              process accept -> worker issue -> worker receipt with
 *              Repair Finalize                                       (Cochin)
 *   TC-RRP-07  Transfer Out, Transaction Mode Repair -> Kakkanad      (Cochin)
 *   TC-RRP-08  Transfer In, Transaction Mode Repair from Cochin       (Kakkanad)
 *   TC-RRP-09  Repair Estimation, Estimation Type Delivery            (Kakkanad)
 *   TC-RRP-10  Retail Repair Delivery                                 (Kakkanad)
 *
 * Why the transfers (10-12-2026): a repair issued from Kakkanad and received
 * at Cochin stays at Cochin - the Kakkanad Delivery estimation never offers it.
 * Transfers: TransfersPage.transferOutRepair / transferInRepair (/sls/view-transfer,
 * mode "Repair" = InterStockTransfer/GetEligibleRepairItemsWithPagination grid,
 * Transfer Out adds a Dispatch Type).
 *
 * Screens: pages/RetailRepairPage.js, TransfersPage, ProductionWorkflowPage.
 * State: e2e-retail-repair-state.json. Run: npm run test:retail-repair
 * Env: RRP_CUSTOMER / RRP_MOBILE pin the customer; RRP_SALESMAN /
 * RRP_PRODUCTION_SALESMAN override the per-unit salesman.
 */

const DATA = {
  customer: process.env.RRP_CUSTOMER || 'Abhilash Attayam',
  mobile: process.env.RRP_MOBILE || '8778894889',
  repairType: 'Bangle repair', // 'Polishing' is listed twice on qa (duplicate master) and staged as another type
  item: {
    groupCategory: 'Gold',
    category: 'Ring',
    article: 'Tendulkar',
    purity: '91.60',
    pieces: 1,
    grossWeight: 10,
    rate: 100,
    lossWeight: 0.5,
    addWeight: 0.5,
    approxAmount: 1000,
    description: 'retail repair booking automation',
  },
  issue: { productionUnit: 'Cochin', submissionMethod: 'In Person' },
  production: { process: 'Casting Process', subProcess: 'Casting Inspection', worker: 'Sioniquser16' },
};

// the store = SIONIQ_BU (Kakkanad); production = Cochin (17-11-2026 rule)
const STORE_BU = process.env.SIONIQ_BU || 'Kakkanad';
const PRODUCTION_BU = 'Cochin';
// salesmen are per business unit: Kakkanad JayaKrishnan (code ggggg11), Cochin Prabhat Wiiliam (AB5000)
const STORE_SALESMAN = process.env.RRP_SALESMAN || 'JayaKrishnan';

const storeLogin = (loginPage) => loginPage.ensureLoggedIn({ bu: STORE_BU });
const productionLogin = (loginPage) => loginPage.ensureLoggedIn({ bu: PRODUCTION_BU });

function requireKey(key, from) {
  const v = state.readState()[key];
  expect(v, `run ${from} first (no ${key} in e2e-retail-repair-state.json)`).toBeTruthy();
  return v;
}

function rowKey() {
  const { repairNo, productionNo } = state.readState();
  const core = repairNo ? String(repairNo).replace(/^[A-Za-z]+-/, '') : '';
  return [core, productionNo].filter(Boolean);
}

const docOf = (body) => (body && body.data && (Array.isArray(body.data) ? body.data[0] && body.data[0].receiptNo : body.data.receiptNo)) || '';

test.describe.configure({ mode: 'serial' });

test.describe('Retail Repair - Kakkanad booking - Cochin inhouse - Kakkanad delivery - Workflow', () => {
  test('TC-RRP-01 repair estimation with estimation type Booking (Kakkanad)', async ({ loginPage, retailRepair }) => {
    test.setTimeout(600_000);
    await storeLogin(loginPage);
    const bookingEstimationNo = await retailRepair.createBookingEstimation({
      customer: DATA.customer,
      mobile: DATA.mobile,
      salesman: STORE_SALESMAN,
      supervisor: STORE_SALESMAN,
      repairType: DATA.repairType,
      item: DATA.item,
    });
    expect(bookingEstimationNo, 'booking estimation number').toBeTruthy();
    state.writeState({
      bookingEstimationNo, repairNo: '', transferOutNo: '', transferInNo: '', issueNo: '', productionNo: '',
      returnTransferOutNo: '', returnTransferInNo: '', deliveryEstimationNo: '', deliveryNo: '',
    });
    console.log(`Repair estimation (Booking): ${bookingEstimationNo}`);
  });

  test('TC-RRP-02 retail repair registration from the booking estimation (Kakkanad)', async ({ loginPage, retailRepair }) => {
    test.setTimeout(600_000);
    const estimationNo = requireKey('bookingEstimationNo', 'TC-RRP-01');
    await storeLogin(loginPage);
    const repairNo = await retailRepair.registerFromEstimation({ estimationNo, salesman: STORE_SALESMAN, supervisor: STORE_SALESMAN });
    expect(repairNo, 'retail repair registration number').toBeTruthy();
    state.writeState({ repairNo });
    console.log(`Retail repair registered: ${repairNo} (estimation ${estimationNo})`);
  });

  test('TC-RRP-03 transfer out the repair to Cochin (Kakkanad)', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    await storeLogin(loginPage);
    const body = await transfers.transferOutRepair({ destination: PRODUCTION_BU, repairNo: `${repairNo}.1` });
    const transferOutNo = docOf(body);
    state.writeState({ transferOutNo });
    console.log(`Repair transferred out to ${PRODUCTION_BU}: ${transferOutNo || '(no doc no in the save body)'}`);
  });

  test('TC-RRP-04 transfer in the repair from Kakkanad (Cochin)', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    const { transferOutNo } = state.readState();
    await productionLogin(loginPage);
    const body = await transfers.transferInRepair({ fromBU: STORE_BU, transferOutNo, repairNo: `${repairNo}.1` });
    const transferInNo = docOf(body);
    state.writeState({ transferInNo });
    console.log(`Repair accepted at ${PRODUCTION_BU}: ${transferInNo || '(no doc no in the save body)'}`);
  });

  test('TC-RRP-05 repair issue inhouse (Cochin)', async ({ loginPage, retailRepair }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    await productionLogin(loginPage);
    const issueNo = await retailRepair.repairIssueInhouse({ repairNo, ...DATA.issue });
    state.writeState({ issueNo });
    console.log(`Repair issued inhouse: ${issueNo || '(no doc no in the save body)'}`);
  });

  test('TC-RRP-06 inhouse production: assignment, accept, worker issue and receipt with Repair Finalize (Cochin)', async ({ loginPage, production }) => {
    test.setTimeout(900_000);
    requireKey('repairNo', 'TC-RRP-02');
    await productionLogin(loginPage);
    const P = DATA.production;
    const productionNo = await production.assignJob({
      sourceType: 'Repair',
      businessType: 'Retail',
      process: P.process,
      subProcess: P.subProcess,
      rowText: rowKey(),
    });
    if (productionNo) state.writeState({ productionNo });
    console.log(`Repair job assigned to ${P.process} / ${P.subProcess} - production no ${productionNo || '(not captured)'}`);
    await production.processMovementAccept({ process: P.process, subProcess: P.subProcess, sourceType: 'Repair', itemType: 'Metal', rowText: rowKey() });
    const header = { ...P, productionSource: 'Repair', itemType: 'Metal', rowText: rowKey() };
    await production.workerIssue(header);
    await production.workerReceipt({ ...header, finalizeRepair: true, item: {} });
    console.log('Accepted, worker issue + receipt (repair finalized) done');
  });

  test('TC-RRP-07 transfer out the repair back to Kakkanad (Cochin)', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    await productionLogin(loginPage);
    const body = await transfers.transferOutRepair({ destination: STORE_BU, repairNo: `${repairNo}.1` });
    const returnTransferOutNo = docOf(body);
    state.writeState({ returnTransferOutNo });
    console.log(`Repair transferred back to ${STORE_BU}: ${returnTransferOutNo || '(no doc no in the save body)'}`);
  });

  test('TC-RRP-08 transfer in the repair from Cochin (Kakkanad)', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    const { returnTransferOutNo } = state.readState();
    await storeLogin(loginPage);
    const body = await transfers.transferInRepair({ fromBU: PRODUCTION_BU, transferOutNo: returnTransferOutNo, repairNo: `${repairNo}.1` });
    const returnTransferInNo = docOf(body);
    state.writeState({ returnTransferInNo });
    console.log(`Repair accepted back at ${STORE_BU}: ${returnTransferInNo || '(no doc no in the save body)'}`);
  });

  test('TC-RRP-09 repair estimation with estimation type Delivery (Kakkanad)', async ({ loginPage, retailRepair }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    await storeLogin(loginPage);
    const deliveryEstimationNo = await retailRepair.createDeliveryEstimation({
      customer: DATA.customer, mobile: DATA.mobile, salesman: STORE_SALESMAN, supervisor: STORE_SALESMAN, repairNo,
    });
    expect(deliveryEstimationNo, 'delivery estimation number').toBeTruthy();
    state.writeState({ deliveryEstimationNo });
    console.log(`Repair estimation (Delivery): ${deliveryEstimationNo} for ${repairNo}`);
  });

  test('TC-RRP-10 retail repair delivery (Kakkanad)', async ({ loginPage, retailRepair }) => {
    test.setTimeout(600_000);
    const repairNo = requireKey('repairNo', 'TC-RRP-02');
    const estimationNo = requireKey('deliveryEstimationNo', 'TC-RRP-09');
    await storeLogin(loginPage);
    const deliveryNo = await retailRepair.repairDelivery({
      estimationNo, repairNo, customer: DATA.customer, mobile: DATA.mobile, salesman: STORE_SALESMAN,
    });
    state.writeState({ deliveryNo });
    console.log(`Retail repair delivered: ${deliveryNo || '(no doc no in the save body)'}`);
  });
});
