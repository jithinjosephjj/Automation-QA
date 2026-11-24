const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueRef, businessDate } = require('../../utils/unique');

const state = makeState('e2e-bullion-rate-fix-state.json');

/**
 * E2E WORKFLOW — BULLION RATE FIX (Procurement > Operations > Rate Fix, Bullion tab).
 *
 * Bullion comes in with Rate Fixation "UnFix" (a bullion inward whose metal
 * rate is settled later); the Rate Fix screen's Bullion tab
 * (/prc/vendor-rate-fix-setup, tab "Bullion" / "Bullion Vendor" - the caption
 * changes with the viewport; probed live 18-11-2026) then fixes the rate of
 * that inward. Everything at the Kakkanad head office:
 *
 *   TC-BRF-01  admin: Procurement > Bullion Booking > Bullion Inward tab, Generation
 *              Type Direct, vendor RAJA, Gold / Ring / Tendulkar, Rate Fixation
 *              UnFix, purity 91.6, 50 g, rate 15000 (Additional Charges when the
 *              vendor offers them - none configured at Kakkanad) -> Add Items -> Submit
 *   TC-BRF-02  admin: Rate Fix > Bullion > "+": Sub Transaction Type is fixed at
 *              "Unfix Invoice"; vendor, Group Category Gold, RC Number = the bullion
 *              inward, record(s) ticked, Rate -> Submit; the list shows
 *              Vendor / RC Number / Receipt Number
 *
 * Numbers chain through e2e-bullion-rate-fix-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';
const VENDOR = process.env.VENDOR || 'RAJA';

const DATA = {
  inward: {
    generationType: 'Direct',
    vendor: VENDOR,
    groupCategory: 'Gold',
    category: 'Ring',
    article: 'Tendulkar',
    rateFixationType: 'UnFix',
    purity: '91.6',
    grossWeight: 50,
    rate: 15000,
    charges: {
      item: { chargeType: 'Item wise charge bullion', chargeName: 'item wise bullion', amount: 33 },
      bill: { chargeType: 'Raja Bullion Charges', chargeName: 'Raja Bullion Charges' },
    },
  },
  rateFix: { groupCategory: 'Gold', rate: 7000 },
};

test.describe('Bullion Rate Fix - UnFix Bullion Inward - Rate Fix - Workflow', () => {
  test('TC-BRF-01 Kakkanad: bullion inward with Rate Fixation UnFix', async ({ loginPage, bullionInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    await bullionInward.open();
    await bullionInward.selectTab();
    await bullionInward.openAddWizard();
    const invoiceNo = uniqueRef('BUI-BRF');
    const picked = await bullionInward.fillEntry({
      generationType: DATA.inward.generationType,
      vendor: DATA.inward.vendor,
      invoiceNo,
      invoiceDate: businessDate().replace(/-/g, '/'),
      groupCategory: DATA.inward.groupCategory,
      category: DATA.inward.category,
      article: DATA.inward.article,
      rateFixationType: DATA.inward.rateFixationType,
      purity: DATA.inward.purity,
      grossWeight: DATA.inward.grossWeight,
      rate: DATA.inward.rate,
    });
    expect(picked.rateFixationType, 'Rate Fixation options').toContain('UnFix');
    await expect
      .poll(async () => bullionInward.numberOfCtl('pureWt'), { timeout: 20_000 })
      .toBeCloseTo(DATA.inward.grossWeight * 0.916, 1);

    // charge order certified 03-09-2026: item charge -> Add Items -> bill charge (each only when offered)
    await bullionInward.addAdditionalChargeIfOffered({ buttonIndex: 0, ...DATA.inward.charges.item });
    await bullionInward.addItemsAndVerify(`Gross Weight : ${DATA.inward.grossWeight}.000`);
    await expect(bullionInward.gridRows.first()).toContainText(DATA.inward.article, { timeout: 30_000 });
    await bullionInward.addAdditionalChargeIfOffered({ buttonIndex: 1, ...DATA.inward.charges.bill });

    const response = await bullionInward.submit();
    expect(response, 'bullion inward save response').toBeTruthy();
    expect(JSON.stringify(response)).toMatch(/success/i);
    const inwardNo = (response.data && (response.data.receiptNo || response.data.docNo)) || '';
    expect(inwardNo, 'generated bullion inward receipt number').toBeTruthy();
    state.writeState({ inwardNo, invoiceNo, vendor: DATA.inward.vendor });
    console.log(`UnFix bullion inward saved: ${inwardNo} (invoice ${invoiceNo})`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-BRF-02 Kakkanad: bullion rate fix of the UnFix inward', async ({ loginPage, rateFix }) => {
    test.setTimeout(600_000);
    const { inwardNo } = state.readState();
    expect(inwardNo, 'run TC-BRF-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const result = await rateFix.bullionRateFix({
      vendor: DATA.inward.vendor,
      rcNumber: inwardNo,
      rate: DATA.rateFix.rate,
      groupCategory: DATA.rateFix.groupCategory,
    });
    expect(result.body, 'bullion rate fix save response').toBeTruthy();
    expect(JSON.stringify(result.body)).toMatch(/success/i);
    const rateFixNo = result.receiptNo;
    state.writeState({ rateFixNo, rateFixPureWeight: result.pureWeight, rateFixNetPayable: result.netPayable });
    console.log(`Bullion rate fix saved: receipt ${rateFixNo || '(no number in the save body)'} - ${DATA.inward.vendor} / ${inwardNo} / ${result.pureWeight} g @ ${DATA.rateFix.rate}`);

    await rateFix.openRateFix(/^Bullion( Vendor)?$/);
    const listed = await rateFix.verifyListed([DATA.inward.vendor, inwardNo]);
    expect(listed, `bullion rate fix of ${inwardNo} listed on the Bullion tab`).toBeTruthy();
  });
});
