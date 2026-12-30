const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * Bullion Inward — Procurement > Operations > Bullion Booking, "Bullion
 * Inward" tab. Route: /prc/app-bullion-list.
 *
 * Single-screen form ("General Information" + "Weight & Pricing") with
 * Add Items / Clear / Submit present from the start.
 *
 * Bullion-specific facts (verified live 23-08-2026):
 * - The page has two tabs: Bullion Booking (default) and Bullion Inward -
 *   selectTab() must run before the add button, or you get the Booking form.
 * - Vendor is a server-side typeahead ("Type to search") - always search.
 * - The article list is NOT searchable standalone: Group Category and
 *   Category must be picked first (Gold > Ring exposes Tendulkar).
 * - Invoice Date is mandatory, same as Stone.
 * - Number inputs are <app-sioniq-input controlname="..."> components:
 *   grossWt, pureWt (disabled, = gross x purity%), rate ("Rate (Reduce Tax)").
 * - Money fields (Metal Value, Taxable Value, ...) land asynchronously one at
 *   a time from the tax engine - assert via the self-consistency poll.
 */
class BullionInwardPage extends StockInwardBasePage {
  constructor(page, tabName = 'Bullion Inward') {
    super(page, tabName);
    this.addItemBtn = page.getByRole('button', { name: 'Add Items' });
    // The save endpoint - narrow, because the data grid refreshes via POSTs
    // that also contain "Inward" (GetAllBullionInwardWithPagination).
    this.submitApiPattern = /CreateBullionInward/i;
  }

  async open() {
    await this.goto('/prc/app-bullion-list');
    await this.tab.waitFor({ state: 'visible', timeout: 30_000 });
  }

  async openAddWizard() {
    await this.addBtn.click();
    await this.select('generationType').waitFor({ state: 'visible', timeout: 30_000 });
  }

  /** Input inside an <app-sioniq-input controlname="..."> component. */
  inputCtl(controlname) {
    return this.page.locator(`app-sioniq-input[controlname="${controlname}"] input`).first();
  }

  async numberOfCtl(controlname) {
    const raw = await this.inputCtl(controlname).inputValue();
    return Number(String(raw).replace(/,/g, '') || 0);
  }

  /** The whole single-screen entry, in dependency order. */
  async fillEntry({ generationType, vendor, invoiceNo, invoiceDate, groupCategory, category, article, rateFixationType, purity, grossWeight, rate }) {
    const picked = {};
    picked.generationType = await this.pick('generationType', generationType);
    picked.vendor = await this.pick('vendor', vendor, { search: true });

    await this.fillByLabel('Invoice Number', invoiceNo);
    await this.invoiceDate.fill(invoiceDate);
    await this.invoiceDate.blur();
    await this.page.keyboard.press('Escape'); // close the date-picker popup

    picked.groupCategory = await this.pick('groupCategory', groupCategory);
    picked.category = await this.pick('category', category);
    picked.article = await this.pick('article', article, { search: true });
    picked.rateFixationType = await this.pick('rateFixationType', rateFixationType);
    picked.purity = await this.pick('purity', purity);

    const gross = this.inputCtl('grossWt');
    await gross.fill(String(grossWeight));
    await gross.blur();

    const rateInput = this.inputCtl('rate');
    await rateInput.fill(String(rate));
    await rateInput.blur();

    return picked;
  }

  /**
   * Entry variant sourced from a BULLION BOOKING (probed live 03-09-2026):
   * Generation Type "Bullion Booking" adds a bookingID select and a Balance
   * Pure Weight field; picking the booking back-fills the product hierarchy
   * and rate from the booking. Only still-empty enabled fields are filled.
   */
  async fillEntryFromBooking({ vendor, bookingNo, creditDays = 20, groupCategory, category, article, rateFixationType = 'Fix', invoiceNo, invoiceDate, grossWeight }) {
    await this.pick('generationType', 'Bullion Booking', { exact: true });
    await this.pick('vendor', vendor, { search: true });

    await this.fillByLabel('Invoice Number', invoiceNo);
    await this.invoiceDate.fill(invoiceDate);
    await this.invoiceDate.blur();
    await this.page.keyboard.press('Escape');
    if (await this.creditDays.isEnabled().catch(() => false)) {
      if (!(await this.creditDays.inputValue({ timeout: 2_000 }).catch(() => ''))) {
        await this.creditDays.fill(String(creditDays));
        await this.creditDays.blur();
      }
    }

    // the bookingID typeahead stays empty ("Type to search") until the
    // product hierarchy is picked - recording order: group -> category ->
    // article -> rate fixation -> Booking ID
    await this.pick('groupCategory', groupCategory);
    await this.pick('category', category);
    await this.pick('article', article, { search: true });
    await this.pick('rateFixationType', rateFixationType, { exact: true });

    // key the option on the booking number's distinctive core - series
    // fragments (d4YYYY/YYYY) render permuted between saves and lists
    const core = String(bookingNo).replace(/d4\d{4}\/\d{4}/gi, '').replace(/w?june/gi, '')
      .split(/[^A-Za-z0-9]+/).filter(Boolean)[0] || String(bookingNo);
    await this.pick('bookingID', core, { search: true });
    await this.waitForIdle();
    await this.settle(2_500); // booking back-fill

    const gross = this.inputCtl('grossWt');
    if (await gross.isEnabled().catch(() => false)) {
      await gross.fill(String(grossWeight));
      await gross.blur();
    }
    console.log(
      'inward-from-booking: pureWt', await this.numberOfCtl('pureWt'),
      'balancePureWt', await this.numberOfCtl('balancePureWt'),
      'rate', await this.numberOfCtl('rate'),
    );
  }

  /**
   * Additional Charges (added to the app after this spec was first built).
   * The form has TWO Additional Charges buttons - item-level (index 0, next
   * to Add Items) and bill-level (index 1, in the lower Remarks section).
   * Order per QA lead 03-09-2026: the item-level charge goes in BEFORE Add
   * Items, the bill-level charge only AFTER the item is on the grid.
   * Flow: open the dialog, pick Charge Type and Charge Name (the rest
   * auto-fills: Fixed / Item / Amount / rate), Add inserts the row, Close.
   */
  async addAdditionalCharge({ buttonIndex = 0, chargeType, chargeName }) {
    await this.page.getByRole('button', { name: 'Additional Charges' }).nth(buttonIndex).click();
    const dlg = this.page
      .locator('[role="dialog"], .modal, ngb-modal-window')
      .filter({ hasText: 'Additional Charges' })
      .first();
    await dlg.waitFor({ state: 'visible', timeout: 15_000 });

    await this.pick('additionalCharges', chargeType);
    await this.pick('template', chargeName);
    await this.settle(2_000); // let Calculation Base / Rate auto-fill

    // "Add" inserts the charge row into the dialog grid
    const addBtn = dlg.locator('button').filter({ hasText: /^\s*Add\s*$/ }).last();
    await addBtn.click();
    await dlg.locator('table tbody tr').first().waitFor({ state: 'visible', timeout: 15_000 });

    await dlg.locator('button').filter({ hasText: /Close/ }).last().click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    await this.waitForIdle();
  }

  /**
   * Additional Charges are NOT mandatory (user, 11-11-2026): at Kakkanad the
   * RAJA vendor has none configured (GetVendorAndTransactionAdditionalCharges
   * answers []), and opening the dialog and closing it again is all Submit
   * needs. So: open the dialog; when the Charge Type list offers the charge,
   * add it as before, else just Close. Returns the amount added (0 when the
   * charge was not offered) so the caller knows what the totals should show.
   */
  async addAdditionalChargeIfOffered({ buttonIndex = 0, chargeType, chargeName, amount = 0 }) {
    const openBtn = this.page.getByRole('button', { name: 'Additional Charges' }).nth(buttonIndex);
    const dlg = this.page
      .locator('[role="dialog"], .modal, ngb-modal-window')
      .filter({ hasText: 'Additional Charges' })
      .first();
    // The dialog keeps its spinner up until GetAllAdditionalChargesKey answers,
    // and qa sometimes never answers it (30-12-2026: the dialog was open, but a
    // 15 s wait expired behind the overlay). Same handling as the base page's
    // addAdditionalCharges: wait for the list, else close and open once more.
    const listArmed = () => this.page.waitForResponse((r) => /GetAllAdditionalChargesKey/i.test(r.url()), { timeout: T(45_000) })
      .then(() => true).catch(() => false);
    let list = listArmed();
    await openBtn.click({ timeout: T(60_000) });
    if (!(await list)) {
      console.log(`${this.tabName}: the Charge Type list (GetAllAdditionalChargesKey) did not answer within 45 s - closing the dialog and opening it again`);
      // DOM click: the spinner overlay covers the dialog's own Close button
      await dlg.locator('button').filter({ hasText: /Close/ }).last().evaluate((b) => b.click(), null, { timeout: 5_000 }).catch(() => {});
      await this.settle(1_000);
      list = listArmed();
      await openBtn.click({ timeout: T(60_000) });
      console.log(`${this.tabName}: second open - the Charge Type list ${(await list) ? 'answered' : 'still did not answer'}`);
    }
    await dlg.waitFor({ state: 'visible', timeout: T(60_000) });
    await this.waitForIdle();

    const host = this.select('additionalCharges');
    await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
    const options = await this.panelOptions(host);
    const texts = (await options.allTextContents().catch(() => []))
      .map((t) => t.trim())
      .filter((t) => t && !/No items found|Type to search/i.test(t));
    const offered = texts.some((t) => t.toLowerCase().includes(String(chargeType).toLowerCase()));
    await this.closeStalePanels();

    if (!offered) {
      console.log(`${this.tabName}: Additional Charges dialog (button ${buttonIndex}) offers no "${chargeType}" (${texts.length ? texts.join(' | ') : 'empty list'}) - closing it without a charge`);
      const closeBtn = dlg.locator('button').filter({ hasText: /Close/ }).last();
      if (await closeBtn.isVisible({ timeout: 2_000 }).catch(() => false)) await closeBtn.click();
      else await this.page.keyboard.press('Escape');
      await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
      await this.waitForIdle();
      return 0;
    }

    await this.pick('additionalCharges', chargeType);
    await this.pick('template', chargeName);
    await this.settle(2_000); // let Calculation Base / Rate auto-fill
    const addBtn = dlg.locator('button').filter({ hasText: /^\s*Add\s*$/ }).last();
    await addBtn.click();
    await dlg.locator('table tbody tr').first().waitFor({ state: 'visible', timeout: 15_000 });
    await dlg.locator('button').filter({ hasText: /Close/ }).last().click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    await this.waitForIdle();
    return amount;
  }

  /**
   * Add Items with proof: the click is a silent no-op when any control is
   * still flagged invalid, so poll the summary panel for the expected gross
   * weight and retry the click once before giving up.
   */
  async addItemsAndVerify(expectedGrossText) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      await this.addItemBtn.click();
      const ok = await this.pollSummaryFor(expectedGrossText, 15_000);
      if (ok) return;
    }
    throw new Error(
      `Add Items never registered - summary panel does not show "${expectedGrossText}". ` +
      'A form control is likely still ng-invalid.',
    );
  }

  async pollSummaryFor(text, timeout) {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if ((await this.summaryText()).includes(text)) return true;
      await this.page.waitForTimeout(500);
    }
    return false;
  }
}

module.exports = { BullionInwardPage };
