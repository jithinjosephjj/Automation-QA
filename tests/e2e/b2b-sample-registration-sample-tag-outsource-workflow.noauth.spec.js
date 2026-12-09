const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { businessDate, uniqueInvoiceNo } = require('../../utils/unique');
const { DEMO_FILES } = require('../../utils/demo-files');

const state = makeState('e2e-b2b-samplereg-tag-outsource-state.json');

/**
 * E2E WORKFLOW — B2B ORDER / STOCK SAMPLE (TAG) REGISTRATION / OUTSOURCE / RECEIPT.
 *
 * Same flow as b2b-sample-registration-outsource-workflow, but the sample
 * registered against the order is a STOCK SAMPLE: Sample Registration > Add
 * Sample panel, Sample Type "Stock Sample" + the Tag Number of a NEW tag
 * (user 09-12-2026). The tag is made first, all at Cochin:
 *
 *   01 metal inward (Stock / Direct, RAJA)   02 lot generation
 *   03 barcode (suja, no counter) -> new tag no
 *   04 Counter Allocation (scan the tag)
 *   05 Counter Accept, then Counter Transfer "Return to Counter"
 *      (the stock lookup only finds a tag once it went through counter
 *      allocation - an unallocated tag answers "Stock record ... not found")
 *   06 B2B order (RAJA, no sample)
 *   07 Sample Registration: Stock Sample with the tag (the item loads from
 *      stock and lands in Items Added by itself)
 *   08 sample issue OUTSOURCE (vendor RAJA)   09 sample receipt
 *   (Sample Delivery removed by the user 09-12-2026 - its customer list lacks
 *   RAJA, bug filed; the chain ends at the sample receipt)
 *
 * TAG_NO=<tag> skips 01-05 and registers that tag instead; CUSTOMER overrides
 * the order customer. State: e2e-b2b-samplereg-tag-outsource-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

// the sample chains run at the COCHIN branch (user 19-11-2026): SampleReceipt has no
// Number Series at Kakkanad - every step logs in at Cochin, the tag is made there too
const PRODUCTION_BU = 'Cochin';
const CUSTOMER = process.env.CUSTOMER || 'RAJA'; // user 09-12-2026: customer RAJA, every transaction at Cochin

const DATA = {
  tag: {
    inward: {
      subTransactionType: 'Invoice',
      inwardType: 'Stock',
      purchaseType: 'Direct',
      vendor: 'RAJA',
      purchaser: 'Abc',
      item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Tendulkar', purity: '91.60', noOfPcs: 1, grossWeightWithTare: 100, rate: 6000 },
    },
    lot: { employee: 'Ubaid', location: PRODUCTION_BU, businessUnit: PRODUCTION_BU },
    barcode: {
      user: { user: 'suja', pwd: '123', bu: PRODUCTION_BU }, // the barcode employee
      stockIdentityType: 'Stock',
      grossWeight: 50,
      descriptions: { Descriptionttest: 'Test 2', Decsription2: 'Test', Testdoc: 'Doc' },
      counter: null, // Counter Allocation only takes tags that are not in a counter yet
    },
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
  registration: { sampleRefType: 'B2B Order', itemType: 'Metal' },
  issue: { vendor: 'RAJA', itemType: 'Metal', submissionMethod: 'In Person', receivedFrom: 'Raja', contactNumber: '6565455555' },
};

async function login(loginPage, page) {
  await loginPage.ensureLoggedIn({ bu: PRODUCTION_BU });
}

test.describe('B2B Sample Registration - Sample Tag - Outsource - Workflow', () => {
  test('TC-B2B-SRT-01 metal inward for the sample tag', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset(); // a new tag starts a new chain
    if (process.env.TAG_NO) {
      state.writeState({ tagNo: process.env.TAG_NO });
      test.skip(true, `TAG_NO=${process.env.TAG_NO} - no new tag needed`);
    }
    await login(loginPage, page);

    const d = DATA.tag.inward;
    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({
      subTransactionType: d.subTransactionType,
      businessUnit: PRODUCTION_BU,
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
    let inwardVoucherNo = (saved.data && (saved.data.receiptNo || saved.data.docNo)) || '';
    if (!inwardVoucherNo) inwardVoucherNo = await metalInward.voucherNumber().catch(() => '');
    expect(inwardVoucherNo, 'generated inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo });
    console.log(`Metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-B2B-SRT-02 generate a lot from the inward', async ({ loginPage, lotGeneration, page }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-B2B-SRT-01 first').toBeTruthy();
    await login(loginPage, page);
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

  test('TC-B2B-SRT-03 barcode the lot - the NEW sample tag', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-B2B-SRT-02 first').toBeTruthy();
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

  test('TC-B2B-SRT-04 counter allocation of the tag', async ({ loginPage, logisticsSales, page }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-B2B-SRT-03 first').toBeTruthy();
    await login(loginPage, page);
    const allocationNo = await logisticsSales.counterAllocation({
      itemType: DATA.tag.counter.itemType,
      groupCategory: DATA.tag.counter.groupCategory,
      tagNo, // scan by tag
    });
    const rfidNo = (logisticsSales.lastScan && logisticsSales.lastScan.rfidNo) || '';
    state.writeState({ allocationNo, rfidNo, requiresAcceptance: logisticsSales.lastAllocation && logisticsSales.lastAllocation.requiresAcceptance });
    console.log(`Counter allocation saved (doc: ${allocationNo || 'keyed by tag'}, rfid ${rfidNo || 'not captured'})`);
  });

  test('TC-B2B-SRT-05 counter accept + Counter Transfer "Return to Counter"', async ({ loginPage, logisticsSales, page }) => {
    test.setTimeout(600_000);
    test.skip(!!process.env.TAG_NO, 'TAG_NO given');
    const { tagNo, rfidNo, requiresAcceptance } = state.readState();
    expect(tagNo, 'run TC-B2B-SRT-04 first').toBeTruthy();
    await login(loginPage, page);
    const body = await logisticsSales.counterAccept({ itemType: DATA.tag.counter.itemType, tagNo, rfidNo, requiresAcceptance });
    expect(body, 'counter accept save response').toBeTruthy();
    let counterTransferNo = null;
    if (body.skipped) {
      // requiresAcceptance:false parks the tag on the Default Stock Accept
      // Counter - Return to Counter (by tag) moves it to a real counter
      const transfer = await logisticsSales.returnToCounter({ tagNo, optional: true });
      counterTransferNo = (transfer && transfer.data && transfer.data.receiptNo) || null;
    }
    state.writeState({ counterAccepted: true, counterTransferNo });
    console.log(`Counter transfer (Return to Counter): ${counterTransferNo || 'not needed'} - tag ${tagNo} on a counter`);
  });

  test('TC-B2B-SRT-06 create the B2B order (no sample)', async ({ loginPage, b2bOrderBooking, page }) => {
    test.setTimeout(600_000);
    const { tagNo } = state.readState();
    expect(tagNo, 'run TC-B2B-SRT-05 first (or pass TAG_NO)').toBeTruthy();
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
    // the SM Code resolves the sales executive; it shows in the B2B Order Summary panel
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
  });

  test('TC-B2B-SRT-07 register the STOCK SAMPLE (tag) against the order', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(1_500_000); // the stock tag lookup retries up to STOCK_TAG_RETRY_MIN (15) minutes
    const { orderNo, tagNo } = state.readState();
    expect(orderNo && tagNo, 'run TC-B2B-SRT-06 first').toBeTruthy();
    await login(loginPage, page);

    const sampleNo = await sampleWorkflow.registerSample({
      orderNo,
      sampleRefType: DATA.registration.sampleRefType,
      itemType: DATA.registration.itemType,
      stockTagNo: tagNo,
      image: DEMO_FILES.image2, // different from the order's image1
    });
    expect(sampleNo, 'registered sample number').toBeTruthy();
    state.writeState({ sampleNo });
    console.log(`Stock sample (tag ${tagNo}) registered against ${orderNo}: ${sampleNo}`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SRT-08 sample issue outsource (Procurement > Issue, Sample tab)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SRT-07 first').toBeTruthy();
    await login(loginPage, page);

    const issueNo = await sampleWorkflow.createSampleIssueOutsource({
      sampleNo,
      itemType: DATA.issue.itemType,
      vendor: DATA.issue.vendor,
      submissionMethod: DATA.issue.submissionMethod,
      receivedFrom: DATA.issue.receivedFrom,
      contactNumber: DATA.issue.contactNumber,
      image: DEMO_FILES.image3, // different from the registration's image2
    });
    state.writeState({ issueNo });
    console.log(`Sample issued outsource (doc: ${issueNo || 'keyed by sample no'})`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });

  test('TC-B2B-SRT-09 sample receipt (Repair page, Sample tab)', async ({ loginPage, sampleWorkflow, page }) => {
    test.setTimeout(600_000);
    const { sampleNo } = state.readState();
    expect(sampleNo, 'run TC-B2B-SRT-07 first').toBeTruthy();
    await login(loginPage, page);

    const receiptNo = await sampleWorkflow.sampleReceiptOutsource({
      sampleNo,
      vendor: DATA.issue.vendor,
      itemType: DATA.issue.itemType,
    });
    state.writeState({ receiptNo });
    console.log(`Sample received back (doc: ${receiptNo || 'keyed by sample no'})`);
    expect(sampleWorkflow.printPreviewError, 'print template preview').toBeFalsy();
  });
});
