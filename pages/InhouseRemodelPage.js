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
  async openTab(route = '/inv/app-issue-list') {
    await this.goto(route);
    await this.waitForIdle();
    await this.page.getByRole('tab', { name: /Inhouse Remodel|Bandini/i }).click({ timeout: 60_000 });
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
