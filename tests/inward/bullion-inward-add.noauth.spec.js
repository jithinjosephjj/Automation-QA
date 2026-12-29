const { test, expect } = require('../../fixtures/test-fixtures');
const { uniqueRef, businessDate } = require('../../utils/unique');
const { VENDOR, ARTICLE, ARTICLE_RE, GROUP, CATEGORY } = require('../../utils/inward-vendor');

/**
 * TC-BUI-001 — Bullion Inward: add record on the single-screen form through
 * Add Items, Submit and report Preview.
 *
 * Scenario data (dictated by QA lead, 23-08-2026):
 *   Generation Type: Direct       Vendor: RAJA (typeahead)
 *   Invoice Date:    today        Group Category: Gold
 *   Category:        Ring         Article: Tendulkar
 *   Rate Fixation:   Fix          Purity: 91.6
 *   Gross Weight:    100 (not dictated - agreed default)
 *   Rate:            50000
 *   Additional Charges (NOT mandatory - user, 11-11-2026; at Kakkanad RAJA
 *   has none configured, so the dialog is opened and closed empty):
 *     item-level  "Item wise charge bullion" / "item wise bullion"
 *     bill-level  "Raja Bullion Charges" (vendor-specific)
 *   Flow (QA lead, 03-09-2026): item charge -> Add Items -> bill charge
 *   -> Submit. The bill-level charge goes in only AFTER the item is on
 *   the grid. Each charge is added only when the vendor offers it.
 *
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 *
 * RESOLVED (03-09-2026): the silent-Submit issue first seen 29-08-2026 was
 * caused by the charge ORDER - adding the bill-level charge before Add
 * Items left the form invalid, so Submit no-opped. With the corrected
 * order (bill charge AFTER the item is on the grid) Submit fires
 * CreateBullionInward and returns the receipt number.
 */
test.describe('Bullion Inward - add record', () => {
  test('TC-BUI-001 add and submit a Direct bullion inward', async ({ loginPage, bullionInward, page }) => {
    test.setTimeout(420_000);

    // ---- login ----
    await loginPage.ensureLoggedIn();

    // ---- Procurement > Operations > Bullion Booking, Bullion Inward tab ----
    await bullionInward.open();
    await bullionInward.selectTab();
    await bullionInward.openAddWizard();

    // ---- fill the entry ----
    const invoiceNo = uniqueRef('BUI-E2E');
    const picked = await bullionInward.fillEntry({
      generationType: 'Direct',
      vendor: VENDOR,
      invoiceNo,
      invoiceDate: businessDate().replace(/-/g, '/'), // DD/MM/YYYY
      groupCategory: GROUP,
      category: CATEGORY,
      article: ARTICLE,
      rateFixationType: 'Fix',
      purity: '91.6',
      grossWeight: 100,
      rate: 50000,
    });

    expect(picked.generationType).toEqual(['Direct', 'Bullion Booking']);
    expect(picked.rateFixationType).toEqual(['Fix', 'UnFix']);
    expect(picked.groupCategory).toContain(GROUP);

    // Credit Days auto-populates from the vendor (no id on this form - read
    // it by label); Due Date is calculated + locked
    // An overridden vendor (INWARD_VENDOR) can have no Credit Days in its master
    // (SS Rajaa Jewelry HYD, 28-12-2026: creditDays null) - type 20, as the booking flow does.
    if (VENDOR !== 'RAJA') {
      await bullionInward.settle(3_000);
      if (!(await bullionInward.numberOf('Credit Days'))) {
        console.log(`SETUP-GAP: vendor "${VENDOR}" has no Credit Days in its master - typing 20`);
        await bullionInward.fillByLabel('Credit Days', '20');
      }
    }
    await expect
      .poll(async () => bullionInward.numberOf('Credit Days'), { timeout: 20_000 })
      .toBeGreaterThan(0);
    await expect(bullionInward.dueDate).toBeDisabled();

    // Pure Weight = Gross x Purity%, read-only (91.6 purity on 100g -> 91.6g)
    await expect
      .poll(async () => bullionInward.numberOfCtl('pureWt'), { timeout: 20_000 })
      .toBeCloseTo(100 * 0.916, 1);
    expect(await bullionInward.inputCtl('pureWt').isDisabled()).toBe(true);

    // Money chain: Metal Value = Pure Weight x Rate, then the tax cascade.
    // The tax engine lands values one at a time - poll until the whole chain
    // is self-consistent, then it is safe to trust every number in it.
    const pureWt = await bullionInward.numberOfCtl('pureWt');
    await expect
      .poll(async () => {
        const [metal, addl, taxable, tax, payable, deduction, net] = await Promise.all([
          bullionInward.numberOf('Metal Value'),
          bullionInward.numberOf('Additional Charges Value').catch(() => 0),
          bullionInward.numberOf('Taxable Value'),
          bullionInward.numberOf('Tax Collection'),
          bullionInward.numberOf('Payable Value'),
          bullionInward.numberOf('Tax Deduction'),
          bullionInward.numberOf('Net Payable Value'),
        ]);
        if (metal <= 0 || taxable <= 0 || payable <= 0) return Infinity;
        return Math.max(
          Math.abs(metal - pureWt * 50000),
          Math.abs(payable - (taxable + tax)),
          Math.abs(net - (payable - deduction)),
        );
      }, { timeout: 60_000, message: 'pricing chain never settled into a consistent state' })
      .toBeLessThan(0.05);

    // ---- Additional Charges order (QA lead, 03-09-2026): the ITEM-level
    // charge goes in BEFORE Add Items; the BILL-level charge is added only
    // AFTER the item sits in the grid. Charge names are vendor-specific. ----
    const itemCharge = await bullionInward.addAdditionalChargeIfOffered({
      buttonIndex: 0, // item-level (next to Add Items)
      chargeType: 'Item wise charge bullion',
      chargeName: 'item wise bullion',
      amount: 33,
    });

    // Add Files: upload a demo-folder image on this page (user 08-12-2026)
    expect(await bullionInward.attachDemoImageOnPage('Bullion Inward entry')).toBeGreaterThan(0);

    // ---- Add Items (verified - the click is a silent no-op on invalid forms) ----
    await bullionInward.addItemsAndVerify('Gross Weight : 100.000');

    // the item-level charge (33.00, when offered) flows into the totals with the item
    if (itemCharge > 0) {
      await expect
        .poll(async () => bullionInward.summaryText(), { timeout: 20_000 })
        .toContain(`Additional Charges Value ${itemCharge.toFixed(2)}`);
    }
    const summary = await bullionInward.summaryText();
    expect(summary).toContain('Pure Weight : 91.600');

    // The item grid row carries the article and the agreed numbers
    await expect(bullionInward.gridRows.first()).toContainText(ARTICLE_RE);
    await expect(bullionInward.gridRows.first()).toContainText('50000');

    // ---- bill-level charge, only AFTER the item is in the grid ----
    const billCharge = await bullionInward.addAdditionalChargeIfOffered({
      buttonIndex: 1, // bill-level (lower Remarks section)
      chargeType: 'Raja Bullion Charges',
      chargeName: 'Raja Bullion Charges',
      amount: 2000,
    });

    // the bill-level charge (2000.00, when offered) joins the totals: 33 + 2000
    if (itemCharge + billCharge > 0) {
      await expect
        .poll(async () => bullionInward.summaryText(), { timeout: 20_000 })
        .toContain(`Additional Charges Value ${(itemCharge + billCharge).toFixed(2)}`);
    }

    // ---- Submit ----
    // Unlike Metal/Brand/Stone/Alloy, this screen shows NO Print dialog after
    // submit - the form just resets. The save response is the success signal:
    // { code: 1001, message: "Saved successfully!", data: { receiptNo } }.
    await expect(bullionInward.submitBtn).toBeVisible({ timeout: 30_000 });
    const response = await bullionInward.submit();
    expect(response).toBeTruthy();
    expect(response.message).toMatch(/saved successfully/i);
    const receiptNo = response.data && response.data.receiptNo;
    expect(receiptNo).toBeTruthy();
    console.log(`Record created. Receipt no: ${receiptNo}, invoice no: ${invoiceNo}`);

    // After a successful save the form resets to "Add new record" - the
    // summary panel zeroes out. (The list grid does NOT show inward records
    // even after a confirmed save - list behaviour, out of scope here; the
    // CreateBullionInward response above is the record-creation proof.)
    await expect
      .poll(async () => bullionInward.summaryText(), { timeout: 30_000 })
      .toContain('Gross Weight : 0.000');

    await page.screenshot({ path: 'test-results/screens/tc-bui-001-after-save.png', fullPage: true });
  });
});
