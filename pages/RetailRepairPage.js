const { StockInwardBasePage } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * RETAIL repair screens (mapped live 10-12-2026 at Kakkanad,
 * tests/probe/retail-repair-screens-probe + retail-repair-forms-probe):
 *
 *   Repair Estimation   /pos/app-retail-repair-setup "Repair Estimation" tab (moved there 11-12-2026 from /pos/app-order-estimation-setup)
 *     Booking:  Business Type (Retail preset) / Estimation Type
 *               [masterDataValueID_RepairEstimationType: Booking | Delivery] /
 *               Mobile (reMobileNumber) / Customer / Salesman Code + Name (both
 *               controlname salesExecutiveID) / Referrer / Delivery Date / Entry
 *               Type (Customer Item preset) -> Customer Item block (Repair Type,
 *               metal/category/article/purity, pcs reItemPcs, gross reItemGross,
 *               rate reItemRate, loss reItemLoss, add reItemAdd, approx
 *               reItemApprox, desc reItemDesc) -> "Add to Grid" -> Submit.
 *               Numbers EST-RRR##.
 *     Delivery: header as above + "Repair ID" (repairLedgerID, server search)
 *               -> Add to Grid (+ Additional Charges) -> Submit.
 *   Retail Repair Registration  /pos/app-retail-repair-setup, first tab
 *     Repair Entry Mode [Direct | Estimation]; Estimation mode = Estimation No
 *     input (rrrEstimationNo) + salesman / referrer; numbers RE-RRRRR##.
 *   Repair Issue        /prc/view-samplejobwork-issue "Repair" tab (shared with
 *     B2B): mode Inhouse reveals Production Unit (productionUnitID: Cochin);
 *     filters businessType / repairType / businessUnit / repairNo; grid rows
 *     keyed "<RE-no>.1".
 *   Repair Receipt      /prc/app-repair-setup "Repair" tab (RepairWorkflowPage).
 *   Repair Delivery     /pos/app-retail-repair-setup "Repair Delivery" tab:
 *     Business Type / Repair Entry Mode [Direct | Estimation] / Customer /
 *     Salesman Code + Name / mobile -> "Make Payment" + Submit.
 */
class RetailRepairPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Retail Repair');
  }

  /** POS list pages keep hidden filter selects with the form's controlnames - only the visible one counts. */
  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`)
      .locator('visible=true').first();
  }

  /** Grid rows holding `rowText` (one key or several); used by BasePage.checkRow. */
  rowMatcher(rowText) {
    const keys = (Array.isArray(rowText) ? rowText : [rowText]).map((k) => String(k).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return this.page.getByRole('row').filter({ hasText: new RegExp(keys.join('|'), 'i') });
  }

  input(id) {
    return this.page.locator(`input#${id}, textarea#${id}, input[formcontrolname="${id}"], textarea[formcontrolname="${id}"]`).locator('visible=true').first();
  }

  async fillInput(id, value) {
    if (value === undefined || value === null) return;
    const el = this.input(id);
    await el.fill(String(value));
    await el.blur().catch(() => {});
  }

  /** Pick `want` unless already shown; when `want` is not offered take the first option (logged). */
  async pickOrFirst(controlname, want, opts = {}) {
    const host = this.select(controlname);
    const current = (await host.locator('.ng-value').first().textContent({ timeout: 1_000 }).catch(() => '') || '').replace(/×/g, '').trim();
    if (want && current && current.toLowerCase().includes(String(want).toLowerCase())) return current;
    if (want) {
      const ok = await this.pick(controlname, want, opts).then(() => true).catch((e) => { console.log(`${controlname}: "${want}" not offered - ${String(e).split('\n')[0].slice(0, 200)}`); return false; });
      if (ok) return want;
    }
    await this.closeStalePanels();
    await host.locator('.ng-select-container').click();
    const first = this.page.locator('.ng-dropdown-panel .ng-option:not(.ng-option-disabled)').first();
    await first.waitFor({ state: 'visible', timeout: T(15_000) });
    const text = (await first.textContent()).trim();
    await first.click();
    await this.settle(1_500);
    console.log(`${controlname}: picked the first option "${text}"`);
    return text;
  }

  async openTab(route, tabName) {
    await this.goto(route);
    await this.waitForIdle();
    await this.waitForSpinner();
    if (tabName) {
      const tab = this.page.getByRole('tab', { name: tabName }).locator('visible=true').first();
      const selected = (await tab.getAttribute('aria-selected').catch(() => '')) === 'true';
      if (!selected) await tab.click({ timeout: T(60_000) });
      await this.waitForIdle();
      await this.waitForSpinner();
      await this.settle(1_500);
    }
  }

  /** Click the list's "+" until `readyControl` shows (the + is swallowed while the list loads). */
  async openAddForm(readyControl) {
    for (let i = 0; i < 4; i++) {
      await this.waitForSpinner().catch(() => {});
      await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: T(60_000) });
      if (await this.select(readyControl).waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false)) break;
      if (i === 3) throw new Error(`${this.tabName}: the Add form did not open after 4 clicks on "+"`);
    }
    await this.settle(2_000);
  }

  /** DD/MM/YYYY `days` after the app's process date (qa pins the business date). */
  async processDatePlus(days) {
    const pd = (await this.processDate().catch(() => '')) || '';
    const m = pd.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
    const d = m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]) + days) : new Date(Date.now() + days * 864e5);
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
  }

  async fillDate(id, value) {
    const el = this.input(id);
    if (!(await el.isVisible({ timeout: 1_500 }).catch(() => false))) return false;
    await el.fill(value);
    await el.press('Escape').catch(() => {});
    await el.blur().catch(() => {});
    await this.settle(800);
    console.log(`${this.tabName}: ${id} "${await el.inputValue().catch(() => '')}"`);
    return true;
  }

  /** Click Submit (glyph-named), accept a confirmation, return the save body. */
  async submitAndCapture(what, { button = /Submit\s*$/, urlPattern = /Create|Save|Submit|Insert|Add/i } = {}) {
    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && urlPattern.test(r.url()) &&
        !/GetAll|Pagination|KeepAlive|GetMasterData|Dropdown|Translation|Paginated/i.test(r.url()),
      { timeout: 120_000 },
    ).catch(() => null);
    const toast = this.watchSaveToast ? this.watchSaveToast(130_000) : null;
    await this.page.getByRole('button', { name: button }).locator('visible=true').last().click({ timeout: T(15_000) });
    const confirm = this.page.locator('.swal2-popup, .modal.show, ngb-modal-window, [role="dialog"]').filter({ hasText: /Are you sure|Confirm|proceed/i }).getByRole('button', { name: /^\s*(Yes|Ok|OK|Confirm)\s*$/i }).last();
    if (await confirm.isVisible({ timeout: 4_000 }).catch(() => false)) await confirm.click().catch(() => {});
    const r = await resp;
    if (!r) {
      const invalid = await this.invalidControls().catch(() => null);
      const alerts = (await this.page.locator('.toast, .toast-message, [role="alert"]').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      throw new Error(`${what}: Submit fired no save request - invalid ${JSON.stringify(invalid)}; alerts ${JSON.stringify(alerts)}`);
    }
    const body = await r.json().catch(() => null);
    console.log(`${what} save:`, r.status(), r.url().split('/').slice(-2).join('/'), JSON.stringify(body).slice(0, 400));
    if (toast) await this.reportSaveToast(what, toast).catch(() => {});
    if (r.status() >= 400 || (body && (body.errorCode || body.success === false))) {
      throw new Error(`${what} rejected (HTTP ${r.status()}): ${body ? body.error || body.message || JSON.stringify(body).slice(0, 200) : ''}`);
    }
    await this.closePostSaveDialog(4_000).catch(() => {});
    this.lastSaveBody = body;
    return body;
  }

  /** First document-number-looking value of a save body. */
  docNo(body) {
    const d = (body && (body.data ?? body.result)) || {};
    if (typeof d === 'string') return d;
    for (const k of ['receiptNo', 'docNo', 'estimationNo', 'repairEstimationNo', 'registrationNo', 'repairNo', 'transactionNo', 'voucherNo', 'number']) {
      if (d[k]) return String(d[k]).trim();
    }
    return '';
  }

  /** Newest list row (the lists sort newest first) - fallback number source. */
  async firstListCell() {
    const row = this.page.locator('tbody tr').locator('visible=true').first();
    await row.waitFor({ state: 'visible', timeout: T(30_000) }).catch(() => {});
    return ((await row.locator('td').nth(1).innerText().catch(() => '')) || '').trim();
  }

  async pickHeader({ customer, mobile, salesman, supervisor }) {
    if (mobile) {
      const m = this.page.locator('input#reMobileNumber, input#rrrCustomerMobile, input#mobileNo').locator('visible=true').first();
      if (await m.isEditable().catch(() => false)) { await m.fill(String(mobile)); await m.press('Tab').catch(() => {}); await this.settle(2_500); }
    }
    await this.pickOrFirst('customerID', customer, { search: true });
    await this.settle(2_000);
    this.salesman = await this.pickSalesman(salesman);
    if (supervisor) await this.pickOrFirst('supervisorID', supervisor, { search: true });
  }

  /**
   * Salesman Code + Salesman Name (10-12-2026, user: select both correctly). The
   * estimation form renders TWO selects with controlname salesExecutiveID - the
   * first lists CODES (ggggg11, ggggg56), the second NAMES (JayaKrishnan, Chandu);
   * picking one does not fill the other. The code list is server-searched by the
   * salesman's NAME (typing "Jaya" leaves only ggggg11), so: pick the name, then
   * type the name into the code select and take the code it offers. The delivery
   * form names them salesCode / salesExecutiveID; the registration has one select
   * "<code> — <name>". Returns { code, name }.
   */
  async pickSalesman(name) {
    const sel = (css) => this.page.locator(css).locator('visible=true');
    const pair = sel('sioniq-ng-select[controlname="salesExecutiveID"]');
    const codeSel = sel('sioniq-ng-select[controlname="salesCode"]');
    let codeHost;
    let nameHost;
    if ((await pair.count()) >= 2) {
      codeHost = pair.nth(0).locator('ng-select');
      nameHost = pair.nth(1).locator('ng-select');
    } else if (await codeSel.count()) {
      codeHost = codeSel.first().locator('ng-select');
      nameHost = pair.first().locator('ng-select');
    } else {
      const v = await this.pick('salesExecutiveID', name, { search: true }).then(() => this.selectValue('salesExecutiveID'));
      const [code, shown] = String(v).split('—').map((s) => s.trim());
      console.log(`${this.tabName}: salesman code "${code}" / name "${shown || name}"`);
      return { code, name: shown || name };
    }
    const shownOf = async (host) => ((await host.locator('.ng-value').allTextContents()).join('|')).replace(/×/g, '').trim();
    const pickIn = async (host, typed, pattern) => {
      for (let attempt = 0; attempt < 3; attempt++) {
        await this.closeStalePanels();
        await host.locator('.ng-select-container').click();
        await host.locator('input[role="combobox"]').fill(typed).catch(() => {});
        await this.settle(2_500);
        const opts = this.page.locator('.ng-dropdown-panel .ng-option:not(.ng-option-disabled)');
        const want = pattern ? opts.filter({ hasText: pattern }).first() : opts.first();
        if (await want.isVisible({ timeout: 5_000 }).catch(() => false)) {
          const text = ((await want.textContent()) || '').trim();
          if (!/No items found/i.test(text)) {
            await want.click();
            await this.settle(1_500);
            const shown = await shownOf(host);
            if (shown) return shown;
          }
        }
        await this.page.keyboard.press('Escape');
      }
      return '';
    };
    const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const shownName = await pickIn(nameHost, name, new RegExp(esc, 'i'));
    if (!shownName) throw new Error(`${this.tabName}: Salesman Name "${name}" not offered`);
    let code = await shownOf(codeHost);
    if (!code) code = await pickIn(codeHost, name, null);
    if (!code) throw new Error(`${this.tabName}: no Salesman Code offered for "${name}"`);
    console.log(`${this.tabName}: salesman code "${code}" / name "${shownName}"`);
    return { code, name: shownName };
  }

  // ---------------------------------------------------------------- estimation

  async openEstimation() {
    // 11-12-2026: the tab left the Estimations page (/pos/app-order-estimation-setup)
    // and now lives on the Repair page beside Registration / Delivery
    await this.openTab('/pos/app-retail-repair-setup', /Repair Estimation/i);
    await this.openAddForm('masterDataValueID_RepairEstimationType');
  }

  /** Repair Estimation, type BOOKING: header + one customer item -> Add to Grid -> Submit. Returns EST-RRR##. */
  async createBookingEstimation({ customer, mobile, salesman, supervisor, entryType = 'Customer Item', repairType = 'Polishing', item = {}, deliveryDate }) {
    await this.openEstimation();
    await this.pickOrFirst('masterDataValueID_BusinessType', 'Retail', { exact: true });
    await this.pickOrFirst('masterDataValueID_RepairEstimationType', 'Booking', { exact: true });
    await this.pickHeader({ customer, mobile, salesman, supervisor });
    await this.fillDate('deliveryDate', deliveryDate || (await this.processDatePlus(7)));
    await this.pickOrFirst('masterDataValueID_RepairItemSource', entryType, { exact: true });

    const { groupCategory = 'Gold', category = 'Ring', article = 'Tendulkar', purity = '91.60', pieces = 1, grossWeight = 10, rate = 100, lossWeight = 0.5, addWeight = 0.5, approxAmount = 1000, description = 'retail repair booking automation' } = item;
    await this.pick('masterDataValueID_RepairType', repairType, { exact: true });
    await this.pick('metalID', groupCategory, { exact: true });
    await this.settle(1_500);
    await this.pick('productCategoryID', category, { exact: true });
    await this.settle(1_500);
    await this.pick('productArticleID', article, { search: true });
    await this.settle(1_500);
    await this.pick('purityID', purity);
    await this.fillInput('reItemPcs', pieces);
    await this.fillInput('reItemGross', grossWeight);
    await this.settle(1_500);
    await this.fillInput('reItemRate', rate);
    await this.fillInput('reItemLoss', lossWeight);
    await this.fillInput('reItemAdd', addWeight);
    await this.fillInput('reItemApprox', approxAmount);
    await this.fillInput('reItemDesc', description);
    await this.settle(1_000);

    await this.addToGrid(article);
    const body = await this.submitAndCapture('repair estimation (booking)', { urlPattern: /RepairEstimation/i });
    return this.docNo(body) || (await this.reopenListFirst(/Repair Estimation/i));
  }

  /** Repair Estimation, type DELIVERY for a registered repair (Repair ID search). Returns EST-RRR##. */
  async createDeliveryEstimation({ customer, mobile, salesman, supervisor, repairNo, additionalCharges = false }) {
    await this.openEstimation();
    await this.pickOrFirst('masterDataValueID_BusinessType', 'Retail', { exact: true });
    await this.pick('masterDataValueID_RepairEstimationType', 'Delivery', { exact: true });
    await this.settle(2_000);
    await this.pickHeader({ customer, mobile, salesman, supervisor });
    await this.pick('repairLedgerID', repairNo, { search: true });
    await this.settle(2_500);
    await this.addToGrid(repairNo);
    const chargesBtn = this.page.getByRole('button', { name: /Additional Charges/ }).locator('visible=true').last();
    if (additionalCharges && (await chargesBtn.isVisible({ timeout: 2_000 }).catch(() => false))) {
      await this.addAdditionalCharges({ ...(typeof additionalCharges === 'object' ? additionalCharges : {}), index: (await chargesBtn.count()) - 1 })
        .catch((e) => console.log(`delivery estimation: additional charges skipped - ${String(e).slice(0, 160)}`));
    }
    const body = await this.submitAndCapture('repair estimation (delivery)', { urlPattern: /RepairEstimation/i });
    return this.docNo(body) || (await this.reopenListFirst(/Repair Estimation/i));
  }

  /** "Add to Grid" and wait for a grid row holding `rowText`. */
  async addToGrid(rowText) {
    const btn = this.page.getByRole('button', { name: /Add to Grid/i }).locator('visible=true').last();
    const row = this.page.locator('table tbody tr').locator('visible=true').filter({ hasText: String(rowText).replace(/^[A-Za-z]+-/, '') }).first();
    for (let i = 0; i < 2; i++) {
      await btn.click({ timeout: T(15_000) });
      await this.settle(2_500);
      if (await row.isVisible({ timeout: 8_000 }).catch(() => false)) {
        console.log(`${this.tabName}: staged - ${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 160)}`);
        return;
      }
      const invalid = await this.invalidControls().catch(() => null);
      const alerts = (await this.page.locator('.toast, .toast-message, [role="alert"]').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      console.log(`${this.tabName}: Add to Grid staged nothing (try ${i + 1}) - invalid ${JSON.stringify(invalid).slice(0, 400)}; alerts ${JSON.stringify(alerts)}`);
    }
    throw new Error(`${this.tabName}: Add to Grid never staged a row for "${rowText}"`);
  }

  async reopenListFirst(tab) {
    await this.openTab(this.page.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0], tab).catch(() => {});
    return this.firstListCell();
  }

  // -------------------------------------------------------------- registration

  /** Retail Repair Registration with Repair Entry Mode "Estimation". Returns RE-RRRRR##. */
  async registerFromEstimation({ estimationNo, salesman, supervisor, deliveryDate }) {
    await this.openTab('/pos/app-retail-repair-setup', /Repair Registration/i);
    await this.openAddForm('masterDataValueID_RepairEntryMode');
    await this.pickOrFirst('masterDataValueID_BusinessType', 'Retail', { exact: true });
    await this.pick('masterDataValueID_RepairEntryMode', 'Estimation', { exact: true });
    await this.settle(2_000);
    const est = this.input('rrrEstimationNo');
    await est.fill(String(estimationNo));
    const fetched = this.page.waitForResponse((r) => /RetailRepairRegistration|RepairEstimation/i.test(r.url()) && !/Pagination|Paginated/i.test(r.url()), { timeout: 20_000 }).catch(() => null);
    await est.press('Enter').catch(() => {});
    await est.press('Tab').catch(() => {});
    const r = await fetched;
    if (r) console.log(`registration: estimation fetch ${r.status()} ${r.url().split('/').pop()} ${(await r.text().catch(() => '')).slice(0, 300)}`);
    await this.settle(3_000);
    const customer = (await this.selectValue('customerID').catch(() => '')) || '';
    console.log(`registration: customer after the estimation fetch "${customer}"`);
    this.salesman = await this.pickSalesman(salesman);
    if (supervisor) await this.pickOrFirst('supervisorID', supervisor, { search: true });
    await this.fillDate('deliveryDate', deliveryDate || (await this.processDatePlus(7)));
    const body = await this.submitAndCapture('retail repair registration', { urlPattern: /RetailRepairRegistration/i });
    return this.docNo(body) || (await this.reopenListFirst(/Repair Registration/i));
  }

  // --------------------------------------------------------------------- issue

  /** Repair Issue (Procurement > Issue, Repair tab), mode Inhouse, the retail registration's row. */
  async repairIssueInhouse({ repairNo, productionUnit = 'Cochin', submissionMethod = 'In Person', contactPerson = 'JJ', contactNumber = '9898989899', remarks = 'retail repair inhouse automation' }) {
    await this.openTab('/prc/view-samplejobwork-issue', 'Repair');
    await this.openAddForm('masterDataValueID_JobWorkMode');
    await this.pick('masterDataValueID_JobWorkMode', 'Inhouse', { exact: true });
    await this.settle(2_000);
    await this.pickOrFirst('productionUnitID', productionUnit, { exact: true });
    await this.pick('masterDataValueID_DeliveryMode', submissionMethod, { exact: true });
    // Contact Person / Contact Number are mandatory (red, no ng-invalid report; Submit then fires nothing)
    await this.fillInput('contactPerson', contactPerson);
    await this.fillInput('contactNumber', contactNumber);
    await this.settle(1_500);
    // the grid lists every eligible repair (retail + B2B, newest first); narrow by the
    // Repair No filter only when our row is not on the first page
    if (!(await this.rowMatcher(`${repairNo}.1`).first().isVisible({ timeout: 10_000 }).catch(() => false))) {
      await this.pick('repairNo', `${repairNo}.1`, { search: true }).catch((e) => console.log(`issue: repair no filter skipped - ${String(e).split('\n')[0]}`));
      await this.settle(2_500);
    }
    if (remarks) await this.fillInput('description', remarks).catch(() => {});
    await this.checkRow(`${repairNo}.1`);
    const body = await this.submitAndCapture('retail repair issue', { urlPattern: /RepairIssue/i });
    return this.docNo(body);
  }

  // ------------------------------------------------------------------ delivery

  /** Retail Repair Delivery from the delivery estimation: header, payment, Submit. */
  async repairDelivery({ estimationNo, repairNo, customer, mobile, salesCode, salesman, payment = { mode: 'Cash' } }) {
    await this.openTab('/pos/app-retail-repair-setup', /Repair Delivery/i);
    await this.openAddForm('masterDataValueID_RepairEntryMode');
    await this.pickOrFirst('masterDataValueID_BusinessType', 'Retail', { exact: true });
    await this.pick('masterDataValueID_RepairEntryMode', estimationNo ? 'Estimation' : 'Direct', { exact: true });
    await this.settle(2_500);
    const estInput = this.page.locator('input[id*="stimation" i], input[formcontrolname*="stimation" i]').locator('visible=true').first();
    if (estimationNo && (await estInput.isVisible({ timeout: 2_000 }).catch(() => false))) {
      await estInput.fill(String(estimationNo));
      await estInput.press('Enter').catch(() => {});
      await estInput.press('Tab').catch(() => {});
      await this.settle(3_500);
    } else if (estimationNo && (await this.select('estimationID').isVisible({ timeout: 1_000 }).catch(() => false))) {
      await this.pick('estimationID', estimationNo, { search: true });
      await this.settle(3_000);
    }
    if (!(await this.selectValue('customerID').catch(() => ''))) await this.pickHeader({ customer, mobile, salesman });
    else if (!(await this.selectValue('salesCode').catch(() => '')) || !(await this.selectValue('salesExecutiveID').catch(() => ''))) this.salesman = await this.pickSalesman(salesman);
    await this.settle(2_000);
    // the delivery's repair rows: tick ours when the form lists a grid
    if (repairNo && (await this.page.getByRole('row').filter({ hasText: repairNo.replace(/^[A-Za-z]+-/, '') }).first().isVisible({ timeout: 5_000 }).catch(() => false))) {
      await this.checkRow(repairNo).catch((e) => console.log(`delivery: row tick skipped - ${String(e).split('\n')[0]}`));
    }
    const pay = this.page.getByRole('button', { name: /Make Payment/i }).locator('visible=true').last();
    if (payment && (await pay.isVisible({ timeout: 2_000 }).catch(() => false)) && (await pay.isEnabled().catch(() => false))) {
      await pay.click();
      await this.waitForIdle();
      await this.settle(3_000);
      const dlg = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').filter({ hasText: /Payment Collection|PAYMENT MODES|BALANCE DUE/i }).locator('visible=true').last();
      if (await dlg.waitFor({ state: 'visible', timeout: T(15_000) }).then(() => true).catch(() => false)) {
        const paid = await this.addPaymentEntry(dlg, { ...payment, what: 'retail repair delivery' });
        console.log(`retail repair delivery: paid ${paid}`);
        const close = dlg.getByRole('button', { name: /^Close$|Done|Ok/i }).locator('visible=true').last();
        if (await close.isVisible({ timeout: 2_000 }).catch(() => false)) { await close.click({ timeout: 5_000 }).catch(() => {}); await this.settle(1_500); }
      } else {
        console.log('retail repair delivery: Make Payment opened no Payment Collection dialog');
      }
    } else {
      console.log('retail repair delivery: no enabled Make Payment button - payment skipped');
    }
    const body = await this.submitAndCapture('retail repair delivery', { urlPattern: /Repair/i });
    return this.docNo(body);
  }
}

module.exports = { RetailRepairPage };
