const { BasePage } = require('./BasePage');
const { T } = require('../utils/timeouts');
const { DEMO_FILES } = require('../utils/demo-files');

/**
 * Shared machinery for the Stock Inward wizards (Metal / Brand / Stone tabs
 * of /prc/stock-inward-setup). Everything here was harvested live from
 * qa.sioniq.com.
 *
 * DOM facts:
 * - Form dropdowns are <sioniq-ng-select controlname="..."> wrappers around
 *   ng-select; controlname is the stable hook (the inner ng-select has
 *   id="undefined"). Dropdown panels are appended to <body>.
 * - The Add button on the list view is icon-only (i.ri-add-fill).
 * - Purchaser is a MULTI-select: close its panel with Escape after picking
 *   or it swallows the next click.
 * - Checkboxes hide behind <label class="invisible-click">; click the label.
 * - Number/weight inputs mostly carry no ids - reach them via their <label>.
 * - Submitting opens a Print dialog carrying the generated voucher number
 *   with (F4) Preview / (F9) Print actions; it does NOT return to the list.
 */
/** The pure (per-metal) rate the inward wizards enter wherever the app asks for it (QA lead, 24-09-2026). */
const PURE_RATE = 15000;

class StockInwardBasePage extends BasePage {
  get pureRate() { return this._pureRate ?? PURE_RATE; }
  set pureRate(v) { this._pureRate = v; }

  /**
   * @param {import('@playwright/test').Page} page
   * @param {string} tabName 'Metal' | 'Brand' | 'Stone'
   */
  constructor(page, tabName) {
    super(page);
    this.tabName = tabName;

    // --- list view ---
    this.tab = page.getByRole('tab', { name: tabName });
    this.addBtn = page.locator('button:has(i.ri-add-fill)').first();

    // --- wizard chrome ---
    this.nextBtn = page.getByRole('button', { name: 'Next' });
    this.previousBtn = page.getByRole('button', { name: 'Previous' });
    this.submitBtn = page.getByRole('button', { name: 'Submit' });
    this.addItemBtn = page.getByRole('button', { name: 'Add Item' });

    // --- shared step-1 fields ---
    this.invoiceNo = this.field('invoiceNo');
    this.invoiceDate = this.field('invoiceDate');
    this.creditDays = this.field('creditDays');
    this.dueDate = this.field('dueDate');

    this.summaryPanel = page.locator('[class*=summary]').first();
    this.gridRows = page.locator('table tbody tr');

    // --- post-submit Print dialog ---
    this.printDialog = page.locator('[role="dialog"], .modal').filter({ hasText: 'Voucher Number' });
    this.previewBtn = page.getByRole('button', { name: 'Preview' });
    this.printBtn = page.getByRole('button', { name: /\(F9\) Print/ });
  }

  /**
   * An input / textarea by id. Since 02-11-2026 the item form renders its
   * number boxes as <app-sioniq-input id="noOfPcs"> WRAPPING an <input
   * id="noOfPcs"> - the same id twice, so a bare '#noOfPcs' is a strict-mode
   * violation (TC-HLM-01). Scope to the control itself, inside or outside a
   * wrapper that reuses the id.
   */
  field(id) {
    // :not([role="combobox"]) skips an ng-select search box living inside the
    // same wrapper (Users > Mobile Number has a country-code select before
    // the number input, 11-11-2026 - the bare "#X input" picked that first).
    return this.page.locator(`input#${id}, textarea#${id}, #${id} input:not([role="combobox"]), #${id} textarea`).first();
  }

  async open() {
    await this.goto('/prc/stock-inward-setup');
    // the list can sit behind the spinner for >30 s on a slow qa (23-10-2026:
    // TC-RET-06 failed its post-save list check that way after a good save)
    await this.addBtn.waitFor({ state: 'visible', timeout: T(60_000) });
  }

  /** Wait out the transparent ngx-spinner overlay that swallows clicks. */
  async waitForSpinner() {
    await this.page
      .locator('.ngx-spinner-overlay')
      .last()
      .waitFor({ state: 'hidden', timeout: T(60_000) })
      .catch(() => {});
  }

  /** Switch to this page's tab (Metal is the default-active one). */
  async selectTab() {
    await this.waitForSpinner();
    await this.tab.click();
    await this.waitForIdle();
  }

  async openAddWizard() {
    await this.waitForSpinner();
    await this.addBtn.click({ timeout: T(60_000) });
    // inwardType is the one dropdown all three wizards share (Stone has no
    // subTransactionType) - its visibility marks the wizard as ready.
    await this.select('inwardType').waitFor({ state: 'visible', timeout: T(30_000) });
  }

  /**
   * The ng-select inside a <sioniq-ng-select controlname="..."> wrapper - or
   * a raw <ng-select formcontrolname="..."> (the barcode form's Counter,
   * 01-10-2026: invalidControls() reported "counterID" but the wrapper-only
   * locator never found it, so the fill was skipped and Submit stayed blocked).
   */
  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`)
      .first();
  }

  /** Currently selected label of a wizard dropdown ('' when empty). */
  async selectValue(controlname) {
    // The .ng-value node can detach between count() and textContent() while
    // ng-select re-renders after an upstream pick (TC-OLG-03 10-10-2026,
    // TC-JW-DOL-02 14-10 / 22-10: textContent waited its full 15 s on a
    // detached node). Bounded read, re-resolved on a miss.
    for (let attempt = 0; attempt < 3; attempt++) {
      const v = this.select(controlname).locator('.ng-value');
      if (!(await v.count())) return '';
      const t = await v.first().textContent({ timeout: 2_000 }).catch(() => null);
      if (t !== null) return (t || '').trim();
      await this.page.waitForTimeout(300);
    }
    return '';
  }

  /**
   * The option nodes of the panel belonging to `host` (an ng-select). Waits
   * for ANY panel to attach - fast - instead of timing out on an inline panel
   * this app almost never renders (that wait cost 1.5 s on every pick). An
   * inline panel, when present, is preferred over the page-level one.
   */
  async panelOptions(host) {
    await this.page.locator('.ng-dropdown-panel').last().waitFor({ state: 'attached', timeout: 3_000 }).catch(() => {});
    const inline = host.locator('.ng-dropdown-panel');
    return (await inline.count()) ? inline.locator('.ng-option') : this.page.locator('.ng-dropdown-panel .ng-option');
  }

  /**
   * Did the pick land? ng-select echoes the chosen label in .ng-value-label.
   * A click on an option of a panel that was re-rendering (cascade from an
   * upstream pick) can leave the control empty - the caller then retries.
   */
  async valueLanded(host, pattern, timeout = 3_000) {
    // .ng-value is what this app renders (custom label templates, so there is
    // no .ng-value-label); strip the clear glyph before matching
    const deadline = Date.now() + timeout;
    do {
      const texts = await host.locator('.ng-value').allTextContents().catch(() => []);
      if (texts.some((t) => pattern.test(t.replace(/×/g, '').trim()))) return true;
      await this.page.waitForTimeout(150);
    } while (Date.now() < deadline);
    return false;
  }

  /**
   * A pick can be undone by the form itself: an upstream select's follow-up
   * requests (article -> purity list, inward type -> vendor list) re-render
   * downstream controls and clear their value, sometimes a full second after
   * the click. Wait the cascade out - longer for server-searched picks, which
   * always cascade - then confirm the value is still there.
   */
  async survivesCascade(host, pattern, search) {
    if (search) await this.settle(3_000, { grace: 800, quiet: 1_000 });
    else await this.settle(1_000, { grace: 250, quiet: 400 });
    return this.valueLanded(host, pattern, 500);
  }

  /**
   * Open a wizard dropdown, pick an option, return the full option list for
   * assertions. search types into the combobox first (server-filtered lists
   * like Article). closePanel is required after multi-selects (purchaser).
   */
  async pick(controlname, optionText, { closePanel = false, search = false, exact = false } = {}) {
    const host = this.select(controlname);
    // exact avoids substring traps: "Sioniq QA" must not match "Sioniq QA1".
    const pattern = optionPattern(optionText, exact);

    // ng-select renders whatever the list held at open time - including an
    // empty panel or a stale "No items found" - and does not refresh until
    // reopened. Lists load asynchronously (vendors, server-filtered articles),
    // so close and reopen until the option is actually there.
    let all = [];
    let clickedButEmpty = 0;
    for (let attempt = 1; attempt <= 4; attempt++) {
      await this.closeStalePanels();
      // 16-12-2026 (TC-B2B-SRT-02): a slow qa request kept the ngx-spinner
      // overlay over the lot item panel for more than 15 s and the default click
      // timeout ran out on the Employee select - wait the overlay out first.
      await this.page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
      await host.locator('.ng-select-container').click({ timeout: 60_000 });
      if (search || attempt >= 2) {
        // attempt >= 2: the list may be virtual-scrolled past the option -
        // typing filters it into the rendered window
        await this.typeToFilter(host, optionText);
      }
      // scope to THIS control's own panel: the reworked B2B order form keeps
      // other dropdowns' panels in the DOM, so a page-global .first() can land
      // on a hidden stale panel's option and never see it become visible.
      // Fall back to the page-level panel for appendTo-body selects.
      const options = await this.panelOptions(host);
      const wanted = options.filter({ hasText: pattern });
      const found = await wanted.first().waitFor({ state: 'visible', timeout: attempt * 5_000 })
        .then(() => true).catch(() => false);
      all = (await options.allTextContents()).map((s) => s.trim());
      if (found) {
        // The option node can keep detaching while the list re-renders after
        // an upstream pick - a failed click just means try the loop again.
        const clicked = await wanted.first().click({ timeout: 10_000 })
          .then(() => true).catch(() => false);
        if (clicked) {
          if (closePanel) await this.page.keyboard.press('Escape');
          if (await this.valueLanded(host, pattern)) {
            if (await this.survivesCascade(host, pattern, search)) return all;
            console.log(`pick ${controlname}: "${optionText}" was cleared by a cascade (attempt ${attempt}) - picking again`);
            continue;
          }
          clickedButEmpty++;
          console.log(`pick ${controlname}: "${optionText}" clicked but the value did not land (attempt ${attempt}) - retrying`);
        }
      }
      await this.page.keyboard.press('Escape');
    }
    if (clickedButEmpty === 4) {
      // every attempt clicked the option; the control just never echoed the
      // label - keep the old (unverified) behaviour rather than fail here
      console.log(`pick ${controlname}: value echo never confirmed for "${optionText}" - continuing`);
      return all;
    }
    throw new Error(
      `Option "${optionText}" never appeared in ${this.tabName} wizard dropdown "${controlname}". Last option list: ${JSON.stringify(all)}`,
    );
  }

  /**
   * Close every ng-select panel left open on the page. The reworked B2B order
   * form (Sept 2026) no longer closes a dropdown's panel after selection or on
   * outside click, so stale panels pile up, float over other controls and
   * hijack page-global option lookups. Escape only closes the focused select;
   * clicking a stuck panel's own container toggles it shut regardless of focus.
   */
  /**
   * Type into an open ng-select's search box so a virtual-scrolled / server-
   * filtered list renders the wanted option. ng-select filters by substring,
   * so a wanted text whose spacing differs from the master value ("Test 2"
   * vs "Test2") filters EVERYTHING out ("No items found"): fall back to the
   * text without spaces, then to its first word, until the panel lists
   * something.
   */
  async typeToFilter(host, optionText) {
    const text = String(optionText).trim();
    const candidates = [...new Set([text, text.replace(/\s+/g, ''), text.split(/\s+/)[0]])].filter(Boolean);
    const box = host.locator('input[role="combobox"]');
    for (const [i, typed] of candidates.entries()) {
      await box.fill(typed).catch(() => {});
      await this.settle(2_000); // server-side filter debounce
      // the "No items found" row is itself an .ng-option (disabled) - not a hit
      const listed = (await this.panelOptions(host)).filter({ hasNotText: /No items found/i });
      if (await listed.count().catch(() => 0)) return;
      if (i < candidates.length - 1) console.log(`typeToFilter: "${typed}" lists nothing - trying "${candidates[i + 1]}"`);
    }
  }
  async closeStalePanels() {
    const open = this.page.locator('ng-select.ng-select-opened');
    for (let i = 0; i < 6; i++) {
      if (!(await open.count())) break;
      await open.first().locator('.ng-select-container').click({ timeout: 2_000 }).catch(() => {});
      await this.page.keyboard.press('Escape');
      await this.page.waitForTimeout(200);
    }
  }

  /**
   * "Select Offer" popup (estimation at Cochin 31-12-2026, retail invoice at Kakkanad 01-01-2027): opens by itself a few seconds after
   * the scan when the location has promotional offers that cannot be combined, and
   * hides Add Item until Apply. Keeps the offer the app marks Default. Returns
   * true when a popup was answered.
   */
  async applyDefaultOfferIfAsked() {
    const title = this.page.getByText(/^\s*Select Offer\s*$/).locator('visible=true').first();
    if (!(await title.isVisible().catch(() => false))) return false;
    const picked = await this.page.locator('input[type="radio"]:checked').locator('visible=true').count();
    if (!picked) await this.page.getByText('Default', { exact: true }).locator('visible=true').first().click({ timeout: T(5_000) });
    await this.page.getByRole('button', { name: /^\s*Apply\s*$/ }).locator('visible=true').last().click({ timeout: T(10_000) });
    await title.waitFor({ state: 'hidden', timeout: T(10_000) });
    console.log(`${this.tabName || 'estimation'}: "Select Offer" popup - default offer applied`);
    await this.waitForIdle();
    await this.settle(1_500);
    return true;
  }

  /**
   * pick() variant addressing the dropdown by its LABEL text instead of a
   * controlname - for screens whose sioniq-ng-selects carry no controlname
   * or duplicate ones. Same open/retry/stale-panel semantics as pick().
   */
  async pickByLabel(labelText, optionText, { closePanel = false, search = false, exact = false } = {}) {
    // the first ng-select AFTER the label in document order - precise for
    // form layouts, immune to ancestor containers matching the label too
    const wrapper = this.page
      .locator(`label:text-is("${labelText}")`)
      .last()
      .locator('xpath=following::ng-select[1]');
    const pattern = optionPattern(optionText, exact);
    // already showing the wanted value (a pre-filled / defaulted select): opening
    // the panel would only hide the selected row - nothing to pick
    if (await this.valueLanded(wrapper, pattern, 300)) {
      console.log(`pickByLabel ${labelText}: "${optionText}" already selected - not picking`);
      return;
    }
    let clickedButEmpty = 0;
    for (let attempt = 1; attempt <= 4; attempt++) {
      await this.closeStalePanels();
      await wrapper.locator('.ng-select-container').click();
      if (search || attempt >= 2) {
        // attempt >= 2: virtual-scrolled list - type to bring the option in
        await this.typeToFilter(wrapper, optionText);
      }
      // same stale-panel trap as pick(): scope to this select's own panel
      const options = await this.panelOptions(wrapper);
      const wanted = options.filter({ hasText: pattern });
      const found = await wanted.first().waitFor({ state: 'visible', timeout: attempt * 5_000 })
        .then(() => true).catch(() => false);
      if (found && (await wanted.first().click({ timeout: 10_000 }).then(() => true).catch(() => false))) {
        if (closePanel) await this.page.keyboard.press('Escape');
        if (await this.valueLanded(wrapper, pattern)) {
          if (await this.survivesCascade(wrapper, pattern, search)) return;
          console.log(`pickByLabel ${labelText}: "${optionText}" was cleared by a cascade (attempt ${attempt}) - picking again`);
          continue;
        }
        clickedButEmpty++;
        console.log(`pickByLabel ${labelText}: "${optionText}" clicked but the value did not land (attempt ${attempt}) - retrying`);
      }
      await this.page.keyboard.press('Escape');
    }
    if (clickedButEmpty === 4) {
      console.log(`pickByLabel ${labelText}: value echo never confirmed for "${optionText}" - continuing`);
      return;
    }
    throw new Error(`Option "${optionText}" never appeared in dropdown labeled "${labelText}"`);
  }

  /**
   * Multi-select helper: click the panel's own "Select all" row. Option
   * lists load from slow MasterData calls and a panel opened too early stays
   * empty until reopened - so close and reopen with growing patience.
   */
  async selectAllOptions(controlname) {
    const selectAll = this.page.locator('.ng-dropdown-panel').getByText(/Select all/i).first();
    for (let attempt = 1; attempt <= 4; attempt++) {
      await this.select(controlname).locator('.ng-select-container').click();
      const found = await selectAll
        .waitFor({ state: 'visible', timeout: attempt * 10_000 })
        .then(() => true)
        .catch(() => false);
      if (found) {
        await selectAll.click();
        await this.page.keyboard.press('Escape');
        return;
      }
      await this.page.keyboard.press('Escape');
    }
    throw new Error(`"${controlname}" panel never showed its "Select all" row`);
  }

  /**
   * Input reached through its <label> text. Exact match by default so 'Rate'
   * never grabs the 'Rate Fix' container; pass exact: false for labels that
   * embed extra markup, like "MRP (Reduce Tax)" reached via 'MRP'.
   */
  inputByLabel(labelText, { exact = true } = {}) {
    const label = exact
      ? this.page.locator(`label:text-is("${labelText}")`)
      : this.page.locator('label', { hasText: labelText });
    return this.page
      .locator('div.grid, div.form-group')
      .filter({ has: label })
      .last()
      .locator('input:not([type=checkbox])')
      .first();
  }

  /** Numeric value of a labeled field (calculated fields included). */
  async numberOf(labelText, opts) {
    const raw = await this.inputByLabel(labelText, opts).inputValue();
    return Number(String(raw).replace(/,/g, '') || 0);
  }

  async fillByLabel(labelText, value, opts) {
    const input = this.inputByLabel(labelText, opts);
    await input.fill(String(value));
    await input.blur();
  }

  /** Checkboxes hide behind label.invisible-click; the input never gets the click. */
  async setCheckbox(id, checked = true) {
    const box = this.page.locator(`input#${id}, #${id} input[type="checkbox"]`).first();
    if ((await box.isChecked()) !== checked) {
      await this.page.locator(`label.invisible-click[for="${id}"]`).click();
    }
  }

  /**
   * Submit the wizard and return the API response for assertion.
   * The save endpoints differ per screen (StockInwardMetal, AlloyInward, ...)
   * but all contain "Inward"; override submitApiPattern to narrow it.
   */
  /**
   * Arm a watcher for the post-save SUCCESS TOAST ("Saved successfully!").
   * Must be armed BEFORE the save click - toasts auto-dismiss within seconds,
   * so checking after long post-save waits produces false misses.
   */
  watchSaveToast(timeout = T(15_000)) {
    const toast = this.page.getByText(/saved successfully/i).first()
      .or(this.page.locator('.toast-success, .p-toast-message-success, ngb-toast.bg-success').first());
    return toast.first().waitFor({ state: 'visible', timeout }).then(() => true).catch(() => false);
  }

  /**
   * Await an armed toast watcher and REPORT a miss: the API save succeeded
   * but the UI showed no success validation - that is a UI DEFECT (QA lead,
   * 16-09-2026). Logged with a TOAST-BUG prefix and appended to
   * toast-misses.jsonl for the run report. Never fails the flow - the record
   * IS saved.
   */
  async reportSaveToast(what, watcher, grace = T(8_000)) {
    // the watcher was armed at click time; give it a bounded grace window
    // after the save instead of waiting out its full timeout on a miss.
    // Load-scaled (T): under 4 lanes on 29-09-2026 the UI rendered the toast
    // more than 8 s after the API response and 42 saves were logged as
    // TOAST-BUG although the toast does appear (QA lead's manual M420).
    const shown = await Promise.race([
      watcher,
      new Promise((res) => setTimeout(() => res(false), grace)),
    ]);
    if (shown) {
      console.log(`toast: success validation shown after ${what}`);
      return true;
    }
    console.log(`TOAST-BUG: NO success-validation toast after "${what}" - the record SAVED (API success) but the UI gave no confirmation. Raise as a defect.`);
    try {
      const fs = require('fs');
      const path = require('path');
      fs.appendFileSync(path.join(process.cwd(), 'toast-misses.jsonl'),
        `${JSON.stringify({ when: new Date().toISOString(), action: what, url: this.page.url() })}\n`);
    } catch (e) { /* reporting must never break the flow */ }
    return false;
  }

  /**
   * Env-configured MANDATORY custom dropdowns (Kakkanad shows description
   * selects on the item step, 18-09-2026) block Add Item silently while
   * empty. Fill every still-empty select the form marks invalid with its
   * first offered option - locations without such fields are a no-op.
   * skip: a RegExp on the wrapper's controlname - matching selects are left
   * alone (e.g. the barcode Counter, which has its own rules).
   */
  async fillMandatoryEmptySelects({ skip } = {}) {
    // the invalid list SHRINKS as selects get filled, so always take the
    // first still-invalid one instead of indexing a snapshot
    const invalid = this.page
      .locator('sioniq-ng-select')
      .filter({ has: this.page.locator('ng-select.ng-invalid') })
      .locator('visible=true');
    for (let round = 0; round < 8; round++) {
      const n = await invalid.count();
      let picked = false;
      for (let i = 0; i < n && !picked; i++) {
        const wrap = invalid.nth(i);
        if ((await invalid.count()) <= i) break;
        // an empty select has NO .ng-value node - never call textContent() on
        // it blind, that auto-waits the full action timeout (15 s) for nothing
        const value = wrap.locator('.ng-value');
        const val = (await value.count()) ? ((await value.first().textContent({ timeout: 2_000 }).catch(() => '')) || '').trim() : '';
        if (val) continue;
        const name = (await wrap.getAttribute('controlname', { timeout: 2_000 }).catch(() => '')) || '(unnamed)';
        if (skip && skip.test(name)) continue;
        await wrap.locator('ng-select .ng-select-container').first().click({ timeout: 3_000 }).catch(() => {});
        await this.settle(900);
        const opt = this.page.locator('.ng-dropdown-panel .ng-option')
          .filter({ hasNotText: /No items found|Type to search/i }).first();
        if (await opt.isVisible({ timeout: 3_000 }).catch(() => false)) {
          console.log(`mandatory custom select "${name}" -> ${((await opt.textContent()) || '').trim()}`);
          await opt.click({ timeout: 3_000 }).catch(() => {});
          picked = true;
          await this.settle(800);
        } else {
          await this.page.keyboard.press('Escape').catch(() => {});
        }
      }
      if (!picked) break;
    }
  }

  /** "No. of Pieces : N" from the wizard's summary panel, or null when absent. */
  async summaryPieces() {
    const body = await this.page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ')).catch(() => '');
    const m = body.match(/No\. of Pieces\s*:\s*(\d+)/);
    return m ? Number(m[1]) : null;
  }

  /**
   * Add Item, VERIFIED. The click is a silent no-op while the pricing/tax
   * recompute is still in flight or a control is invalid (seen 18/19-09-2026),
   * so the summary's piece count must actually grow; otherwise fill whatever
   * turned invalid and click again. Falls back to a plain click on wizards
   * without the summary panel.
   */
  /**
   * App change 23-09-2026 (evening): the item form lost its per-item "Rate"
   * input; after Add Item a per-metal strip renders instead ("Pure Weight",
   * "Rate", "Metal Amount") and Next / Submit stay silent while that Rate
   * is empty. That Rate is the PURE rate - 15000 per the QA lead
   * (24-09-2026), see PURE_RATE - entered into every empty "Rate" input.
   */
  /**
   * "Additional Charges" button -> dialog (Barcode, Stone Inward - QA lead
   * 26-09-2026): every select the dialog leaves empty gets the wanted option
   * (chargeType / chargeName, matched by substring) or its first offered one
   * ("Barcode charge" / "Test charge"), an empty amount input gets `amount`,
   * Add inserts the row when the dialog has one, then Submit / Close / Save
   * / Done shuts it. `index` picks the button when a form carries two
   * (item-level first, bill-level second). Logs what the dialog offered.
   */
  async addAdditionalCharges({ chargeType, chargeName, amount, index = 0 } = {}) {
    const tag = `${this.tabName} charges`;
    const btn = this.page.getByRole('button', { name: /Additional Charges/ }).locator('visible=true').nth(index);
    const dlg = this.page.locator('[role="dialog"], .modal, ngb-modal-window, .offcanvas').filter({ hasText: /Additional Charges/ }).locator('visible=true').last();
    // The dialog fills its Charge Type list from AdditionalChargesKey/
    // GetAllAdditionalChargesKey and keeps its spinner up until that answers.
    // 01-12-2026 16:29 (TC-RDI-03): the two sibling lookups answered in <1 s,
    // that one never did, the spinner stayed, and a 15 s dialog wait expired
    // behind the overlay handler. So: wait for the list with a real budget and,
    // when it never comes, close the dialog and open it again once (re-fires
    // the request) before giving up.
    const listArmed = () => this.page.waitForResponse((r) => /GetAllAdditionalChargesKey/i.test(r.url()), { timeout: T(45_000) }).then(() => true).catch(() => false);
    let list = listArmed();
    await btn.click({ timeout: T(60_000) });
    await dlg.waitFor({ state: 'visible', timeout: T(60_000) });
    if (!(await list)) {
      console.log(`${tag}: the Charge Type list (GetAllAdditionalChargesKey) did not answer within 45 s - closing the dialog and opening it again`);
      await dlg.locator('button').filter({ hasText: /Close|Cancel/i }).last().click({ timeout: 5_000 }).catch(() => this.page.keyboard.press('Escape'));
      await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
      await this.settle(1_000);
      list = listArmed();
      await btn.click({ timeout: T(60_000) });
      await dlg.waitFor({ state: 'visible', timeout: T(60_000) });
      console.log(`${tag}: second open - the Charge Type list ${(await list) ? 'answered' : 'still did not answer; continuing with whatever the dialog shows'}`);
    }
    await this.settle(1_500);
    const wanted = [chargeType, chargeName];
    const hosts = dlg.locator('ng-select').locator('visible=true');
    const n = await hosts.count();
    for (let i = 0; i < n; i++) {
      const host = hosts.nth(i);
      const ctl = await host.evaluate((el) => (el.closest('[controlname]') || el).getAttribute('controlname') || '').catch(() => '');
      if (((await host.locator('.ng-value-label').first().textContent({ timeout: 500 }).catch(() => '')) || '').trim()) continue;
      if (await host.evaluate((el) => el.classList.contains('ng-select-disabled')).catch(() => false)) continue;
      if (await this.page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) await this.page.keyboard.press('Escape');
      await host.locator('.ng-select-container').click().catch(() => {});
      await this.page.waitForTimeout(900);
      const opts = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found/i });
      const labels = (await opts.allTextContents()).map((t) => t.trim());
      const want = wanted[i];
      let idx = want ? labels.findIndex((l) => l.toLowerCase().includes(String(want).toLowerCase())) : -1;
      if (idx < 0) idx = 0;
      console.log(`${tag}: "${ctl}" offers ${JSON.stringify(labels.slice(0, 10))} -> ${labels[idx] ?? '(nothing)'}`);
      if (labels.length) await opts.nth(idx).click();
      else await this.page.keyboard.press('Escape');
      await this.settle(1_500); // Calculation Base / Rate auto-fill
    }
    if (amount !== undefined) {
      const amt = dlg.locator('input[type="number"]:not([disabled]):not([readonly]), input[formcontrolname*="mount" i]:not([disabled])').locator('visible=true');
      for (let i = 0; i < await amt.count(); i++) {
        if (!Number((await amt.nth(i).inputValue().catch(() => '')) || 0)) { await amt.nth(i).fill(String(amount)); await amt.nth(i).blur(); }
      }
    }
    const inputs = await dlg.locator('input:not([type=checkbox])').locator('visible=true').evaluateAll((els) => els.map((e) => `${e.getAttribute('formcontrolname') || e.id || e.placeholder}=${e.value}${e.disabled || e.readOnly ? '(ro)' : ''}`)).catch(() => []);
    const buttons = (await dlg.locator('button').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    console.log(`${tag}: dialog inputs ${JSON.stringify(inputs)}; buttons ${JSON.stringify(buttons)}`);
    const add = dlg.locator('button').filter({ hasText: /^\s*\+?\s*Add\s*$/ }).last();
    if (await add.isVisible({ timeout: 1_000 }).catch(() => false)) {
      await add.click();
      await this.settle(1_000);
    }
    const rows = dlg.locator('table tbody tr').filter({ hasNotText: /No (Data|records)/i });
    await rows.first().waitFor({ state: 'visible', timeout: 10_000 }).catch(() => {});
    console.log(`${tag}: ${await rows.count()} charge row(s) -> ${(await rows.allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).join(' | ').slice(0, 300)}`);
    await dlg.locator('button').filter({ hasText: /Submit|Close|Save|Done|Ok/i }).last().click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    await this.waitForIdle();
    await this.settle(1_500);
  }

  /**
   * "Dispatch Details" on the Issue tabs (Hallmark since 02-11-2026, the
   * Approval Issue since 27-10): Dispatch Type is mandatory and Submit fires
   * nothing while it is empty. The option lists differ per screen (Hallmark
   * Issue: "Our Employee" | "Vendor Representative"; Approval Issue: "In
   * Person"), so the wanted type is picked when offered, else the FIRST
   * offered one. Whatever the choice reveals is filled: Person Name /
   * Contact Number inputs, and any still-empty mandatory select (an
   * employee / representative pick) gets its first option. The list can be
   * slow to load (empty on the first open, 02-11-2026) - reopened up to 4
   * times. A form without the section is a no-op.
   */
  async fillDispatchIfOffered({ dispatchType = 'Our Employee', dispatchPerson = 'JJ', dispatchContact = '9898989899', what = 'issue' } = {}) {
    return this.fillTypeSelectIfOffered({ label: 'Dispatch Type', controlname: 'masterDataValueID_DispatchType', dispatchType, dispatchPerson, dispatchContact, what });
  }

  /**
   * The RECEIPT forms' twin (Hallmark Receipt since 02-11-2026): "Receipt
   * Details > Receipt Type" (Our Employee | Vendor Representative), mandatory,
   * Submit silent while empty.
   */
  async fillReceiptTypeIfOffered({ receiptType = 'Our Employee', what = 'receipt' } = {}) {
    return this.fillTypeSelectIfOffered({ label: 'Receipt Type', controlname: 'masterDataValueID_ReceiptType', dispatchType: receiptType, what });
  }

  async fillTypeSelectIfOffered({ label, controlname, dispatchType = 'Our Employee', dispatchPerson = 'JJ', dispatchContact = '9898989899', what = 'issue' }) {
    let host = this.select(controlname);
    if (!(await host.isVisible({ timeout: 2_000 }).catch(() => false))) {
      host = this.page.locator(`xpath=//label[normalize-space(text())="${label}"]/following::ng-select[1]`).locator('visible=true').first();
      if (!(await host.isVisible({ timeout: 1_000 }).catch(() => false))) return false;
    }
    let picked = '';
    for (let attempt = 1; attempt <= 4 && !picked; attempt++) {
      await this.closeStalePanels();
      await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
      const opts = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found|Type to search/i });
      if (await opts.first().waitFor({ state: 'visible', timeout: attempt * 4_000 }).then(() => true).catch(() => false)) {
        const labels = (await opts.allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
        let idx = labels.findIndex((l) => l.toLowerCase() === String(dispatchType).toLowerCase());
        if (idx < 0) idx = labels.findIndex((l) => l.toLowerCase().includes(String(dispatchType).toLowerCase()));
        if (idx < 0) idx = 0;
        await opts.nth(idx).click({ timeout: 5_000 });
        picked = labels[idx];
        console.log(`${what}: ${label} -> ${picked}${picked !== dispatchType ? ` (wanted "${dispatchType}")` : ''} (of ${JSON.stringify(labels)})`);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
        console.log(`${what}: ${label} list empty on open ${attempt} - reopening`);
      }
    }
    if (!picked) {
      // a mandatory select with nothing to pick is a qa master-data gap, not
      // something to work around with made-up data
      throw new Error(`${what}: ${label} is mandatory but the dropdown offers no options on qa ("No items found") - configure its master data before this form can be submitted`);
    }
    await this.waitForIdle();
    await this.settle(1_500); // the choice reveals its own fields
    // "Person Name" on the issue tabs, "Received From" on the Repair Registration (Received Type "In Person", 04-11-2026)
    for (const [caption, value] of [['Person Name', dispatchPerson], ['Received From', dispatchPerson], ['Contact Number', dispatchContact]]) {
      if (!value) continue;
      // these forms caption with plain text nodes or labels - take the first enabled input after either
      const input = this.page
        .locator(`xpath=//*[normalize-space(text())="${caption}"]/following::input[not(@type="checkbox") and not(@disabled) and not(ancestor::ng-select)][1]`)
        .locator('visible=true').first();
      if (await input.isVisible({ timeout: 1_500 }).catch(() => false)) { await input.fill(String(value)); await input.blur(); console.log(`${what}: ${caption} -> ${value}`); }
    }
    if (this.fillMandatoryEmptySelects) await this.fillMandatoryEmptySelects(); // e.g. the employee / representative select
    await this.fillRevealedPersonSelects(host, what);
    const invalid = await this.invalidControls();
    if (invalid.selects.length || invalid.inputs.length) console.log(`${what}: still invalid after ${label} ${JSON.stringify(invalid)}`);
    return true;
  }

  /**
   * The person selects a Dispatch / Receipt Type choice reveals BESIDE it.
   * Certification Issue (10-11-2026): "Our Employee" shows "SM Executive
   * Code" + "Sales Executive" (CertificationIssue/GetDispatchEmployeeDropdownPagination),
   * neither is flagged ng-invalid, yet Submit fires nothing while they are
   * empty - so fillMandatoryEmptySelects never sees them. Every still-empty,
   * enabled select in the type select's own row whose caption names a person
   * (Executive / Employee / Representative) gets its first option; linked
   * ones (code <-> name) fill each other and are skipped once they hold a value.
   */
  async fillRevealedPersonSelects(host, what = 'issue') {
    const row = host.locator('xpath=ancestor::*[count(.//ng-select) > 1][1]');
    if (!(await row.count().catch(() => 0))) return;
    const selects = row.locator('ng-select').locator('visible=true');
    const total = Math.min(await selects.count().catch(() => 0), 6);
    for (let i = 0; i < total; i++) {
      const sel = selects.nth(i);
      if (await sel.locator('.ng-value').count().catch(() => 1)) continue; // holds a value already
      if (await sel.locator('input[role="combobox"]').isDisabled().catch(() => false)) continue;
      // caption = the nearest ancestor's text once the select's own text is taken out
      const caption = await sel.evaluate((el) => {
        const own = (el.textContent || '').trim();
        for (let n = el.parentElement, d = 0; n && d < 6; n = n.parentElement, d++) {
          const t = (n.textContent || '').replace(own, '').replace(/\s+/g, ' ').trim();
          if (t) return t;
        }
        return '';
      }).catch(() => '');
      if (!/Executive|Employee|Representative/i.test(caption)) continue;
      await this.closeStalePanels();
      await sel.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
      const opt = this.page.locator('.ng-dropdown-panel .ng-option')
        .filter({ hasNotText: /No items found|Type to search/i }).first();
      if (await opt.waitFor({ state: 'visible', timeout: 8_000 }).then(() => true).catch(() => false)) {
        console.log(`${what}: ${caption} -> ${((await opt.textContent()) || '').replace(/\s+/g, ' ').trim()}`);
        await opt.click({ timeout: 5_000 }).catch(() => {});
        await this.settle(1_000);
      } else {
        await this.page.keyboard.press('Escape').catch(() => {});
        console.log(`${what}: ${caption} offers no options - left empty`);
      }
    }
  }

  /**
   * "Proceed To Payment" -> Payment Collection dialog (the Advance
   * Registration one, QA lead 22-10-2026): payment mode, the balance due,
   * "+ Add <mode>", close. Returns the amount paid ('' when the form offered
   * no payment step). Shared by the POS forms (Retail Invoice, Reserve Estimation).
   *
   * `entries` (optional) adds several payments in order, each
   * `{ mode, amount, advanceType, reference }`; an entry without `amount` pays
   * the balance due at that point. Mode "Advance" (02-11-2026, retail invoice)
   * adjusts an earlier advance: ADVANCE TYPE [General | Order | Reserve],
   * BUSINESS UNIT TYPE (pre-filled "Same Business Unit"), REFERENCE NUMBER = the
   * advance receipt (e.g. ADV-007KK; Enter fetches
   * PaymentCollection/GetAdvanceForAdjustment and the read-only AMOUNT auto-fills),
   * "+ Add Advance" -> grid row "Advance — — ₹5,000.00 General — ADV-007KK —".
   * With several entries the total added is returned.
   */
  async collectPayment({ mode = 'Cash', amount, entries, what = this.tabName, ...extra } = {}) {
    // extra = mode-specific fields of a single entry (card machine / reference, credit days, ...)
    const list = entries && entries.length ? entries : [{ mode, amount, ...extra }];
    // the caller may have opened the dialog already - it cannot be closed and
    // reopened: the app demands a minimum amount before closing (30-12-2026,
    // "Please add at least ₹10,285.20 more before closing.")
    const open = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').filter({ hasText: /Payment Collection|PAYMENT MODES/i }).locator('visible=true').last();
    if (!(await open.isVisible().catch(() => false))) {
      const proceed = this.page.getByRole('button', { name: /Proceed To Payment/i }).locator('visible=true').last();
      if (!(await proceed.isVisible({ timeout: 3_000 }).catch(() => false))) { console.log(`${what}: no "Proceed To Payment" button - payment skipped`); return ''; }
      await proceed.click({ timeout: T(15_000) });
      await this.waitForIdle();
      await this.settle(3_000);
    }
    const dlg = this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').filter({ hasText: /Payment Collection|PAYMENT MODES|BALANCE DUE/i }).locator('visible=true').last();
    if (!(await dlg.waitFor({ state: 'visible', timeout: T(15_000) }).then(() => true).catch(() => false))) {
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"], .swal2-container').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      throw new Error(`${what}: "Proceed To Payment" opened no Payment Collection dialog. Toasts: ${JSON.stringify(toasts)}`);
    }
    let total = 0;
    let last = '';
    let added = 0;
    for (const entry of list) {
      last = await this.addPaymentEntry(dlg, { ...entry, what, expectRows: added + 1 });
      total += Number(last) || 0;
      added++;
    }
    const close = dlg.getByRole('button', { name: /^Close$|Done|Ok/i }).locator('visible=true').last();
    if (await close.isVisible({ timeout: 2_000 }).catch(() => false)) { await close.click({ timeout: 5_000 }).catch(() => {}); await this.settle(1_500); }
    // a partial collection leaves the dialog up over Submit (16-11-2026) - close it from the page level too
    if (await dlg.isVisible().catch(() => false)) {
      const pageClose = this.page.locator('button').filter({ hasText: /^s*Closes*$/ }).locator('visible=true').last();
      if (await pageClose.isVisible({ timeout: 1_000 }).catch(() => false)) await pageClose.click({ timeout: 5_000 }).catch(() => {});
      await this.settle(1_500);
      if (await dlg.isVisible().catch(() => false)) { await this.page.keyboard.press('Escape').catch(() => {}); await this.settle(1_000); }
      console.log(`${what}: payment dialog ${await dlg.isVisible().catch(() => false) ? 'STILL open' : 'closed'} after the collection`);
    }
    return list.length > 1 ? total : last;
  }

  /** One payment entry in the open Payment Collection dialog (see collectPayment). Returns the amount added. */
  async addPaymentEntry(dlg, { mode = 'Cash', amount, advanceType = 'General', reference, machine, upiType, upiName, bank, creditDays = 7, creditDueDate, description, what = this.tabName, expectRows = 1 } = {}) {
    // PAYMENT MODES at Kakkanad (30-10-2026): Advance, CARD, Cheque, Online Test
    // Mode (2), UPI Test Mode (2), "Cash Test Mode", "Cash Test Mode 2", Metal -
    // there is no plain "Cash", so the mode is matched by substring (the first
    // cash mode). The chosen mode's panel ("<MODE> PAYMENT") holds AMOUNT (₹)
    // and a "+ Add <mode>" button; the entry lands in the MODE / AMOUNT grid.
    const modeBtns = dlg.locator('button').filter({ hasText: new RegExp(escapeRe(mode), 'i') }).locator('visible=true');
    const cleanMode = (t) => t.replace(/\s+/g, ' ').replace(/alt\s*\+?\s*\d+/i, '').replace(/[^\w ]/g, '').replace(/\s*\d+$/, '').trim();
    const offered = (await dlg.locator('button').locator('visible=true').allInnerTexts().catch(() => [])).filter((t) => /alt\s*\+?\s*\d|\d\s*$/i.test(t)).map(cleanMode).filter((t) => t && !/^Close$/i.test(t));
    if (!(await modeBtns.count())) throw new Error(`${what}: payment mode "${mode}" is not offered - modes: ${JSON.stringify(offered)}`);
    const modeLabel = cleanMode((await modeBtns.first().innerText()) || '');
    await modeBtns.first().click({ timeout: T(10_000) });
    await this.settle(1_500);
    const due = ((await dlg.locator('xpath=.//*[contains(normalize-space(.),"BALANCE DUE")]/following::*[contains(text(),"₹")][1]').first().textContent().catch(() => '')) || '').replace(/[^0-9.]/g, '');
    let pay = amount !== undefined ? amount : due;
    const addBtn = dlg.locator('button').filter({ hasText: /^\s*\+?\s*Add\b/i }).locator('visible=true').last();

    if (/advance/i.test(mode)) {
      if (!reference) throw new Error(`${what}: an Advance payment entry needs the advance receipt number (reference)`);
      const typeSel = dlg.locator('sioniq-ng-select[controlname="advanceTypeId"] ng-select, ng-select[formcontrolname="advanceTypeId"]').locator('visible=true').first();
      if (await typeSel.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await typeSel.click({ timeout: T(10_000) });
        await this.settle(800);
        const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${escapeRe(advanceType)}\\s*$`, 'i') }).first();
        if (!(await opt.isVisible({ timeout: 3_000 }).catch(() => false))) {
          const opts = await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => []);
          await this.page.keyboard.press('Escape');
          throw new Error(`${what}: ADVANCE TYPE "${advanceType}" is not offered - options ${JSON.stringify(opts)}`);
        }
        await opt.click();
        await this.settle(1_200);
      }
      const ref = dlg.locator('input[formcontrolname="referenceNumber"], [controlname="referenceNumber"] input, input#referenceNumber').locator('visible=true').first();
      const fetched = this.page.waitForResponse((r) => /GetAdvanceForAdjustment|Advance/i.test(r.url()) && !/KeepAlive/i.test(r.url()), { timeout: 30_000 }).catch(() => null);
      await ref.fill(String(reference));
      await ref.press('Enter');
      await ref.blur();
      const fr = await fetched;
      await this.waitForIdle();
      await this.settle(2_000);
      const auto = dlg.locator('input[formcontrolname="amount"], [controlname="amount"] input, input#amount').locator('visible=true').first();
      const autoAmt = ((await auto.inputValue().catch(() => '')) || '').replace(/[^0-9.]/g, '');
      const toasts = (await this.page.locator('.toast, .toast-message, [role="alert"]').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
      console.log(`${what}: advance adjustment ${reference} (${advanceType}) -> fetch ${fr ? `${fr.status()} ${fr.url().split('/').slice(-1)[0].split('?')[0]}` : 'none'}, auto amount "${autoAmt}"${toasts.length ? `, toasts ${JSON.stringify(toasts)}` : ''}`);
      if (!Number(autoAmt)) throw new Error(`${what}: advance ${reference} did not load into the Advance payment panel (amount "${autoAmt}", toasts ${JSON.stringify(toasts)})`);
      pay = autoAmt;
    } else {
      console.log(`${what}: payment mode "${modeLabel}" (of ${JSON.stringify(offered)}), balance due "${due}" -> paying ${pay}`);
      // "CARD" (probed 26-11-2026 on the Accounts Payable dialog, same shell as
      // the POS invoice): CARD PAYMENT panel = "Reference Number field" +
      // "Direct" switches (on), MACHINE NAME (machineId, e.g. "POS Machine
      // KKD"), REFERENCE NUMBER (mandatory), AMOUNT (₹), TERMINAL ID (read-only,
      // from the machine) -> "+ Add Card Payment". Machine and reference are
      // mandatory - Add silently does nothing without them.
      if (/card/i.test(mode)) {
        const machineSel = dlg.locator('sioniq-ng-select[controlname="machineId"] ng-select, ng-select[formcontrolname="machineId"]').locator('visible=true').first();
        if (await machineSel.isVisible({ timeout: 3_000 }).catch(() => false)) {
          await machineSel.locator('.ng-select-container').click({ timeout: T(10_000) });
          await this.settle(800);
          const opts = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found|Type to search/i });
          const wanted = machine ? opts.filter({ hasText: new RegExp(escapeRe(machine), 'i') }).first() : opts.first();
          if (!(await wanted.isVisible({ timeout: 5_000 }).catch(() => false))) {
            const all = await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => []);
            await this.page.keyboard.press('Escape');
            throw new Error(`${what}: card MACHINE NAME ${machine ? `"${machine}" ` : ''}not offered - options ${JSON.stringify(all)}`);
          }
          const label = ((await wanted.textContent()) || '').trim();
          await wanted.click();
          await this.settle(1_200);
          console.log(`${what}: card machine "${label}", terminal "${await dlg.locator('input[formcontrolname="terminalId"], input#terminalId').first().inputValue().catch(() => '')}"`);
        }
        const ref = dlg.locator('input[formcontrolname="referenceNumber"], [controlname="referenceNumber"] input, input#referenceNumber').locator('visible=true').first();
        if (await ref.isVisible({ timeout: 2_000 }).catch(() => false)) {
          const refNo = reference || `CARD${String(Date.now()).slice(-8)}`;
          await ref.fill(String(refNo));
          await ref.blur().catch(() => {});
          console.log(`${what}: card reference number ${refNo}`);
        }
      }
      // "UPI" (probed 26-11-2026 on the same dialog): UPI PAYMENT panel =
      // "Reference Number field" switch (on), UPI TYPE (upiTypeId: Bhim UPI,
      // Gpay, GPay, Phonepe, Scanpay), UPI NAME (upiAccountId - the accounts of
      // the chosen type, from Finance > Setup > UPI Generation; empty for a type
      // without accounts), REFERENCE NUMBER (mandatory), AMOUNT (₹), DESCRIPTION
      // (optional custom field) -> "+ Add UPI". The wanted type is tried first,
      // then every other type until one offers a UPI NAME.
      if (/upi/i.test(mode)) {
        const typeSel = dlg.locator('sioniq-ng-select[controlname="upiTypeId"] ng-select, ng-select[formcontrolname="upiTypeId"]').locator('visible=true').first();
        const nameSel = dlg.locator('sioniq-ng-select[controlname="upiAccountId"] ng-select, ng-select[formcontrolname="upiAccountId"]').locator('visible=true').first();
        if (await typeSel.isVisible({ timeout: 3_000 }).catch(() => false)) {
          const listOptions = async (sel) => {
            await sel.locator('.ng-select-container').click({ timeout: T(10_000) });
            await this.settle(1_000);
            const opts = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter((t) => t && !/No items found|Type to search/i.test(t));
            return opts;
          };
          const clickOption = async (text) => {
            const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${escapeRe(text)}\\s*$`, 'i') }).first();
            await opt.click({ timeout: T(5_000) });
            await this.settle(1_200);
          };
          const types = await listOptions(typeSel);
          await this.page.keyboard.press('Escape');
          const order = [...(upiType ? types.filter((t) => new RegExp(escapeRe(upiType), 'i').test(t)) : []), ...types.filter((t) => !upiType || !new RegExp(escapeRe(upiType), 'i').test(t))];
          let chosen = null;
          const tried = [];
          for (const t of order) {
            await listOptions(typeSel);
            await clickOption(t);
            const names = await listOptions(nameSel);
            const wanted = upiName ? names.find((n) => new RegExp(escapeRe(upiName), 'i').test(n)) : names[0];
            tried.push(`${t}: ${names.length ? names.join(' / ') : '(no UPI name)'}`);
            if (wanted) { await clickOption(wanted); chosen = { type: t, name: wanted }; break; }
            await this.page.keyboard.press('Escape');
          }
          if (!chosen) throw new Error(`${what}: no UPI TYPE offers a UPI NAME${upiName ? ` matching "${upiName}"` : ''} - tried ${JSON.stringify(tried)} (Finance > Setup > UPI Generation)`);
          console.log(`${what}: UPI ${chosen.type} / ${chosen.name}${upiType && !new RegExp(escapeRe(upiType), 'i').test(chosen.type) ? ` (wanted type "${upiType}" has no UPI name)` : ''}`);
        }
        const ref = dlg.locator('input[formcontrolname="referenceNumber"], [controlname="referenceNumber"] input, input#referenceNumber').locator('visible=true').first();
        if (await ref.isVisible({ timeout: 2_000 }).catch(() => false)) {
          const refNo = reference || `UPI${String(Date.now()).slice(-8)}`;
          await ref.fill(String(refNo));
          await ref.blur().catch(() => {});
          console.log(`${what}: UPI reference number ${refNo}`);
        }
        if (description) { const desc = dlg.locator('xpath=.//label[contains(translate(normalize-space(.),"description","DESCRIPTION"),"DESCRIPTION")]/following::input[1]').locator('visible=true').first(); if (await desc.isVisible({ timeout: 1_000 }).catch(() => false)) await desc.fill(String(description)); }
      }
      // "Bank" / "Online ..." modes (26-11-2026): the panel was not probed up
      // front - fill it generically: every empty enabled select takes its first
      // option (the given `bank` when one matches), every empty text box that
      // is not the amount takes the reference (or a QA marker), and the panel
      // is logged so a refusal shows what else it wanted.
      if (/bank|online/i.test(mode) && !/cheque|card|upi/i.test(mode)) {
        const panel = await dlg.evaluate((d) => {
          const vis = (n) => !!n.offsetParent;
          const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
          return {
            selects: [...d.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return { ctl: n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '', label: cap(n), value: [...n.querySelectorAll('.ng-value')].map((v) => v.textContent.trim()).join('|'), disabled: !!ng?.classList.contains('ng-select-disabled') }; }),
            inputs: [...d.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => ({ name: i.getAttribute('formcontrolname') || i.id || i.placeholder || '', label: cap(i), type: i.type, value: i.value, ro: i.disabled || i.readOnly, invalid: i.classList.contains('ng-invalid') })),
            checks: [...d.querySelectorAll('input[type=checkbox]')].filter(vis).map((c) => `${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
          };
        }).catch(() => ({ selects: [], inputs: [], checks: [] }));
        console.log(`${what}: ${modeLabel} panel ${JSON.stringify(panel)}`);
        // two passes: a select that cascades from an earlier pick (Bank -> Bank
        // Account Number) only lists its options after that pick landed
        for (let pass = 1; pass <= 2; pass++) {
          for (const s of panel.selects) {
            if (!s.ctl || s.disabled) continue;
            const sel = dlg.locator(`[controlname="${s.ctl}"] ng-select, [formcontrolname="${s.ctl}"] ng-select, ng-select[formcontrolname="${s.ctl}"], ng-select#${s.ctl}, ng-select[controlname="${s.ctl}"]`).locator('visible=true').first();
            if (!(await sel.isVisible({ timeout: 1_500 }).catch(() => false))) { if (pass === 2) console.log(`${what}: ${s.ctl} [${s.label}] not found in the dialog`); continue; }
            if (await sel.locator('.ng-value').count()) continue; // already holds a value
            await sel.locator('.ng-select-container').click({ timeout: T(10_000) });
            await this.settle(1_200);
            const opts = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found|Type to search/i });
            const isBankSelect = !!bank && /^bankid$|^bank$/i.test(s.ctl) || (!!bank && /bank/i.test(`${s.ctl} ${s.label}`) && !/account/i.test(`${s.ctl} ${s.label}`));
            let wanted = isBankSelect ? opts.filter({ hasText: new RegExp(escapeRe(bank), 'i') }).first() : opts.first();
            if (isBankSelect && !(await wanted.isVisible({ timeout: 3_000 }).catch(() => false))) {
              // virtual-scrolled / server-filtered list: type the bank name into the select's own search box
              const offered = (await opts.allInnerTexts().catch(() => [])).map((t) => t.trim());
              await sel.locator('input[type="text"]').first().fill(String(bank)).catch(() => {});
              await this.settle(1_500);
              wanted = opts.filter({ hasText: new RegExp(escapeRe(bank), 'i') }).first();
              if (!(await wanted.isVisible({ timeout: 3_000 }).catch(() => false))) {
                console.log(`${what}: bank "${bank}" is not offered by ${s.ctl} - options ${JSON.stringify(offered.slice(0, 20))} - taking the first`);
                await sel.locator('input[type="text"]').first().fill('').catch(() => {});
                await this.settle(800);
              }
            }
            const pickIt = (await wanted.isVisible({ timeout: 3_000 }).catch(() => false)) ? wanted : opts.first();
            if (await pickIt.isVisible({ timeout: 1_000 }).catch(() => false)) {
              const label = ((await pickIt.textContent()) || '').trim();
              await pickIt.click();
              await this.settle(1_500);
              console.log(`${what}: ${s.ctl} [${s.label}] -> "${label}" (pass ${pass})`);
            } else {
              await this.page.keyboard.press('Escape');
              if (pass === 2) console.log(`${what}: ${s.ctl} [${s.label}] offers nothing`);
            }
          }
        }
        const refNo = reference || `${modeLabel.replace(/\W+/g, '').toUpperCase().slice(0, 6)}${String(Date.now()).slice(-8)}`;
        for (const i of panel.inputs) {
          if (i.ro || i.value || i.type === 'number' || /amount/i.test(`${i.name} ${i.label}`) || /date/i.test(`${i.name} ${i.label}`)) continue;
          const sel = i.name ? `input[formcontrolname="${i.name}"], input#${i.name}, input[placeholder="${i.name}"]` : '';
          if (!sel) continue;
          const inp = dlg.locator(sel).locator('visible=true').first();
          if (!(await inp.isVisible({ timeout: 1_000 }).catch(() => false))) continue;
          const val = /ref|utr|trans|number|no\b/i.test(`${i.name} ${i.label}`) ? refNo : (description || 'QA auto');
          await inp.fill(String(val));
          await inp.blur().catch(() => {});
          console.log(`${what}: ${i.name} [${i.label}] = "${val}"`);
        }
      }
      let amt = dlg.locator('xpath=.//label[contains(translate(normalize-space(.),"amount","AMOUNT"),"AMOUNT")]/following::input[not(@type="checkbox")][1]').locator('visible=true').first();
      if (!(await amt.count()) || (await amt.isDisabled().catch(() => true))) amt = dlg.locator('input:not([type=checkbox]):not([readonly]):not([disabled])').locator('visible=true').first();
      await amt.fill(String(pay));
      await amt.blur();
      await this.settle(1_000);
      console.log(`${what}: payment panel inputs ${JSON.stringify(await dlg.locator('input:not([type=checkbox])').locator('visible=true').evaluateAll((els) => els.map((e) => `${e.placeholder || e.id || '-'}=${e.value}${e.disabled || e.readOnly ? '(ro)' : ''}`)).catch(() => []))}; add button "${((await addBtn.innerText().catch(() => '')) || '').trim()}"`);
      // "Credit Payment Mode" (probed 16-11-2026): AMOUNT, a mandatory CREDIT DUE
      // DATE (flatpickr, DD/MM/YYYY; process date + creditDays) and DESCRIPTION;
      // "+ Add Credit" silently does nothing while the due date is empty. The
      // whole balance on credit keeps the item HELD for Item Delivery.
      if (/credit/i.test(mode)) {
        const dueIn = dlg.locator('input#creditDueDate, input[formcontrolname="creditDueDate"], [controlname="creditDueDate"] input').locator('visible=true').first();
        if (await dueIn.isVisible({ timeout: 2_000 }).catch(() => false)) {
          let dueDate = creditDueDate;
          if (!dueDate) {
            const base = (await this.processDate().catch(() => '')) || '';
            const [d, m, y] = base ? base.split('/').map(Number) : [new Date().getDate(), new Date().getMonth() + 1, new Date().getFullYear()];
            const dt = new Date(y, m - 1, d + Number(creditDays));
            const pad = (n) => String(n).padStart(2, '0');
            dueDate = `${pad(dt.getDate())}/${pad(dt.getMonth() + 1)}/${dt.getFullYear()}`;
          }
          const viaPicker = await dueIn.evaluate((el, v) => { const fp = el._flatpickr; if (!fp) return false; fp.setDate(v, true, 'd/m/Y'); return el.value === v; }, dueDate).catch(() => false);
          if (!viaPicker) { await dueIn.evaluate((el) => el.removeAttribute('readonly')).catch(() => {}); await dueIn.fill(dueDate); await dueIn.blur().catch(() => {}); }
          await this.page.keyboard.press('Escape').catch(() => {});
          await this.settle(800);
          console.log(`${what}: credit due date "${await dueIn.inputValue().catch(() => '')}" (wanted ${dueDate})`);
        }
        if (description) { const desc = dlg.locator('input#description, input[formcontrolname="description"], textarea[formcontrolname="description"]').locator('visible=true').first(); if (await desc.isVisible({ timeout: 1_000 }).catch(() => false)) await desc.fill(String(description)); }
      }
    }
    await addBtn.click({ timeout: T(10_000) });
    await this.waitForIdle();
    await this.settle(2_000);
    const entries = (await dlg.locator('table tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter((t) => !/No entries/i.test(t));
    console.log(`${what}: payment entries ${JSON.stringify(entries.slice(0, 4))}`);
    if (entries.length < expectRows) throw new Error(`${what}: the ${mode} payment of ${pay} was not added (dialog: ${((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 400)})`);
    return pay;
  }


  async fillRateAfterAdd(rate = this.pureRate) {
    if (rate === undefined || rate === null) return 0;
    await this.settle(1_200);
    const inputs = this.page.locator('xpath=//label[normalize-space(text())="Rate"]/following::input[not(@type="checkbox")][1]').locator('visible=true');
    const n = await inputs.count();
    let filled = 0;
    for (let i = 0; i < n; i++) {
      const input = inputs.nth(i);
      if (await input.isDisabled().catch(() => true)) continue;
      if ((await input.inputValue().catch(() => '')).trim()) continue;
      await input.fill(String(rate));
      await input.blur();
      filled++;
    }
    if (filled) {
      await this.waitForIdle();
      await this.settle(1_200);
      console.log(`${this.tabName}: entered rate ${rate} into ${filled} empty Rate input(s) after Add Item`);
    }
    return filled;
  }

  async addItem() {
    const before = await this.summaryPieces();
    if (before === null) {
      await this.addItemBtn.click();
      return;
    }
    // a successful Add Item also RESETS the item form (the article select
    // empties): on the Goods Receipt path the summary's piece count does not
    // move (26-09-2026), and retrying on a reset form filled it with junk
    // (first-option article / purity) - so a cleared article counts as added
    const articleBefore = await this.selectValue('article').catch(() => '');
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.waitForIdle();
      await this.settle(1_500);
      await this.addItemBtn.click({ timeout: 3_000 }).catch(() => {});
      const deadline = Date.now() + 15_000;
      while (Date.now() < deadline) {
        const now = await this.summaryPieces();
        const articleNow = articleBefore ? await this.selectValue('article').catch(() => articleBefore) : articleBefore;
        if ((now !== null && now > before) || (articleBefore && !articleNow)) {
          if (!(now !== null && now > before)) console.log(`${this.tabName} Add Item: form reset (article "${articleBefore}" cleared) - item added; summary count ${now}`);
          await this.fillRateAfterAdd();
          return;
        }
        await this.page.waitForTimeout(500);
      }
      const invalid = await this.invalidControls();
      console.log(`${this.tabName} Add Item: piece count still ${before} after attempt ${attempt} - invalid: ${JSON.stringify(invalid)}`);
      if (this.fillMandatoryEmptySelects) await this.fillMandatoryEmptySelects();
    }
    throw new Error(`${this.tabName} Add Item never registered the piece (summary count stayed at ${before})`);
  }

  /**
   * The review step renders a "Pure Rate" input per metal (Gold ...) that
   * stays EMPTY when the location has no metal-rate config, and Submit
   * silently never fires while it is blank (Kakkanad 18-09-2026, Cochin
   * 19-09-2026). Enter the item rate when offered.
   */
  async fillPureRateIfEmpty(rate) {
    const section = this.page.locator('h6:has-text("Pure Rate")').last().locator('xpath=..');
    if (!(await section.isVisible({ timeout: 1_500 }).catch(() => false))) return;
    const inputs = section.locator('input');
    const n = await inputs.count();
    for (let i = 0; i < n; i++) {
      const input = inputs.nth(i);
      if ((await input.inputValue({ timeout: 2_000 }).catch(() => 'x')) !== '') continue;
      const value = rate ?? this.pureRate;
      await input.fill(String(value));
      await input.blur();
      await this.settle(1_500);
      console.log(`${this.tabName} review step: Pure Rate was empty - entered ${value}`);
    }
  }

  /**
   * UI change 24-09-2026: Submit on Metal Inward first asks "Process with
   * Barcode or Lot? Do you want to proceed with Barcode or Lot?" (No / Yes).
   * The QA lead's answer for the inward chains is "No" - the lot and barcode
   * are separate steps. Waits up to 10 s for the dialog; absent = nothing.
   */
  async answerBarcodeOrLotDialog(answer = 'No') {
    const dialog = this.page.locator('.swal2-popup, .modal.show, ngb-modal-window, [role="dialog"]').filter({ hasText: /Barcode or Lot/i }).last();
    if (!(await dialog.waitFor({ state: 'visible', timeout: T(10_000) }).then(() => true).catch(() => false))) return false;
    const button = dialog.getByRole('button', { name: new RegExp(`^${answer}$`, 'i') }).last();
    await button.click({ timeout: T(15_000) }); // 5 s expired under load (29-09-2026)
    console.log(`${this.tabName} submit: "Process with Barcode or Lot?" answered ${answer}`);
    await this.settle(1_000);
    return true;
  }

  /**
   * Submit answering "Process with Barcode or Lot?" with YES (UI change
   * 24-09-2026): a "Lot / Barcode" dialog follows with one select, "Lot or
   * Barcode" (postInwardProcessType: Barcode | Lot).
   *   Lot      -> a "Lot Employee" select (employeeID) appears; Submit saves
   *               the inward AND generates its lot.
   *   Barcode  -> a tag card per piece renders (Employee = the login user,
   *               Gross Weight prefilled, optional OMS / Certificate / RFID /
   *               HUID / Remarks); Submit saves the inward AND its tags.
   * Every POST/PUT the dialog's Submit fires is collected for ~30 s and
   * returned: { inward, others, all } with the bodies parsed.
   */
  async submitWithPostProcess({ mode = 'Lot', lotEmployee, grossWeight, remarks } = {}) {
    await this.fillPureRateIfEmpty();
    const saves = [];
    const onResponse = async (r) => {
      const url = r.url();
      if (!['POST', 'PUT'].includes(r.request().method())) return;
      if (/GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Dropdown|Translation|GetB2B|Get[A-Z]\w*$/i.test(url)) return;
      if (!/Inward|Lot|Barcode|Tag/i.test(url)) return;
      const body = await r.json().catch(() => null);
      saves.push({ url: url.replace(/^https?:\/\/[^/]+/, ''), status: r.status(), body });
      console.log(`${this.tabName} post-process save: ${r.status()} ${url.split('/').slice(-2).join('/')} ${JSON.stringify(body).slice(0, 200)}`);
    };
    this.page.on('response', onResponse);
    try {
      await this.submitBtn.click();
      const confirm = this.page.locator('.swal2-popup, .modal.show, ngb-modal-window, [role="dialog"]').filter({ hasText: /Barcode or Lot/i }).last();
      await confirm.waitFor({ state: 'visible', timeout: 15_000 });
      await confirm.getByRole('button', { name: /^Yes$/i }).click();
      console.log(`${this.tabName} submit: "Process with Barcode or Lot?" answered Yes`);

      const dlg = this.page.locator('.modal.show, ngb-modal-window, [role="dialog"]').filter({ hasText: /Lot \/ Barcode|Lot or Barcode/i }).last();
      await dlg.waitFor({ state: 'visible', timeout: 15_000 });
      await this.pick('postInwardProcessType', mode, { exact: true });
      await this.waitForIdle();
      await this.settle(1_500);
      if (/lot/i.test(mode)) {
        if (lotEmployee) await this.pick('employeeID', lotEmployee, { search: true });
        else await this.pickFirstOption('employeeID');
      } else {
        // the tag card(s): Gross Weight is prefilled from the inward; the
        // first number input of each card is that weight
        if (grossWeight !== undefined) {
          const weights = dlg.locator('input[type="number"]:not([disabled])').locator('visible=true');
          const n = await weights.count();
          for (let i = 0; i < n; i++) { await weights.nth(i).fill(String(grossWeight)); await weights.nth(i).blur(); }
        }
        if (remarks) {
          const remarksBox = dlg.locator('xpath=.//*[normalize-space(text())="Remarks"]/following::input[1] | .//*[normalize-space(text())="Remarks"]/following::textarea[1]').first();
          if (await remarksBox.count()) await remarksBox.fill(remarks).catch(() => {});
        }
      }
      const cards = await dlg.locator('xpath=.//*[contains(normalize-space(text()), "Card ")]').count().catch(() => 0);
      console.log(`${this.tabName} Lot / Barcode dialog: mode ${mode}${cards ? `, ${cards} tag card(s)` : ''}`);

      // the dialog's own Submit (its accessible name carries an icon glyph)
      const toast = this.watchSaveToast(130_000);
      const dialogSubmit = dlg.getByRole('button', { name: /Submit\s*$/ }).last();
      await dialogSubmit.click();
      // wait for the inward save, then give the follow-up (lot / tags) time
      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline && !saves.some((x) => /Inward/i.test(x.url) && x.status === 200)) await this.page.waitForTimeout(500);
      await this.page.waitForTimeout(6_000);
      await this.reportSaveToast(`${this.tabName} submit (${mode})`, toast).catch(() => {});
    } finally {
      this.page.off('response', onResponse);
    }
    const inward = saves.find((x) => /Inward/i.test(x.url) && x.status === 200);
    if (!inward) throw new Error(`${this.tabName}: the Lot / Barcode dialog's Submit saved no inward - saves: ${JSON.stringify(saves.map((x) => x.url + ' ' + x.status))}`);
    const failed = saves.filter((x) => x.status >= 400 || (x.body && x.body.errorCode));
    if (failed.length) throw new Error(`${this.tabName}: post-process save rejected: ${JSON.stringify(failed.map((x) => x.url + ' ' + x.status + ' ' + (x.body && x.body.error)))}`);
    return { inward: inward.body, others: saves.filter((x) => x !== inward).map((x) => x.body), all: saves };
  }

  /**
   * The wizard's "Next". Since 01-10-2026 the Metal Inward item step ends in
   * Submit (the separate review step is gone; the "Metal Inward Summary"
   * panel on the right replaced it), while the Stone / Brand wizards still
   * show Next. So: click Next when it is on screen; when only Submit is,
   * there is no next step and this is a no-op; otherwise wait for either.
   * Returns true when Next was clicked.
   */
  async clickNext() {
    const next = this.nextBtn.locator('visible=true').last();
    const submit = this.submitBtn.locator('visible=true').last();
    const deadline = Date.now() + T(15_000);
    while (Date.now() < deadline) {
      if (await next.isVisible().catch(() => false)) {
        await next.click();
        return true;
      }
      if (await submit.isVisible().catch(() => false)) {
        console.log(`${this.tabName} wizard: no Next step on screen - Submit is already offered`);
        return false;
      }
      await this.page.waitForTimeout(300);
    }
    await next.click(); // neither appeared: let the normal timeout report it
    return true;
  }

  async submit() {
    const pattern = this.submitApiPattern || /Inward/i;
    // Grid refreshes and keep-alives are POSTs too - never count them as the
    // save. And the QA server can take >60s on master-data saves.
    const noise = /GetAll|Pagination|KeepAlive|GetMasterData|GetLocation/i;
    const isSave = (url, method) => pattern.test(url) && !noise.test(url) && method === 'POST';
    await this.fillPureRateIfEmpty();
    // Watch the save REQUEST, not just a 200 response. A save still pending
    // after 25 s (11-11-2026: qa's gateway answered Users > CreateUser with
    // 504 after 30 s) used to look like "no request", Submit was clicked
    // again, and the backend saved BOTH -> duplicate users with the same
    // Login Name. Never resubmit while a save is in flight; a non-2xx
    // answer fails right here with the server's message instead of waiting
    // 120 s for a 200 that will never come.
    const sawRequest = this.page.waitForRequest((q) => isSave(q.url(), q.method()), { timeout: 120_000 });
    sawRequest.catch(() => {});
    const resp = this.page.waitForResponse(
      (r) => isSave(r.url(), r.request().method()),
      { timeout: 120_000 },
    );
    resp.catch(() => {}); // observed below; never an unhandled rejection
    const toast = this.watchSaveToast(130_000); // armed with the click; the save itself can take >60s
    await this.submitBtn.click();
    await this.answerBarcodeOrLotDialog();
    // A Submit that fires no request within 25 s is a silently invalid form:
    // say which controls, fill what can be filled, and click once more.
    const fired = await Promise.race([sawRequest.then(() => true), this.page.waitForTimeout(25_000).then(() => false)]);
    if (!fired) {
      const invalid = await this.invalidControls();
      console.log(`${this.tabName} submit: no save request after 25 s - invalid controls: ${JSON.stringify(invalid)} - retrying Submit`);
      await this.fillPureRateIfEmpty();
      if (this.fillMandatoryEmptySelects) await this.fillMandatoryEmptySelects();
      await this.submitBtn.click({ timeout: 3_000 }).catch(() => {});
      await this.answerBarcodeOrLotDialog();
    }
    const r = await resp; // TimeoutError after 120 s with no answer at all
    if (!r.ok()) {
      const text = (await r.text().catch(() => '')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
      const path = r.url().replace(/^https?:\/\/[^/]+/, '');
      const err = new Error(`${this.tabName} submit: POST ${path} answered ${r.status()}${text ? ` - ${text}` : ''}`);
      if (r.status() < 500) throw err;
      // qa's gateway gives up after ~30 s while the backend still completes the
      // save (CreateUser 11-11, CreateProductionConcept 20-11, CreateStockInwardStone
      // 01-12-2026 at 15:49: 504 after 37 s): never resubmit - look OUR inward up
      // in the list instead and carry on with its receipt number.
      const recovered = await this.recoverFromListAfter5xx(err);
      if (recovered) return recovered;
      throw err;
    }
    await this.reportSaveToast(`${this.tabName} submit`, toast);
    const body = await r.json().catch(() => null);
    this.lastSaveBody = body; // voucherNumber() falls back to it when no Print dialog opens
    return body;
  }

  /**
   * After a 5xx on the save: the summary panel still shows what was submitted
   * (vendor, gross weight), so re-open this tab's list and take its newest row
   * when it was created minutes ago by this login for that vendor and weight.
   * Returns a save-shaped body { data: { receiptNo } } (voucherNumber() reads
   * it) or null when the newest row is not ours. The list rows carry no
   * invoice number (GetAllStockInward<Tab>WithPagination: receiptNo, vendorName,
   * grossWeight, noofPcs, createdUser, createdDate), hence the vendor + weight
   * + age match.
   */
  async recoverFromListAfter5xx(err) {
    const summary = await this.summaryText().catch(() => '');
    const vendor = (summary.match(/Vendor Name\s*:\s*([^:]+?)\s+(?:Grams|Gross|Stone|Net|Pcs|Amount|$)/i) || [])[1] || '';
    const gross = Number((summary.match(/Gross Weight\s*:\s*([\d.,]+)/i) || [])[1]?.replace(/,/g, '') || NaN);
    console.log(`${this.tabName} submit: ${String(err.message).slice(0, 120)} - looking the inward up in the list (vendor "${vendor}", gross ${isNaN(gross) ? '?' : gross})`);
    const listed = this.page.waitForResponse((x) => new RegExp(`GetAllStockInward${this.tabName}WithPagination`, 'i').test(x.url()) && x.request().method() === 'POST', { timeout: T(90_000) }).catch(() => null);
    await this.open();
    await this.selectTab();
    const r = await listed;
    const body = r ? await r.json().catch(() => null) : null;
    const rows = (body && body.data) || [];
    const top = rows[0];
    if (!top) { console.log(`${this.tabName} submit: the list has no rows for this business date - not recovered`); return null; }
    const ageMin = top.createdDate ? Math.abs(Date.now() - new Date(top.createdDate).getTime()) / 60_000 : Infinity;
    const vendorOk = !vendor || !top.vendorName || top.vendorName.trim().toLowerCase() === vendor.trim().toLowerCase();
    // Metal rows carry grossWeight, Stone rows stoneGrossWeight (S216 probe 01-12-2026)
    const topGross = top.grossWeight ?? top.stoneGrossWeight;
    const grossOk = isNaN(gross) || topGross === undefined || topGross === null || Math.abs(Number(topGross) - gross) < 0.01;
    const ours = ageMin < 20 && vendorOk && grossOk;
    if (!ours) {
      console.log(`${this.tabName} submit: newest listed inward ${top.receiptNo} (${top.vendorName}, ${topGross} g, created ${top.createdDate}, ${ageMin.toFixed(1)} min ago) is not ours - not recovered`);
      return null;
    }
    console.log(`${this.tabName} submit: recovered ${top.receiptNo} from the list (${top.vendorName}, ${topGross} g, created ${top.createdDate}, ${ageMin.toFixed(1)} min ago) after the ${String(err.message).match(/answered (\d+)/)?.[1] || '5xx'}`);
    const saveShaped = { code: 1001, message: `recovered from the list after a gateway error: ${top.receiptNo}`, data: { receiptNo: String(top.receiptNo) } };
    this.lastSaveBody = saveShaped;
    return saveShaped;
  }

  /** The RC / voucher number shown on the post-submit Print dialog (e.g. M137). */
  async voucherNumber() {
    const p = this.printDialog.locator('p');
    const dialogShown = await p.first().waitFor({ state: 'visible', timeout: T(15_000) }).then(() => true).catch(() => false);
    if (!dialogShown) {
      // At the Kakkanad (head office) login the post-save Print dialog does
      // not open (GetPrintTemplateByConfiguration answers 501 - no template
      // configured for that location, 22-10-2026); the document number is
      // still in the save response.
      const d = (this.lastSaveBody && this.lastSaveBody.data) || {};
      const fromSave = d.receiptNo || d.docNo || d.voucherNo || d.voucherNumber || '';
      console.log(`${this.tabName}: no Print dialog after the save - voucher number ${fromSave ? `"${fromSave}" taken from the save response` : 'NOT found in the save response either'}`);
      if (fromSave) return fromSave;
      await p.first().waitFor({ state: 'visible', timeout: T(15_000) }); // last chance, then the original error
    }
    for (const t of await p.allTextContents()) {
      const m = t.trim().match(/^[A-Z]+\d+$/);
      if (m) return m[0];
    }
    const txt = ((await this.printDialog.innerText()) || '').replace(/\s+/g, ' ');
    const m = txt.match(/Voucher Number\s*:\s*([A-Z0-9-]+)/i);
    return m ? m[1] : '';
  }

  async summaryText() {
    return ((await this.summaryPanel.innerText()) || '').replace(/\s+/g, ' ').trim();
  }

  /**
   * Attach a file through an "Add Files" control: opens the Upload Files
   * dialog, injects the file straight into its input[type=file], commits
   * with "Add Image", then closes the dialog. Pages can render several Add
   * Files controls at once (order form + a sample/item panel) - last:true
   * targets the newest visible one.
   */
  async attachFileViaAddFiles(filePath, { last = false, nth = null } = {}) {
    const btns = this.page.getByRole('button', { name: 'Add Files' }).locator('visible=true');
    const btn = nth !== null ? btns.nth(nth) : last ? btns.last() : btns.first();
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    const dlg = this.page
      .locator('[role="dialog"], .modal, ngb-modal-window, .offcanvas')
      .filter({ hasText: 'Upload Files' })
      .last();
    await dlg.waitFor({ state: 'visible', timeout: 15_000 });

    await dlg.locator('input[type="file"]').first().setInputFiles(filePath);
    await this.settle(1_500);

    const addImage = dlg.getByRole('button', { name: 'Add Image' });
    await addImage.waitFor({ state: 'visible', timeout: 15_000 });
    await addImage.click();
    await this.settle(1_500);

    await dlg.getByRole('button', { name: 'Close' }).last().click();
    await dlg.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    console.log('Add Files: image attached and dialog closed');
  }

  /**
   * The inward forms' Add Files panel (08-12-2026). Two variants, neither a
   * role=dialog / .modal:
   * - "Upload Documents" (Metal, Brand, Stone): choosing the file shows a
   *   preview + "Add Image"; Add Image moves it under "Uploaded Files:"
   *   ("No images available" goes away); then Close.
   * - "Upload Files" (Alloy, Bullion): choose the file, then "Save".
   * The panel is found by its heading; the container is the nearest ancestor
   * holding the file input.
   */
  async uploadViaInwardAddFiles(filePath, nth = 0) {
    const name = require('path').basename(filePath);
    const btn = this.page.getByRole('button', { name: 'Add Files' }).locator('visible=true').nth(nth);
    await btn.scrollIntoViewIfNeeded();
    await btn.click();
    const heading = this.page.getByRole('heading', { name: /^Upload (Files|Documents)$/ }).locator('visible=true').last();
    await heading.waitFor({ state: 'visible', timeout: 15_000 });
    const variant = ((await heading.innerText()) || '').trim();
    // the panel = nearest ancestor holding the footer "Close" text button (the
    // file input is NOT a stable anchor: it disappears once the preview shows)
    const panel = heading.locator('xpath=ancestor::*[.//button[normalize-space(.)="Close"]][1]');

    await panel.locator('input[type="file"]').first().setInputFiles(filePath);
    await this.settle(1_500);

    // "Add Image" (Metal/Brand/Stone), "Add File" (Bullion)
    const addImage = panel.getByRole('button', { name: /^Add (Image|File)$/i });
    const save = panel.getByRole('button', { name: /^Save$/ });
    // the preview + Add Image render a moment after the file is chosen
    await addImage.first().or(save).first().waitFor({ state: 'visible', timeout: 20_000 }).catch(() => {});
    if (await addImage.first().isVisible().catch(() => false)) {
      await addImage.first().click();
      await this.settle(1_500);
      const empty = panel.getByText('No images available');
      await empty.waitFor({ state: 'hidden', timeout: 30_000 });
    } else if (await save.isVisible().catch(() => false)) {
      await panel.getByText(name).first().waitFor({ state: 'visible', timeout: 15_000 }).catch(() => {
        console.log(`Add Files: "${name}" not shown in the ${variant} panel before Save`);
      });
      await save.click();
      await this.waitForIdle().catch(() => {});
      await this.settle(1_500);
    } else {
      throw new Error(`Add Files (${variant}): neither Add Image nor Save offered after choosing ${name}`);
    }

    // close the panel when Save did not already
    if (await heading.isVisible().catch(() => false)) {
      await panel.getByRole('button', { name: 'Close' }).last().click().catch(() => {});
      await heading.waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {});
    }
    console.log(`Add Files (${variant}): ${name} uploaded`);
  }

  /**
   * 08-12-2026 (user): every inward page that offers "Add Files" gets a demo
   * image uploaded before the page is left / saved. Uploads one image through
   * EACH visible Add Files control on the current page (header block, item
   * block, ...) and returns how many it filled. `where` only labels the log.
   */
  async attachDemoImageOnPage(where = 'page', filePath = DEMO_FILES.image1) {
    const btns = this.page.getByRole('button', { name: 'Add Files' }).locator('visible=true');
    const count = await btns.count();
    for (let i = 0; i < count; i++) {
      await this.uploadViaInwardAddFiles(filePath, i);
    }
    console.log(`Add Files on ${where}: ${count} control(s) filled with ${require('path').basename(filePath)}`);
    return count;
  }

  /**
   * Post-save print template check - RETIRED 04-12-2026 (user: "remove click
   * on preview action after save from all scripts"). The Print dialog's
   * "(F4) Preview" is no longer clicked anywhere; callers only close the
   * dialog. Kept as a no-op so printPreviewError stays null for the specs
   * that still assert it. Returns 'skipped'.
   */
  async verifyPrintPreview() {
    return 'skipped';
  }

  /**
   * Post-save proof: the record must show up in the page's list view (the
   * data table shown on load). Navigates back to the list (open + tab by
   * default, or a custom prepare()), then polls page 1 with reloads - lists
   * are newest-first but the grid can lag the save by a few seconds.
   */
  async verifyRowInList(rowText, { prepare } = {}) {
    if (prepare) {
      await prepare();
    } else {
      await this.open();
      if (this.selectTab) await this.selectTab().catch(() => {});
    }
    for (let i = 0; i < 5; i++) {
      await this.waitForIdle();
      await this.settle(2_500);
      if ((await this.gridRows.filter({ hasText: rowText }).count()) > 0) {
        console.log(`list view shows the saved record: ${rowText}`);
        return true;
      }
      await this.page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    }
    throw new Error(`Saved record "${rowText}" never appeared in the list view`);
  }
}

function escapeRe(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Option-text matcher. `exact` anchors the whole label (no "Sioniq QA" /
 * "Sioniq QA1" traps) but is tolerant of SPACING: a space in the wanted text
 * matches any run of spaces, including none - master values get renamed
 * ("Test 2" -> "Test2", Descriptionttest, 23-11-2026) and the specs still say
 * "Test 2". Loose mode is the old case-insensitive substring match.
 */
function optionPattern(optionText, exact) {
  const spaced = String(optionText).trim().split(/\s+/).map(escapeRe).join(String.raw`\s*`);
  return exact
    ? new RegExp(String.raw`^\s*` + spaced + String.raw`\s*$`)
    : new RegExp(spaced, 'i');
}

module.exports = { StockInwardBasePage, escapeRe, optionPattern };
