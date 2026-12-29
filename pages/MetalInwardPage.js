const { StockInwardBasePage } = require('./StockInwardBasePage');

/**
 * Metal Inward — Procurement > Operations > Stock Inward, Metal tab (the
 * default-active tab). 3-step wizard: Basic Details → Inward Metal Items →
 * Review & Submit.
 *
 * Metal-specific facts:
 * - The vendor list loads only AFTER Sub Transaction Type / Purchase Type are
 *   chosen (GetStockInwardMetalVendors) - select Sub Transaction Type FIRST.
 * - Selecting an Article by search back-fills Group Category and Category.
 * - The editable weight is "Gross Weight With Tare"; Gross / Item / Net
 *   Weight and the money fields below Rate are calculated and disabled.
 */
class MetalInwardPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Metal');

    // field(): the controls, not the app-sioniq-input wrappers that reuse their ids (02-11-2026)
    this.rateFix = this.field('rateFix');
    this.hallmark = this.field('hallmark');
    this.noOfPcs = this.field('noOfPcs');
    this.makingCharges = this.field('makingCharges');
    this.remarks = this.field('remarks');
  }

  /**
   * Step 1 in the field order the app expects: Sub Transaction Type first
   * (it drives the vendor fetch), then BU / types, vendor, purchaser.
   */
  async fillBasicDetails({ subTransactionType, businessUnit, inwardType, purchaseType, vendor, purchaser, invoiceNo, hallmark }) {
    const picked = {};
    const vendorsLoaded = this.page.waitForResponse(
      (r) => r.url().includes('GetStockInwardMetalVendors') && r.status() === 200,
      { timeout: 30_000 },
    );

    picked.subTransactionType = await this.pick('subTransactionType', subTransactionType);
    picked.businessUnit = await this.pick('businessUnit', businessUnit);
    picked.inwardType = await this.pick('inwardType', inwardType);
    picked.purchaseType = await this.pick('purchaseType', purchaseType);

    await vendorsLoaded;
    picked.vendor = await this.pick('vendor', vendor);
    picked.purchaser = await this.pick('purchaser', purchaser, { closePanel: true });

    if (invoiceNo) await this.invoiceNo.fill(invoiceNo);
    if (hallmark !== undefined) await this.setCheckbox('hallmark', hallmark);
    return picked;
  }

  /**
   * Step 1 for the JOBWORK RETURN flow (Order-to-Lot chain, QA lead
   * recording 31-08-2026): Sub Transaction Type "Jobwork" + Inward Type
   * "Order" receive the goods of an outsourced job work back into stock.
   */
  async fillJobworkBasicDetails({ businessUnit = 'Cochin', vendor = 'RAJA', inwardType = 'Order', invoiceNo, invoiceDate } = {}) {
    await this.pick('subTransactionType', 'Jobwork');
    await this.pick('businessUnit', businessUnit, { exact: true });
    // Inward Type auto-populates for Jobwork ("Order", 18-11-2026) and the app
    // locks the control - a pick on the disabled dropdown finds no options and
    // throws. Read what the app landed on; pick only when the control is still
    // open and empty (older builds).
    await this.settle(1_500); // the auto-fill lands after the sub type pick
    const inwardHost = this.select('inwardType');
    const locked = (await inwardHost.locator('input[role="combobox"]').isDisabled().catch(() => false))
      || (await inwardHost.evaluate((el) => el.classList.contains('ng-select-disabled')).catch(() => false));
    const landed = await this.selectValue('inwardType');
    if (locked || landed) {
      console.log(`jobwork inward: Inward Type auto-populated "${landed}"${locked ? ' (locked)' : ''} - not picking`);
    } else {
      // "Order" for jobworks raised from an order; "Direct" for direct jobworks
      await this.pick('inwardType', inwardType, { exact: true });
    }
    await this.pick('purchaseType', 'Direct', { exact: true });
    await this.settle(2_000); // vendor list refetches per the types
    await this.pick('vendor', vendor);
    if (invoiceNo) await this.invoiceNo.fill(invoiceNo);
    if (invoiceDate) {
      await this.invoiceDate.fill(invoiceDate);
      await this.invoiceDate.blur();
      await this.page.keyboard.press('Escape'); // close the date-picker popup
    }
  }

  /**
   * Step 2 for the jobwork flow: ONE pick does it all - selecting the Job
   * Work Item No (e.g. "PP84.001") auto-fills entry mode, reference type,
   * the whole article hierarchy, purity, weights and making data from the
   * issued order. Add Item then clears the form (that reset is the proof
   * the row was accepted - Add Item is a silent no-op on invalid forms).
   */
  async addJobworkItem(jobWorkItemNo) {
    await this.pick('jobWorkItemNo', jobWorkItemNo);
    await this.settle(2_500); // let the auto-fill settle
    const article = await this.selectValue('article');
    console.log(`jobwork item ${jobWorkItemNo} auto-filled article: ${article}`);
    // mandatory custom description dropdowns (app change, Sept 2026) block
    // Add Item silently on this form too
    await this.fillMandatoryEmptySelects();
    for (let attempt = 1; attempt <= 2; attempt++) {
      await this.waitForIdle();
      await this.addItemBtn.click();
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        if (!(await this.selectValue('jobWorkItemNo'))) {
          await this.fillRateAfterAdd(); // the per-metal pure rate strip renders after Add Item (UI change 23/24-09-2026)
          return article;
        }
        await this.page.waitForTimeout(500);
      }
      console.log(`jobwork Add Item: form did not reset (attempt ${attempt}) - invalid: ${JSON.stringify(await this.invalidControls())}`);
      await this.fillMandatoryEmptySelects();
    }
    throw new Error(`Add Item never registered - "${jobWorkItemNo}" still selected in the form`);
  }

  /**
   * Step 2 for the GOODS RECEIPT flow (logistics chain, QA lead screenshots
   * 03-09-2026): purchase type "Goods Receipt" adds a Goods Receipt select
   * on the items step; picking the GR back-fills weights (gross-with-tare
   * from the receipt). The rest is picked/filled only where still empty.
   */
  async fillItemFromGoodsReceipt({ goodsReceiptNo, entryMode = 'SINGLE TAG', referenceType = 'Combination', article = 'Tendulkar', purity = '91.60', noOfPcs, grossWeightWithTare, makingType = 'Direct', makingCharges = 1200 }) {
    await this.pickByLabel('Goods Receipt', this.shortCore(goodsReceiptNo))
      .catch(() => this.pick('goodsReceipt', this.shortCore(goodsReceiptNo)));
    await this.settle(2_500);

    // the GR pick does NOT auto-fill the item (unlike the jobwork one-pick):
    // entry data and the gross-with-tare weight are entered manually; rate
    // computes after the article/purity picks; making charges defaults 1200
    if (!(await this.selectValue('entryMode'))) await this.pick('entryMode', entryMode);
    if (!(await this.selectValue('referenceType'))) await this.pick('referenceType', referenceType);
    if (!(await this.selectValue('article'))) await this.pick('article', article, { search: true });
    if (!(await this.selectValue('purity'))) await this.pick('purity', purity);
    // the box shows "0" when empty - a truthy string - so compare numerically
    // (26-09-2026: "0" was taken as filled and the inward saved 0 pieces)
    if (noOfPcs !== undefined && !Number(await this.noOfPcs.inputValue().catch(() => 0))) await this.noOfPcs.fill(String(noOfPcs));
    const gwt = this.inputByLabel('Gross Weight With Tare');
    if (grossWeightWithTare !== undefined && !Number(await gwt.inputValue({ timeout: 2_000 }).catch(() => 0))) {
      await this.fillByLabel('Gross Weight With Tare', grossWeightWithTare);
    }
    if (!(await this.selectValue('makingType').catch(() => 'skip'))) {
      await this.pick('makingType', makingType).catch(() => {});
    }
    const mc = await this.makingCharges.inputValue({ timeout: 2_000 }).catch(() => 'skip');
    if (makingCharges !== undefined && !mc) {
      await this.makingCharges.fill(String(makingCharges));
      await this.makingCharges.blur();
    }
    await this.settle(2_000);
    // mandatory custom description dropdowns (Sept 2026): Add Item is a
    // silent no-op while any is empty - same as fillItem (26-09-2026: the GR
    // path skipped them and the retry then refilled a reset form with junk)
    await this.fillMandatoryEmptySelects();
    console.log('GR item state: article', await this.selectValue('article').catch(() => ''),
      '| gross with tare', await gwt.inputValue({ timeout: 2_000 }).catch(() => '?'),
      '| making charges', mc);
  }

  /** Distinctive middle segment of a composed doc no (series permute). */
  shortCore(docNo) {
    const s = String(docNo).replace(/w?june/gi, '').replace(/d4\d{4}\/\d{4}/gi, '');
    return s.split(/[^A-Za-z0-9]+/).filter(Boolean)[0] || String(docNo);
  }

  /**
   * Item entry on step 2. Auto-populated fields (Wastage, Making) are left
   * alone. Selecting an Article by search back-fills Group Category and
   * Category on its own, so the cascade fields are optional.
   */
  async fillItem({ entryMode, referenceType, groupCategory, category, article, purity, noOfPcs, grossWeightWithTare, rate }) {
    await this.pick('entryMode', entryMode);
    await this.pick('referenceType', referenceType);
    if (groupCategory) await this.pick('groupCategory', groupCategory);
    if (category) await this.pick('category', category);
    await this.pick('article', article, { search: true });
    await this.pick('purity', purity);

    await this.noOfPcs.fill(String(noOfPcs));
    await this.fillByLabel('Gross Weight With Tare', grossWeightWithTare);
    // Rate exists on the Invoice item form only - the GRN form has NO Rate
    // field (goods are received unpriced), so callers omit it there.
    if (rate !== undefined) {
      // Since 23-09-2026 the item form carries NO Rate field - the rate goes in
      // after Add Item (fillRateAfterAdd) or on the review step's Pure Rate. The
      // old 30 s wait for a "Rate" label burnt 30.1 s on EVERY metal inward right
      // before the description selects (trace, 20-11-2026). Wait for the Costing
      // block to render instead, then look for a Rate label only briefly.
      await this.page.getByText(/^\s*Making Charges\s*$/).last().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {});
      const rateLabel = this.page.locator('label:text-is("Rate")').last();
      if (await rateLabel.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await this.fillByLabel('Rate', rate);
      } else {
        console.log("metal inward: no Rate input on this item form - entered after Add Item (or the review step's Pure Rate)");
      }
      this.lastItemRate = rate; // fillRateAfterAdd / the review step's Pure Rate fall back to it
    }
    // mandatory custom description dropdowns (app change, Sept 2026): Add Item
    // silently does nothing while any of them is empty
    await this.fillMandatoryEmptySelects();
  }

  /**
   * "Add Stone Details" dialog of the item form (Gemstones, the orange "+"):
   * adds each stone / diamond to the metal item, BEFORE Add Item. The article
   * list holds only what the VENDOR's stone rate list has (29-12-2026: RAJA =
   * Black Diamond only, Celestia = Topaz Blue, Black Diamond and more); the
   * pick fills group / category / attributes and the rate. Diamonds land in
   * the left table, other stones in the right one. Nothing is sent to the
   * server until the inward itself is submitted. Returns the added rows.
   */
  async addStones(stones) {
    await this.page.locator('button[data-role="stone-weight"]').click();
    const dlg = this.page.locator('[role="dialog"], .modal, ngb-modal-window, .offcanvas').filter({ hasText: 'Add Stone Details' }).locator('visible=true').last();
    await dlg.waitFor({ state: 'visible', timeout: 60_000 });
    await this.settle(2_500);
    const rows = [];
    for (const { article, uom = 'Gram', pcs = 1, weight, rate } of stones) {
      await this.pick('stoneArticle', article, { search: true });
      await this.pick('uom', uom, { exact: true });
      await dlg.locator('input#stonePcs').fill(String(pcs));
      // the weight and rate boxes carry no id: they follow the "Weight Less" tick
      const boxes = dlg.locator('xpath=.//input[@id="weightLess"]/following::input[not(@type="checkbox") and not(@role="combobox")]').locator('visible=true');
      await boxes.first().fill(String(weight));
      await boxes.first().blur();
      if (rate !== undefined && await boxes.nth(1).isEnabled().catch(() => false)) {
        await boxes.nth(1).fill(String(rate));
        await boxes.nth(1).blur();
      }
      await this.fillMandatoryEmptySelects({ skip: /^(article|stoneGroup|stoneCategory|stoneSubCategory)$/ });
      await this.settle(1_200);
      const row = dlg.locator('table tbody tr').filter({ hasText: article });
      const before = await row.count();
      await dlg.locator('button.add-btn').click();
      await row.nth(before).waitFor({ state: 'visible', timeout: 15_000 }).catch(async () => {
        const alerts = (await this.page.getByRole('alert').allTextContents()).map((t) => t.trim()).filter(Boolean);
        throw new Error(`stone "${article}" was not added to the item - alerts ${JSON.stringify(alerts)}, invalid ${JSON.stringify(await this.invalidControls())}`);
      });
      const text = (await row.nth(before).innerText()).replace(/\s+/g, ' ').trim();
      console.log(`metal inward stone added: ${text}`);
      rows.push(text);
      await this.settle(1_000);
    }
    await this.page.screenshot({ path: 'logs/metal-inward-stones.png' }).catch(() => {});
    await dlg.locator('button.close-btn').click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 });
    await this.settle(1_500);
    return rows;
  }

  /**
   * "Add Component Details" dialog of the item form (Component Weight "+"),
   * BEFORE Add Item. The article pick fills the group chain, wastage, making
   * type and charges; Pcs and Gross Weight (grams) are typed. Returns the
   * added summary rows (29-12-2026).
   */
  async addComponents(components) {
    await this.page.locator('button[data-role="component-weight"]').click();
    const dlg = this.page.locator('[role="dialog"], .modal, ngb-modal-window, .offcanvas').filter({ hasText: 'Add Component Details' }).locator('visible=true').last();
    await dlg.waitFor({ state: 'visible', timeout: 60_000 });
    await this.settle(2_500);
    const rows = [];
    for (const { article, purity = '91.60', pcs = 1, grossWeight } of components) {
      await this.pick('componentArticle', article, { search: true });
      await this.pick('componentPurity', purity);
      await dlg.locator('input#componentNoOfPcs').fill(String(pcs));
      const gross = dlg.locator('xpath=.//input[@id="componentNoOfPcs"]/following::input[not(@type="checkbox") and not(@role="combobox")]').locator('visible=true').first();
      await gross.fill(String(grossWeight));
      await gross.blur();
      await this.fillMandatoryEmptySelects({ skip: /^(article|component)/ });
      await this.settle(1_200);
      const row = dlg.locator('table tbody tr').filter({ hasText: article });
      const before = await row.count();
      await dlg.locator('button.add-btn').click();
      await row.nth(before).waitFor({ state: 'visible', timeout: 15_000 }).catch(async () => {
        await this.page.screenshot({ path: 'logs/metal-inward-component-refused.png' }).catch(() => {});
        const alerts = (await this.page.getByRole('alert').allTextContents()).map((t) => t.trim()).filter(Boolean);
        throw new Error(`component "${article}" was not added to the item - alerts ${JSON.stringify(alerts)}, invalid ${JSON.stringify(await this.invalidControls())}`);
      });
      const text = (await row.nth(before).innerText()).replace(/\s+/g, ' ').trim();
      console.log(`metal inward component added: ${text}`);
      rows.push(text);
      await this.settle(1_000);
    }
    await this.page.screenshot({ path: 'logs/metal-inward-components.png' }).catch(() => {});
    await dlg.locator('button.close-btn').click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 });
    await this.settle(1_500);
    return rows;
  }
}

module.exports = { MetalInwardPage };
