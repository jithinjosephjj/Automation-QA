const { StockInwardBasePage } = require('./StockInwardBasePage');

/**
 * Sample workflow screens (QA lead recording + live mapping, 31-08-2026):
 *
 *   Sample Issue     /prc/view-samplejobwork-issue  ("Sample" tab)
 *   Sample Receipt   /prc/app-repair-setup          ("Sample" tab, shared with Repair)
 *   Sample Delivery  /sls/app-sample-setup          ("Sample Delivery" tab)
 *
 * Creating a sample-bearing B2B order registers the sample under its OWN
 * SAMPLE NO (e.g. "QAF4VU") - every downstream grid keys rows by it (the
 * delivery grid as "<sampleNo>.1"), NOT by the B2B order receipt no.
 * Capture it with latestSampleNo() right after the order saves.
 */
class SampleWorkflowPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Sample');
  }

  async openTab(route, tabName) {
    await this.goto(route);
    await this.waitForIdle();
    await this.waitForSpinner(); // list pages boot behind the ngx-spinner for 15-20 s on qa
    await this.page.getByRole('tab', { name: tabName }).click({ timeout: 60_000 });
    await this.waitForIdle();
    await this.settle(1_500);
  }

  /** Every tab renders its OWN add button - click the visible one. */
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

  /** Capture the save response for a submit-like button click. */
  async clickAndCaptureSave(button, { pattern = /create|save|submit/i } = {}) {
    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && pattern.test(r.url()) &&
        !/GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Translation/i.test(r.url()),
      { timeout: 120_000 },
    ).catch(() => null);
    const toast = this.watchSaveToast(130_000); // armed with the click
    await button.click();
    const r = await resp;
    if (!r) throw new Error('Submit fired no save request - form silently blocked');
    const body = await r.json().catch(() => null);
    console.log('sample save:', r.status(), r.url().split('/').pop(), JSON.stringify(body).slice(0, 250));
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`Save rejected (HTTP ${r.status()}): ${body ? body.error || '' : ''}`);
    }
    await this.reportSaveToast(`sample ${r.url().split('/').pop()}`, toast);
    return body;
  }

  /** Post-save: preview the print template when offered, then close dialogs. */
  async previewAndClose() {
    this.printPreviewError = null;
    const dialogVisible = await this.printDialog.waitFor({ state: 'visible', timeout: 10_000 })
      .then(() => true).catch(() => false);
    await this.closeVisibleDialog();
    await this.settle(1_000);
  }

  /**
   * The newest sample's SAMPLE NO from the Sample Registration list
   * (newest-first). Creating a sample-bearing B2B order registers the
   * sample under its OWN number (e.g. "QAF4VU") - every downstream grid
   * (issue ledger, receipt, delivery) keys rows by it, NOT by the order no.
   */
  async latestSampleNo() {
    await this.openTab('/sls/app-sample-setup', 'Sample Registration');
    await this.settle(2_500);
    const row = this.page.locator('table tbody tr').first();
    await row.waitFor({ state: 'visible', timeout: 30_000 });
    const text = ((await row.innerText()) || '').replace(/\s+/g, ' ').trim();
    const m = text.match(/^(?:Click to edit\s*)?\d+\s+(\S+)/i);
    const sampleNo = m ? m[1] : '';
    console.log(`latest sample no: ${sampleNo} (row: ${text.slice(0, 100)})`);
    return sampleNo;
  }

  /**
   * Sample Registration (/sls/app-sample-setup, "Sample Registration" tab):
   * register a sample AGAINST an existing B2B order. Pick Sample Ref Type
   * ("B2B Order" - no longer preset since 09-12-2026), Item Type, then the order in the "RC No."
   * TYPEAHEAD (slow server search - open, let it load, then type and wait;
   * verified manually by the QA lead with BB50). The order's rows land in
   * a "Sample Details" grid - check the row, Next, Submit.
   * Returns the registered sample no.
   */
  async registerSample({ orderNo, sampleRefType = 'B2B Order', itemType = 'Metal', sample, stockTagNo, image }) {
    await this.openTab('/sls/app-sample-setup', 'Sample Registration');
    await this.clickVisibleAdd();

    // Sample Ref Type is no longer preset (09-12-2026: opens "Please Select"
    // with B2B Order / B2C Order / Retail Order) - pick it first, it scopes
    // the RC No. list. pickByLabel skips when the value is already set.
    // 16-12-2026: the caption became "Sample Reference Type" (was "Sample Ref Type")
    const refLabel = (await this.page.locator('label:text-is("Sample Reference Type")').count()) ? 'Sample Reference Type' : 'Sample Ref Type';
    await this.pickByLabel(refLabel, sampleRefType, { exact: true });
    await this.settle(1_000);

    await this.pick('itemType', itemType, { exact: true });

    // RC No. typeahead: a fresh panel can show a stale "No items found"
    // while the server search runs - type, WAIT LONG, reopen and retry
    const rc = this.select('receiptNo');
    let picked = false;
    for (let attempt = 1; attempt <= 4 && !picked; attempt++) {
      if (await this.page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) {
        await this.page.keyboard.press('Escape');
        await this.page.waitForTimeout(500);
      }
      await rc.locator('.ng-select-container').click();
      await rc.locator('input[role="combobox"]').fill(orderNo);
      await this.settle(2_000 + attempt * 2_000);
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: orderNo }).first();
      if (await opt.isVisible().catch(() => false)) {
        await opt.click();
        picked = true;
      }
    }
    if (!picked) throw new Error(`RC No. typeahead never offered "${orderNo}"`);
    await this.waitForIdle();
    await this.settle(2_500);

    // checking the order's row in the Sample Details grid opens the SAME
    // "Add Sample" panel as the order flow - Sample Information arrives
    // preset from the order; only "Build Sample Items" needs entry
    await this.checkRow(orderNo);
    await this.settle(2_500);

    if (stockTagNo) {
      await this.fillStockSampleTag(stockTagNo);
    } else {
      await this.fillCustomerSampleItem(sample);
    }

    // demo image via the PANEL's own Add Files control
    if (image) await this.attachFileViaAddFiles(image, { last: true });

    // panel commit: Add Items -> Items Added row -> the panel's Submit
    // closes the panel; the WIZARD then still needs Next -> Submit to save
    // (QA lead, 01-09-2026)
    if (stockTagNo) {
      // a stock tag lands in "Items Added" by itself once loaded ("Loaded from
      // stock tag ... Single-piece tag, so every detail is fixed") - the panel
      // has NO Add Items button then (09-12-2026)
      const row = this.page.locator('h5', { hasText: 'Items Added' }).last()
        .locator('xpath=following::table[1]//tbody/tr').first();
      await row.waitFor({ state: 'visible', timeout: 20_000 });
      console.log(`registration panel: stock tag listed under Items Added (${(await row.innerText()).replace(/\s+/g, ' ').trim().slice(0, 100)})`);
    } else {
      await this.page.getByRole('button', { name: 'Add Items' }).locator('visible=true').last().click();
      const added = this.rowMatcher(sample.article).first();
      await added.waitFor({ state: 'visible', timeout: 20_000 });
      console.log('registration panel: sample listed under Items Added');
    }
    await this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last().click();
    await this.waitForIdle();
    await this.settle(2_500);

    const next = this.page.getByRole('button', { name: 'Next' }).locator('visible=true').last();
    if (await next.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await next.click();
      await this.waitForIdle();
      await this.settle(2_000);
    }
    const body = await this.clickAndCaptureSave(
      this.page.getByRole('button', { name: 'Submit' }).locator('visible=true').last(),
    );
    await this.previewAndClose();
    let sampleNo = (body && body.data && (body.data.receiptNo || body.data.sampleNo || body.data.docNo)) || '';
    if (!sampleNo) sampleNo = await this.latestSampleNo();
    return (sampleNo || '').trim();
  }

  /**
   * Add Sample panel, Sample Type "Stock Sample" (09-12-2026): the item
   * form is replaced by a "Tag Number" box ("Enter a Tag Number - the item
   * details load from stock as soon as a valid tag is entered").
   */
  async fillStockSampleTag(tagNo, { retryMinutes = Number(process.env.STOCK_TAG_RETRY_MIN || 15) } = {}) {
    await this.pick('sampleType', 'Stock Sample', { exact: true });
    await this.settle(1_500);
    const box = this.page
      .locator('label:text-is("Tag Number")').last()
      .locator('xpath=following::input[1]');
    await box.waitFor({ state: 'visible', timeout: 15_000 });

    // 09-12-2026: a tag looked up ~2 min after its barcode answered "Stock
    // record ... not found" (501) while one looked up ~14 min after loaded -
    // re-enter the tag every 60 s for up to retryMinutes before giving up
    const started = Date.now();
    for (let attempt = 1; ; attempt++) {
      const lookup = this.page.waitForResponse((r) => r.request().method() !== 'OPTIONS'
        && /GetStockTagForSample/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
      await this.page.locator('.toast-close-button').locator('visible=true').first().click({ timeout: 500 }).catch(() => {});
      await box.fill('');
      await box.fill(String(tagNo));
      await box.press('Enter');
      const res = await lookup;
      const txt = res ? await res.text().catch(() => '') : '';
      if (res) {
        const sent = res.request().postData() || '';
        console.log(`stock sample: tag lookup #${attempt} ${res.status()} ${res.url().replace(/^.*\/sioniq\//, '')}${sent ? ` sent ${sent.slice(0, 300)}` : ''} -> ${txt.slice(0, 300)}`);
      } else {
        await box.blur();
      }
      await this.waitForIdle();
      await this.settle(2_500);
      const alerts = (await this.page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback').locator('visible=true')
        .allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      if (alerts.length) console.log(`stock sample: alerts after the tag ${JSON.stringify(alerts)}`);
      const refused = alerts.find((a) => /not found|invalid|not available/i.test(a));
      const failed = (res && res.status() >= 400) || refused;
      if (!failed) {
        console.log(`stock sample: tag ${tagNo} loaded after ${Math.round((Date.now() - started) / 1000)} s (attempt ${attempt})`);
        return;
      }
      const notFound = /not found/i.test(`${refused || ''} ${txt}`);
      if (!notFound || Date.now() - started > retryMinutes * 60_000) {
        throw new Error(`Stock Sample: qa refused tag ${tagNo} after ${attempt} attempt(s) / ${Math.round((Date.now() - started) / 1000)} s - ${refused || `GetStockTagForSample ${res && res.status()}`}`);
      }
      console.log(`stock sample: tag ${tagNo} not in stock yet - retrying in 60 s`);
      await this.page.waitForTimeout(60_000);
    }
  }

  async fillCustomerSampleItem(sample) {
    await this.pickByLabel('Group Category', sample.groupCategory || 'Gold', { exact: true }).catch(() => {});
    await this.pickByLabel('Category', sample.category || 'Ring', { exact: true }).catch(() => {});
    await this.pickByLabel('Article', sample.article, { search: true });
    await this.pickByLabel('Purity', sample.purity);
    await this.fillByLabel('No. of Pcs', sample.pieces ?? 1).catch(() => {});
    const gross = this.page.locator('#grossWeight');
    await gross.fill(String(sample.grossWeight));
    await gross.blur();
    const rate = this.page.locator('#rate');
    await rate.fill(String(sample.rate));
    await rate.blur();
    await this.settle(1_500);
  }

  /**
   * Sample Issue, OUTSOURCE mode: Item Type + JobWork Mode + Vendor +
   * Sample Submission Method (control "deilveryMode" [sic]) + received
   * from / contact number, then check the order's grid row, Add Item,
   * Add, Next, Submit.
   */
  async createSampleIssueOutsource(d) {
    return this.createSampleIssue({ ...d, mode: 'Outsource' });
  }

  /** Inhouse variant: Production Unit replaces the Vendor pick. */
  async createSampleIssueInhouse(d) {
    return this.createSampleIssue({ ...d, mode: 'Inhouse' });
  }

  async createSampleIssue({ sampleNo, mode = 'Outsource', itemType = 'Metal', vendor = 'RAJA', productionUnit = 'Cochin', submissionMethod = 'In Person', receivedFrom = 'Raja', contactNumber = '6565455555', usedInProduction, image }) {
    await this.openTab('/prc/view-samplejobwork-issue', 'Sample');
    await this.clickVisibleAdd();

    // "Used In Production" toggle in the Sample Issue section header - a
    // styled checkbox (input#active[formcontrolname=active], real input
    // hidden; drive it via its <label for="active">). Off by default.
    if (usedInProduction !== undefined) {
      const box = this.page.locator('#active');
      const on = await box.isChecked({ timeout: 2_000 }).catch(() => false);
      if (on !== usedInProduction) {
        await this.page.locator('label[for="active"]').click({ timeout: 5_000 })
          .catch(() => box.click({ force: true }));
        await this.page.waitForTimeout(500);
      }
      console.log(`sample issue: Used In Production = ${await box.isChecked({ timeout: 2_000 }).catch(() => '?')}`);
    }

    await this.pick('itemType', itemType, { exact: true });
    await this.pick('jobworkMode', mode, { exact: true });
    if (mode === 'Outsource') {
      await this.pick('vendor', vendor).catch(async () => {
        // the wrapper carries id #vendorControl when the controlname is absent
        await this.page.locator('#vendorControl .ng-select-container').click();
        await this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: vendor }).first().click();
      });
    } else {
      await this.pick('productionUnit', productionUnit, { exact: true }).catch(async () => {
        await this.page.locator('#productionUnit .ng-select-container').click();
        await this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: productionUnit }).first().click();
      });
    }
    await this.pick('deilveryMode', submissionMethod, { exact: true });

    // received-from + contact: two plain textboxes on the form (no ids -
    // the QA lead's recording addresses them positionally, proven live)
    await this.page.getByRole('textbox').first().fill(receivedFrom);
    await this.page.getByRole('textbox').nth(1).fill(contactNumber);
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(sampleNo);
    // "Add Item" opens an Add Item Details panel with the sample pre-listed;
    // its green commit button's accessible name starts with an ICON GLYPH
    // (private-use char, not whitespace) - match by the trailing "Add" only
    await this.page.getByRole('button', { name: 'Add Item' }).click();
    await this.settle(2_000);
    // demo image via the Add Item Details panel's own Add Files control
    if (image) await this.attachFileViaAddFiles(image, { last: true });
    await this.page.getByRole('button', { name: /Add$/ }).last().click();
    await this.settle(1_500);
    await this.page.getByRole('button', { name: 'Next' }).click();
    await this.waitForIdle();

    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Sample Receipt (Repair page, Sample tab): Job Work Mode Outsource ->
   * Vendor Name -> Item Type reveal the pending grid; check the sample's
   * row and Submit Receipt.
   */
  async sampleReceiptOutsource(d) {
    return this.sampleReceipt({ ...d, mode: 'Outsource' });
  }

  /** Inhouse variant: Production Unit (Cochin) replaces the Vendor pick. */
  async sampleReceiptInhouse(d) {
    return this.sampleReceipt({ ...d, mode: 'Inhouse' });
  }

  async sampleReceipt({ sampleNo, mode = 'Outsource', vendor = 'RAJA', productionUnit = 'Cochin', itemType = 'Metal' }) {
    await this.openTab('/prc/app-repair-setup', 'Sample');
    await this.clickVisibleAdd();

    await this.pick('masterDataValueID_JobWorkMode', mode, { exact: true });
    if (mode === 'Outsource') {
      await this.pick('vendorID', vendor);
    } else {
      // the Inhouse mode swaps the vendor for a production-unit select with
      // no known controlname - structurally the select right after Job Work
      // Mode (dump order: mode, [vendor|unit], item type)
      await this.pick('productionUnitID', productionUnit, { exact: true }).catch(async () => {
        const sel = this.page
          .locator('sioniq-ng-select[controlname="masterDataValueID_JobWorkMode"]')
          .locator('xpath=following::ng-select[1]');
        await sel.locator('.ng-select-container').click();
        const opt = this.page
          .locator('.ng-dropdown-panel .ng-option')
          .filter({ hasText: new RegExp(`^\\s*${productionUnit}\\s*$`) })
          .first();
        await opt.waitFor({ state: 'visible', timeout: 15_000 });
        await opt.click();
      });
    }
    await this.pick('masterDataValueID_JewelleryItemType', itemType, { exact: true });
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(sampleNo);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit Receipt' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }

  /**
   * Sample Delivery (/sls/app-sample-setup, "Sample Delivery" tab):
   * B2B Customer -> Item Type -> Dispatch Type ("Our Employee " - option
   * text carries trailing spaces, never match exact) -> employee -> check
   * the sample's row (keyed "<sampleNo>.1") -> Submit.
   */
  async sampleDelivery({ sampleNo, customer = 'Luxurio', itemType = 'Metal', dispatchType = 'Our Employee', employee }) {
    await this.openTab('/sls/app-sample-setup', 'Sample Delivery');
    await this.clickVisibleAdd();

    await this.pick('b2bCustomerID', customer, { exact: true });
    await this.pick('masterDataValueID_JewelleryItemType', itemType, { exact: true });
    await this.pick('masterDataValueID_DispatchType', dispatchType); // NOT exact - trailing spaces
    await this.settle(2_000);

    // the employee select renders after the dispatch type - it is the last
    // still-empty visible select on the form
    const wraps = this.page.locator('sioniq-ng-select').locator('visible=true');
    const n = await wraps.count();
    let picked = false;
    for (let i = n - 1; i >= 0 && !picked; i--) {
      const wrap = wraps.nth(i);
      const val = ((await wrap.locator('.ng-value').first().textContent({ timeout: 2_000 }).catch(() => '')) || '').trim();
      if (val) continue;
      await wrap.locator('ng-select .ng-select-container').first().click();
      // long employee lists are virtual-scrolled - type to filter the option in
      await wrap.locator('input[role="combobox"]').first().fill(employee).catch(() => {});
      await this.settle(1_000);
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: employee }).first();
      if (await opt.isVisible({ timeout: 10_000 }).catch(() => false)) {
        await opt.click();
        picked = true;
      } else {
        await this.page.keyboard.press('Escape');
      }
    }
    if (!picked) throw new Error(`employee "${employee}" not offered in any empty delivery dropdown`);
    await this.waitForIdle();
    await this.settle(2_500);

    await this.checkRow(sampleNo);
    const body = await this.clickAndCaptureSave(this.page.getByRole('button', { name: 'Submit' }));
    await this.previewAndClose();
    return (body && body.data && (body.data.receiptNo || body.data.docNo)) || '';
  }
}

module.exports = { SampleWorkflowPage };
