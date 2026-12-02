const { RemodelWorkflowPage } = require('./RemodelWorkflowPage');

/**
 * Inhouse Remodel Issue (probed 02-12-2026): the FIRST tab of
 * /inv/app-issue-list - the tab reads "Bandini Issue" while the form heading
 * says "Inhouse Remodel Issue" (the list columns say "Bandini Type" too).
 * Issue-only: no receipt tab exists on /inv/app-receipt-list and no menu
 * link mentions inhouse / bandini.
 *
 *   Issue For             masterDataValueID_IssueRecipientType  (Employee - preset, the only option)
 *   Inhouse Remodel Type  masterDataValueID_BandiniType         (Resize | Polish/Rhodium | Stone Reset |
 *                                                               Melting/Recast | Repair | Engraving |
 *                                                               Alteration | Refinishing)
 *   Employee              employeeID                            (Noah - the only one on qa)
 *   Stock Source Type     masterDataValueID_StockSourceType     (Approval | Inward | Provisional | TagWise |
 *                                                               UnRegister Purchase | Locker | Repair)
 *
 *   Inward  -> a transaction-type select PRESET to "HallmarkReceipt" (also
 *              Metal Inward | RemodelReceipt), no controlname, and the
 *              "Select Inward Stock" grid (Receipt No / Article / Purity / PCS /
 *              weights) with an "Add" commit below it
 *   TagWise -> "Scan Tag": Scan Type preset "Tag Number" (Lot Number | RFID) +
 *              "Scan or type Tag No and press Enter" + "Add"
 *
 * Numbers come back from the save body like the vendor remodel issue (RR##
 * series for Remodel; the list column is "Receipt No").
 */
class InhouseRemodelPage extends RemodelWorkflowPage {
  async openTab(route = '/inv/app-issue-list', tabName = /Inhouse Remodel|Bandini/i) {
    await this.goto(route);
    await this.waitForIdle();
    await this.page.getByRole('tab', { name: tabName }).click({ timeout: 60_000 });
    await this.waitForIdle();
    await this.settle(1_500);
  }

  /** The Issue For select is preset to Employee; only pick when it differs. */
  async ensureIssueFor(issueFor = 'Employee') {
    const current = (await this.selectValue('masterDataValueID_IssueRecipientType').catch(() => '')) || '';
    if (current.toLowerCase() !== issueFor.toLowerCase()) await this.pick('masterDataValueID_IssueRecipientType', issueFor, { exact: true });
  }

  /**
   * A select WITHOUT a controlname that the form presets (transaction type
   * "HallmarkReceipt", scan type "Tag Number"): found by what it currently
   * shows, repicked only when the wanted option differs.
   */
  async repickPresetSelect(currentRe, want, what) {
    const host = this.page.locator('ng-select').locator('visible=true').filter({ has: this.page.locator('.ng-value', { hasText: currentRe }) }).last();
    await host.waitFor({ state: 'visible', timeout: 15_000 });
    const current = ((await host.locator('.ng-value').first().textContent().catch(() => '')) || '').trim();
    if (current.toLowerCase() === String(want).toLowerCase()) { console.log(`${what}: already "${current}"`); return; }
    const re = new RegExp(`^\\s*${String(want).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.closeStalePanels();
      await host.locator('.ng-select-container').click({ timeout: 5_000 });
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: re }).first();
      if (await opt.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await opt.click();
        console.log(`${what}: "${current}" -> "${want}"`);
        await this.waitForIdle();
        await this.settle(2_000);
        return;
      }
      const opts = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
      await this.page.keyboard.press('Escape').catch(() => {});
      console.log(`${what}: "${want}" not offered on open ${attempt} (${JSON.stringify(opts)})`);
    }
    throw new Error(`${what}: the select never offered "${want}"`);
  }

  async fillHeader({ remodelType, employee, issueFor = 'Employee' }) {
    await this.ensureIssueFor(issueFor);
    await this.pick('masterDataValueID_BandiniType', remodelType, { exact: true });
    await this.pick('employeeID', employee, { exact: true });
    await this.settle(1_000);
  }

  /** The commit button below the stock grid: "Add" / "Add 1" (count-named like the vendor remodel issue). */
  addButton() {
    return this.page.locator('button').filter({ hasText: /^\s*Add\s*\d*\s*$/ }).locator('visible=true').last();
  }

  async commitAndSubmit(what) {
    const add = this.addButton();
    if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await add.scrollIntoViewIfNeeded();
      await add.click();
      await this.settle(2_000);
      console.log(`${what}: selected stock committed via Add`);
    } else {
      console.log(`${what}: no Add button offered - going straight to Submit`);
    }
    await this.fillDispatchIfOffered({ what });
    const invalid = await this.invalidControls();
    if (invalid.selects.length || invalid.inputs.length) console.log(`${what}: invalid before Submit ${JSON.stringify(invalid)}`);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last());
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo || body.data.issueNo)) || '';
  }

  /**
   * Inhouse Remodel Issue from an INWARD: header, Stock Source Type "Inward",
   * transaction type "Metal Inward", the inward's row ticked in "Select
   * Inward Stock", Add, Dispatch Details when offered, Submit.
   */
  async inhouseRemodelIssue({ remodelType, employee, inwardNo, sourceType = 'Inward', transactionType = 'Metal Inward', issueFor = 'Employee' }) {
    const what = 'inhouse remodel issue';
    await this.openTab();
    await this.clickVisibleAdd();
    await this.fillHeader({ remodelType, employee, issueFor });
    await this.pick('masterDataValueID_StockSourceType', sourceType, { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.repickPresetSelect(/HallmarkReceipt|RemodelReceipt|Metal Inward/i, transactionType, `${what}: transaction type`);
    await this.waitForSpinner();
    await this.settle(2_000);
    // the grid pages; search the voucher first when a search box renders
    const search = this.page.getByPlaceholder(/Search/i).locator('visible=true').last();
    if (await search.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await search.fill(String(inwardNo));
      // no Enter: it opens the grid's "Create Filter For List" modal over the rows (02-12-2026); the box filters as you type
      await this.closeVisibleDialog().catch(() => {});
      await this.waitForIdle();
      await this.settle(2_000);
    }
    await this.checkRow(inwardNo);
    return this.commitAndSubmit(what);
  }

  /**
   * Inhouse Remodel Issue TAG WISE: header, Stock Source Type "TagWise",
   * Scan Type (preset Tag Number), the tag typed into the scan box + Enter,
   * the scanned row (ticked when it carries a box), Add, Dispatch Details
   * when offered, Submit.
   */
  async inhouseRemodelIssueTagWise({ remodelType, employee, tagNo, scanType = 'Tag Number', issueFor = 'Employee' }) {
    const what = 'inhouse remodel issue (tag wise)';
    await this.openTab();
    await this.clickVisibleAdd();
    await this.fillHeader({ remodelType, employee, issueFor });
    await this.pick('masterDataValueID_StockSourceType', 'TagWise', { exact: true });
    await this.waitForIdle();
    await this.settle(2_000);
    await this.repickPresetSelect(/Tag Number|Lot Number|RFID/i, scanType, `${what}: scan type`);

    const scan = this.page.locator('input[placeholder*="Tag No" i], input[formcontrolname="scanInput"], input#scanInput, input[placeholder*="Scan" i]').locator('visible=true').first();
    await scan.waitFor({ state: 'visible', timeout: 15_000 });
    const rowsBefore = await this.page.locator('tbody tr').locator('visible=true').count();
    const scanned = this.page.waitForResponse((r) => (/Bandini|Remodel|Tag|Scan|Barcode/i.test(r.url()) && r.request().method() !== 'GET') || /GetTag|ByTag|Scan/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
    await scan.fill(String(tagNo));
    await scan.press('Enter');
    const sr = await scanned;
    const scanBody = sr ? await sr.text().catch(() => '') : '';
    console.log(`${what}: scan ${tagNo} -> ${sr ? `${sr.status()} ${sr.url().split('/sioniq/')[1]?.split('?')[0]} ${scanBody.slice(0, 300)}` : 'no scan response'}`);
    await this.waitForIdle();
    await this.settle(2_500);
    const row = this.rowMatcher(tagNo).first();
    if (!(await row.isVisible({ timeout: 20_000 }).catch(() => false))) {
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const rows = (await this.page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160));
      throw new Error(`${what}: tag ${tagNo} did not land in the grid (rows before ${rowsBefore}, now ${JSON.stringify(rows.slice(0, 4))}); toasts ${JSON.stringify(toasts)}; scan ${scanBody.slice(0, 200)}`);
    }
    console.log(`${what}: scanned row "${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 200)}"`);
    const box = row.getByRole('checkbox').first();
    if (await box.count() && !(await box.isChecked().catch(() => true))) { await box.check({ force: true }).catch(() => {}); await this.settle(1_000); }
    return this.commitAndSubmit(what);
  }

  /** Log the visible form state after a gate so a first contact shows what the screen asked. */
  async describeForm(what, label) {
    const info = await this.page.evaluate(() => {
      const vis = (n) => !!n.offsetParent;
      return {
        selects: [...document.querySelectorAll('ng-select')].filter(vis).map((s) => `${s.closest('sioniq-ng-select')?.getAttribute('controlname') || ''}=${s.querySelector('.ng-value')?.textContent.replace(/\s+/g, ' ').trim() || ''}${s.classList.contains('ng-select-disabled') ? ' (disabled)' : ''}`),
        inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox])')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type}=${i.value}${i.disabled ? ' (disabled)' : ''}`).slice(0, 25),
        buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
        heads: [...document.querySelectorAll('thead th')].filter(vis).map((t) => t.textContent.replace(/\s+/g, ' ').trim().replace(/ Sort Ascending.*$/, '')).filter(Boolean),
        rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 160)).slice(0, 5),
        dialogs: [...document.querySelectorAll('.modal.show, .offcanvas.show, ngb-modal-window, [role="dialog"]')].filter(vis).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)),
      };
    }).catch(() => ({}));
    console.log(`${what} ${label}: ${JSON.stringify(info)}`);
    return info;
  }

  /**
   * Inhouse Remodel Receipt, TAG WISE (probed 02-12-2026, the fourth tab of
   * /inv/app-receipt-list - it appears only after a fresh login): Receipt
   * From (masterDataValueID_IssueRecipientType, preset Employee), Employee
   * (employeeID, "Noah (A222)"), Inhouse Remodel Type (masterDataValueID_BandiniType),
   * Receipt Selection Type (masterDataValueID_InhouseRemodelReceiptMode,
   * LOCKED to "Tag Wise" - the only mode implemented), Entry Mode
   * (masterDataValueID_InhouseRemodelReceiptEntryMode: Add Weight | Detail
   * Entry, preset Add Weight), Vendor Txn SubType locked INVOICE, Scan Type
   * (Tag Number | RFID, preset Tag Number) + the "Scan or type Tag No and
   * press Enter" box; then Add, Save as Draft, Submit. The issued tag is
   * scanned; whatever the scan reveals (a details overlay, a grid row with a
   * tick, weight inputs) is confirmed / committed before Submit.
   */
  async inhouseRemodelReceiptTagWise({ remodelType, employee, tagNo, scanType = 'Tag Number', entryMode = 'Add Weight', issueFor = 'Employee', addedWeight = 0 }) {
    const what = 'inhouse remodel receipt (tag wise)';
    await this.openTab('/inv/app-receipt-list', /Inhouse Remodel Receipt|Bandini Receipt/i);
    await this.clickVisibleAdd();
    await this.ensureIssueFor(issueFor);
    await this.pick('employeeID', employee, { exact: false }); // "Noah (A222)" on the receipt
    await this.settle(1_000);
    await this.pick('masterDataValueID_BandiniType', remodelType, { exact: true });
    await this.settle(1_000);
    const mode = (await this.selectValue('masterDataValueID_InhouseRemodelReceiptMode').catch(() => '')) || '';
    console.log(`${what}: Receipt Selection Type "${mode}" (locked)`);
    const currentEntry = (await this.selectValue('masterDataValueID_InhouseRemodelReceiptEntryMode').catch(() => '')) || '';
    if (currentEntry.toLowerCase() !== entryMode.toLowerCase()) await this.pick('masterDataValueID_InhouseRemodelReceiptEntryMode', entryMode, { exact: true });
    await this.repickPresetSelect(/Tag Number|RFID/i, scanType, `${what}: scan type`);
    await this.describeForm(what, 'before scan');

    const scan = this.page.locator('input[placeholder*="Tag No" i], input[formcontrolname="scanInput"], input#scanInput, input[placeholder*="Scan" i]').locator('visible=true').first();
    await scan.waitFor({ state: 'visible', timeout: 15_000 });
    const scanned = this.page.waitForResponse((r) => (/Bandini|Remodel|Tag|Scan|Barcode/i.test(r.url()) && r.request().method() !== 'GET') || /GetTag|ByTag|Scan/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
    await scan.fill(String(tagNo));
    await scan.press('Enter');
    const sr = await scanned;
    const scanBody = sr ? await sr.text().catch(() => '') : '';
    console.log(`${what}: scan ${tagNo} -> ${sr ? `${sr.status()} ${sr.url().split('/sioniq/')[1]?.split('?')[0]} ${scanBody.slice(0, 300)}` : 'no scan response'}`);
    await this.waitForIdle();
    await this.settle(2_500);
    const after = await this.describeForm(what, 'after scan');

    // the scan fills an inline "Inhouse Remodel Details" panel (badge = the
    // tag; Group Category / Category / Article / Purity disabled, weights
    // pre-filled, "Add Weight" optional, Weight Reconciliation balanced at 0,
    // Remark) - its own "+ Add" (the LAST enabled Add; the scan-row Add is
    // disabled) stages the item into the receipt grid
    const panel = this.page.locator('h5, h4').filter({ hasText: /Inhouse Remodel Details/i }).first();
    if (!(await panel.isVisible({ timeout: 10_000 }).catch(() => false))) {
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      throw new Error(`${what}: the scan of ${tagNo} opened no Inhouse Remodel Details panel; rows ${JSON.stringify(after.rows)}; toasts ${JSON.stringify(toasts)}; scan ${scanBody.slice(0, 200)}`);
    }
    const badge = ((await this.page.locator('h5, h4').filter({ hasText: /Inhouse Remodel Details/i }).first().locator('xpath=..').innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
    console.log(`${what}: details panel "${badge.slice(0, 120)}"`);
    if (addedWeight) {
      const added = this.page.locator('xpath=//*[normalize-space(text())="Added Weight"]/following::input[1]').locator('visible=true').first();
      if (await added.isVisible({ timeout: 2_000 }).catch(() => false) && await added.isEnabled().catch(() => false)) { await added.fill(String(addedWeight)); await added.blur(); console.log(`${what}: Added Weight -> ${addedWeight}`); }
    }
    const remark = this.page.getByPlaceholder(/Enter Remark/i).locator('visible=true').first();
    if (await remark.isVisible({ timeout: 2_000 }).catch(() => false)) await remark.fill(`Automation inhouse remodel receipt ${tagNo}`).catch(() => {});
    // the button reads "<glyph> Add" (icon text node) - match the text, skip the disabled scan-row Add and "Add Weight"
    const stage = this.page.locator('button:not([disabled])').filter({ hasText: /^[^A-Za-z]*Add\s*$/ }).locator('visible=true');
    const stageBtn = stage.last();
    await stageBtn.scrollIntoViewIfNeeded();
    await stageBtn.click({ timeout: 10_000 });
    await this.waitForIdle();
    await this.settle(2_500);
    const row = this.rowMatcher(tagNo).first();
    if (!(await row.isVisible({ timeout: 15_000 }).catch(() => false))) {
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      const staged = await this.describeForm(what, 'after Add (no row)');
      throw new Error(`${what}: Add did not stage tag ${tagNo} into the receipt grid; rows ${JSON.stringify(staged.rows)}; toasts ${JSON.stringify(toasts)}`);
    }
    console.log(`${what}: staged row "${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 220)}"`);
    const box = row.getByRole('checkbox').first();
    if (await box.count() && !(await box.isChecked().catch(() => true))) { await box.check({ force: true }).catch(() => {}); await this.settle(1_000); }
    await this.describeForm(what, 'before Submit');
    await this.fillReceiptTypeIfOffered({ what });
    const invalid = await this.invalidControls();
    if (invalid.selects.length || invalid.inputs.length) console.log(`${what}: invalid before Submit ${JSON.stringify(invalid)}`);
    // "<glyph> Submit" - an exact role name misses it; "Save as Draft" is excluded by the anchored text
    const submit = this.page.locator('button:not([disabled])').filter({ hasText: /^[^A-Za-z]*Submit\s*$/ }).locator('visible=true').last();
    const body = await this.clickAndCaptureSave(submit);
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /** The receipt list row for a saved number. */
  async verifyReceiptInList(receiptNo) {
    await this.openTab('/inv/app-receipt-list', /Inhouse Remodel Receipt|Bandini Receipt/i);
    // the new series starts at "1" - a substring match would take the TOTALS row, so match the Receipt No CELL exactly
    const row = this.page.getByRole('row').filter({ has: this.page.getByRole('cell', { name: String(receiptNo), exact: true }) }).filter({ hasNotText: /TOTALS/i }).first();
    const seen = await row.isVisible({ timeout: 20_000 }).catch(() => false);
    if (seen) console.log(`inhouse remodel receipt list row: "${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 220)}"`);
    return seen;
  }

  /** The issue list row for a saved number (the list keys rows by "Receipt No"). */
  async verifyIssueInList(issueNo) {
    await this.openTab();
    const search = this.page.getByPlaceholder(/Search/i).locator('visible=true').first();
    if (await search.isVisible({ timeout: 2_000 }).catch(() => false)) {
      await search.fill(String(issueNo));
      // no Enter: it opens the grid's "Create Filter For List" modal over the rows (02-12-2026); the box filters as you type
      await this.closeVisibleDialog().catch(() => {});
      await this.waitForIdle();
      await this.settle(2_000);
    }
    const row = this.rowMatcher(issueNo).first();
    const seen = await row.isVisible({ timeout: 20_000 }).catch(() => false);
    if (seen) console.log(`inhouse remodel list row: "${((await row.innerText()) || '').replace(/\s+/g, ' ').trim().slice(0, 220)}"`);
    return seen;
  }
}

module.exports = { InhouseRemodelPage };
