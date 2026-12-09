const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { businessDate, uniqueInvoiceNo } = require('../../utils/unique');
const { DEMO_FILES } = require('../../utils/demo-files');

const state = makeState('e2e-b2b-stock-sample-inhouse-state.json');

/**
 * E2E WORKFLOW â€” B2B ORDER / STOCK SAMPLE REGISTRATION / INHOUSE PRODUCTION.
 *
 * Same chain as b2b-sample-registration-inhouse-production-workflow, but the
 * sample is a STOCK SAMPLE (user 09-12-2026): Sample Registration > Add
 * Sample panel, Sample Type "Stock Sample" replaces the item form with a
 * "Tag Number" box - the item details load from stock for a valid tag. So
 * the chain first makes a NEW tag (metal inward -> lot -> barcode at the
 * Kakkanad as suja, TAG_BU overrides) and registers that
 * tag as the sample against a fresh B2B order for RAJA (user 09-12-2026; CUSTOMER overrides).
 *
 *   Kakkanad  01 metal inward (Stock / Direct, TAG_VENDOR, default RAJA)
 *             02 lot generation   03 barcode (suja) -> new tag no
 *             04 Transfer Out of the tag to Cochin (Stock / TagWise)
 *   Cochin    05 Transfer In from Kakkanad
 *             03 barcode with no counter (BARCODE_COUNTER=<name> puts it on one; 06/07 then skip)
 *             06 Counter Allocation (scan the tag)  07 Counter Accept, then Counter
 *                Transfer "Return to Counter" (allocations park the tag on the Default
 *                Stock Accept Counter since 03-11-2026)
 *             08 B2B order (RAJA) + register the STOCK SAMPLE (tag no)
 *             09 job work (from order)  10 sample issue
 *             11 assign jobwork  12 assign sample  (-> Casting Inspection)
 *             13 accept jobwork  14 accept sample  (Casting)
 *             15 worker issue jobwork  16 worker issue sample
 *             17 worker receipt jobwork (settlement, Move to Job Finalize)
 *             18 worker receipt sample (Finalize Sample)
 *             19 sample receipt (the chain ends here; Sample Delivery removed
 *                by the user 09-12-2026 - its customer list lacks RAJA, bug filed)
 *
 * User 09-12-2026: after tag generation, transfer out to Cochin, transfer in
 * at Cochin, then counter allocation - only then register the stock sample.
 * TAG_NO=<tag> skips 01-07 and registers that tag instead.
 * State: e2e-b2b-stock-sample-inhouse-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

// tags are made at Kakkanad (suja; admin sees no vendors on the Cochin Barcode page,
// 09-12-2026). The stock-sample lookup Sample/GetStockTagForSample sends only tagNo +
// item type, so the login unit does not matter to it - TAG_BU overrides.
// user 09-12-2026: the WHOLE chain at Cochin, barcode included (TAG_BU=Kakkanad brings
// back the Kakkanad tag + transfer out/in route)
const HEAD_OFFICE = process.env.TAG_BU || 'Cochin';
// barcode login: suja by default (the barcode employee); BARCODE_USER=<user>:<pwd> overrides,
// BARCODE_USER=admin uses the suite login
const BARCODE_USER = (() => {
  const [user, pwd] = (process.env.BARCODE_USER || 'suja:123').split(':');
  return user === 'admin' ? { bu: HEAD_OFFICE } : { user, pwd, bu: HEAD_OFFICE };
})();
const TAG_VENDOR = process.env.TAG_VENDOR || 'RAJA';
// the tag is moved to (and counter-allocated at) the unit the sample is registered in
const SAMPLE_BU = 'Cochin';
const CUSTOMER = process.env.CUSTOMER || 'RAJA'; // B2B order customer (user 09-12-2026)

const DATA = {
  tag: {
    inward: {
      subTransactionType: 'Invoice',
      inwardType: 'Stock',
      purchaseType: 'Direct',
      vendor: TAG_VENDOR,
      purchaser: 'Abc',
      item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Tendulkar', purity: '91.60', noOfPcs: 1, grossWeightWithTare: 100, rate: 6000 },
    },
    lot: { employee: 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
    barcode: {
      user: BARCODE_USER,
      stockIdentityType: 'Stock',
      grossWeight: 50,
      descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
      // user 09-12-2026 (later): barcode with NO counter, then Counter Allocation + Counter
      // Transfer "Return to Counter" (steps 06/07). BARCODE_COUNTER=<name> barcodes straight
      // onto that counter instead (06/07 then skip). A tag in a counter cannot be transferred out
      // (Stock / TagWise) - with TAG_BU=Kakkanad pass BARCODE_COUNTER=none.
      counter: (process.env.BARCODE_COUNTER || 'none') === 'none' ? null : process.env.BARCODE_COUNTER,
    },
    transfer: { destination: SAMPLE_BU, itemType: 'Metal', groupCategory: 'Gold', receiver: 'JJ' },
    counter: { itemType: 'Metal', groupCategory: 'Gold' },
  },
  order: {
    purposeType: 'Order',
    customer: CUSTOMER,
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
    grossWeight: 50,
  },
  registration: {
    sampleRefType: 'B2B Order',
    itemType: 'Metal',
  },
  issue: { itemType: 'Metal', productionUnit: 'Cochin', submissionMethod: 'In Person', receivedFrom: 'Raja', contactNumber: '6565455555' },
  // single production round: both streams are assigned directly to Casting
  // own casting worker so the samples lane can run in parallel with the production lane (Sioniquser16's queue) - SAMPLE_WORKER overrides
  round: { process: 'Casting Process', subProcess: 'Casting Inspection', worker: process.env.SAMPLE_WORKER || 'Sioniquser33' },
  // the JOB WORK settlement receipt: Production No auto-selects the offered
  // pending job, then item details, then Move to Job Finalize + Add Items
  receiptItem: { article: 'Tendulkar', articleSearch: 'ring', purity: '91.6', weight: 40 },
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
  return state.readState().jobWorkNo;
}

test.describe('B2B Stock Sample Registration - Inhouse - Production - Workflow', () => {
  test('TC-B2B-SSR-01 tag unit: metal inward for the stock sample tag', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset(); // a new tag starts a new chain
    if (process.env.TAG_NO) {
      state.writeState({ tagNo: process.env.TAG_NO });
      test.skip(true, `TAG_NO=${process.env.TAG_NO} - no new tag needed`);
    }
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const d = DATA.tag.inward;
    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({
      subTransactionType: d.subTransactionType,
      businessUnit: HEAD_OFFICE,
      inwardType: d.inwardType,
      purchaseType: d.purchaseType,
      vendor: d.vendor,
      purchaser: d.purchaser,
      invoiceNo: uniqueInvoiceNo(),
    });
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem(d.item);
    await metalInward.addItem();
    await metalInward.waitForIdle();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: d.item.article })).toHaveCount(1, { timeout: 30_000 });

    const saved = await metalInward.submit(); // "Process with Barcode or Lot?" = No
    expect(saved, 'metal inward save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo });
    console.log(`Metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-B2B-SSR-02 tag unit: generate a lot from the inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-B2B-SSR-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const lotNo = await lotGeneration.generateLot({
      vendor: DATA.tag.inward.vendor,
      inwardNo: inwardVoucherNo,
      employee: DATA.tag.lot.employee,
      location: DATA.tag.lot.location,
      businessUnit: DATA.tag.lot.businessUnit,
    });
    expect(lotNo, 'generated lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test('TC-B2B-SSR-03 tag unit: barcode the lot - the NEW tag for the stock sample', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-B2B-SSR-02 first').toBeTruthy();
    const b = DATA.tag.barcode;
    await loginPage.ensureLoggedIn(b.user);
    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: b.stockIdentityType,
      vendor: DATA.tag.inward.vendor,
      lotNo,
      grossWeight: b.grossWeight,
      pieces: 1,
      additionalCharges: true,
      descriptions: b.descriptions,
      counter: b.counter,
    });
    expect(saved, 'barcode save response').toBeTruthy();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(DATA.tag.inward.item.article);
    expect(tagNo, 'generated tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`NEW TAG for the stock sample: ${tagNo}`);
  });

  test('TC-B2B-SSR-04 tag unit: transfer the tag out to Cochin', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    test.skip(HEAD_OFFICE === SAMPLE_BU, `tag already made at ${SAMPLE_BU} - no transfer needed`);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-B2B-SSR-03 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const t = DATA.tag.transfer;
    const body = await transfers.transferOut({
      destination: t.destination,
      itemType: t.itemType,
      groupCategory: t.groupCategory,
      fromProcess: null, // lot tags transfer as plain stock
      fromTransactionType: null,
      tag: tagNo,
    });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    const transferOutNo = (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
    state.writeState({ transferOutNo });
    console.log(`tag ${tagNo} transferred out ${HEAD_OFFICE} -> ${t.destination} (doc: ${transferOutNo})`);
  });

  test('TC-B2B-SSR-05 Cochin: transfer in the tag from the tag unit', async ({ loginPage, transfers }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    test.skip(HEAD_OFFICE === SAMPLE_BU, `tag already made at ${SAMPLE_BU} - no transfer needed`);
    const { tagNo, transferOutNo } = state.readState();
    expect(tagNo && transferOutNo, 'run TC-B2B-SSR-04 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: SAMPLE_BU });
    const t = DATA.tag.transfer;
    const body = await transfers.transferIn({
      fromBU: HEAD_OFFICE,
      transactionMode: 'Stock',
      stockSourceType: 'TagWise',
      itemType: t.itemType,
      groupCategory: t.groupCategory,
      transferOutNo,
      receiver: t.receiver,
    });
    expect(JSON.stringify(body)).toMatch(/success|saved|1001/i);
    const transferInNo = (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
    state.writeState({ transferInNo });
    console.log(`tag ${tagNo} received at ${SAMPLE_BU} (transfer in ${transferInNo})`);
  });

  test('TC-B2B-SSR-06 Cochin: counter allocation of the tag', async ({ loginPage, logisticsSales }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    test.skip(!!DATA.tag.barcode.counter, `barcode already put the tag on "${DATA.tag.barcode.counter}"`);
    const { tagNo, transferInNo } = state.readState();
    expect(tagNo && (HEAD_OFFICE === SAMPLE_BU || transferInNo !== undefined), 'run TC-B2B-SSR-05 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: SAMPLE_BU });
    // scan by TAG: the lot belongs to the tag unit, Cochin's lot list never offers it
    const allocationNo = await logisticsSales.counterAllocation({
      itemType: DATA.tag.counter.itemType,
      groupCategory: DATA.tag.counter.groupCategory,
      tagNo,
    });
    const rfidNo = (logisticsSales.lastScan && logisticsSales.lastScan.rfidNo) || '';
    state.writeState({ allocationNo, rfidNo, requiresAcceptance: logisticsSales.lastAllocation && logisticsSales.lastAllocation.requiresAcceptance });
    console.log(`counter allocation at ${SAMPLE_BU} saved (doc: ${allocationNo || 'keyed by tag'}, rfid ${rfidNo || 'not captured'})`);
  });

  test('TC-B2B-SSR-07 Cochin: counter accept of the tag', async ({ loginPage, logisticsSales }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    test.skip(!!DATA.tag.barcode.counter, `barcode already put the tag on "${DATA.tag.barcode.counter}"`);
    const { tagNo, rfidNo, requiresAcceptance } = state.readState();
    expect(tagNo, 'run TC-B2B-SSR-06 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: SAMPLE_BU });
    const body = await logisticsSales.counterAccept({ itemType: DATA.tag.counter.itemType, tagNo, rfidNo, requiresAcceptance });
    expect(body, 'counter accept save response').toBeTruthy();
    let counterTransferNo = null;
    if (body.skipped) {
      // requiresAcceptance:false parks the tag on the Default Stock Accept
      // Counter - Return to Counter (by tag) moves it to a real counter
      const transfer = await logisticsSales.returnToCounter({ tagNo, optional: true });
      counterTransferNo = (transfer && transfer.data && transfer.data.receiptNo) || null;
      console.log(`counter transfer (Return to Counter): ${counterTransferNo || 'not needed'}`);
    }
    state.writeState({ counterAccepted: true, counterTransferNo });
    console.log(`tag ${tagNo} on a counter at ${SAMPLE_BU}`);
  });

  test('TC-B2B-SSR-08 create the B2B order and register the STOCK SAMPLE (new tag) against it', async ({ loginPage, b2bOrderBooking, sampleWorkflow, page }) => {
    test.setTimeout(1_500_000); // the stock tag lookup retries up to STOCK_TAG_RETRY_MIN (15) minutes
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-B2B-SSR-07 first (or pass TAG_NO)').toBeTruthy();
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

    await b2bOrderBooking.fillItem({
      referenceType: DATA.order.referenceType,
      groupCategory: DATA.order.groupCategory,
      category: DATA.order.category,
      article: DATA.order.article,
      purity: DATA.order.purity,
      grossWeight: DATA.order.grossWeight,
    });
    await b2bOrderBooking.attachFileViaAddFiles(DEMO_FILES.image1);
    await b2bOrderBooking.addItemsAndVerify(1);

    if (!(await b2bOrderBooking.submitBtn.isVisible({ timeout: 3_000 }).catch(() => false))) {
      await b2bOrderBooking.nextBtn.click();
      await b2bOrderBooking.waitForIdle();
    }
    await expect(b2bOrderBooking.submitBtn).toBeVisible({ timeout: 30_000 });
    const { responses, diag } = await b2bOrderBooking.submitWithDiagnostics();
    const save = responses.find((r) => r.body);
    expect(save, `no save response; validation: ${JSON.stringify(diag)}`).toBeTruthy();
    expect(save.status, `save rejected: ${JSON.stringify(save && save.body)}`).toBeLessThan(400);
    const orderNo = save.body.data && save.body.data.receiptNo;
    expect(orderNo, 'generated B2B order receipt no').toBeTruthy();
    state.writeState({ orderNo });
    console.log(`B2B order created: ${orderNo}`);

    // the sample is the NEW stock tag (Sample Type "Stock Sample")
    const sampleNo = await sampleWorkflow.registerSample({
      orderNo,
      sampleRefType: DATA.registration.sampleRefType,
      itemType: DATA.registration.itemType,
      stockTagNo: tagNo,
      image: DEMO_FILES.image2,
    });
    expect(sampleNo, 'registered sample number').toBeTruthy();
    state.writeState({ sampleNo });
    console.log(`Stock sample (tag ${tagNo}) registered against ${orderNo}: ${sampleNo}`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SSR-09 procurement job work inhouse against the order', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    const { orderNo } = state.readState();
    expect(orderNo, 'run TC-B2B-SSR-08 first').toBeTruthy();
    await login(loginPage, page);

    const jobWorkNo = await production.createInhouseJobWorkFromOrder({
      orderNo,
      productionUnit: 'Cochin',
      itemType: 'Metal',
    });
    expect(jobWorkNo, 'generated job work number').toBeTruthy();
    state.writeState({ jobWorkNo });
    console.log(`Inhouse job work created against order ${orderNo}: ${jobWorkNo}`);
    expect(production.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SSR-10 sample issue inhouse (Procurement > Issue, Sample tab)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SSR-08 first').toBeTruthy();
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

  test('TC-B2B-SSR-11 assign the JOB WORK to Casting Process / Casting Inspection', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(jobWorkKey(), 'run TC-B2B-SSR-09 first').toBeTruthy();
    await login(loginPage, page);
    await production.assignJob({
      sourceType: 'Job Work',
      generationType: 'Order',
      itemType: 'Metal',
      process: DATA.round.process,
      subProcess: DATA.round.subProcess,
      rowText: jobWorkKey(),
    });
    console.log(`Job work assigned to ${DATA.round.process} / ${DATA.round.subProcess}`);
  });

  test('TC-B2B-SSR-12 assign the SAMPLE to Casting Process / Casting Inspection', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(rowKey(), 'run TC-B2B-SSR-08 first').toBeTruthy();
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

  test('TC-B2B-SSR-13 process movement accept - JOB WORK (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(jobWorkKey(), 'no job work no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
    await login(loginPage, page);
    await production.processMovementAccept({
      process: DATA.round.process,
      sourceType: 'Job Work',
      itemType: 'Metal',
      rowText: jobWorkKey(),
    });
    console.log('Process movement accepted (job work) at Casting');
  });

  test('TC-B2B-SSR-14 process movement accept - SAMPLE (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(420_000);
    expect(rowKey(), 'no sample no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
    await login(loginPage, page);
    await production.processMovementAccept({
      process: DATA.round.process,
      sourceType: 'Sample',
      itemType: 'Metal',
      rowText: rowKey(),
    });
    console.log('Process movement accepted (sample) at Casting');
  });

  test('TC-B2B-SSR-15 worker issue - JOB WORK (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    expect(jobWorkKey(), 'no job work no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
    await login(loginPage, page);
    await production.workerIssue({ ...DATA.round, productionSource: 'Job Work', itemType: 'Metal', rowText: jobWorkKey() });
    console.log('Worker issue (job work) done at Casting');
  });

  test('TC-B2B-SSR-16 worker issue - SAMPLE (Casting)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    expect(rowKey(), 'no sample no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
    await login(loginPage, page);
    await production.workerIssue({ ...DATA.round, productionSource: 'Sample', itemType: 'Metal', rowText: rowKey() });
    console.log('Worker issue (sample) done at Casting');
  });

  test('TC-B2B-SSR-17 worker receipt - JOB WORK settlement (Move to Job Finalize)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    expect(jobWorkKey(), 'no job work no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
    await login(loginPage, page);
    // settlement item-form: Production No auto-selects the offered pending job,
    // then item details; Move to Job Finalize releases it. MUST be before the
    // sample receipt. NO Used Sample Weight here.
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

  test('TC-B2B-SSR-18 worker receipt - SAMPLE (Finalize Sample)', async ({ loginPage, production, page }) => {
    test.setTimeout(600_000);
    expect(rowKey(), 'no sample no in state - run the chain from TC-B2B-SSR-01 (never act on the first pending row)').toBeTruthy();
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

  test('TC-B2B-SSR-19 sample receipt (Repair page, Sample tab, inhouse)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SSR-08 first').toBeTruthy();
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
});
