const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * Unregistered Purchase - Retail Operations > Operations > Unregister
 * Purchase, /pos/view-unregister-purchase (probed live at Kakkanad,
 * 18-11-2026). "Buy untagged customer goods - metal / stone": a walk-in
 * seller's old gold bought over the POS counter. The "+" opens the form
 * INLINE on the list page (no wizard); /pos/app-unregister-purchase is the
 * SETUP page (Sales Return Period / Customer Purchase Type), not the form.
 *
 * Entry Details: Entry Mode [Direct | Estimation] (Direct pre-filled;
 * Estimation adds an Estimation Number lookup of Unregistered Purchase
 * Estimations), Mobile Number (+91 dial code + input, drives the customer
 * lookup OrderEstimation/GetOrderEstimationCustomersPaginated), Customer /
 * Member (customerID, searchable), Business Type [B2C | Retail], Entry Type
 * [Normal], Sales Executive (salesmanEmployeeID -> Sales Executive Code
 * auto-fills), Jewellery Item Type [Metal | Stone].
 * Item Entry (Metal): Customer Purchase Mode [Customer Metal | Pure Metal |
 * Verified Metal] -> Customer Purchase Type (the setup's types, e.g. "OG" =
 * Gold / 22 Karat; picking it resolves the metal rate
 * UnregisterPurchaseEstimation/GetResolvedMetalRate into Rate) -> Group
 * Category (read-only, from the type) -> Category (productCategoryID, pre-filled
 * "Ring") -> Model (productSubCategoryID - captioned "Model" since 27-11-2026,
 * was "Sub Category"; Ring offers Dhoni / Tendulkar) ->
 * Pieces (noOfPcs), Gross Weight (grossWeightTran), Dust % / Dust Weight,
 * Purity % (purityPercent, "Allowed 90 - 91.6"), Rate (appliedRate) ->
 * "Add Item" (silently refuses while Gross Weight is empty: inline "Gross
 * weight is required.") -> Added Items grid -> Payment Disbursement
 * ("Payment" button) -> Save. The list keys rows by Receipt Number /
 * Customer Name / Mobile Number; the save body carries data.receiptNo.
 *
 * The POS "+" only opens its form on a session that went through the login
 * FORM (counter validation) - the spec clears the session cache first.
 */
class UnregisteredPurchasePage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Unregistered Purchase');
    this.submitApiPattern = /UnregisterPurchase/i;
  }

  /** The POS list pages keep hidden filter selects with the form's controlnames - only the visible one counts. */
  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`)
      .locator('visible=true').first();
  }

  input(name) {
    return this.page.locator(`input[formcontrolname="${name}"], input#${name}, [controlname="${name}"] input`).locator('visible=true').first();
  }

  rowMatcher(rowText) {
    const esc = String(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByRole('row').filter({ hasText: new RegExp(esc, 'i') });
  }

  async toasts() {
    return (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger, .swal2-container').locator('visible=true').allTextContents().catch(() => []))
      .map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6);
  }

  async open() {
    await this.goto('/pos/view-unregister-purchase');
    await this.waitForIdle();
    await this.waitForSpinner();
    await this.settle(2_000);
  }

  /** The "+" is swallowed while the list is still loading - click until the form shows. */
  async openAddForm() {
    for (let i = 0; i < 4; i++) {
      await this.waitForSpinner().catch(() => {});
      await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: T(60_000) });
      if (await this.select('entryMode').waitFor({ state: 'visible', timeout: 15_000 }).then(() => true).catch(() => false)) { await this.settle(2_000); return; }
      console.log(`${this.tabName}: Add form not open after click ${i + 1} - alerts ${JSON.stringify(await this.toasts())}`);
    }
    throw new Error('Unregistered Purchase: the Add form did not open after 4 clicks on "+" (POS counter validation? log in through the form, not the session cache)');
  }

  async pickUnlessSet(controlname, want, opts = { exact: true }) {
    const current = (await this.selectValue(controlname).catch(() => '')) || '';
    if (current && current.toLowerCase() === String(want).toLowerCase()) { console.log(`${this.tabName}: ${controlname} already "${current}"`); return; }
    await this.pick(controlname, want, opts);
  }

  /** Fill an input and blur; logs the value that landed. */
  async fillInput(name, value) {
    const inp = this.input(name);
    await inp.waitFor({ state: 'visible', timeout: T(15_000) });
    await inp.fill(String(value));
    await inp.blur();
    await this.settle(1_200);
    console.log(`${this.tabName}: ${name} = "${await inp.inputValue().catch(() => '')}"`);
  }

  summaryNumber(label) {
    return this.page.evaluate((l) => {
      const t = document.body.innerText.replace(/\s+/g, ' ');
      const m = t.match(new RegExp(`${l}\\s*:\\s*([0-9.,]+)`));
      return m ? Number(m[1].replace(/,/g, '')) : null;
    }, label);
  }

  /** Entry Details: customer by mobile number, business type, sales executive, item type. */
  async fillEntryDetails({ mobile, customer, businessType = 'Retail', salesExecutive = 'Chandu', entryMode = 'Direct', jewelleryItemType = 'Metal' }) {
    await this.pickUnlessSet('entryMode', entryMode);
    await this.settle(1_000);
    const mob = this.input('mobileNumber');
    await mob.fill(String(mobile));
    await mob.press('Enter').catch(() => {});
    await mob.blur().catch(() => {});
    await this.waitForIdle();
    await this.settle(2_500);
    // the customer list is the mobile-number lookup's answer; search the name in it
    await this.pick('customerID', customer, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pickUnlessSet('businessType', businessType);
    await this.settle(1_000);
    await this.pick('salesmanEmployeeID', salesExecutive, { search: true });
    await this.waitForIdle();
    await this.settle(1_500);
    console.log(`${this.tabName}: sales executive code "${await this.selectValue('salesmanCode').catch(() => '')}"`);
    await this.pick('jewelleryItemType', jewelleryItemType, { exact: true });
    await this.waitForIdle();
    await this.settle(2_500);
  }

  /**
   * One metal item: purchase mode + type (resolves the rate), sub category,
   * pieces / gross weight / purity -> Add Item. Returns the Added Items row text.
   */
  async addMetalItem({ purchaseMode = 'Customer Metal', purchaseType = 'OG', subCategory, pieces = 1, grossWeight = 10, purity = 91.6, rate }) {
    await this.pick('customerPurchaseMode', purchaseMode, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    const resolved = this.page.waitForResponse((r) => /GetResolvedMetalRate/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
    await this.pick('customerPurchaseTypeID', purchaseType, { exact: true });
    const rr = await resolved;
    const rateBody = rr ? await rr.json().catch(() => null) : null;
    console.log(`${this.tabName}: resolved metal rate ${rateBody ? `${rateBody.metalRate} (${rateBody.groupCategory} / ${rateBody.ratePurity}, available ${rateBody.isRateAvailable})` : 'not answered'}`);
    await this.waitForIdle();
    await this.settle(2_500);
    if (subCategory) await this.pick('productSubCategoryID', subCategory, { exact: true });
    else if (await this.select('productSubCategoryID').count()) await this.pickFirstOption('productSubCategoryID').catch(() => {});
    await this.settle(1_500);
    await this.fillInput('noOfPcs', pieces);
    await this.fillInput('grossWeightTran', grossWeight);
    await this.fillInput('purityPercent', purity);
    if (rate !== undefined) await this.fillInput('appliedRate', rate);
    await this.waitForIdle();
    await this.settle(2_000);
    const applied = await this.input('appliedRate').inputValue().catch(() => '');
    const payable = await this.input('metalPayableAmountTran').inputValue().catch(() => '');
    console.log(`${this.tabName}: applied rate "${applied}", item payable "${payable}"; invalid ${JSON.stringify(await this.invalidControls())}`);
    if (!Number(String(applied).replace(/[^0-9.]/g, ''))) {
      throw new Error(`${this.tabName}: no metal rate resolved for purchase type "${purchaseType}" (Rate box "${applied}") - qa has no rate configured for it`);
    }

    const before = (await this.summaryNumber('No. of Items')) || 0;
    // the button's accessible name carries an icon glyph - match the text, not an anchored role name
    await this.page.locator('button').filter({ hasText: /Add Item/ }).locator('visible=true').last().click({ timeout: T(15_000) });
    await this.waitForIdle();
    const deadline = Date.now() + 20_000;
    let now = before;
    while (Date.now() < deadline) {
      now = (await this.summaryNumber('No. of Items')) || 0;
      if (now > before) break;
      await this.page.waitForTimeout(500);
    }
    if (!(now > before)) {
      throw new Error(`${this.tabName}: Add Item staged nothing (items ${before} -> ${now}); alerts ${JSON.stringify(await this.toasts())}; invalid ${JSON.stringify(await this.invalidControls())}`);
    }
    const rows = (await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && !/No items|No payment/i.test(t));
    console.log(`${this.tabName}: added items ${JSON.stringify(rows.slice(0, 3))}; payable ${await this.summaryNumber('Payable Amount')}`);
    return rows[0] || '';
  }

  /** First visible option of a select (when the wanted one is not dictated). */
  async pickFirstOption(controlname) {
    const host = this.select(controlname);
    await host.locator('.ng-select-container').click({ timeout: T(5_000) });
    await this.settle(1_200);
    const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found|Type to search/i }).first();
    if (!(await opt.isVisible({ timeout: 5_000 }).catch(() => false))) { await this.page.keyboard.press('Escape'); return ''; }
    const label = ((await opt.textContent()) || '').trim();
    await opt.click();
    console.log(`${this.tabName}: ${controlname} -> first option "${label}"`);
    return label;
  }

  /**
   * Payment Disbursement: the "Payment" button opens the payment dialog
   * (the POS Payment Collection shell: mode buttons, AMOUNT, "+ Add <mode>");
   * pays the whole payable in the first cash mode. Returns the amount, or ''
   * when the screen offers no Payment button.
   */
  async disbursePayment({ mode = 'Cash', amount, entries } = {}) {
    // the button's accessible name carries an icon glyph - match the text, not an anchored role name
    const pay = this.page.locator('button').filter({ hasText: /^\s*Payment\s*$/ }).locator('visible=true').first();
    if (!(await pay.isVisible({ timeout: 3_000 }).catch(() => false))) { console.log(`${this.tabName}: no "Payment" button - disbursement skipped`); return ''; }
    await pay.click({ timeout: T(15_000) });
    await this.waitForIdle();
    await this.settle(2_500);
    const dlg = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').locator('visible=true').last();
    if (!(await dlg.waitFor({ state: 'visible', timeout: T(15_000) }).then(() => true).catch(() => false))) {
      throw new Error(`${this.tabName}: "Payment" opened no dialog; alerts ${JSON.stringify(await this.toasts())}`);
    }
    console.log(`${this.tabName}: payment dialog ${((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 300)}`);
    const list = entries && entries.length ? entries : [{ mode, amount }];
    let total = 0;
    let added = 0;
    for (const entry of list) {
      const paid = await this.addPaymentEntry(dlg, { ...entry, what: this.tabName, expectRows: added + 1 });
      total += Number(paid) || 0;
      added++;
    }
    const close = dlg.getByRole('button', { name: /^Close$|Done|Ok|Apply|Save/i }).locator('visible=true').last();
    if (await close.isVisible({ timeout: 2_000 }).catch(() => false)) { await close.click({ timeout: 5_000 }).catch(() => {}); await this.settle(1_500); }
    if (await dlg.isVisible().catch(() => false)) { await this.page.keyboard.press('Escape').catch(() => {}); await this.settle(1_000); }
    console.log(`${this.tabName}: paid ${total}; Paid summary ${await this.summaryNumber('Paid')}, payment rows ${JSON.stringify((await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => /Cash|Card|UPI|Online|Cheque/i.test(t)).slice(0, 3))}`);
    return total;
  }

  /** Save: watches the CreateUnregisterPurchase request; returns the save body. */
  async save() {
    const isSave = (url, method) => ['POST', 'PUT'].includes(method) && /UnregisterPurchase/i.test(url) && !/GetAll|Pagination|KeepAlive|GetEstimation|GetResolved|Get[A-Z]/.test(url);
    const sawRequest = this.page.waitForRequest((q) => isSave(q.url(), q.method()), { timeout: 120_000 });
    sawRequest.catch(() => {});
    const resp = this.page.waitForResponse((r) => isSave(r.url(), r.request().method()), { timeout: 120_000 });
    resp.catch(() => {});
    const toast = this.watchSaveToast(130_000);
    // the button's accessible name carries an icon glyph since 27-11-2026 - match the text, not an anchored role name
    await this.page.locator('button').filter({ hasText: /^\s*Save\s*$/ }).locator('visible=true').last().click({ timeout: T(15_000) });
    // a confirm (or an OTP-style) dialog may sit between Save and the request
    for (let i = 0; i < 6; i++) {
      await this.page.waitForTimeout(500);
      const yes = this.page.locator('.swal2-popup button, .modal.show button, ngb-modal-window button, [role="dialog"] button')
        .locator('visible=true').filter({ hasText: /^(Yes|OK|Confirm|Proceed|Save)/i }).last();
      if (await yes.isVisible({ timeout: 300 }).catch(() => false)) { await yes.click().catch(() => {}); break; }
    }
    const fired = await Promise.race([sawRequest.then(() => true), this.page.waitForTimeout(25_000).then(() => false)]);
    if (!fired) {
      throw new Error(`${this.tabName}: Save fired no request in 25 s - form silently blocked; invalid ${JSON.stringify(await this.invalidControls())}; alerts ${JSON.stringify(await this.toasts())}`);
    }
    const r = await resp;
    const body = await r.json().catch(() => null);
    console.log(`${this.tabName} save: ${r.status()} ${r.url().split('/').pop()} ${JSON.stringify(body).slice(0, 300)}`);
    if (!r.ok() || (body && body.errorCode)) {
      throw new Error(`${this.tabName}: save answered HTTP ${r.status()} ${body ? body.error || body.message || '' : ''}`);
    }
    await this.reportSaveToast(`${this.tabName} save`, toast);
    this.lastSaveBody = body;
    await this.settle(2_000);
    await this.closeVisibleDialog();
    return body;
  }
}

module.exports = { UnregisteredPurchasePage };
