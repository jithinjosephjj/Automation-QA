const { StockInwardBasePage } = require('./StockInwardBasePage');

/**
 * Remodel workflow screens (QA lead recording + live mapping, 02-09-2026):
 *
 *   Remodel Issue    /inv/app-issue-list    ("Remodel" tab)
 *   Remodel Receipt  /inv/app-receipt-list  ("Remodel" tab)
 *
 * Issues draw the RR## series; downstream grids key rows by it.
 */
class RemodelWorkflowPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Remodel');
  }

  async openTab(route) {
    await this.goto(route);
    await this.waitForIdle();
    // tabs were renamed "Remodel Issue" / "Remodel Receipt" (19-09-2026)
    await this.page.getByRole('tab', { name: /^Remodel( Issue| Receipt)?$/ }).click();
    await this.waitForIdle();
    await this.settle(1_500);
  }

  async clickVisibleAdd() {
    await this.waitForSpinner();
    await this.page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: 60_000 });
    await this.waitForIdle();
    await this.settle(2_000);
  }

  rowMatcher(rowText) {
    const esc = String(rowText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.page.getByRole('row').filter({ hasText: new RegExp(esc, 'i') });
  }

  // checkRow: the verified, retrying version in BasePage (30-09-2026)

  /** Fill still-empty visible selects generically: each wanted text goes into
   *  the first empty select whose panel offers it (retry rounds for selects
   *  that render only after earlier picks). */
  async fillEmptySelects(wanted) {
    for (let round = 0; round < 3; round++) {
      const wraps = this.page.locator('sioniq-ng-select').locator('visible=true');
      const n = await wraps.count();
      let pickedAny = false;
      for (let i = 0; i < n; i++) {
        const wrap = wraps.nth(i);
        // an empty select has NO .ng-value node - a blind textContent() on it
        // auto-waits the whole action timeout (15 s) for nothing
        const value = wrap.locator('.ng-value');
        const val = (await value.count()) ? ((await value.first().textContent({ timeout: 2_000 }).catch(() => '')) || '').trim() : '';
        if (val) continue;
        await wrap.locator('ng-select .ng-select-container').first().click({ timeout: 3_000 }).catch(() => {});
        await this.settle(1_500);
        let hit = false;
        for (const want of wanted) {
          const re = new RegExp(`^\\s*${String(want).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
          const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: re }).first();
          if (await opt.isVisible().catch(() => false)) {
            await opt.click();
            hit = true;
            pickedAny = true;
            await this.settle(2_000);
            break;
          }
        }
        if (!hit) await this.page.keyboard.press('Escape');
      }
      if (!pickedAny) break;
    }
  }

  // fillDispatchIfOffered / fillReceiptTypeIfOffered / fillTypeSelectIfOffered live in
  // StockInwardBasePage since 04-11-2026 (the Repair Registration needs them too)


  async clickAndCaptureSave(button, { pattern = /create|save|submit/i } = {}) {
    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && pattern.test(r.url()) &&
        !/GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Translation/i.test(r.url()),
      { timeout: 120_000 },
    ).catch(() => null);
    let saved = false;
    resp.then(() => { saved = true; });
    await button.click();
    // post-Submit dialogs: an Add commit and/or a confirming second Submit -
    // only while the save has NOT fired yet (the page's own Submit stays on
    // screen during the save; clicking it again used to wait out 15 s)
    await this.settle(2_500);
    if (!saved) {
      const midAdd = this.page.locator('button').filter({ hasText: /Add\s*\d+/ }).locator('visible=true').last();
      if (await midAdd.isVisible().catch(() => false)) {
        await midAdd.click({ timeout: 3_000 }).catch(() => {});
        console.log('remodel: post-submit Add pressed');
        await this.settle(1_500);
      }
    }
    if (!saved) {
      const again = this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last();
      if (await again.isVisible().catch(() => false)) await again.click({ timeout: 3_000 }).catch(() => {});
    }
    const r = await resp;
    if (!r) throw new Error('Submit fired no save request - form silently blocked');
    const body = await r.json().catch(() => null);
    console.log('remodel save:', r.status(), r.url().split('/').pop(), JSON.stringify(body).slice(0, 250));
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`Save rejected (HTTP ${r.status()}): ${body ? body.error || '' : ''}`);
    }
    return body;
  }

  async previewAndClose() {
    this.printPreviewError = null;
    const dialogVisible = await this.printDialog.waitFor({ state: 'visible', timeout: 4_000 })
      .then(() => true).catch(() => false);
    if (dialogVisible) {
      await this.verifyPrintPreview().catch((e) => { this.printPreviewError = String(e); });
    }
    await this.closeVisibleDialog();
    await this.settle(1_000);
  }

  /**
   * Remodel Issue: Remodel Type + Vendor + Stock Source Type (a transaction
   * type select renders after "Inward") reveal the inward grid; check the
   * inward's row, commit via Add and Submit. Returns the RR## number.
   */
  async remodelIssue({ remodelType, vendor, sourceType = 'Inward', transactionType = 'Metal Inward', inwardNo }) {
    await this.openTab('/inv/app-issue-list');
    await this.clickVisibleAdd();

    await this.pick('masterDataValueID_RemodelType', remodelType, { exact: true });
    await this.pick('vendorCatalogID', vendor, { exact: true });
    await this.pick('masterDataValueID_StockSourceType', sourceType, { exact: true });
    await this.fillEmptySelects([transactionType]);
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(inwardNo);
    // the commit button sits below the grid and its NAME CARRIES THE
    // SELECTED-ROW COUNT ("Add 1") - scroll to it and click before Submit
    const add = this.page.locator('button').filter({ hasText: /Add\s*\d+/ }).locator('visible=true').last();
    await add.scrollIntoViewIfNeeded();
    await add.click();
    await this.settle(2_000);
    console.log('remodel issue: selected stock committed via Add');
    await this.fillDispatchIfOffered({ what: 'remodel issue' });
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last());
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Remodel Issue, TAG WISE (probed 27-11-2026): Remodel Type + Vendor +
   * Stock Source Type "TagWise" reveal "Scan Stock — Tag Wise": Scan Type
   * (masterDataValueID_ScanType: Tag Number | Lot Number | RFID) and a
   * scanInput box; a scanned tag lands in the issue grid. Then Dispatch
   * Details (Dispatch Type Our Employee -> person + contact) and Submit.
   * Returns the RR## number.
   */
  async remodelIssueTagWise({ remodelType, vendor, tagNo, scanType = 'Tag Number', dispatch = {} }) {
    await this.openTab('/inv/app-issue-list');
    await this.clickVisibleAdd();

    await this.pick('masterDataValueID_RemodelType', remodelType, { exact: true });
    await this.pick('vendorCatalogID', vendor, { exact: true });
    await this.pick('masterDataValueID_StockSourceType', 'TagWise', { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    const current = (await this.selectValue('masterDataValueID_ScanType').catch(() => '')) || '';
    if (current.toLowerCase() !== scanType.toLowerCase()) await this.pick('masterDataValueID_ScanType', scanType, { exact: true });
    await this.settle(1_000);

    const scan = this.page.locator('input[formcontrolname="scanInput"], input#scanInput, [controlname="scanInput"] input').locator('visible=true').first();
    await scan.waitFor({ state: 'visible', timeout: 15_000 });
    const rowsBefore = await this.page.locator('tbody tr').locator('visible=true').count();
    const scanned = this.page.waitForResponse((r) => /Remodel|Tag|Scan|Barcode/i.test(r.url()) && r.request().method() !== 'GET' || /GetTag|ByTag|Scan/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
    await scan.fill(String(tagNo));
    await scan.press('Enter');
    const sr = await scanned;
    const scanBody = sr ? await sr.text().catch(() => '') : '';
    console.log(`remodel issue: scan ${tagNo} -> ${sr ? `${sr.status()} ${sr.url().split('/sioniq/')[1]?.split('?')[0]} ${scanBody.slice(0, 300)}` : 'no scan response'}`);
    await this.waitForIdle();
    await this.settle(2_500);
    const row = this.rowMatcher(tagNo).first();
    if (!(await row.isVisible({ timeout: 20_000 }).catch(() => false))) {
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const rows = (await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160));
      throw new Error(`remodel issue: tag ${tagNo} did not land in the issue grid (rows before ${rowsBefore}, now ${JSON.stringify(rows.slice(0, 4))}); toasts ${JSON.stringify(toasts)}; scan ${scanBody.slice(0, 200)}`);
    }
    console.log(`remodel issue: scanned row "${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 200)}"`);
    // the scanned row may need its tick + the "Add n" commit like the inward route
    const box = row.getByRole('checkbox').first();
    if (await box.count() && !(await box.isChecked().catch(() => true))) { await box.check({ force: true }).catch(() => {}); await this.settle(1_000); }
    const add = this.page.locator('button').filter({ hasText: /^\s*Add\s*\d*\s*$/ }).locator('visible=true').last();
    if (await add.isVisible({ timeout: 3_000 }).catch(() => false)) { await add.scrollIntoViewIfNeeded(); await add.click(); await this.settle(2_000); console.log('remodel issue: scanned tag committed via Add'); }
    await this.fillDispatchIfOffered({ what: 'remodel issue (tag wise)', ...dispatch });
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last());
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Remodel Receipt for a TAG-WISE issue (27-11-2026): the same header as
   * remodelReceipt (Vendor first, Remodel Type, random invoice no / date,
   * credit days, Receipt Selection Type), then Issue Stock Source Type
   * "TagWise" when the form offers it, and the item comes in by SCANNING the
   * tag ("Scan a tag or tick an issued item, then submit the Remodel Details
   * popup") - the issued row is ticked instead when no scan box renders.
   * Logs the form after each gate so a first contact shows what it asked.
   */
  async remodelReceiptTagWise({ remodelType, vendor, invoiceNo, invoiceDate, creditDays = 20, issueNo, tagNo, sourceType = 'TagWise', selectionType = 'Tag Number' }) {
    await this.openTab('/inv/app-receipt-list');
    await this.clickVisibleAdd();
    await this.pick('vendorCatalogID', vendor, { exact: true })
      .catch(() => this.pickByLabel('Vendor', vendor, { exact: true }));
    await this.settle(2_000);
    await this.pick('masterDataValueID_RemodelType', remodelType, { exact: true });
    await this.page.getByPlaceholder('Enter Invoice Number').fill(invoiceNo);
    const dd = this.page.locator('#invoiceDate');
    await dd.fill(invoiceDate);
    await dd.blur();
    await this.page.keyboard.press('Escape');
    if (creditDays !== undefined) await this.fillByLabel('Credit Days', creditDays).catch(() => console.log('credit days fill skipped'));

    const describe = async (label) => {
      const info = await this.page.evaluate(() => {
        const vis = (n) => !!n.offsetParent;
        return {
          labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 40),
          inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox])')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type}=${i.value}`).slice(0, 20),
          rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 120)).slice(0, 4),
        };
      }).catch(() => ({}));
      console.log(`remodel receipt (tag wise) ${label}: ${JSON.stringify(info)}`);
    };

    const rst = this.page.locator('label:text-is("Receipt Selection Type")').last().locator('xpath=following::ng-select[1]');
    await rst.locator('.ng-select-container').click();
    await this.settle(1_200);
    const rstOpts = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
    // Receipt Selection Type = "Tag Number" (user 27-11-2026): the tag is scanned
    // straight in; "RC Number" lists the issues instead (and left the form blocked)
    const wantOpt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${selectionType.replace(/\s+/g, '\\s*')}\\s*$`, 'i') }).first();
    const anyOpt = this.page.locator('.ng-dropdown-panel .ng-option').first();
    await anyOpt.waitFor({ state: 'visible', timeout: 15_000 });
    const rstOpt = (await wantOpt.isVisible().catch(() => false)) ? wantOpt : anyOpt;
    console.log(`remodel receipt (tag wise): Receipt Selection Type -> "${((await rstOpt.textContent()) || '').trim()}" (wanted ${selectionType}) of ${JSON.stringify(rstOpts)}`);
    await rstOpt.click();
    await this.waitForIdle();
    await this.settle(2_000);
    await describe('after Receipt Selection Type');

    const issueSource = this.page.locator('label:text-is("Issue Stock Source Type")').last().locator('xpath=following::ng-select[1]');
    if (await issueSource.count()) {
      await issueSource.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
      await this.settle(1_200);
      const opts = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
      const want = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${sourceType.replace(/\s+/g, '\\s*')}\\s*$`, 'i') }).first();
      if (await want.isVisible({ timeout: 2_000 }).catch(() => false)) { await want.click(); console.log(`remodel receipt (tag wise): Issue Stock Source Type -> ${sourceType} (of ${JSON.stringify(opts)})`); }
      else { await this.page.keyboard.press('Escape'); console.log(`remodel receipt (tag wise): Issue Stock Source Type offers no "${sourceType}" - options ${JSON.stringify(opts)}`); }
      await this.waitForIdle();
      await this.settle(2_500);
      await describe('after Issue Stock Source Type');
    }

    // the item: scan the tag when a scan box renders, else tick the issued row
    const scan = this.page.locator('input[formcontrolname="scanInput"], input#scanInput, [controlname="scanInput"] input, input[placeholder*="Scan" i]').locator('visible=true').first();
    let itemRow;
    if (tagNo && (await scan.isVisible({ timeout: 3_000 }).catch(() => false))) {
      await scan.fill(String(tagNo));
      await scan.press('Enter');
      await this.waitForIdle();
      await this.settle(2_500);
      console.log(`remodel receipt (tag wise): scanned ${tagNo}`);
      itemRow = this.rowMatcher(tagNo).first();
    } else {
      await this.checkRow(issueNo); // Issued Details grid
      itemRow = this.rowMatcher(issueNo).nth(1);
      if (await itemRow.isVisible({ timeout: 10_000 }).catch(() => false)) {
        await itemRow.scrollIntoViewIfNeeded();
        const itemBox = itemRow.getByRole('checkbox').first();
        if (!(await itemBox.isChecked({ timeout: 2_000 }).catch(() => false))) await itemBox.check({ force: true });
        await this.settle(1_500);
      }
    }
    await describe('after the item');

    const details = this.page.locator('.offcanvas, .modal, ngb-modal-window, [role="dialog"]').filter({ hasText: 'Remodel Details' }).last();
    if (await details.isVisible({ timeout: 8_000 }).catch(() => false)) {
      await details.getByRole('button', { name: 'Submit' }).last().click();
      await details.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
      console.log('remodel receipt (tag wise): Remodel Details overlay confirmed');
      await this.settle(1_500);
    }
    const key = tagNo || issueNo;
    // Tag Number mode puts the scanned tag straight into the Remodel Receipt
    // Grid once the overlay is confirmed; the "+ Add" beside the scan box is
    // then disabled - only an item that is NOT in the grid yet needs an Add
    const inGrid = await this.rowMatcher(key).first().isVisible({ timeout: 3_000 }).catch(() => false);
    if (!inGrid) {
      const add = this.page.locator('button').filter({ hasText: /Add/ }).filter({ hasNotText: /Files|Image|Certification|Item/ }).locator('visible=true').last();
      if (await add.isVisible({ timeout: 5_000 }).catch(() => false) && await add.isEnabled().catch(() => false)) { await add.scrollIntoViewIfNeeded(); await add.click({ timeout: 5_000 }).catch(() => {}); await this.settle(2_000); console.log('remodel receipt (tag wise): item staged via Add'); }
    } else {
      console.log(`remodel receipt (tag wise): ${key} is in the Remodel Receipt Grid`);
    }
    const stagedRow = this.rowMatcher(key).last();
    if (await stagedRow.isVisible({ timeout: 10_000 }).catch(() => false)) {
      await stagedRow.scrollIntoViewIfNeeded();
      const stagedBox = stagedRow.getByRole('checkbox').first();
      if ((await stagedBox.count()) && !(await stagedBox.isChecked({ timeout: 2_000 }).catch(() => false))) await stagedBox.check({ force: true, timeout: 3_000 }).catch(() => {});
      await this.settle(1_000);
    }
    await describe('before Submit');
    await this.fillReceiptTypeIfOffered({ what: 'remodel receipt (tag wise)' });
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last());
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Remodel Receipt: Vendor FIRST, then Remodel Type (10-10-2026, QA lead:
   * the Remodel Type list stays "No items found" until a vendor is picked -
   * the form now renders Vendor before Remodel Type), Sub Transaction Type
   * preset Invoice, RANDOM invoice number, invoice date, credit days; then
   * Stock Source "Inward", the issue's grid row, Add (stages it), re-check
   * the staged row, Submit.
   */
  async remodelReceipt({ remodelType, vendor, invoiceNo, invoiceDate, creditDays = 20, issueNo }) {
    await this.openTab('/inv/app-receipt-list');
    await this.clickVisibleAdd();

    // vendor by its controlname (same control as the Issue form), by its
    // label when the receipt form names it differently
    await this.pick('vendorCatalogID', vendor, { exact: true })
      .catch(() => this.pickByLabel('Vendor', vendor, { exact: true }));
    await this.settle(2_000); // the vendor pick loads the Remodel Type list
    await this.pick('masterDataValueID_RemodelType', remodelType, { exact: true });
    await this.page.getByPlaceholder('Enter Invoice Number').fill(invoiceNo);
    const dd = this.page.locator('#invoiceDate');
    await dd.fill(invoiceDate);
    await dd.blur();
    await this.page.keyboard.press('Escape');
    if (creditDays !== undefined) {
      await this.fillByLabel('Credit Days', creditDays).catch(() => console.log('credit days fill skipped'));
    }
    // "Receipt Selection Type" gates the rest of the form - pick "RC Number"
    // (QA lead), falling back to the first offered option
    const rst = this.page.locator('label:text-is("Receipt Selection Type")').last().locator('xpath=following::ng-select[1]');
    await rst.locator('.ng-select-container').click();
    const rcOpt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /RC/i }).first();
    const anyOpt = this.page.locator('.ng-dropdown-panel .ng-option').first();
    await anyOpt.waitFor({ state: 'visible', timeout: 15_000 });
    const rstOpt = (await rcOpt.isVisible().catch(() => false)) ? rcOpt : anyOpt;
    console.log('remodel receipt: Receipt Selection Type ->', ((await rstOpt.textContent()) || '').trim());
    await rstOpt.click();
    await this.settle(2_000);
    // Issue Stock Source Type = Inward (QA lead)
    await this.pickByLabel('Issue Stock Source Type', 'Inward', { exact: true })
      .catch(() => this.fillEmptySelects(['Inward']));
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(issueNo); // Issued Details grid
    // the "Selected Record Item Wise Data" grid renders below with the
    // ITEM rows - check the item row there too (QA lead), then "+ Add"
    const itemRow = this.rowMatcher(issueNo).nth(1);
    await itemRow.waitFor({ state: 'visible', timeout: 20_000 });
    await itemRow.scrollIntoViewIfNeeded();
    const itemBox = itemRow.getByRole('checkbox').first();
    if (!(await itemBox.isChecked({ timeout: 2_000 }).catch(() => false))) await itemBox.check({ force: true });
    await this.settle(1_500);

    // checking the item row pops a "Remodel Details" overlay with the full
    // pre-filled item (weights, making charges, wastage config) - confirm it
    // with ITS Submit
    const details = this.page
      .locator('.offcanvas, .modal, ngb-modal-window, [role="dialog"]')
      .filter({ hasText: 'Remodel Details' })
      .last();
    if (await details.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await details.getByRole('button', { name: 'Submit' }).last().click();
      await details.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
      console.log('remodel receipt: Remodel Details overlay confirmed');
      await this.settle(1_500);
    }

    // a "+ Add" stages the item when the page offers it
    const add = this.page.locator('button')
      .filter({ hasText: /Add/ })
      .filter({ hasNotText: /Files|Image|Certification|Item/ })
      .locator('visible=true')
      .last();
    if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await add.scrollIntoViewIfNeeded();
      await add.click();
      await this.settle(2_000);
      console.log('remodel receipt: item staged via Add');
    }
    // select the staged row (LAST matching) when an added grid renders one
    const stagedRow = this.rowMatcher(issueNo).last();
    if (await stagedRow.isVisible({ timeout: 10_000 }).catch(() => false)) {
      await stagedRow.scrollIntoViewIfNeeded();
      const stagedBox = stagedRow.getByRole('checkbox').first();
      if (!(await stagedBox.isChecked({ timeout: 2_000 }).catch(() => false))) await stagedBox.check({ force: true, timeout: 3_000 }).catch(() => {});
      await this.settle(1_000);
    }
    await this.fillReceiptTypeIfOffered({ what: 'remodel receipt' }); // Receipt Details, when the tab carries it (Hallmark does since 02-11-2026)

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last());
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }
}

module.exports = { RemodelWorkflowPage };
