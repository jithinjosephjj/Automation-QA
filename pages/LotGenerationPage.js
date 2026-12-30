const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * Lot Generation — Inventory > Operations > Lot Generation.
 * Route: /inv/view-lot-generation.
 *
 * Add form (mapped live, 31-08-2026): filter cascade Item Type → Stock
 * Source Type → From Transaction Type → Vendor (multi) reveals a grid of
 * inward records keyed by Inward Number (e.g. "M161"). Checking a row opens
 * the item panel with Reference Type / Category / Article pre-filled from
 * the inward; Employee and Business Unit are the manual mandatory picks.
 * "Add To Lot" stages the item, Submit saves the lot.
 */
class LotGenerationPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Lot Generation');
    this.submitApiPattern = /Lot/i;
  }

  async open() {
    await this.goto('/inv/view-lot-generation');
    // 90 s: on 30-12-2026 one app script chunk took 23.8 s to download and the
    // page appeared just as the old 30 s wait expired (TC-HHT-02)
    await this.addBtn.waitFor({ state: 'visible', timeout: T(90_000) });
  }

  rowMatcher(rowText) {
    const esc = String(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByRole('row').filter({ hasText: new RegExp(esc, 'i') });
  }

  /**
   * Generate one lot from an inward record. Returns the lot number from the
   * save response (falls back to the Print dialog's voucher number).
   */
  async generateLot({ itemType = 'Metal', sourceType = 'Inward', transactionType = 'Metal Inward', vendor = 'RAJA', inwardNo, employee, businessUnit = 'Cochin', location = 'Kakkanad' }) {
    await this.open();
    await this.waitForSpinner();
    await this.addBtn.click({ timeout: T(60_000) });
    await this.select('masterDataValueID_JewelleryItemType').waitFor({ state: 'visible', timeout: T(30_000) });

    await this.pick('masterDataValueID_JewelleryItemType', itemType, { exact: true });
    await this.pick('masterDataValueID_StockSourceType', sourceType, { exact: true });
    await this.pick('fromTransactionTypeID', transactionType, { exact: true });
    // Vendor is a MULTI-select - close its panel or it swallows the next
    // click. Non-vendor sources (Stone Assorting Receipt) may not render it.
    await this.pick('vendorFilter', vendor, { closePanel: true })
      .catch((e) => console.log('lot: vendor filter skipped -', String(e).slice(0, 100)));
    await this.waitForIdle();
    await this.settle(2_500);

    // check the inward's grid row - this opens the item panel
    const row = this.rowMatcher(inwardNo).first();
    await row.waitFor({ state: 'visible', timeout: T(30_000) });
    await row.getByRole('checkbox').first().check({ force: true });
    await this.settle(2_500);

    // panel pre-fills the article chain from the inward; Employee is the
    // manual mandatory pick. Business Unit left the panel with the location
    // filter change (23-09-2026) - pick it only while the select exists, and
    // give every other still-empty mandatory select (the env-configured
    // description dropdowns: Designer / Muhurath Set / ...) its first option
    await this.pick('employeeID', employee, { search: true });
    // Location (controlname refLocationID, 22-10-2026): at a BRANCH login it
    // is locked to the login business unit (Cochin); at the HEAD OFFICE login
    // (Kakkanad) it is editable and offers every location (Aluva, Cochin,
    // Kakkanad, Palakkad, Trivendrum). The chains log the lot step in at
    // Kakkanad and pick `location` (QA lead 22-10-2026: Employee Ubaid,
    // Location Kakkanad); a locked select is reported, not forced.
    const locationSel = this.select('refLocationID');
    // 14-12-2026: the add form became a 3-step wizard (Lot Configuration ->
    // Product & Weight Details -> Review & Submit) and Location is still in
    // the DOM but HIDDEN - the app no longer offers it (login unit applies).
    if ((await locationSel.count()) && !(await locationSel.isVisible().catch(() => false))) {
      console.log(`lot: Location select is hidden on the item panel - not offered, login unit applies (wanted "${location}")`);
    } else if (await locationSel.count()) {
      const locked = await locationSel.evaluate((el) => el.classList.contains('ng-select-disabled')).catch(() => false);
      if (locked) {
        const current = await this.selectValue('refLocationID').catch(() => '');
        console.log(`lot: Location is locked to "${current}" at this login${current !== location ? ` - wanted "${location}" (log the lot step in at the head office)` : ''}`);
      } else {
        await this.pick('refLocationID', location, { exact: true });
        console.log(`lot: Location "${location}" picked`);
      }
    } else if (await this.select('businessUnitID').count()) {
      await this.pick('businessUnitID', businessUnit, { exact: true });
    } else {
      console.log('lot: no Location / Business Unit select on the item panel - skipped');
    }
    if (this.fillMandatoryEmptySelects) await this.fillMandatoryEmptySelects();

    await this.page.getByRole('button', { name: 'Add To Lot' }).click();
    await this.settle(2_500);

    const resp = this.page.waitForResponse(
      (r) => r.request().method() === 'POST' && /create|save/i.test(r.url()) && /lot/i.test(r.url()) && !/GetAll|Pagination|KeepAlive/i.test(r.url()),
      { timeout: 120_000 },
    ).catch(() => null);
    const toast = this.watchSaveToast(130_000); // armed with the click
    await this.submitBtn.click();
    const r = await resp;
    if (!r) throw new Error('Lot Submit fired no save request - form silently blocked (check Add To Lot registered the item)');
    const body = await r.json().catch(() => null);
    console.log('lot save:', r.status(), JSON.stringify(body).slice(0, 250));
    await this.reportSaveToast('lot generation', toast);
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`Lot save rejected (HTTP ${r.status()}): ${body ? body.error || '' : ''}`);
    }
    let lotNo = (body && body.data && (body.data.receiptNo || body.data.lotNo || body.data.docNo)) || '';
    if (!lotNo && (await this.printDialog.isVisible({ timeout: 10_000 }).catch(() => false))) {
      lotNo = await this.voucherNumber();
    }
    // the post-save Print dialog is only closed (no Preview click since 04-12-2026)
    // Recorded (not thrown) so a broken template cannot swallow the lot
    // number - the spec asserts printPreviewError after persisting state.
    this.printPreviewError = null;
    await this.printDialog.waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
    await this.closeVisibleDialog();
    return lotNo;
  }
}

module.exports = { LotGenerationPage };
