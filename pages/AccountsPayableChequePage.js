const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Accounts Payable cheque chain (Finance > Operations), probed live at the
 * Kakkanad login on 26-11-2026:
 *
 *   Accounts Payable  /fin/add-accounts-payable
 *     "Payment Configuration": Business Unit (pre-filled with the login BU),
 *     Payment For [General | Vendor], Sub Transaction Type [Advance Payment |
 *     Invoice], Vendor Category (AccountsPayable/GetVendorCategoryDropdown -
 *     "Account Payable"), Vendor / Payee (GetVendorDropdownPagination,
 *     searchable: RAJA, Adam John, Vendor Vasu, ...). Picking the vendor
 *     reveals "Payment Details": Advance Amount (paidAmountTran, amount in
 *     words under it) and "Make Payment" (disabled until the amount is in).
 *     Make Payment opens the POS Payment Collection dialog
 *     (PaymentCollection/GetPaymentModeButtons: CARD, Cheque, UPI Test Mode 2,
 *     Cash Test Mode, Cash Test Mode 2). CHEQUE PAYMENT panel: CUSTOMER BANK
 *     (customerBankId, PaymentCollection/GetCustomerBankDropdown), CHEQUE
 *     NUMBER (chequeNumber), CHEQUE DATE (chequeDate, flatpickr), AMOUNT (₹)
 *     -> "+ Add Cheque" -> Close -> Submit saves the payable (source document
 *     "TTTnnRE-" on the cheque screens).
 *
 *   Bank Management   /fin/bank-management-setup
 *     button-tabs Bank Transfer | Bank Transfer Accept | Cheque Inward |
 *     Cheque Request | Cheque Prepare | Cheque Transfer | Cheque Accept |
 *     Cheque Delivery; each tab is a list (date-bar filtered to the business
 *     date) with an icon-only "+" Add.
 *     Cheque Request "+": Prepare At * (prepareLocationID, "COK · Cochin"),
 *       Payee Type (beneficiaryTypeID), Source Form (transactionTypeIDs,
 *       "AccountsPayable"), Source Document (transactionRefIDs) ->
 *       "Documents to Request" grid -> "Send Request". List: Request No
 *       (RE-RRnn), Prepare At, Payee, Source Document, Cheque No, Stage
 *       (Requested / Prepared / Delivered / Cancelled), Approval Status.
 *     Cheque Prepare "+" (at the PREPARE location): Business Unit
 *       (sourceLocationID, "Kakkanad (n pending)"), Payee Type ("Vendor (n)"),
 *       Request No (chequeRequestItemsID, "RE-RRnn · payee · amount"),
 *       Prepared By (preparedByEmployeeID) -> "Pending Requests" grid with a
 *       Bank Account select, Cheque Number and Cheque Date per row (filled from
 *       the first bank account and the next free cheque number) -> tick ->
 *       "Prepare Cheques".
 *     Cheque Transfer "+" (at the prepare location): Business Unit
 *       (sourceLocationID), Payee Type (payeeTypeKey) -> "Prepared Cheques"
 *       grid -> tick -> "Transfer To Branch". List: Transfer ID (RE-TTTn),
 *       Request, Cheque, Branch, Stage "Pending For Accept".
 */
class AccountsPayableChequePage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Accounts Payable');
    this.submitApiPattern = /AccountsPayable/i;
  }

  /** Only the visible control counts - list pages keep hidden filter selects with the same controlnames. */
  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"], ng-select#${controlname}`)
      .locator('visible=true').first();
  }

  input(name) {
    return this.page.locator(`input[formcontrolname="${name}"], input#${name}, [controlname="${name}"] input`).locator('visible=true').first();
  }

  rowMatcher(rowText) {
    const parts = (Array.isArray(rowText) ? rowText : [rowText]).map(escapeRe);
    return this.page.getByRole('row').filter({ hasText: new RegExp(parts.join('.*'), 'i') });
  }

  async toasts() {
    return (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger, .swal2-container').locator('visible=true').allTextContents().catch(() => []))
      .map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 6);
  }

  /**
   * A button by its caption, spacing-tolerant: the Bank Management tabs were
   * "Cheque Prepare" / "Cheque Transfer" in the morning probe of 26-11-2026
   * and "ChequePrepare" / "ChequeTransfer" / "ChequeDelivery" by the evening.
   */
  textButton(name) {
    const pattern = String(name).trim().split(/\s+/).map(escapeRe).join('\\s*');
    return this.page.locator('button').filter({ hasText: new RegExp(`^\\s*${pattern}\\s*$`, 'i') }).locator('visible=true').last();
  }

  /** Wait for the create/save POST of a screen (anything on its controller that is not a lookup). */
  waitForSave(controller, timeout = T(60_000)) {
    return this.page.waitForResponse((r) => r.request().method() === 'POST'
      && new RegExp(`/${controller}/`, 'i').test(r.url())
      && !/Dropdown|Pagination|Get[A-Z]|Paginated|KeepAlive/i.test(r.url()), { timeout }).catch(() => null);
  }

  async bodyOf(resp) {
    if (!resp) return null;
    const body = await resp.json().catch(async () => ({ raw: (await resp.text().catch(() => '')).slice(0, 300) }));
    console.log(`${this.tabName}: ${resp.request().method()} ${resp.url().split('/sioniq/')[1]?.split('?')[0]} -> ${resp.status()} ${JSON.stringify(body).slice(0, 400)}`);
    return body;
  }

  /**
   * A cheque-chain save body that means "saved": the message says success,
   * or (since 01-12-2026, Cheque Delivery) code 1001 / header "Done" with a
   * message such as "1 cheque issued to RAJA." - no "success" word at all.
   */
  static get SAVED() { return /success|"code":1001|"header":"Done"|\bissued\b/i; }

  /**
   * The Cheque Delivery list row of an already delivered cheque (request no
   * and/or cheque number), so a rerun after a delivery that saved but whose
   * step died reuses it instead of finding no cheque ready. Returns
   * { deliveryNo, row } or null. Call on the Cheque Delivery tab.
   */
  async deliveredRowFor(requestNo, chequeNumber, timeout = 20_000) {
    const parts = [requestNo, chequeNumber].filter(Boolean);
    const row = await this.listRow(parts, timeout);
    if (!row) return null;
    const deliveryNo = (row.match(/\b(RE-D+\d+)\b/) || [])[1] || (row.match(/\b(RE-[A-Z0-9]+)\b/) || [])[1] || '';
    return { deliveryNo, row };
  }

  /** First document-number-like string in a save body (receiptNo / docNo / voucherNo / referenceNo / ...). */
  static docNoFrom(body) {
    let data = body && (body.data ?? body);
    if (Array.isArray(data)) data = data[0]; // ChequePrepare answers data: [{ receiptNo: "RE-PPnn" }]
    if (data && Array.isArray(data.transfers)) data = data.transfers[0]; // ChequeTransfer: data.transfers[{ receiptNo: "RE-TTTn", toLocationName }]
    if (!data || typeof data !== 'object') return '';
    for (const k of ['receiptNo', 'docNo', 'documentNo', 'documentNumber', 'voucherNo', 'voucherNumber', 'referenceNo', 'requestNo', 'transferNo', 'transferID', 'chequeRequestNo', 'number']) {
      if (typeof data[k] === 'string' && data[k].trim()) return data[k].trim();
    }
    if (typeof body.message === 'string') {
      const m = body.message.match(/\b([A-Z]{2,}-?[A-Z0-9-]{2,})\b/);
      if (m) return m[1];
    }
    return '';
  }

  async setDate(input, value) {
    const viaPicker = await input.evaluate((el, v) => { const fp = el._flatpickr; if (!fp) return false; fp.setDate(v, true, 'd/m/Y'); return el.value === v; }, value).catch(() => false);
    if (!viaPicker) {
      await input.evaluate((el) => el.removeAttribute('readonly')).catch(() => {});
      await input.fill(value);
      await input.blur().catch(() => {});
    }
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.settle(600);
    return input.inputValue().catch(() => '');
  }

  // ------------------------------------------------------------------ Accounts Payable

  async openAccountsPayable() {
    await this.goto('/fin/add-accounts-payable');
    await this.waitForIdle();
    await this.waitForSpinner().catch(() => {});
    await this.select('masterDataValueID_PayeeType').waitFor({ state: 'visible', timeout: T(60_000) });
    await this.settle(2_000);
  }

  /**
   * Payment Configuration + the advance amount. Returns the amount in words
   * the form echoes under the box (a sign the amount was accepted).
   */
  async configureAdvance({ paymentFor = 'Vendor', subType = 'Advance Payment', vendorCategory = 'Account Payable', vendor, amount }) {
    await this.pick('masterDataValueID_PayeeType', paymentFor, { exact: true });
    await this.settle(1_500);
    await this.pick('transactionSubTypeID', subType, { exact: true });
    await this.settle(1_500);
    await this.pick('vendorCategoryID', vendorCategory, { exact: true });
    await this.settle(1_500);
    await this.pick('vendorID', vendor, { search: true });
    await this.waitForIdle();
    await this.settle(2_500);
    const amt = this.input('paidAmountTran');
    await amt.waitFor({ state: 'visible', timeout: T(30_000) });
    await amt.fill(String(amount));
    await amt.blur();
    await this.settle(1_500);
    const words = await this.page.evaluate(() => {
      const m = document.body.innerText.replace(/\s+/g, ' ').match(/Make Payment\s+(.*?Rupees? Only)/i);
      return m ? m[1] : '';
    }).catch(() => '');
    console.log(`${this.tabName}: ${paymentFor} / ${subType} / ${vendorCategory} / ${vendor}, advance ${await amt.inputValue().catch(() => '')} ("${words}")`);
    return words;
  }

  /**
   * "Make Payment" -> Payment Collection dialog -> Cheque mode -> bank, cheque
   * number, cheque date, amount -> "+ Add Cheque" -> Close. Returns the grid
   * entry text.
   */
  async makeChequePayment({ bank, chequeNumber, chequeDate, amount }) {
    const mp = this.textButton('Make Payment');
    await mp.waitFor({ state: 'visible', timeout: T(15_000) });
    if (await mp.isDisabled().catch(() => false)) throw new Error(`${this.tabName}: "Make Payment" is disabled - alerts ${JSON.stringify(await this.toasts())}`);
    await mp.click({ timeout: T(15_000) });
    await this.waitForIdle();
    const dlg = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').filter({ hasText: /Payment Collection|PAYMENT MODES|BALANCE DUE/i }).locator('visible=true').last();
    await dlg.waitFor({ state: 'visible', timeout: T(30_000) });
    await this.settle(2_000);
    const due = ((await dlg.locator('xpath=.//*[contains(normalize-space(.),"BALANCE DUE")]/following::*[contains(text(),"₹")][1]').first().textContent().catch(() => '')) || '').replace(/[^0-9.]/g, '');

    const modeBtn = dlg.locator('button').filter({ hasText: /cheque/i }).locator('visible=true').first();
    const modes = (await dlg.locator('button').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').replace(/alt\s*\+?\s*\d+/i, '').trim()).filter((t) => t && !/^Close$|^\+/.test(t));
    if (!(await modeBtn.count())) throw new Error(`${this.tabName}: no Cheque payment mode - modes ${JSON.stringify(modes)}`);
    await modeBtn.click({ timeout: T(10_000) });
    await this.waitForIdle();
    await this.settle(1_500);

    // CUSTOMER BANK is a plain ng-select inside the dialog
    const bankSel = dlg.locator('sioniq-ng-select[controlname="customerBankId"] ng-select, ng-select[formcontrolname="customerBankId"]').locator('visible=true').first();
    await bankSel.waitFor({ state: 'visible', timeout: T(15_000) });
    await bankSel.locator('.ng-select-container').click({ timeout: T(10_000) });
    await this.settle(800);
    const bankOpt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${escapeRe(bank)}\\s*$`, 'i') }).first();
    if (!(await bankOpt.isVisible({ timeout: 5_000 }).catch(() => false))) {
      const opts = await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => []);
      await this.page.keyboard.press('Escape');
      throw new Error(`${this.tabName}: customer bank "${bank}" is not offered - options ${JSON.stringify(opts)}`);
    }
    await bankOpt.click();
    await this.settle(800);

    const chq = dlg.locator('input[formcontrolname="chequeNumber"], input#chequeNumber').locator('visible=true').first();
    await chq.fill(String(chequeNumber));
    await chq.blur().catch(() => {});
    const dt = dlg.locator('input[formcontrolname="chequeDate"], input#chequeDate').locator('visible=true').first();
    const date = chequeDate || (await this.processDate().catch(() => '')) || '';
    const landedDate = date ? await this.setDate(dt, date) : '';
    const pay = amount !== undefined ? amount : due;
    let amt = dlg.locator('xpath=.//label[contains(translate(normalize-space(.),"amount","AMOUNT"),"AMOUNT")]/following::input[not(@type="checkbox")][1]').locator('visible=true').first();
    if (!(await amt.count()) || (await amt.isDisabled().catch(() => true))) amt = dlg.locator('input[type="number"]:not([readonly]):not([disabled])').locator('visible=true').last();
    await amt.fill(String(pay));
    await amt.blur().catch(() => {});
    await this.settle(800);
    console.log(`${this.tabName}: cheque ${chequeNumber} on ${bank} dated "${landedDate}" for ${pay} (balance due ${due}); panel inputs ${JSON.stringify(await dlg.locator('input:not([type=checkbox])').locator('visible=true').evaluateAll((els) => els.map((e) => `${e.getAttribute('formcontrolname') || e.id || e.placeholder || e.type}=${e.value}`)).catch(() => []))}`);

    const add = dlg.locator('button').filter({ hasText: /^\s*\+?\s*Add Cheque\s*$/i }).locator('visible=true').last();
    await add.click({ timeout: T(10_000) });
    await this.waitForIdle();
    await this.settle(2_000);
    const entries = (await dlg.locator('table tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && !/No entries/i.test(t));
    console.log(`${this.tabName}: payment entries ${JSON.stringify(entries)}`);
    if (!entries.length) throw new Error(`${this.tabName}: "+ Add Cheque" added nothing - dialog: ${((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 500)}`);

    const close = dlg.getByRole('button', { name: /^Close$|Done|Ok/i }).locator('visible=true').last();
    if (await close.isVisible({ timeout: 2_000 }).catch(() => false)) await close.click({ timeout: 5_000 }).catch(() => {});
    await this.settle(1_500);
    if (await dlg.isVisible().catch(() => false)) { await this.page.keyboard.press('Escape').catch(() => {}); await this.settle(1_000); }
    return entries[0];
  }

  /**
   * Submit the payable: Submit opens a "CONFIRM PAYMENT" dialog (Payment Type,
   * Payee, Total Payable / Total Being Paid, Payment Breakdown) whose
   * "Confirm & Pay" sends the save. Returns the save body (document number
   * via docNoFrom).
   */
  async submitAccountsPayable() {
    await this.textButton('Submit').click({ timeout: T(60_000) });
    await this.waitForIdle();
    const confirm = this.page.locator('.modal, [role="dialog"], ngb-modal-window').filter({ hasText: /CONFIRM PAYMENT/i }).locator('visible=true').last();
    if (!(await confirm.waitFor({ state: 'visible', timeout: T(20_000) }).then(() => true).catch(() => false))) {
      throw new Error(`${this.tabName}: Submit opened no CONFIRM PAYMENT dialog - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    }
    await this.settle(1_200);
    console.log(`${this.tabName}: confirm dialog ${((await confirm.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 300)}`);
    const saved = this.waitForSave('AccountsPayable');
    await confirm.locator('button').filter({ hasText: /Confirm\s*&\s*Pay/i }).locator('visible=true').last().click({ timeout: T(15_000) });
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: Submit sent no AccountsPayable save request - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: save answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(4_000).catch(() => {});
    await this.settle(1_500);
    return body;
  }

  // ------------------------------------------------------------------ Bank Management

  async openBankManagementTab(tab) {
    await this.goto('/fin/bank-management-setup');
    await this.waitForIdle();
    await this.waitForSpinner().catch(() => {});
    const btn = this.textButton(tab);
    await btn.waitFor({ state: 'visible', timeout: T(60_000) });
    await btn.click({ timeout: T(60_000) });
    await this.waitForIdle();
    await this.waitForSpinner().catch(() => {});
    await this.settle(2_500);
  }

  /** The icon-only "+" (swallowed while the list still loads - click until a form shows). */
  async openAddForm(firstControl) {
    for (let i = 0; i < 4; i++) {
      await this.waitForSpinner().catch(() => {});
      await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: T(60_000) });
      if (await this.select(firstControl).waitFor({ state: 'visible', timeout: 15_000 }).then(() => true).catch(() => false)) { await this.settle(2_000); return; }
      console.log(`${this.tabName}: Add form (${firstControl}) not open after click ${i + 1} - alerts ${JSON.stringify(await this.toasts())}`);
    }
    throw new Error(`${this.tabName}: the Add form did not open after 4 clicks on "+"`);
  }

  async visibleRows(filter = /No open documents|No prepared cheques|No Data found|No pending/i) {
    return (await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => t && !filter.test(t));
  }

  async tickRowIfOffered(rowText) {
    const row = this.rowMatcher(rowText).first();
    await row.waitFor({ state: 'visible', timeout: T(30_000) });
    if (await row.getByRole('checkbox').count()) { await this.checkRow(rowText); return true; }
    const box = row.locator('input[type=checkbox], .form-check-input').first();
    if (await box.count()) { await box.click({ force: true }).catch(() => {}); await this.settle(800); return true; }
    console.log(`${this.tabName}: row "${rowText}" has no checkbox - taken as selected`);
    return false;
  }

  /**
   * The Bank Management lists carry a "From - To" date bar (flatpickr range)
   * pinned to the login unit's business date, and the query filters
   * transactionDate to that day. Each unit has its OWN business date on qa
   * (Kakkanad 03/07/2026, Cochin 01/07/2026 on 26-11-2026), so a request made
   * at Kakkanad is invisible in Cochin's Cheque Prepare list until the range
   * is widened. Widens by `days` either side and waits for the list to reload.
   */
  async widenDateBar(quickRange = 'All') {
    // PrimeNG p-datepicker (selectionmode range) inside <sioniq-calendar>: the
    // readonly input opens a .sioniq-calendar-panel with "Quick ranges" (All,
    // Today, Yesterday, This Week, This Month, quarters...). Typing a range
    // into the input does NOT re-query (probed 26-11-2026) - the quick range does.
    const bar = this.page.locator('.datefilter input.p-datepicker-input, sioniq-calendar input').locator('visible=true').first();
    if (!(await bar.count())) { console.log(`${this.tabName}: no date bar on this list`); return false; }
    const before = await bar.inputValue().catch(() => '');
    await bar.click({ timeout: T(10_000) });
    const panel = this.page.locator('.sioniq-calendar-panel').locator('visible=true').last();
    if (!(await panel.waitFor({ state: 'visible', timeout: 10_000 }).then(() => true).catch(() => false))) {
      console.log(`${this.tabName}: the date bar opened no calendar panel`);
      return false;
    }
    const quick = panel.getByText(new RegExp(`^\\s*${escapeRe(quickRange)}\\s*$`)).first();
    if (!(await quick.isVisible({ timeout: 3_000 }).catch(() => false))) {
      console.log(`${this.tabName}: quick range "${quickRange}" not offered - panel ${((await panel.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 200)}`);
      await this.page.keyboard.press('Escape').catch(() => {});
      return false;
    }
    await quick.click({ timeout: T(10_000) });
    await this.settle(800);
    // the quick range only moves the From/To chips - "Apply" sends the query.
    // NOTE: "All" runs up to the login unit's OWN business date; a document
    // dated by another unit's later business date stays out of reach.
    const reload = this.page.waitForResponse((r) => r.request().method() === 'POST' && /WithPagination/i.test(r.url()), { timeout: 15_000 }).catch(() => null);
    const apply = panel.locator('button').filter({ hasText: /^\s*Apply\s*$/i }).last();
    if (await apply.isVisible({ timeout: 2_000 }).catch(() => false)) await apply.click({ timeout: T(10_000) });
    const r = await reload;
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.waitForIdle();
    await this.waitForSpinner().catch(() => {});
    await this.settle(2_000);
    console.log(`${this.tabName}: date bar "${before}" -> quick range ${quickRange} = "${await bar.inputValue().catch(() => '')}" (list ${r ? 'reloaded' : 'did not reload'})`);
    return true;
  }

  /** Find the one list row that holds every text given; widens the date bar once when absent. Returns its text ('' when absent). */
  async listRow(parts, timeout = T(60_000), { widen = true } = {}) {
    const row = this.rowMatcher(parts).first();
    let ok = await row.waitFor({ state: 'visible', timeout: Math.min(timeout, 20_000) }).then(() => true).catch(() => false);
    if (!ok && widen && (await this.widenDateBar())) ok = await row.waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);
    return ok ? ((await row.innerText()) || '').replace(/\s+/g, ' ').trim() : '';
  }

  /**
   * The Cheque Request list row of a source document, parsed: Request No,
   * Location, Prepare At, Stage. Columns (26-11-2026): Sl No, Request No,
   * Date, Location, Prepare At, Payee, Payee Type, Source Form, Source
   * Document, Amount, Currency, Cheque No, Cheque Date, Delivered To, Stage,
   * Approval Status. Returns null when no row carries the document.
   */
  async requestRowFor(sourceDocument, timeout = 20_000, { widen = true } = {}) {
    if (!(await this.listRow([sourceDocument], timeout, { widen }))) return null;
    const row = this.rowMatcher([sourceDocument]).first();
    const cells = (await row.locator('td').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
    const text = cells.join(' ');
    const requestNo = (text.match(/\b(RE-[A-Z0-9]+)\b/) || [])[1] || '';
    const idx = cells.findIndex((c) => c === requestNo);
    const location = idx >= 0 ? cells[idx + 2] || '' : '';
    const prepareAt = idx >= 0 ? cells[idx + 3] || '' : '';
    const stage = (text.match(/\b(Requested|Prepared|Delivered|Cancelled|Transferred|Accepted)\b/i) || [])[1] || '';
    return { requestNo, location, prepareAt, stage, row: text, cells };
  }

  /**
   * Cheque Request "+": Prepare At, Payee Type, Source Form, Source Document
   * -> tick the document -> "Send Request". Returns { requestNo, body }.
   */
  async sendChequeRequest({ prepareAt, payeeType = 'Vendor', sourceForm = 'AccountsPayable', sourceDocument }) {
    await this.openAddForm('prepareLocationID');
    await this.pick('prepareLocationID', prepareAt);
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('beneficiaryTypeID', payeeType);
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('transactionTypeIDs', sourceForm, { closePanel: true });
    await this.waitForIdle();
    await this.settle(2_000);
    const docs = await this.pick('transactionRefIDs', sourceDocument, { closePanel: true, search: true });
    console.log(`${this.tabName}: source documents offered ${JSON.stringify(docs.slice(0, 8))}`);
    await this.waitForIdle();
    await this.settle(2_500);
    const rows = await this.visibleRows();
    console.log(`${this.tabName}: documents to request ${JSON.stringify(rows.slice(0, 4))}`);
    if (!rows.length) throw new Error(`${this.tabName}: "Documents to Request" is empty for ${sourceDocument} - alerts ${JSON.stringify(await this.toasts())}`);
    await this.tickRowIfOffered(sourceDocument);
    const saved = this.waitForSave('ChequeRequest');
    await this.textButton('Send Request').click({ timeout: T(30_000) });
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: "Send Request" sent no ChequeRequest save - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: cheque request answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(3_000).catch(() => {});
    await this.settle(2_000);
    let requestNo = AccountsPayableChequePage.docNoFrom(body);
    if (!/^RE-/i.test(requestNo)) {
      // the list keys rows by Request No - the newest row carries our source document
      await this.openBankManagementTab('Cheque Request');
      const row = await this.listRow([sourceDocument]);
      const m = row.match(/\b(RE-[A-Z0-9]+)\b/);
      requestNo = m ? m[1] : requestNo;
      console.log(`${this.tabName}: request row "${row.slice(0, 200)}"`);
    }
    return { requestNo, body };
  }

  /**
   * The Cheque Prepare list row of a request, parsed: cheque number, bank,
   * stage. Columns (26-11-2026): Sl No, Request No, Date, Branch, Payee,
   * Amount, Cheque No, Bank, Cheque Date, Prepared By, Stage.
   */
  async preparedRowFor(requestNo, timeout = 20_000) {
    if (!(await this.listRow([requestNo], timeout))) return null;
    const row = this.rowMatcher([requestNo]).first();
    const cells = (await row.locator('td').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
    const text = cells.join(' ');
    const stage = (text.match(/\b(Requested|Prepared|Delivered|Cancelled|Transferred|Accepted|Pending For Accept)\b/i) || [])[1] || '';
    const idx = cells.findIndex((c) => c === requestNo);
    const chequeNumber = idx >= 0 ? cells[idx + 5] || '' : '';
    const bank = idx >= 0 ? cells[idx + 6] || '' : '';
    return { chequeNumber, bank, stage, row: text, cells };
  }

  /**
   * Cheque Prepare "+" at the prepare location: Business Unit, Payee Type,
   * Request No, Prepared By (kept when pre-filled) -> the pending row: bank
   * account override, read the cheque number -> tick -> "Prepare Cheques".
   * Returns { chequeNumber, bankAccount, body }.
   */
  async prepareCheque({ businessUnit, payeeType = 'Vendor', requestNo, preparedBy, bankAccount }) {
    await this.openAddForm('sourceLocationID');
    await this.pick('sourceLocationID', businessUnit);
    await this.waitForIdle();
    await this.settle(2_000);
    const current = (await this.selectValue('beneficiaryTypeID').catch(() => '')) || '';
    if (!new RegExp(escapeRe(payeeType), 'i').test(current)) await this.pick('beneficiaryTypeID', payeeType);
    await this.waitForIdle();
    await this.settle(1_500);
    const reqs = await this.pick('chequeRequestItemsID', requestNo, { closePanel: true, search: true });
    console.log(`${this.tabName}: pending requests offered ${JSON.stringify(reqs.slice(0, 8))}`);
    await this.waitForIdle();
    await this.settle(2_000);
    const by = (await this.selectValue('preparedByEmployeeID').catch(() => '')) || '';
    if (preparedBy) await this.pick('preparedByEmployeeID', preparedBy, { search: true });
    else if (!by) { await this.pickFirstOption('preparedByEmployeeID'); }
    await this.settle(1_000);

    const row = this.rowMatcher(requestNo).first();
    await row.waitFor({ state: 'visible', timeout: T(30_000) });
    if (bankAccount) {
      const sel = row.locator('ng-select').first();
      await sel.locator('.ng-select-container').click({ timeout: T(10_000) });
      await this.settle(800);
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(escapeRe(bankAccount), 'i') }).first();
      if (await opt.isVisible({ timeout: 5_000 }).catch(() => false)) await opt.click(); else await this.page.keyboard.press('Escape');
      await this.settle(1_000);
    }
    // the row's first input is its tick box ("on") - read the cheque number box only
    let chequeNumber = await row.locator('input[formcontrolname="chequeNumber"], input#chequeNumber').first().inputValue().catch(() => '');
    if (!chequeNumber) chequeNumber = await row.locator('input:not([type=checkbox]):not([type=radio])').first().inputValue().catch(() => '');
    const bank = ((await row.locator('.ng-value').first().textContent().catch(() => '')) || '').trim();
    const rowText = ((await row.innerText()) || '').replace(/\s+/g, ' ').trim();
    console.log(`${this.tabName}: pending row "${rowText}" -> cheque ${chequeNumber} on ${bank}, prepared by "${by || preparedBy || '(first)'}"`);
    await this.tickRowIfOffered(requestNo);
    const saved = this.waitForSave('ChequePrepare');
    await this.textButton('Prepare Cheques').click({ timeout: T(30_000) });
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: "Prepare Cheques" sent no ChequePrepare save - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: cheque prepare answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(3_000).catch(() => {});
    await this.settle(2_000);
    return { chequeNumber, bankAccount: bank, body };
  }

  /**
   * Cheque Transfer "+": Business Unit + Payee Type -> the "Prepared Cheques"
   * grid (a plain lookup, NOT date-filtered - the lists are pinned to the
   * login unit's business date, which hides documents dated by another
   * unit). Returns the grid rows; [] when the unit offers nothing to transfer.
   */
  async preparedChequesToTransfer({ businessUnit, payeeType = 'Vendor' }) {
    await this.openBankManagementTab('Cheque Transfer');
    await this.openAddForm('sourceLocationID');
    try {
      await this.pick('sourceLocationID', businessUnit);
    } catch (e) {
      if (/No items found/i.test(String(e))) { console.log(`${this.tabName}: Cheque Transfer offers no business unit - nothing prepared for transfer`); return []; }
      throw e;
    }
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('payeeTypeKey', payeeType);
    await this.waitForIdle();
    await this.settle(2_500);
    const rows = await this.visibleRows();
    console.log(`${this.tabName}: prepared cheques ${JSON.stringify(rows.slice(0, 4))}`);
    return rows;
  }

  /** The prepared cheque of a request as the Cheque Transfer form shows it: { chequeNumber, row } or null. */
  async preparedChequeFromTransferForm({ businessUnit, payeeType = 'Vendor', requestNo }) {
    const rows = await this.preparedChequesToTransfer({ businessUnit, payeeType });
    const row = rows.find((r) => r.includes(requestNo));
    if (!row) return null;
    const m = row.replace(requestNo, '').match(/\b(\d{6,})\b/);
    return { chequeNumber: m ? m[1] : '', row };
  }

  /**
   * Cheque Transfer "+" at the prepare location: Business Unit, Payee Type ->
   * tick the prepared cheque (by request no / cheque no) -> "Transfer To
   * Branch". Returns { transferNo, body }.
   */
  async transferCheque({ businessUnit, payeeType = 'Vendor', requestNo, chequeNumber }) {
    const rows = await this.preparedChequesToTransfer({ businessUnit, payeeType });
    const key = rows.some((r) => r.includes(requestNo)) ? requestNo : chequeNumber;
    if (!rows.some((r) => r.includes(key))) throw new Error(`${this.tabName}: neither ${requestNo} nor cheque ${chequeNumber} is among the prepared cheques ${JSON.stringify(rows.slice(0, 6))}`);
    await this.tickRowIfOffered(key);
    const saved = this.waitForSave('ChequeTransfer');
    await this.textButton('Transfer To Branch').click({ timeout: T(30_000) });
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: "Transfer To Branch" sent no ChequeTransfer save - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: cheque transfer answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(3_000).catch(() => {});
    await this.settle(2_000);
    let transferNo = AccountsPayableChequePage.docNoFrom(body);
    if (!/^RE-/i.test(transferNo)) {
      await this.openBankManagementTab('Cheque Transfer');
      const row = await this.listRow([requestNo]);
      const m = row.match(/\b(RE-T[A-Z0-9]+)\b/);
      transferNo = m ? m[1] : transferNo;
      console.log(`${this.tabName}: transfer row "${row.slice(0, 200)}"`);
    }
    return { transferNo, body };
  }

  /**
   * Cheque Accept "+" at the RECEIVING branch: From Business Unit
   * (prepareLocationID, "COK · Cochin (n in transit)"), Payee Type
   * (payeeTypeKey, "Vendor (n)"), Transfer ID (chequeTransferID, optional,
   * searchable) -> "Cheques In Transit To This Branch" grid -> tick -> Submit.
   * Returns { acceptNo, body, row }.
   */
  async acceptCheque({ fromBusinessUnit, payeeType = 'Vendor', transferNo, requestNo, chequeNumber }) {
    await this.openBankManagementTab('Cheque Accept');
    await this.openAddForm('prepareLocationID');
    try {
      await this.pick('prepareLocationID', fromBusinessUnit);
    } catch (e) {
      if (/No items found|never appeared/i.test(String(e))) throw new Error(`${this.tabName}: Cheque Accept lists nothing in transit from ${fromBusinessUnit} (${String(e).split('\n')[0].slice(0, 160)})`);
      throw e;
    }
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('payeeTypeKey', payeeType);
    await this.waitForIdle();
    await this.settle(2_500);
    if (transferNo) {
      const ok = await this.pick('chequeTransferID', transferNo, { search: true }).then(() => true).catch((e) => { console.log(`${this.tabName}: Transfer ID pick skipped - ${String(e).split('\n')[0].slice(0, 160)}`); return false; });
      if (ok) { await this.waitForIdle(); await this.settle(2_000); }
    }
    const rows = await this.visibleRows(/Select a from business unit|No Data found|No cheques/i);
    console.log(`${this.tabName}: cheques in transit ${JSON.stringify(rows.slice(0, 4))}`);
    const key = [transferNo, requestNo, chequeNumber].find((k) => k && rows.some((r) => r.includes(k)));
    if (!key) throw new Error(`${this.tabName}: none of ${transferNo} / ${requestNo} / cheque ${chequeNumber} is in transit to this branch - rows ${JSON.stringify(rows.slice(0, 6))}`);
    await this.tickRowIfOffered(key);
    const saved = this.waitForSave('ChequeAccept');
    await this.textButton('Submit').click({ timeout: T(30_000) });
    await this.confirmIfAsked();
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: Cheque Accept Submit sent no save - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: cheque accept answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(3_000).catch(() => {});
    await this.settle(2_000);
    return { acceptNo: AccountsPayableChequePage.docNoFrom(body), body, row: rows.find((r) => r.includes(key)) || '' };
  }

  /**
   * Cheque Delivery "+" at the branch holding the cheque: Payee Type
   * (payeeTypeKey, "Vendor (n ready)"), Vendor (payeeKey), Source Document
   * (transactionRefID, "TTTnnRE- · AccountsPayable") -> "Ready for Delivery"
   * grid (Request No, Cheque No, Bank, Amount) -> tick -> "Issue Cheque".
   * "Only cheques received at this branch are listed." Returns { deliveryNo, body, row }.
   */
  /**
   * Cheque Delivery "+" filled up to the "Ready for Delivery" grid (Payee
   * Type, Vendor, Source Document) - the cheques RECEIVED at this branch and
   * not yet handed over. Returns the grid rows; [] when nothing is ready.
   * Not date-filtered, so it also verifies a Cheque Accept whose list row the
   * date-barred Cheque Accept tab hides (27-11-2026: that list shows nothing
   * once the transfer is accepted).
   */
  async readyChequesForDelivery({ payeeType = 'Vendor', payee, sourceDocument }) {
    await this.openBankManagementTab('Cheque Delivery');
    await this.openAddForm('payeeTypeKey');
    try {
      await this.pick('payeeTypeKey', payeeType);
    } catch (e) {
      if (/No items found|never appeared/i.test(String(e))) { console.log(`${this.tabName}: Cheque Delivery has no ${payeeType} cheque ready at this branch (${String(e).split('\n')[0].slice(0, 160)})`); return []; }
      throw e;
    }
    await this.waitForIdle();
    await this.settle(2_000);
    await this.pick('payeeKey', payee, { search: true });
    await this.waitForIdle();
    await this.settle(2_000);
    if (sourceDocument) {
      const ok = await this.pick('transactionRefID', sourceDocument, { search: true }).then(() => true).catch((e) => { console.log(`${this.tabName}: Source Document pick skipped - ${String(e).split('\n')[0].slice(0, 160)}`); return false; });
      if (ok) { await this.waitForIdle(); await this.settle(2_000); }
    }
    const rows = await this.visibleRows(/No Data found|No cheques|Nothing ready/i);
    console.log(`${this.tabName}: ready for delivery ${JSON.stringify(rows.slice(0, 4))}`);
    return rows;
  }

  async deliverCheque({ payeeType = 'Vendor', payee, sourceDocument, requestNo, chequeNumber }) {
    const rows = await this.readyChequesForDelivery({ payeeType, payee, sourceDocument });
    if (!rows.length) throw new Error(`${this.tabName}: Cheque Delivery has no ${payeeType} cheque ready for ${payee} / ${sourceDocument} at this branch`);
    const key = [requestNo, chequeNumber, sourceDocument].find((k) => k && rows.some((r) => r.includes(k)));
    if (!key) throw new Error(`${this.tabName}: none of ${requestNo} / cheque ${chequeNumber} / ${sourceDocument} is ready for delivery - rows ${JSON.stringify(rows.slice(0, 6))}`);
    await this.tickRowIfOffered(key);
    const saved = this.waitForSave('ChequeDelivery');
    await this.textButton('Issue Cheque').click({ timeout: T(30_000) });
    await this.confirmIfAsked();
    const resp = await saved;
    const body = await this.bodyOf(resp);
    if (!resp) throw new Error(`${this.tabName}: "Issue Cheque" sent no ChequeDelivery save - alerts ${JSON.stringify(await this.toasts())}, invalid ${JSON.stringify(await this.invalidControls())}, dialog ${JSON.stringify(await this.openDialogText())}`);
    if (resp.status() >= 400) throw new Error(`${this.tabName}: cheque delivery answered ${resp.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.waitForIdle();
    await this.closePostSaveDialog(3_000).catch(() => {});
    await this.settle(2_000);
    return { deliveryNo: AccountsPayableChequePage.docNoFrom(body), body, row: rows.find((r) => r.includes(key)) || '' };
  }

  async openDialogText() {
    return (await this.page.locator('.modal, [role="dialog"], ngb-modal-window, .swal2-container').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 400));
  }

  /**
   * A confirmation dialog after Submit / Issue (Confirm / Yes / Proceed /
   * Issue / OK) is answered; its text is logged so a first contact shows what
   * the screen asked. Nothing happens when no dialog opens within 4 s.
   */
  async confirmIfAsked() {
    const dlg = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .swal2-container').filter({ hasNot: this.page.locator('.ng-dropdown-panel') }).locator('visible=true').last();
    if (!(await dlg.waitFor({ state: 'visible', timeout: 4_000 }).then(() => true).catch(() => false))) return false;
    const text = ((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    console.log(`${this.tabName}: dialog after submit "${text.slice(0, 300)}"`);
    const btn = dlg.locator('button').filter({ hasText: /Confirm|^\s*Yes\b|Proceed|Issue|^\s*OK\s*$|Accept|Submit/i }).locator('visible=true').last();
    if (await btn.isVisible({ timeout: 1_000 }).catch(() => false)) { await btn.click({ timeout: T(10_000) }); await this.settle(1_000); return true; }
    return false;
  }

  /** First visible option of a select. */
  async pickFirstOption(controlname) {
    const host = this.select(controlname);
    await host.locator('.ng-select-container').click({ timeout: T(5_000) });
    await this.settle(1_000);
    const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found|Type to search/i }).first();
    if (!(await opt.isVisible({ timeout: 5_000 }).catch(() => false))) { await this.page.keyboard.press('Escape'); return ''; }
    const label = ((await opt.textContent()) || '').trim();
    await opt.click();
    console.log(`${this.tabName}: ${controlname} -> first option "${label}"`);
    return label;
  }
}

module.exports = { AccountsPayableChequePage };
