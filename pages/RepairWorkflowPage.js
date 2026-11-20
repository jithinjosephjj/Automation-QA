const { StockInwardBasePage } = require('./StockInwardBasePage');

/**
 * Repair workflow screens (QA lead recording + live mapping, 02-09-2026):
 *
 *   Repair Registration  /sls/view-repair-registration   (2-step wizard)
 *   Repair Issue         /prc/view-samplejobwork-issue   ("Repair" tab)
 *   Repair Receipt       /prc/app-repair-setup           ("Repair" tab)
 *   Repair Delivery      /sls/view-repair-delivery
 *
 * Repairs register under a REP-... number; downstream grids key rows by it
 * (issue/delivery grids as "<repairNo>.1").
 */
class RepairWorkflowPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Repair');
  }

  async openTab(route, tabName) {
    await this.goto(route);
    await this.waitForIdle();
    if (tabName) {
      await this.waitForSpinner(); // list pages boot behind the ngx-spinner for 15-20 s on qa
      await this.page.getByRole('tab', { name: tabName }).click({ timeout: 60_000 });
      await this.waitForIdle();
      await this.settle(1_500);
    }
  }

  async clickVisibleAdd() {
    await this.waitForSpinner();
    await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: 60_000 });
    await this.waitForIdle();
    await this.settle(2_000);
  }

  /**
   * The save response numbers repairs with the series prefix (e.g.
   * "wJune-GGGG2d42026/2027-") while grids display them as
   * "REP-GGGG2d42026/2027-.1" - match on the common core after the first
   * prefix segment.
   */
  repairKey(no) {
    return String(no).replace(/^[A-Za-z]+-/, '');
  }

  rowMatcher(rowText) {
    const esc = this.repairKey(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByRole('row').filter({ hasText: new RegExp(esc, 'i') });
  }

  // checkRow: the verified, retrying version in BasePage (30-09-2026)

  async clickAndCaptureSave(button, { pattern = /create|save|submit/i } = {}) {
    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && pattern.test(r.url()) &&
        !/GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Translation/i.test(r.url()),
      { timeout: 120_000 },
    ).catch(() => null);
    await button.click();
    const r = await resp;
    if (!r) {
      // say WHAT blocked it: the form's invalid controls and any toast text
      const invalid = await this.invalidControls().catch(() => null);
      const toast = (await this.page.locator('.toast-message, .toast-title, [role="alert"]').locator('visible=true').allTextContents().catch(() => [])).join(' | ');
      throw new Error(`Submit fired no save request - form silently blocked; invalid: ${JSON.stringify(invalid)}; toast: "${toast}"`);
    }
    const body = await r.json().catch(() => null);
    console.log('repair save:', r.status(), r.url().split('/').pop(), JSON.stringify(body).slice(0, 250));
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`Save rejected (HTTP ${r.status()}): ${body ? body.error || '' : ''}`);
    }
    return body;
  }

  async previewAndClose() {
    this.printPreviewError = null;
    const dialogVisible = await this.printDialog.waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true).catch(() => false);
    if (dialogVisible) {
      await this.verifyPrintPreview().catch((e) => { this.printPreviewError = String(e); });
    }
    await this.closeVisibleDialog();
    await this.settle(1_000);
  }

  /**
   * Repair Registration: step 1 header (Customer / SM code / Referrer /
   * Repair Item Source / Repair Type / delivery date), step 2 item form
   * (article chain + Expec Add/Loss Weight [the repair wastage config] +
   * pcs + gross weight) -> Add Item -> Submit. Returns the REP-... number.
   */
  async registerRepair({ customer, smCode, referrer, itemSource = 'Customer Item', repairType, receivedType = 'In Person', deliveryDate, description, item, image }) {
    await this.openTab('/sls/view-repair-registration');
    await this.clickVisibleAdd();

    await this.pick('vendorID', customer, { exact: true });
    await this.pick('salesCode', smCode, { exact: true });
    if (referrer) await this.pick('supervisorID', referrer, { exact: true }).catch(() => console.log('referrer pick skipped'));
    await this.pick('masterDataValueID_RepairItemSource', itemSource, { exact: true });
    await this.pick('masterDataValueID_RepairType', repairType, { exact: true });
    // "Received Type" (mandatory since 04-11-2026: Next answers "Input required -
    // Please fill all required fields in General Information" while it is empty);
    // the wanted type when offered, else the first option, plus whatever it reveals
    await this.fillTypeSelectIfOffered({ label: 'Received Type', controlname: 'masterDataValueID_ReceivedType', dispatchType: receivedType, what: 'repair registration' });
    const dd = this.page.locator('#deliveryDate');
    await dd.fill(deliveryDate);
    await dd.blur();
    await this.page.keyboard.press('Escape');
    if (description) await this.page.locator('#description').fill(description);

    await this.page.getByRole('button', { name: 'Next' }).click();
    await this.waitForIdle();
    await this.settle(2_000);

    // step 2 - item form
    await this.pick('groupCategory', item.groupCategory, { exact: true });
    await this.pick('category', item.category, { exact: true });
    await this.settle(2_000);
    await this.pick('article', item.article);
    await this.pick('purity', item.purity);
    await this.fillByLabel('Expec Add Weight', item.expectedAddWeight);
    await this.fillByLabel('Expec Loss Weight', item.expectedLossWeight);
    await this.fillByLabel('No Of Pcs', item.pieces ?? 1).catch(() => {});
    await this.fillByLabel('Gross Weight', item.grossWeight);
    await this.settle(1_500);

    // demo image via the item step's Add Files control
    if (image) await this.attachFileViaAddFiles(image);

    // Add Item resets the form - the reset is the acceptance proof
    await this.page.getByRole('button', { name: 'Add Item' }).click();
    const deadline = Date.now() + 15_000;
    let registered = false;
    while (Date.now() < deadline) {
      if (!(await this.selectValue('groupCategory'))) { registered = true; break; }
      await this.page.waitForTimeout(500);
    }
    if (!registered) throw new Error('Add Item never registered - the item form did not reset');
    console.log('repair item added (form reset)');

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    let repairNo = (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
    if (!repairNo) repairNo = await this.voucherNumber().catch(() => '');
    return (repairNo || '').trim();
  }

  /**
   * Repair Issue, OUTSOURCE mode: mode + vendor + submission method +
   * given-by/contact, then check the registered repair's grid row
   * (keyed "<repairNo>.1") and Submit. The type/BU/repair-no selects on the
   * form are optional FILTERS - the recording leaves them alone.
   */
  async repairIssueOutsource(d) {
    return this.repairIssue({ ...d, mode: 'Outsource' });
  }

  /** Inhouse variant: no vendor; a production-unit select renders on some builds. */
  async repairIssueInhouse(d) {
    return this.repairIssue({ ...d, mode: 'Inhouse' });
  }

  async repairIssue({ repairNo, mode = 'Outsource', vendor, productionUnit = 'Cochin', submissionMethod = 'In Person', givenBy = 'JJ', contactNumber = '5545654587' }) {
    await this.openTab('/prc/view-samplejobwork-issue', 'Repair');
    await this.clickVisibleAdd();

    await this.pick('masterDataValueID_JobWorkMode', mode, { exact: true });
    if (mode === 'Outsource') {
      await this.pick('vendorID', vendor, { search: true });
    } else {
      // Inhouse: a production-unit select may replace the vendor - pick it
      // when offered, otherwise proceed (best-effort)
      await this.pick('productionUnit', productionUnit, { exact: true })
        .catch(() => this.pick('productionUnitID', productionUnit, { exact: true }))
        .catch(() => console.log('repair issue inhouse: no production-unit select offered'));
    }
    await this.pick('masterDataValueID_DeliveryMode', submissionMethod, { exact: true });
    await this.page.getByRole('textbox').first().fill(givenBy);
    await this.page.getByRole('textbox').nth(1).fill(contactNumber);
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(repairNo);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Repair Receipt, OUTSOURCE: mode + Sub Transaction Type + vendor reveal
   * an item section whose selects take the repair number (repair no and,
   * on some builds, serial-level picks). The selects carry no controlnames -
   * every still-empty select offering the repair number gets it. "Add"
   * commits the item, Submit saves.
   */
  async repairReceiptOutsource(d) {
    return this.repairReceipt({ ...d, mode: 'Outsource' });
  }

  /** Inhouse variant: a production-unit select replaces the vendor. */
  async repairReceiptInhouse(d) {
    return this.repairReceipt({ ...d, mode: 'Inhouse' });
  }

  async repairReceipt({ repairNo, mode = 'Outsource', vendor, productionUnit = 'Cochin', subTransactionType = 'Invoice', lossWeight = 1, repairCharges = 100 }) {
    await this.openTab('/prc/app-repair-setup', 'Repair');
    await this.clickVisibleAdd();

    await this.pick('masterDataValueID_JobWorkMode', mode, { exact: true });
    await this.pick('transactionSubTypeID', subTransactionType, { exact: true });
    if (mode === 'Outsource') {
      await this.pick('vendorID', vendor, { search: true });
    }
    await this.waitForIdle();
    await this.settle(2_500);

    // fill the remaining empty selects generically (retry rounds - later
    // selects render only after earlier picks): the production unit (Inhouse
    // mode, controlname-less) takes `productionUnit`, the item selects take
    // the repair number
    const escRe = new RegExp(this.repairKey(repairNo).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const unitRe = new RegExp(`^\\s*${String(productionUnit).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
    for (let round = 0; round < 3; round++) {
      const wraps = this.page.locator('sioniq-ng-select').locator('visible=true');
      const n = await wraps.count();
      let pickedAny = false;
      for (let i = 0; i < n; i++) {
        const wrap = wraps.nth(i);
        const val = ((await wrap.locator('.ng-value').first().textContent({ timeout: 2_000 }).catch(() => '')) || '').trim();
        if (val) continue;
        await wrap.locator('ng-select .ng-select-container').first().click({ timeout: 3_000 }).catch(() => {});
        await this.settle(1_500);
        const repairOpt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: escRe }).first();
        const unitOpt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: unitRe }).first();
        if (await repairOpt.isVisible().catch(() => false)) {
          await repairOpt.click();
          pickedAny = true;
          await this.settle(2_000);
        } else if (mode === 'Inhouse' && (await unitOpt.isVisible().catch(() => false))) {
          await unitOpt.click();
          pickedAny = true;
          await this.settle(2_000);
        } else {
          await this.page.keyboard.press('Escape');
        }
      }
      if (!pickedAny) break;
    }

    // INHOUSE builds present a pending GRID instead of the item dropdowns -
    // select the repair's row before committing (QA lead, 02-09-2026)
    if (await this.rowMatcher(repairNo).first().isVisible({ timeout: 8_000 }).catch(() => false)) {
      await this.checkRow(repairNo);
      console.log('repair receipt: grid row selected');
    }

    // OUTSOURCE item form (20-11-2026): with no repair wastage template for the
    // vendor (GetRepairWastageParams all null) Making Type / Charges stay disabled
    // and "Loss Weight (gm)" + "Repair Charges (₹)" open EMPTY; Add then commits
    // nothing - summary pieces stay 0, the form keeps its values, no toast, no
    // ng-invalid - and Submit fires no save. Enter both when offered and empty.
    const fillIfEmpty = async (label, value) => {
      if (value === undefined || value === null) return false;
      const input = this.page.locator(`xpath=//label[normalize-space(text())="${label}"]/following::input[not(@type="checkbox")][1]`).locator('visible=true').first();
      if (!(await input.isVisible({ timeout: 1_500 }).catch(() => false))) return false;
      if (await input.isDisabled().catch(() => true)) return false;
      if ((await input.inputValue().catch(() => '')).trim()) return false;
      await input.fill(String(value));
      await input.blur();
      console.log(`repair receipt: ${label} was empty - entered ${value}`);
      return true;
    };
    await fillIfEmpty('Loss Weight (gm)', lossWeight);
    await fillIfEmpty('Repair Charges (₹)', repairCharges);
    await this.settle(1_000);

    const addBtn = this.page.getByRole('button', { name: /Add$/ }).locator('visible=true').last();
    if (await addBtn.isVisible({ timeout: 5_000 }).catch(() => false)) {
      const before = await this.summaryPieces();
      await addBtn.click();
      await this.settle(2_000);
      const after = await this.summaryPieces();
      if (before !== null && after !== null && after <= before) {
        const invalid = await this.invalidControls().catch(() => null);
        const toasts = await this.page.locator('.toast, .toast-message, [role="alert"]').locator('visible=true').allTextContents().catch(() => []);
        throw new Error(`repair receipt: Add committed nothing - No. of Pieces stayed ${before}; invalid ${JSON.stringify(invalid)}; alerts ${JSON.stringify(toasts)}`);
      }
      console.log(`repair receipt: item committed via Add (pieces ${before} -> ${after})`);
    }

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Repair Delivery: pick the B2B customer, check the repair's row
   * (keyed "<repairNo>.1"), Submit.
   */
  async repairDelivery({ customer, repairNo }) {
    await this.openTab('/sls/view-repair-delivery');
    await this.clickVisibleAdd();

    await this.pick('vendorID', customer, { exact: true });
    await this.waitForIdle();
    await this.settle(2_500);
    // the delivery form gained a mandatory Dispatch Type (Our Employee |
    // Vendor Representative, each revealing a person select) like the other
    // Nov-2026 issue/delivery forms - 17-11-2026 at Cochin the Submit fired
    // no request at all without it. Skipped when the form offers none.
    const typed = await this.fillTypeSelectIfOffered({ label: 'Dispatch Type', controlname: 'masterDataValueID_DispatchType', what: 'repair delivery' })
      .catch((e) => { console.log(`repair delivery: Dispatch Type - ${String(e).split('\n')[0]}`); return false; });
    if (!typed) console.log('repair delivery: no Dispatch Type select on the form');

    await this.checkRow(repairNo);
    const invalid = await this.invalidControls().catch(() => null);
    if (invalid && (invalid.selects.length || invalid.inputs.length)) console.log(`repair delivery: still invalid before Submit ${JSON.stringify(invalid)}`);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }
}

module.exports = { RepairWorkflowPage };
