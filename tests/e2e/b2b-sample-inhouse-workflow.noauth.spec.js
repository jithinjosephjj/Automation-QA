const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { businessDate } = require('../../utils/unique');
const { DEMO_FILES } = require('../../utils/demo-files');

const state = makeState('e2e-b2b-sample-state.json');

/**
 * E2E WORKFLOW — B2B SAMPLE (ON THE ORDER) / INHOUSE PRODUCTION.
 *
 * Reworked 10-09-2026 to the DUAL-STREAM flow (same shape as the
 * used-in-production twin, WITHOUT the Used In Production toggle and
 * WITHOUT Used Sample Weight consumption): the B2B order with a sample
 * drives a JOB WORK stream (raised from the order) AND a SAMPLE stream.
 * Both are assigned DIRECTLY to Casting Process / Casting Inspection
 * (one round - no Design/CAD, no process transfer) and go through
 * Process Movement Accept -> Worker Issue -> Worker Receipt each. The
 * JOB WORK worker receipt is a SETTLEMENT item-form (Production No +
 * item details + Move to Job Finalize) and MUST submit BEFORE the
 * SAMPLE worker receipt (which checks Finalize Sample). Then Sample
 * Receipt + Sample Delivery close the flow.
 *
 * Step order:
 *   1 order+sample  2 job work (from order)  3 sample issue
 *   4 assign jobwork  5 assign sample                (-> Casting Inspection)
 *   6 accept jobwork  7 accept sample                (Casting)
 *   8 worker issue jobwork  9 worker issue sample    (Casting)
 *   10 worker receipt jobwork (settlement, Move to Job Finalize)
 *   11 worker receipt sample (Finalize Sample)
 *   12 sample receipt   13 sample delivery
 *
 * Twin of b2b-sample-inhouse-usedinprod-workflow - only the Used In
 * Production toggle (order sample panel + sample issue) and the Used
 * Sample Weight consumption on the settlement receipt differ.
 * Grids key rows by the SAMPLE NO / JOB WORK NO captured in state.
 * State: e2e-b2b-sample-state.json.
 *
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const DATA = {
  order: {
    purposeType: 'Order',
    customer: 'Luxurio',
    itemType: 'Metal',
    makingType: 'Job Work',
    supervisor: 'Abc',
    smCode: 'AJ10',
    orderGivenBy: 'JJ',
    contactNumber: '9896564523',
    deliveryNote: 'Urgent',
    referenceType: 'Combination',
    groupCategory: 'Gold',
    category: 'Ring',
    article: 'Tendulkar',
    purity: '91.60',
    grossWeight: 54,
    sample: { article: 'Tendulkar', purity: '91.6', pieces: 1, grossWeight: 12, rate: 25000 },
  },
  issue: { itemType: 'Metal', productionUnit: 'Cochin', submissionMethod: 'In Person', receivedFrom: 'Raja', contactNumber: '6565455555' },
  // single production round: both streams are assigned directly to Casting
  // own casting worker so the samples lane can run in parallel with the production lane (Sioniquser16's queue) - SAMPLE_WORKER overrides
  round: { process: 'Casting Process', subProcess: 'Casting Inspection', worker: process.env.SAMPLE_WORKER || 'Sioniquser33' },
  // the JOB WORK settlement receipt: Production No auto-selects the offered
  // pending job, then item details, then Move to Job Finalize + Add Items
  receiptItem: { article: 'Tendulkar', articleSearch: 'ring', purity: '91.6', weight: 40 },
  delivery: { customer: 'Luxurio', itemType: 'Metal', dispatchType: 'Our Employee', employee: 'Sioniquser16' },
};

// production is the COCHIN branch (user 17-11-2026): every step of this chain logs in
// at Cochin, whatever SIONIQ_BU says - the rest of the suite runs at Kakkanad
const PRODUCTION_BU = 'Cochin';

async function login(loginPage, page) {
  await loginPage.ensureLoggedIn({ bu: PRODUCTION_BU });
}

function rowKey() {
  return state.readState().sampleNo;
}

function jobWorkKey() {
  // job work no (P-series) + its production no (J-series, from the assignment):
  // the accept / worker grids and the settlement's Production No key on the J-number
  const s = state.readState();
  return [s.jobWorkNo, s.jobProductionNo].filter(Boolean);
}

test.describe('B2B Sample - Inhouse - Production - Workflow', () => {
  test('TC-B2B-SMP-01 create the B2B order with a sample', async ({ loginPage, b2bOrderBooking, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    await login(loginPage, page);

    await b2bOrderBooking.open();
    await b2bOrderBooking.openAddWizard();
    await b2bOrderBooking.fillOrderDetails({
      purposeType: DATA.order.purposeType,
      customer: DATA.order.customer,
      itemType: DATA.order.itemType,
      makingType: DATA.order.makingType,
      supervisor: DATA.order.supervisor,
      smCode: DATA.order.smCode,
      orderGivenBy: DATA.order.orderGivenBy,
      contactNumber: DATA.order.contactNumber,
      deliveryNote: DATA.order.deliveryNote,
      deliveryDate: businessDate(30).replace(/-/g, '/'),
    });
    // the SM Code resolves the sales executive; the app now surfaces it in the
    // B2B Order Summary panel ("Sales Executive :AJ10 / Ajin G") rather than a
    // filled form select, so assert on the summary text
    await expect(page.getByText(/Sales Executive\s*:\s*AJ10\s*\/\s*Ajin G/).first())
      .toBeVisible({ timeout: 20_000 });

    await b2bOrderBooking.fillSampleItem({
      referenceType: DATA.order.referenceType,
      groupCategory: DATA.order.groupCategory,
      category: DATA.order.category,
      article: DATA.order.article,
      purity: DATA.order.purity,
      grossWeight: DATA.order.grossWeight,
      mainImage: DEMO_FILES.image1,
      sample: { ...DATA.order.sample, image: DEMO_FILES.image2 },
    });
    await b2bOrderBooking.addItemsAndVerify(1);

    if (!(await b2bOrderBooking.submitBtn.isVisible({ timeout: 3_000 }).catch(() => false))) {
      await b2bOrderBooking.nextBtn.click();
      await b2bOrderBooking.waitForIdle();
    }
    await expect(b2bOrderBooking.submitBtn).toBeVisible({ timeout: 30_000 });
    const confirmer = b2bOrderBooking.confirmYesIfAsked();
    const { responses, diag } = await b2bOrderBooking.submitWithDiagnostics();
    await confirmer;
    const save = responses.find((r) => r.body);
    expect(save, `no save response; validation: ${JSON.stringify(diag)}`).toBeTruthy();
    expect(save.status, `save rejected: ${JSON.stringify(save && save.body)}`).toBeLessThan(400);
    const orderNo = save.body.data && save.body.data.receiptNo;
    expect(orderNo, 'generated sample order receipt no').toBeTruthy();
    state.writeState({ orderNo });
    console.log(`B2B sample order created: ${orderNo}`);

    // the sample registers under its OWN sample no - newest registration row
    const sampleNo = await sampleWorkflow.latestSampleNo();
    expect(sampleNo, 'registered sample number').toBeTruthy();
    state.writeState({ sampleNo });
    console.log(`Sample registered as: ${sampleNo}`);
  });

  test('TC-B2B-SMP-02 procurement job work inhouse against the order', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    const { orderNo } = state.readState();
    expect(orderNo, 'run TC-B2B-SMP-01 first').toBeTruthy();
    await login(loginPage, page);

    const jobWorkNo = await production.createInhouseJobWorkFromOrder({
      orderNo,
      productionUnit: 'Cochin',
      itemType: 'Metal',
    });
    expect(jobWorkNo, 'generated job work number').toBeTruthy();
    state.writeState({ jobWorkNo, jobProductionNo: null });
    console.log(`Inhouse job work created against order ${orderNo}: ${jobWorkNo}`);
    expect(production.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SMP-03 sample issue inhouse (Procurement > Issue, Sample tab)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SMP-01 first').toBeTruthy();
    await login(loginPage, page);

    const issueNo = await sampleWorkflow.createSampleIssueInhouse({
      sampleNo,
      itemType: DATA.issue.itemType,
      productionUnit: DATA.issue.productionUnit,
      submissionMethod: DATA.issue.submissionMethod,
      receivedFrom: DATA.issue.receivedFrom,
      contactNumber: DATA.issue.contactNumber,
      image: DEMO_FILES.image3,
    });
    state.writeState({ issueNo });
    console.log(`Sample issued inhouse (doc: ${issueNo || 'keyed by sample no'})`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SMP-04 assign the SAMPLE to Casting Process / Casting Inspection', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(rowKey(), 'run TC-B2B-SMP-01 first').toBeTruthy();
    await login(loginPage, page);
    await production.assignJob({
      sourceType: 'Sample',
      itemType: 'Metal',
      businessUnit: PRODUCTION_BU, // the sample was raised under the login business unit
      process: DATA.round.process,
      subProcess: DATA.round.subProcess,
      rowText: rowKey(),
    });
    console.log(`Sample assigned to ${DATA.round.process} / ${DATA.round.subProcess}`);
  });

  test('TC-B2B-SMP-05 assign the JOB WORK to Casting Process / Casting Inspection', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(state.readState().jobWorkNo, 'run TC-B2B-SMP-02 first').toBeTruthy();
    await login(loginPage, page);
    const productionNo = await production.assignJob({
      sourceType: 'Job Work',
      generationType: 'Order',
      itemType: 'Metal',
      process: DATA.round.process,
      subProcess: DATA.round.subProcess,
      rowText: jobWorkKey(),
    });
    if (productionNo) state.writeState({ jobProductionNo: productionNo });
    console.log(`Job work assigned to ${DATA.round.process} / ${DATA.round.subProcess}${productionNo ? ` - production no ${productionNo}` : ''}`);
  });

  test('TC-B2B-SMP-06 process movement accept - SAMPLE (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    await login(loginPage, page);
    const accepted = await production.processMovementAccept({
      process: DATA.round.process,
      sourceType: 'Sample',
      itemType: 'Metal',
      rowText: rowKey(),
    });
    expect(accepted, 'sample movement must be genuinely accepted (not skipped)').toBe('accepted');
    console.log('Process movement accepted (sample) at Casting');
  });

  test('TC-B2B-SMP-07 process movement accept - JOB WORK (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    await login(loginPage, page);
    const accepted = await production.processMovementAccept({
      process: DATA.round.process,
      sourceType: 'Job Work',
      itemType: 'Metal',
      rowText: jobWorkKey(),
    });
    expect(accepted, 'job work movement must be genuinely accepted (not skipped)').toBe('accepted');
    console.log('Process movement accepted (job work) at Casting');
  });

  test('TC-B2B-SMP-08 worker issue - SAMPLE (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    await login(loginPage, page);
    const issued = await production.workerIssue({ ...DATA.round, productionSource: 'Sample', itemType: 'Metal', rowText: rowKey() });
    expect(issued, 'sample worker issue must not silently skip').not.toBe('skipped');
    console.log('Worker issue (sample) done at Casting');
  });

  test('TC-B2B-SMP-09 worker issue - JOB WORK (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    await login(loginPage, page);
    const issued = await production.workerIssue({ ...DATA.round, productionSource: 'Job Work', itemType: 'Metal', rowText: jobWorkKey() });
    expect(issued, 'job work worker issue must not silently skip').not.toBe('skipped');
    console.log('Worker issue (job work) done at Casting');
  });

  test('TC-B2B-SMP-10 worker receipt - SAMPLE (Finalize Sample)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    await login(loginPage, page);
    const result = await production.workerReceipt({
      ...DATA.round,
      productionSource: 'Sample',
      itemType: 'Metal',
      rowText: rowKey(),
      finalizeSample: true,
    });
    expect(result, 'sample receivable at Worker Receipt (not skipped)').not.toBe('skipped');
    console.log('Worker receipt (sample) done + finalized');
  });

  test('TC-B2B-SMP-11 worker receipt - JOB WORK settlement (Move to Job Finalize)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    await login(loginPage, page);
    // settlement item-form: Production No auto-selects the offered pending job,
    // then item details; Move to Job Finalize releases it. MUST be before the
    // sample receipt. NO Used Sample Weight here - that consumption belongs to
    // the used-in-production twin only.
    const result = await production.workerReceipt({
      ...DATA.round,
      productionSource: 'Job Work',
      itemType: 'Metal',
      rowText: jobWorkKey(),
      item: {
        article: DATA.receiptItem.article,
        articleSearch: DATA.receiptItem.articleSearch,
        purity: DATA.receiptItem.purity,
        weight: DATA.receiptItem.weight,
        moveToJobFinalize: true,
      },
    });
    expect(result, 'job work receivable at Worker Receipt (not skipped)').not.toBe('skipped');
    console.log('Worker receipt (job work settlement) done + moved to Job Finalize');
  });

  test('TC-B2B-SMP-12 sample receipt (Repair page, Sample tab, inhouse)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SMP-01 first').toBeTruthy();
    await login(loginPage, page);

    const receiptNo = await sampleWorkflow.sampleReceiptInhouse({
      sampleNo,
      productionUnit: 'Cochin',
      itemType: 'Metal',
    });
    state.writeState({ receiptNo });
    console.log(`Sample received back (doc: ${receiptNo || 'keyed by sample no'})`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SMP-13 sample delivery to the customer', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SMP-01 first').toBeTruthy();
    await login(loginPage, page);

    const deliveryNo = await sampleWorkflow.sampleDelivery({
      sampleNo,
      customer: DATA.delivery.customer,
      itemType: DATA.delivery.itemType,
      dispatchType: DATA.delivery.dispatchType,
      employee: DATA.delivery.employee,
    });
    state.writeState({ deliveryNo });
    console.log(`Sample delivered (doc: ${deliveryNo || 'keyed by sample no'})`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });
});
