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
 *   TC-BRF-03  admin: what the app shows after the fix (30-12-2026) - the Bullion
 *              list row (Pure Weight, Rate, Metal Amount, Difference Value, Status)
 *              and the inward no longer offered as an unfixed RC Number (nothing pending)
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

const PURE_WEIGHT = DATA.inward.grossWeight * 0.916;
const num = (text) => Number(String(text || '').replace(/[^0-9.-]/g, '') || NaN);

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

    console.log(`UnFix bullion inward totals: ${(await bullionInward.summaryText()).replace(/\s+/g, ' ')}`);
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
    expect(rateFixNo, 'generated rate fix receipt number').toBeTruthy();
    // the whole pure weight of the inward is fixed at the new rate
    expect(result.pureWeight, 'fixed pure weight').toBeCloseTo(PURE_WEIGHT, 2);
    state.writeState({ rateFixNo, rateFixPureWeight: result.pureWeight, rateFixNetPayable: result.netPayable });
    console.log(`Bullion rate fix saved: receipt ${rateFixNo} - ${DATA.inward.vendor} / ${inwardNo} / ${result.pureWeight} g @ ${DATA.rateFix.rate}`);

    await rateFix.openRateFix(/^Bullion( Vendor)?$/);
    const listed = await rateFix.verifyListed([DATA.inward.vendor, inwardNo]);
    expect(listed, `bullion rate fix of ${inwardNo} listed on the Bullion tab`).toBeTruthy();
  });

  test('TC-BRF-03 Kakkanad: list row and pending weight after the rate fix', async ({ loginPage, rateFix, page }) => {
    test.setTimeout(600_000);
    const { inwardNo, rateFixNo } = state.readState();
    expect(rateFixNo, 'run TC-BRF-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const row = await rateFix.bullionFixRow(inwardNo);
    console.log(`Bullion rate fix list row: ${JSON.stringify(row)}`);
    expect(row, `rate fix of ${inwardNo} in the Bullion list`).toBeTruthy();
    await page.screenshot({ path: 'test-results/screens/tc-brf-03-rate-fix-row.png' });
    expect(row['Vendor']).toBe(DATA.inward.vendor);
    expect(row['Receipt Number']).toBe(String(rateFixNo));
    expect(num(row['Pure Weight'])).toBeCloseTo(PURE_WEIGHT, 2);
    expect(num(row['Rate'])).toBeCloseTo(DATA.rateFix.rate, 2);
    expect(num(row['Metal Amount'])).toBeCloseTo(PURE_WEIGHT * DATA.rateFix.rate, 1);
    // provisional inward rate less the fixed rate, on the fixed weight
    expect(num(row['Difference Value'])).toBeCloseTo(PURE_WEIGHT * (DATA.inward.rate - DATA.rateFix.rate), 1);

    const pending = await rateFix.pendingBullionInwards({ vendor: DATA.inward.vendor, groupCategory: DATA.rateFix.groupCategory });
    expect(pending, `${inwardNo} must no longer wait for a rate fix`).not.toContain(inwardNo);
    state.writeState({ rateFixRow: row, pendingAfterFix: pending });
    console.log(`After the fix: ${inwardNo} fixed ${row['Pure Weight']} g @ ${row['Rate']}, still unfixed for ${DATA.inward.vendor}: ${pending.length ? pending.join(', ') : 'nothing'}`);
  });
});
