const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * Rate-fix screens (probed live at the Kakkanad login, 18-11-2026):
 *
 *   Rate Fix             /prc/vendor-rate-fix-setup   (Procurement > Operations > Rate Fix)
 *                        tab strip Vendor | Bullion (Vendor) | (Vendor Rate Fix) Invoice Generation
 *                        (Invoice Generation: Invoice Generation Type / Vendor / Group Category /
 *                        Invoice Number / Invoice Date -> "Generate Invoice" for fixed GRN rates)
 *                        - the captions are short or long depending on the viewport
 *   B2B Vendor Rate Fix  /sls/view-b2b-vendor-rate-fix (Sales & Distribution > B2B)
 *
 * VENDOR tab form (Transaction Setup): Sub Transaction Type [GRN | UnFixInvoice]
 * -> Conversion Type [Convert Invoice | Convert Job] -> Vendor (only vendors with
 * an open GRN balance: VendorRateFix/GetAllVendorRateFixVendorWithPagination)
 * -> Group Category (Gold) -> RC Number (multi-select of the vendor's GRN
 * metal inwards with a balance) -> "GRN Balance" strip + "GRN Records" grid
 * (one row per in-stock tag of the inward: RC Number / Receipt Date / Receipt
 * Number / Tag Number / Category / Purity / weights / Purchase Wastage % /
 * Gold Pure Weight, row checkboxes) -> "Calculation": Pure Weight (read-only,
 * the ticked records) + Rate (input metalRate) -> Metal Amount ... Net
 * Payable Value (read-only) -> Submit. The list keys rows by Vendor / RC
 * Number / Receipt Number; the save body carries data.receiptNo.
 *
 * B2B form: Source Type [Invoice | Sales Return] (Invoice pre-filled) -> Sub
 * Transaction Type [GRN | UnfixSalesInvoice] (GRN pre-filled) -> Conversion
 * Type [Convert Invoice | Convert Job] -> Customer (B2B customers with a
 * pending GRN sales invoice) -> Group Category -> RF Number (multi-select of
 * the customer's GRN sales invoices, e.g. SSS31) -> "GRN Balance" strip +
 * "GRN Records" grid (the invoice's tags, pre-ticked) -> Pure Weight (gm)
 * (read-only) + Fixed Rate (₹/gm) (input b2bRfRate1, mandatory) -> Submit.
 */
class RateFixWorkflowPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Rate Fix');
  }

  /** The list pages keep hidden filter selects with the form's controlnames - only the visible one counts. */
  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`)
      .locator('visible=true').first();
  }

  rowMatcher(rowText) {
    const esc = String(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByRole('row').filter({ hasText: new RegExp(esc, 'i') });
  }

  async openRateFix(tab = /^Vendor$/) {
    await this.goto('/prc/vendor-rate-fix-setup');
    await this.waitForIdle();
    await this.waitForSpinner(); // list pages boot behind the ngx-spinner for 15-20 s on qa
    await this.settle(2_000);
    // the strip renders role=tab items whose captions change with the viewport
    // ("Bullion" / "Bullion Vendor"); match either, tab role first
    const t = this.page.getByRole('tab', { name: tab }).or(this.page.locator('button, a').filter({ hasText: tab })).locator('visible=true').first();
    await t.waitFor({ state: 'visible', timeout: T(60_000) });
    await t.click({ timeout: T(60_000) });
    await this.waitForIdle();
    await this.settle(2_000);
  }

  async openB2B() {
    await this.goto('/sls/view-b2b-vendor-rate-fix');
    await this.waitForIdle();
    await this.waitForSpinner();
    await this.settle(2_000);
  }

  async clickVisibleAdd() {
    await this.waitForSpinner();
    await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: T(60_000) });
    await this.waitForIdle();
    await this.settle(2_500);
  }

  /** Watch the save request fired by `button`; fail fast with the invalid controls when none fires. */
  async clickAndCaptureSave(button, { pattern = /RateFix|Create|Save|Submit/i, what = this.tabName } = {}) {
    const noise = /GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Translation|GetVendor|GetB2B|Balance|Records|GenerateTax|GetTax/i;
    const isSave = (url, method) => ['POST', 'PUT'].includes(method) && pattern.test(url) && !noise.test(url);
    const sawRequest = this.page.waitForRequest((q) => isSave(q.url(), q.method()), { timeout: 120_000 });
    sawRequest.catch(() => {});
    const resp = this.page.waitForResponse((r) => isSave(r.url(), r.request().method()), { timeout: 120_000 });
    resp.catch(() => {});
    await button.click();
    // a confirm dialog may sit between the click and the request
    await this.answerConfirmIfAny();
    const fired = await Promise.race([sawRequest.then(() => true), this.page.waitForTimeout(25_000).then(() => false)]);
    if (!fired) {
      const invalid = await this.invalidControls().catch(() => null);
      const toast = (await this.page.locator('.toast-message, .toast-title, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' | ');
      throw new Error(`${what}: Submit fired no save request in 25 s - form silently blocked; invalid: ${JSON.stringify(invalid)}; alerts: "${toast}"`);
    }
    const r = await resp;
    const body = await r.json().catch(() => null);
    console.log(`${what} save: ${r.status()} ${r.url().split('/').pop()} ${JSON.stringify(body).slice(0, 300)}`);
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`${what}: save rejected (HTTP ${r.status()}): ${body ? body.error || body.message || '' : ''}`);
    }
    return body;
  }

  async answerConfirmIfAny() {
    for (let i = 0; i < 6; i++) {
      await this.page.waitForTimeout(500);
      const yes = this.page.locator('.swal2-popup button, .modal.show button, ngb-modal-window button, [role="dialog"] button')
        .locator('visible=true').filter({ hasText: /^(Yes|OK|Confirm|Proceed|Submit)/i }).last();
      if (await yes.isVisible({ timeout: 300 }).catch(() => false)) { await yes.click().catch(() => {}); return true; }
    }
    return false;
  }

  /** Close the post-save Print dialog when one opens (Kakkanad mostly has none). */
  async closeAfterSave() {
    await this.settle(2_000);
    await this.closeVisibleDialog();
    await this.settle(800);
  }

  /** Tick every unticked row of the visible GRN Records grid; returns the row count. */
  async tickAllRecordRows(what) {
    const rows = this.page.locator('tbody tr').locator('visible=true').filter({ has: this.page.getByRole('checkbox') });
    const n = await rows.count();
    let ticked = 0;
    for (let i = 0; i < n; i++) {
      const box = rows.nth(i).getByRole('checkbox').first();
      if (await box.isChecked({ timeout: 1_000 }).catch(() => false)) { ticked++; continue; }
      await box.click({ force: true, timeout: T(5_000) }).catch(() => {});
      await this.settle(800);
      if (await box.isChecked({ timeout: 1_000 }).catch(() => false)) ticked++;
    }
    console.log(`${what}: ${ticked}/${n} GRN record rows ticked`);
    return ticked;
  }

  async recordRowsText() {
    return (await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => []))
      .map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 8);
  }

  /** Fill an input by formcontrolname / id (visible, enabled) and blur it. */
  async fillInput(name, value, what) {
    const inp = this.page.locator(`input[formcontrolname="${name}"], input#${name}, [controlname="${name}"] input`).locator('visible=true').first();
    await inp.waitFor({ state: 'visible', timeout: T(15_000) });
    await inp.fill(String(value));
    await inp.blur();
    await this.settle(1_500);
    console.log(`${what}: ${name} = "${await inp.inputValue().catch(() => '')}"`);
  }

  /** Read-only money / weight box by its label text (the Calculation strip). */
  async valueByLabel(label) {
    const raw = await this.page.locator(`xpath=//label[normalize-space(.)="${label}"]/following::input[1]`).locator('visible=true').first().inputValue({ timeout: 3_000 }).catch(() => '');
    return Number(String(raw).replace(/[^0-9.-]/g, '') || 0);
  }

  // ---------- Vendor tab ----------

  /**
   * Fix the rate of a vendor's GRN metal inward. Returns { receiptNo, body,
   * pureWeight, records } - receiptNo from the save body.
   */
  async vendorRateFix({ vendor, rcNumber, rate, subType = 'GRN', conversionType = 'Convert Invoice', groupCategory = 'Gold', what = 'vendor rate fix' }) {
    await this.openRateFix(/^Vendor$/);
    await this.clickVisibleAdd();
    await this.pick('transactionSubType', subType, { exact: true });
    await this.settle(1_500);
    await this.pick('conversionType', conversionType, { exact: true });
    await this.settle(2_000);
    // the vendor list = vendors with an open GRN balance (server list, searchable)
    await this.pick('vendor', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    // RC Number: a multi-select of the vendor's GRN inwards - the panel stays open after a pick
    await this.pick('rcNumbers', rcNumber, { exact: true, search: true, closePanel: true });
    await this.closeStalePanels();
    await this.waitForIdle();
    await this.settle(3_000);

    const records = await this.recordRowsText();
    console.log(`${what}: GRN records ${JSON.stringify(records)}`);
    if (!records.length || /No records found/i.test(records.join(' '))) {
      throw new Error(`${what}: RC ${rcNumber} of ${vendor} lists no GRN records (in-stock tags) to fix - the grid says ${JSON.stringify(records)}`);
    }
    await this.tickAllRecordRows(what);
    await this.fillInput('metalRate', rate, what);
    await this.waitForIdle();
    await this.settle(2_000);
    const pureWeight = await this.valueByLabel('Pure Weight');
    const metalAmount = await this.valueByLabel('Metal Amount');
    const netPayable = await this.valueByLabel('Net Payable Value');
    console.log(`${what}: pure weight ${pureWeight}, metal amount ${metalAmount}, net payable ${netPayable}; invalid ${JSON.stringify(await this.invalidControls())}`);

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last(), { what });
    await this.closeAfterSave();
    const receiptNo = (body && body.data && (body.data.receiptNo || body.data.docNo || body.data.voucherNo)) || '';
    return { receiptNo, body, pureWeight, metalAmount, netPayable, records };
  }

  // ---------- Bullion (Vendor) tab ----------

  /**
   * Fix the rate of a vendor's UNFIX bullion inward (Bullion Inward with Rate
   * Fixation "UnFix"). The tab's form (probed 18-11-2026): Sub Transaction
   * Type is fixed at "Unfix Invoice" (read-only) -> Vendor (only vendors
   * holding an unfixed bullion inward: BullionVendorRateFix/
   * GetAllBullionVendorRateFixVendorWithPagination) -> Group Category -> RC
   * Number (the bullion inward) -> records + Rate -> Submit. Returns
   * { receiptNo, body, pureWeight }.
   */
  async bullionRateFix({ vendor, rcNumber, rate, groupCategory = 'Gold', what = 'bullion rate fix', tab = /^Bullion( Vendor)?$/, subType }) {
    await this.openRateFix(tab);
    await this.clickVisibleAdd();
    if (subType) {
      await this.pick('transactionSubType', subType, { exact: true });
      await this.settle(1_500);
    }
    console.log(`${what}: Sub Transaction Type "${await this.selectValue('transactionSubType').catch(() => '')}"${subType ? '' : ' (read-only)'}`);
    await this.pick('vendor', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('rcNumber', rcNumber, { exact: true, search: true, closePanel: true });
    await this.closeStalePanels();
    await this.waitForIdle();
    await this.settle(3_000);

    const records = await this.recordRowsText();
    console.log(`${what}: records ${JSON.stringify(records)}; inputs ${JSON.stringify(await this.visibleInputs())}`);
    await this.tickAllRecordRows(what);
    // the rate box: metalRate when the form has one, else the first enabled input captioned Rate
    const rateInput = this.page.locator('input[formcontrolname="metalRate"], input#metalRate, input[formcontrolname*="Rate"], input[id*="Rate"]').locator('visible=true').first();
    const provisionalRate = Number(await rateInput.inputValue({ timeout: 5_000 }).catch(() => '')) || 0; // the inward's own rate, pre-filled
    if (await rateInput.isVisible({ timeout: 5_000 }).catch(() => false) && !(await rateInput.isDisabled().catch(() => true))) {
      await rateInput.fill(String(rate));
      await rateInput.blur();
    } else {
      await this.fillByLabel('Rate', rate);
    }
    await this.waitForIdle();
    await this.settle(2_500);
    const pureWeight = await this.valueByLabel('Pure Weight');
    const netPayable = await this.valueByLabel('Net Payable Value');
    console.log(`${what}: pure weight ${pureWeight}, net payable ${netPayable}; invalid ${JSON.stringify(await this.invalidControls())}`);

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last(), { what });
    await this.closeAfterSave();
    const receiptNo = (body && body.data && (body.data.receiptNo || body.data.docNo || body.data.voucherNo)) || '';
    return { receiptNo, body, pureWeight, netPayable, provisionalRate, records };
  }

  /**
   * Fix the rate of an UNFIX metal inward: Vendor tab, Sub Transaction Type
   * UnFixInvoice (30-12-2026). The inward is Sub Transaction Type Invoice saved
   * with the "Rate Fix" checkbox UNTICKED (rateFixationType "UnFix"); a ticked
   * one is saved "Fix" and never offered here. Same fields as the Bullion form.
   */
  async vendorUnfixInvoiceRateFix(opts) {
    return this.bullionRateFix({ what: 'vendor rate fix (UnFixInvoice)', ...opts, tab: /^Vendor$/, subType: 'UnFixInvoice' });
  }

  /** Is the metal inward still offered as an unfixed RC Number (Vendor tab, UnFixInvoice)? Saves nothing. */
  async unfixInvoiceOffered({ vendor, rcNumber, groupCategory = 'Gold' }) {
    await this.openRateFix(/^Vendor$/);
    await this.clickVisibleAdd();
    await this.pick('transactionSubType', 'UnFixInvoice', { exact: true });
    await this.settle(1_500);
    await this.pick('vendor', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    // the server search answers for this very number - judge by that answer, not by an empty panel
    const answered = this.page.waitForResponse((r) => /VendorRateFixRCNumberWithPagination/i.test(r.url())
      && (r.request().postData() || '').includes(`"${rcNumber}"`), { timeout: T(30_000) });
    answered.catch(() => {});
    const host = this.select('rcNumber');
    await host.locator('.ng-select-container').click({ timeout: T(15_000) });
    await host.locator('input[role="combobox"]').fill(String(rcNumber));
    const body = await (await answered).json();
    if (!Array.isArray(body.data)) throw new Error(`RC Number search for ${rcNumber}: unexpected answer ${JSON.stringify(body).slice(0, 200)}`);
    await this.closeStalePanels();
    return body.data.some((d) => String(d.transactionRefVoucherNO) === String(rcNumber));
  }

  /**
   * The Bullion list row of a saved rate fix as { caption: text } (Vendor / RC
   * Number / Receipt Number / Pure Weight / Rate / Metal Amount / Taxable Value /
   * Net Payable Value / Difference Value / Status, 30-12-2026), or null. The
   * list shows the current business date only. `tab` /^Vendor$/ reads the Vendor list.
   */
  async bullionFixRow(rcNumber, tab = /^Bullion( Vendor)?$/) {
    await this.openRateFix(tab);
    await this.waitForSpinner();
    const row = this.page.locator('tbody tr').locator('visible=true')
      .filter({ has: this.page.getByText(rcNumber, { exact: true }) }).first();
    if (!(await row.waitFor({ state: 'visible', timeout: T(30_000) }).then(() => true).catch(() => false))) return null;
    return row.evaluate((tr) => {
      const text = (n) => (n.innerText || '').replace(/\s+/g, ' ').trim();
      const heads = [...tr.closest('table').querySelectorAll('thead tr')][0].querySelectorAll('th');
      const out = {};
      [...tr.children].forEach((td, i) => { if (heads[i] && text(heads[i])) out[text(heads[i])] = text(td); });
      return out;
    });
  }

  /**
   * RC numbers of the vendor's bullion inwards still waiting for a rate fix, as
   * the Bullion form offers them; [] when the vendor itself is no longer
   * offered (nothing unfixed left). Opens the form and leaves it unsaved.
   */
  async pendingBullionInwards({ vendor, groupCategory = 'Gold' }) {
    await this.openRateFix(/^Bullion( Vendor)?$/);
    await this.clickVisibleAdd();
    const optionsOf = async (ctl, api, typed) => {
      // the typed search refreshes the list from the server - read it only after that answer
      const answered = this.page.waitForResponse((r) => api.test(r.url())
        && (!typed || (r.request().postData() || '').includes(typed)), { timeout: T(30_000) }).catch(() => null);
      const host = this.select(ctl);
      await host.locator('.ng-select-container').click({ timeout: T(15_000) });
      if (typed) await host.locator('input[role="combobox"]').fill(typed);
      const resp = await answered;
      if (!resp || !resp.ok()) throw new Error(`pending bullion inwards: the ${ctl} list never answered (${resp ? resp.status() : 'no response'})`);
      await this.settle(1_500);
      const texts = (await this.page.locator('.ng-dropdown-panel .ng-option').allTextContents())
        .map((t) => t.trim()).filter((t) => t && !/No items found|Type to search|Loading/i.test(t));
      await this.closeStalePanels();
      return texts;
    };
    const vendors = await optionsOf('vendor', /GetAllBullionVendorRateFixVendorWithPagination/i, vendor);
    if (!vendors.includes(vendor)) return [];
    // RC numbers are loaded by the vendor + group category picks
    const seen = [];
    const onResp = (r) => { if (/BullionVendorRateFix\//i.test(r.url()) && !/VendorWithPagination|FixWithPagination/i.test(r.url())) seen.push(`${r.status()} ${r.url().split('?')[0].split('/').slice(-2).join('/')}`); };
    this.page.on('response', onResp);
    await this.pick('vendor', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.select('rcNumber').locator('.ng-select-container').click({ timeout: T(15_000) });
    await this.settle(3_000);
    const rcs = (await this.page.locator('.ng-dropdown-panel .ng-option').allTextContents())
      .map((t) => t.trim()).filter((t) => t && !/No items found|Type to search|Loading/i.test(t));
    await this.closeStalePanels();
    this.page.off('response', onResp);
    console.log(`pending bullion inwards of ${vendor}: ${JSON.stringify(rcs)} (${seen.join(', ')})`);
    return rcs;
  }

  /** Every visible input with its control name and value - for the run log. */
  async visibleInputs() {
    return this.page.locator('input:not([type=checkbox]):not([role=combobox])').locator('visible=true')
      .evaluateAll((els) => els.filter((e) => !e.closest('ng-select, header, aside, nav'))
        .map((e) => `${e.getAttribute('formcontrolname') || e.id || e.placeholder || '-'}=${e.value}${e.disabled || e.readOnly ? '(ro)' : ''}`).slice(0, 40))
      .catch(() => []);
  }

  // ---------- Vendor Rate Fix Invoice Generation tab ----------

  /**
   * Generate the vendor invoice for fixed GRN rates (tab "Invoice Generation" /
   * "Vendor Rate Fix Invoice Generation", probed 18-11-2026): Invoice
   * Generation Type [Convert Invoice | Convert Job] -> Vendor (only vendors
   * with a rate fix awaiting an invoice: InvoiceGeneration/
   * GetAllInvoiceGenerationVendorWithPagination) -> Group Category -> Invoice
   * Number (input invoiceNo, mandatory) + Invoice Date (pre-filled with the
   * process date) -> "Generate Invoice". The list keys rows by Invoice No /
   * Vendor / Invoice Generation Type / Group Category / Pure Weight.
   * Returns { receiptNo, body, pureWeight }.
   */
  async generateVendorInvoice({ vendor, invoiceNo, conversionType = 'Convert Invoice', groupCategory = 'Gold', what = 'vendor rate fix invoice generation' }) {
    await this.openRateFix(/Invoice Generation$/);
    await this.clickVisibleAdd();
    await this.pick('conversionType', conversionType, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('vendor', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(3_000);
    await this.fillInput('invoiceNo', invoiceNo, what);
    const records = await this.recordRowsText();
    console.log(`${what}: rows ${JSON.stringify(records)}; inputs ${JSON.stringify(await this.visibleInputs())}`);
    await this.tickAllRecordRows(what).catch(() => {});
    // the grid lists the rate fixes being invoiced: "<receipt> <date> <pure weight> <rate> ... <net payable>"
    // (18-11-2026: "23 02/07/2026 9.160 7000.00 0.00 1200.00 0.00 64120.00 65320.00 3266.00 0.00 68586.00");
    // the Calculation strip carries no "Pure Weight" label here, so read the row
    const cells = (records[0] || '').split(/\s+/);
    const pureWeight = Number(cells[2]) || (await this.valueByLabel('Pure Weight'));
    const netPayable = Number(cells[cells.length - 1]) || (await this.valueByLabel('Net Payable Value'));
    console.log(`${what}: pure weight ${pureWeight}, net payable ${netPayable}; invalid ${JSON.stringify(await this.invalidControls())}`);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: /Generate Invoice/ }).locator('visible=true').last(), { what, pattern: /InvoiceGeneration|RateFix|Create|Generate/i });
    await this.closeAfterSave();
    const receiptNo = (body && body.data && (body.data.receiptNo || body.data.invoiceNo || body.data.docNo || body.data.voucherNo)) || '';
    return { receiptNo, body, pureWeight, netPayable, records };
  }

  // ---------- B2B Vendor Rate Fix ----------

  /**
   * Fix the rate of a B2B customer's GRN sales invoice (Source Type Invoice,
   * Sub Transaction Type GRN). Returns { receiptNo, body, pureWeight }.
   */
  async b2bVendorRateFix({ customer, rfNumber, rate, sourceType = 'Invoice', subType = 'GRN', conversionType = 'Convert Invoice', groupCategory = 'Gold', what = 'B2B vendor rate fix' }) {
    await this.openB2B();
    await this.clickVisibleAdd();
    // Source Type / Sub Transaction Type come pre-filled (Invoice / GRN) - pick only when they hold something else
    for (const [ctl, want] of [['sourceType', sourceType], ['transactionSubType', subType]]) {
      const cur = (await this.selectValue(ctl).catch(() => '')) || '';
      if (cur.toLowerCase() !== String(want).toLowerCase()) await this.pick(ctl, want, { exact: true });
      await this.settle(1_200);
    }
    await this.pick('conversionType', conversionType, { exact: true });
    await this.settle(2_000);
    await this.pick('customer', customer, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('groupCategory', groupCategory, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('rfNumber', rfNumber, { exact: true, search: true, closePanel: true });
    await this.closeStalePanels();
    await this.waitForIdle();
    await this.settle(3_000);

    const records = await this.recordRowsText();
    console.log(`${what}: GRN records ${JSON.stringify(records)}`);
    if (!records.length || /No records found/i.test(records.join(' '))) {
      throw new Error(`${what}: RF ${rfNumber} of ${customer} lists no GRN records to fix - the grid says ${JSON.stringify(records)}`);
    }
    await this.tickAllRecordRows(what);
    // "Fixed Rate (₹/gm)" - input b2bRfRate1 (one per group category strip)
    const rateInput = this.page.locator('input[formcontrolname^="b2bRfRate"], input[id^="b2bRfRate"]').locator('visible=true').first();
    await rateInput.waitFor({ state: 'visible', timeout: T(15_000) });
    await rateInput.fill(String(rate));
    await rateInput.blur();
    await this.waitForIdle();
    await this.settle(2_500);
    const pureRaw = await this.page.locator('input[formcontrolname^="b2bRfPure"], input[id^="b2bRfPure"]').locator('visible=true').first().inputValue().catch(() => '');
    const pureWeight = Number(String(pureRaw).replace(/[^0-9.]/g, '') || 0);
    const netPayable = await this.valueByLabel('Net Payable Value');
    console.log(`${what}: pure weight ${pureWeight}, rate "${await rateInput.inputValue()}", net payable ${netPayable}; invalid ${JSON.stringify(await this.invalidControls())}`);

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last(), { what });
    await this.closeAfterSave();
    const receiptNo = (body && body.data && (body.data.receiptNo || body.data.docNo || body.data.voucherNo)) || '';
    return { receiptNo, body, pureWeight, netPayable, records };
  }

  /** The list row of a saved rate fix (Vendor / RC Number / Receipt Number columns). */
  async verifyListed(parts) {
    await this.waitForSpinner();
    const row = this.page.getByRole('row').filter({ hasText: new RegExp(parts.map((p) => String(p).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*'), 'i') }).first();
    return row.isVisible({ timeout: T(30_000) }).catch(() => false);
  }
}

module.exports = { RateFixWorkflowPage };
