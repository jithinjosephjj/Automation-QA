const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo } = require('../../utils/unique');

const state = makeState('e2e-metal-stone-barcode-state.json');

/**
 * METAL INWARD WITH STONES -> LOT -> BARCODE at Kakkanad (requested 29-12-2026).
 *
 *   TC-MSB-01  admin: Stock Inward > Metal (Invoice / Stock / Direct, vendor
 *              Celestia; Tendulkar 91.60, 1 pc, 100 g) with a Topaz Blue stone
 *              and a Black Diamond added in "Add Stone Details", and a
 *              Tendulkar component (10 g) in "Add Component Details"
 *   TC-MSB-02  admin: Lot Generation (employee Ubaid)
 *   TC-MSB-03  suja:  Barcode Generation, one tag for the whole lot,
 *              with the component and both stones added on the tag form (needs a retail stone
 *              rate at Kakkanad: retail-stone-rate-add.noauth.spec.js)
 *
 * The vendor's stone rate list decides which stones are offered: RAJA has no
 * Topaz, Celestia has both. Env: VENDOR, STONE_ONLY. MUST run headed.
 */
const BU = 'Kakkanad';
const VENDOR = process.env.VENDOR || 'Celestia';
const ARTICLE = 'Tendulkar';
const GROSS = 100;
// STONE_ONLY=1: stones on the inward only - no component, nothing added on the barcode page
const STONE_ONLY = !!process.env.STONE_ONLY;
const COMPONENTS = STONE_ONLY ? [] : [{ article: ARTICLE, purity: '91.60', pcs: 1, grossWeight: 10 }];
const STONES = [
  { article: 'Topaz Blue', pcs: 1, weight: 1 },
  { article: 'Black Diamond', pcs: 1, weight: 0.2 },
];

// per gram (user 29-12-2026); typed on the tag because the page fetches Global rates only
const RETAIL_RATES = { 'Topaz Blue': 500, 'Black Diamond': 50000 };

/** Log the stone and component fields a save request sends. */
function logStonesSent(page, what) {
  page.on('request', (q) => {
    if (q.method() !== 'POST' || !/create|save|generate/i.test(q.url()) || /GetAll|GenerateTax|KeepAlive/i.test(q.url())) return;
    const found = (q.postData() || '').match(/"[^"]*(stone|diamond|component)[^"]*(weight|pcs|name|amount)[^"]*":("[^"]*"|[\d.]+)/gi) || [];
    console.log(`${what} request ${q.url().split('/').slice(-2).join('/')} stone / component fields: ${[...new Set(found)].filter((x) => !/:0(\.0+)?$|:""$/.test(x)).join(', ').slice(0, 2500) || '(none)'}`);
  });
}

test.describe('Metal inward with stones - Lot - Barcode - Workflow', () => {
  test('TC-MSB-01 metal inward with Topaz and Black Diamond', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: BU });
    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({
      subTransactionType: 'Invoice', businessUnit: BU, inwardType: 'Stock', purchaseType: 'Direct',
      vendor: VENDOR, purchaser: 'Abc', invoiceNo: uniqueInvoiceNo(),
    });
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem({ entryMode: 'SINGLE TAG', referenceType: 'Combination', article: ARTICLE, purity: '91.60', noOfPcs: 1, grossWeightWithTare: GROSS, rate: 6000 });
    const components = COMPONENTS.length ? await metalInward.addComponents(COMPONENTS) : [];
    expect(components).toHaveLength(COMPONENTS.length);
    const rows = await metalInward.addStones(STONES);
    expect(rows).toHaveLength(STONES.length);
    await metalInward.addItem();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: ARTICLE })).toHaveCount(1, { timeout: 30_000 });
    await page.screenshot({ path: 'logs/metal-stone-item-added.png' });

    logStonesSent(page, 'inward');
    const saved = await metalInward.submit();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'inward number').toBeTruthy();
    state.writeState({ inwardVoucherNo, stones: rows, components, lotNo: null, tagNo: null });
    console.log(`Metal inward saved: ${inwardVoucherNo}`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
    await metalInward.verifyRowInList(inwardVoucherNo);
  });

  test('TC-MSB-02 lot from the inward', async ({ loginPage, lotGeneration, page }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-MSB-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: BU });
    logStonesSent(page, 'lot');
    const lotNo = await lotGeneration.generateLot({ vendor: VENDOR, inwardNo: inwardVoucherNo, employee: 'Ubaid', location: BU, businessUnit: BU });
    expect(lotNo, 'lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test('TC-MSB-03 barcode tag for the lot', async ({ loginPage, barcodeGeneration, page }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-MSB-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ user: 'suja', pwd: '123', bu: BU });
    logStonesSent(page, 'barcode');
    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: 'Stock', vendor: VENDOR, lotNo, grossWeight: GROSS, pieces: 1, additionalCharges: true, counter: null, components: COMPONENTS,
      stones: STONE_ONLY ? [] : STONES.map((x) => ({ ...x, rate: RETAIL_RATES[x.article] })),
    });
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const tagNo = barcodeGeneration.tagNoFromSave(saved) || await barcodeGeneration.verifyGeneratedTag(ARTICLE);
    expect(tagNo, 'tag number').toBeTruthy();
    state.writeState({ tagNo });
    console.log(`Barcode tag generated: ${tagNo}`);
    await page.screenshot({ path: 'logs/metal-stone-barcode.png' });
  });
});
