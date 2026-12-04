const { BasePage } = require('./BasePage');
const { T } = require('../utils/timeouts');

/**
 * Print Builder - Intelligence Engine > Print Builder (probed 04-12-2026).
 *
 * DASHBOARD  /invoice-dashboard: category cards (Templates / Layouts /
 *   Components / Assets / Variables), a "Recent | Favourites" file list
 *   (NOT a <table>: div.table-row rows with .th-name / .th-path cells and
 *   Edit / Delete title-buttons), a Search box that re-posts
 *   PrintTemplate/GetPrintTemplateDtlsForPrintbuilderWithPagination with the
 *   typed searchValue, a Settings button (/invoice-dashboard/
 *   print-template-configuration - the transaction-type -> template mapping)
 *   and "+ New Template".
 *
 * DESIGNER  /custom-print-template-builder/<guid> (New Template): a canvas
 *   builder. The title "Untitled Template" is NOT editable by click - the
 *   "more" (ri-more-2-fill) menu holds Export / Rename / Favourite / Clear
 *   all / More info / Delete, and Rename swaps the title for an inline
 *   input.pb-rename-input (type + Enter). Save Template without a name
 *   toasts "Name required". The right CONFIGURATION panel holds the
 *   Transaction type ng-select (typeahead, panel appended to body; the
 *   list is the app's transaction types - "Metal Inward", "Estimation", ...)
 *   and the Properties | Layers tabs ("LAYERS (n)"). The left Insert palette
 *   (button.pb-insert-btn: Text / Shapes / Image / Dynamic Image / QR Code /
 *   Assets / Table / Totals / Columns / Headers / Footers / Blocks) opens a
 *   drawer of button.pb-drawer-item entries (Text: Heading / Text Box /
 *   Paragraph / Default / Copy Label); a CLICK on an entry drops the element
 *   on the page (div.text-element "Heading Text") - no drag needed.
 *   Save Template posts PrintTemplate/CreatePrintTemplate ->
 *   { code: 1001, message: "Saved successfully!", data: { transactionRefernceID,
 *   receiptNo: <template name> } }, the button reads "Saving..." meanwhile and
 *   the designer stays open on the same URL.
 */
const ROUTE = '/invoice-dashboard';
const DESIGNER_RE = /custom-print-template-builder/;
const LIST_RE = /GetPrintTemplateDtlsForPrintbuilderWithPagination/i;
const HEADERS = new WeakMap(); // page -> last PrintTemplate API request headers
// dataset preference, in order (user 04-12-2026)
const DATASET_TIERS = [/header/i, /item\s*details?/i, /invoice\s*details?/i, /metal\s*details?/i, /stone\s*details?/i, /brand\s*details?/i];

class PrintBuilderPage extends BasePage {
  constructor(page) {
    super(page);
    // the app's own API headers (auth token etc.), captured from its PrintTemplate
    // calls so templateExists() can ask the list API without touching the screen.
    // Kept per browser page (the chain shares one page across tests, while the
    // fixture builds a new page object per test).
    if (!HEADERS.has(page)) {
      HEADERS.set(page, null);
      page.on('request', (req) => {
        if (/\/sioniq\/PrintTemplate\//i.test(req.url())) {
          const h = req.headers();
          if (h.authorization || h.Authorization) HEADERS.set(page, h);
        }
      });
    }
    this.newTemplateBtn = page.locator('button').filter({ hasText: /New Template/ }).locator('visible=true');
    this.saveTemplateBtn = page.locator('button').filter({ hasText: /Save Template|Saving/ }).locator('visible=true');
    this.titleSpan = page.locator('span.fw-bold.cursor-pointer').locator('visible=true');
    this.renameInput = page.locator('input.pb-rename-input');
    this.searchBox = page.locator('.search-box input, input[placeholder="Search"]').locator('visible=true');
  }

  /** Await the dashboard's paged list response, resolving to its JSON (or null). */
  listResponse(predicate = () => true, timeout = T(60_000)) {
    return this.page.waitForResponse((r) => LIST_RE.test(r.url()) && predicate(r), { timeout })
      .then((r) => r.json().catch(() => null))
      .catch(() => null);
  }

  /**
   * A visible button whose text matches re - checked with waitForFunction,
   * NOT locator.waitFor: the dashboard shows the app's transparent
   * ngx-spinner overlay (opacity 0, full page) 4-6 s after it boots, and a
   * locator wait that starts while it is up hands over to the fixture's
   * overlay handler and never came back (TC-PRB-04, 04-12-2026). The overlay
   * is then waited out explicitly, capped, before the caller clicks.
   */
  async waitForButton(re, timeout = T(60_000), { overlay = true } = {}) {
    await this.page.waitForFunction((src) => {
      const r = new RegExp(src);
      return [...document.querySelectorAll('button')].some((b) => r.test((b.textContent || '').trim()) && !!b.offsetParent);
    }, re.source, { timeout });
    if (overlay) await this.page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: T(30_000) }).catch(() => {});
  }

  /**
   * Click a control the moment it exists, even under the app's loading
   * overlay: a DOM click event reaches the Angular (click) handler directly,
   * so nothing waits for the spinner to clear (user 04-12-2026: "there is some
   * delay after save, then to create new template. remove the wait").
   */
  async clickNow({ selector = 'button', text = null }, what, timeout = T(60_000)) {
    // page script, not a locator: locator waits / actions hand over to the
    // fixture's overlay handler while the spinner is up and stalled 60 s
    // (Alloy Inward, 04-12-2026)
    const find = ({ selector, text }) => {
      const r = text ? new RegExp(text) : null;
      return [...document.querySelectorAll(selector)].find((b) => !r || r.test((b.textContent || '').trim())) || null;
    };
    await this.page.waitForFunction(find, { selector, text }, { timeout });
    await this.page.evaluate((arg) => {
      const r = arg.text ? new RegExp(arg.text) : null;
      const el = [...document.querySelectorAll(arg.selector)].find((b) => !r || r.test((b.textContent || '').trim()));
      el.click();
    }, { selector, text });
    console.log(`print builder: ${what} clicked`);
  }

  async waitForDashboard() {
    await this.page.waitForURL((u) => u.pathname.startsWith(ROUTE), { timeout: T(60_000) });
    await this.waitForButton(/New Template/);
    await this.waitForIdle();
    await this.settle(2_000);
  }

  /** Dashboard by route. */
  async open() {
    const list = this.listResponse();
    await this.goto(ROUTE);
    await this.waitForDashboard();
    return list;
  }

  /**
   * Dashboard the way a user reaches it: sidebar "Intelligence Engine" (a
   * collapsed side-nav-link) then its "Print Builder" entry. Falls back to
   * the route when the sidebar is not on screen (condensed layout).
   * Resolves to the first list response body ({ totalRecords, data[] }).
   */
  async openFromMenu() {
    if (!this.page.url().startsWith('http')) await this.goto('/');
    const ie = this.page.locator('a.side-nav-link').filter({ hasText: /^\s*Intelligence Engine\s*$/ }).locator('visible=true').first();
    const pb = this.page.locator('a[href="/invoice-dashboard"]').locator('visible=true').first();
    const list = this.listResponse();
    if (await ie.isVisible({ timeout: T(10_000) }).catch(() => false)) {
      if ((await ie.getAttribute('aria-expanded')) !== 'true') await ie.click({ timeout: T(15_000) });
      if (await pb.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await pb.click({ timeout: T(15_000) });
        console.log('print builder: opened from the sidebar (Intelligence Engine > Print Builder)');
      } else {
        console.log('print builder: Intelligence Engine expanded but no Print Builder entry visible - using the route');
        await this.goto(ROUTE);
      }
    } else {
      console.log('print builder: sidebar link not visible - using the route');
      await this.goto(ROUTE);
    }
    await this.waitForDashboard();
    return list;
  }

  /** Category counts from the sidebar ("Templates 129", ...). */
  async categoryCounts() {
    const text = await this.page.locator('body').innerText();
    const grab = (label) => Number((text.replace(/\s+/g, ' ').match(new RegExp(`${label} (\\d+)`)) || [])[1]) || 0;
    return { templates: grab('Templates'), layouts: grab('Layouts'), components: grab('Components'), assets: grab('Assets'), variables: grab('Variables') };
  }

  // ---------------------------------------------------------------- designer

  async newTemplate() {
    // no overlay / idle / settle waits: the next action (the Transaction type
    // pick) waits for what it needs itself
    await this.waitForButton(/New Template/, T(60_000), { overlay: false });
    await this.clickNow({ selector: 'button', text: 'New Template' }, 'New Template');
    await this.page.waitForURL((u) => DESIGNER_RE.test(u.pathname), { timeout: T(60_000) });
    await this.waitForButton(/Save Template/, T(60_000), { overlay: false });
    return new URL(this.page.url()).pathname.split('/').pop();
  }

  async templateTitle() {
    return ((await this.titleSpan.first().textContent({ timeout: T(15_000) }).catch(() => '')) || '').trim();
  }

  /** "more" menu > Rename > inline input > Enter; verified against the title. */
  async rename(name) {
    const more = this.page.locator('button:has(i.ri-more-2-fill)').locator('visible=true').first();
    for (let attempt = 1; attempt <= 3; attempt++) {
      await more.click({ timeout: T(15_000) });
      const rename = this.page.locator('button.pb-ctx-item, .pb-ctx-item').filter({ hasText: /^\s*Rename\s*$/ }).locator('visible=true').first();
      await rename.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
      await rename.click({ timeout: 5_000 }).catch(() => {});
      const input = this.renameInput.locator('visible=true').first();
      if (await input.isVisible({ timeout: 3_000 }).catch(() => false)) {
        await input.fill(name);
        await input.press('Enter');
        await this.settle(1_000);
        const title = await this.templateTitle();
        if (title === name) { console.log(`print builder: template renamed to "${name}"`); return; }
        console.log(`print builder: title reads "${title}" after Rename (attempt ${attempt})`);
      } else {
        console.log(`print builder: Rename input did not appear (attempt ${attempt})`);
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
    throw new Error(`print builder: could not rename the template to "${name}"`);
  }

  transactionTypeSelect() {
    return this.page.getByText('Transaction type', { exact: true }).locator('visible=true').first().locator('xpath=following::ng-select[1]');
  }

  async transactionTypeValue() {
    const v = this.transactionTypeSelect().locator('.ng-value');
    if (!(await v.count())) return '';
    return ((await v.first().textContent().catch(() => '')) || '').trim();
  }

  /** CONFIGURATION > Transaction type (typeahead ng-select, exact option). */
  async pickTransactionType(name) {
    const select = this.transactionTypeSelect();
    // a fresh designer loads its lists behind the overlay: the pick is the first
    // thing that genuinely needs it gone (waitForFunction, not a locator wait,
    // which hangs on the fixture's overlay handler)
    await this.page.waitForFunction(() => [...document.querySelectorAll('*')].some((n) => n.children.length === 0 && (n.textContent || '').trim() === 'Transaction type' && n.offsetParent), null, { timeout: T(60_000) });
    await this.waitForOverlayGone(T(60_000));
    // names compared without spaces and case: typing the full "Unregistered
    // Purchase Estimation" filtered the list to nothing (its label is spaced
    // differently, 04-12-2026), so only the FIRST word is typed and the option
    // is matched by its squeezed text
    const squeeze = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const want = squeeze(name);
    const firstWord = String(name).trim().split(/\s+/)[0];
    for (let attempt = 1; attempt <= 3; attempt++) {
      await select.locator('.ng-select-container').click({ timeout: T(60_000) });
      const search = select.locator('input[role="combobox"]');
      if (await search.count()) await search.fill(attempt === 3 ? '' : firstWord);
      await this.page.waitForTimeout(600);
      // click the matching option by page script (scrolls the virtual list when needed)
      const picked = await this.page.evaluate(async (target) => {
        const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
        const panel = document.querySelector('.ng-dropdown-panel .ng-dropdown-panel-items');
        if (!panel) return 'no panel';
        panel.scrollTop = 0;
        for (let i = 0; i < 80; i++) {
          const opt = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((o) => sq(o.textContent) === target);
          if (opt) { opt.click(); return 'clicked'; }
          const before = panel.scrollTop;
          panel.scrollTop += 200;
          await new Promise((r) => setTimeout(r, 150));
          if (panel.scrollTop === before) break;
        }
        return 'missing';
      }, want).catch((e) => `error ${String(e).split('\n')[0]}`);
      if (picked === 'clicked') {
        await this.waitForIdle();
        await this.settle(2_000);
        const got = await this.transactionTypeValue();
        if (squeeze(got) === want) { console.log(`print builder: transaction type "${got}"`); return; }
        console.log(`print builder: transaction type reads "${got}" after picking "${name}" (attempt ${attempt})`);
      } else {
        const offered = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
        console.log(`print builder: "${name}" not offered on open ${attempt} (${JSON.stringify(offered.slice(0, 12))})`);
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
    throw new Error(`print builder: the Transaction type select never offered "${name}"`);
  }

  /** Elements currently on the page (text elements). */
  async elementCount() {
    return this.page.locator('.builder-canvas-main .text-element, .builder-canvas-main [class*="-element"]').locator('visible=true').count();
  }

  /**
   * Insert palette: open a group (Text / Shapes / Table ...) and click one of
   * its drawer entries (Heading / Text Box / Paragraph ...). A click drops
   * the element on the page; verified by the element count growing.
   */
  async insertElement(group, entry) {
    const before = await this.elementCount();
    const groupBtn = this.page.locator('button.pb-insert-btn').filter({ hasText: new RegExp(`^\\s*${group}\\s*$`) }).locator('visible=true').first();
    if (await groupBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
      await groupBtn.click({ timeout: T(15_000) });
      await this.settle(800);
    }
    const item = this.page.locator('button.pb-drawer-item').filter({ hasText: new RegExp(`^\\s*${entry}\\s*$`) }).locator('visible=true').first();
    await item.waitFor({ state: 'visible', timeout: T(15_000) });
    await item.click({ timeout: T(15_000) });
    await this.settle(1_500);
    const after = await this.elementCount();
    if (after <= before) throw new Error(`print builder: Insert > ${group} > ${entry} added no element (${before} -> ${after})`);
    console.log(`print builder: inserted ${group} > ${entry} (${after} element${after === 1 ? '' : 's'} on the page)`);
    // back to the palette root so the next group is clickable
    const back = this.page.locator('button:has(i.ri-arrow-left-s-line)').locator('visible=true').first();
    if (await back.isVisible({ timeout: 1_000 }).catch(() => false)) { await back.click().catch(() => {}); await this.settle(500); }
    return after;
  }

  // ------------------------------------------------------------ table element

  /**
   * All transaction types the CONFIGURATION select offers (its panel is
   * virtual-scrolled, so it is scrolled from the top and read window by
   * window). 97 on qa, 04-12-2026.
   */
  async transactionTypes() {
    const select = this.transactionTypeSelect();
    await select.waitFor({ state: 'visible', timeout: T(30_000) });
    await select.locator('.ng-select-container').click({ timeout: T(15_000) });
    const panel = this.page.locator('.ng-dropdown-panel .ng-dropdown-panel-items').first();
    await panel.waitFor({ state: 'visible', timeout: T(15_000) });
    await panel.evaluate((p) => { p.scrollTop = 0; });
    const all = [];
    for (let i = 0; i < 80; i++) {
      const seen = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
      for (const s of seen) if (s && !all.includes(s)) all.push(s);
      const atEnd = await panel.evaluate((p) => { const b = p.scrollTop; p.scrollTop += 200; return p.scrollTop === b; });
      await this.page.waitForTimeout(200);
      if (atEnd) break;
    }
    await this.page.keyboard.press('Escape').catch(() => {});
    return all;
  }

  tableSettingsForm() {
    return this.page.locator('form.table-settings-form').locator('visible=true').first();
  }

  /**
   * Insert > Table is DRAG-ONLY (a click adds nothing, 04-12-2026): the
   * palette button is dragged onto the page; the drop opens the "Table
   * Settings" modal (form.table-settings-form inside .modal-content).
   */
  async dragTableOntoPage() {
    const tableBtn = this.page.locator('button.pb-insert-btn').filter({ hasText: /^\s*Table\s*$/ }).locator('visible=true').first();
    await tableBtn.waitFor({ state: 'visible', timeout: T(30_000) });
    const hint = this.page.getByText('Add elements from the left panel').first();
    const target = (await hint.boundingBox().catch(() => null)) || (await this.page.locator('.builder-canvas-main').boundingBox());
    for (let attempt = 1; attempt <= 3; attempt++) {
      const sb = await tableBtn.boundingBox();
      await this.page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
      await this.page.mouse.down();
      await this.page.mouse.move(sb.x + 60, sb.y, { steps: 5 });
      await this.page.mouse.move(target.x + target.width / 2, target.y - 150, { steps: 15 });
      await this.page.mouse.move(target.x + target.width / 2 + 5, target.y - 145, { steps: 5 });
      await this.page.mouse.up();
      if (await this.tableSettingsForm().isVisible({ timeout: 8_000 }).catch(() => false)) {
        console.log(`print builder: table dropped on the page (attempt ${attempt})`);
        return;
      }
      console.log(`print builder: table drop opened no Table Settings (attempt ${attempt})`);
    }
    throw new Error('print builder: dragging Insert > Table onto the page never opened Table Settings');
  }

  async pickModalOption(select, optionText, what) {
    const re = new RegExp(`^\\s*${String(optionText).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');
    for (let attempt = 1; attempt <= 3; attempt++) {
      await select.locator('.ng-select-container').click({ timeout: T(15_000) });
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: re }).first();
      if (await opt.isVisible({ timeout: 4_000 }).catch(() => false)) {
        await opt.click();
        await this.settle(600);
        return;
      }
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    throw new Error(`print builder: ${what}: option "${optionText}" never offered`);
  }

  async optionsOf(select) {
    await select.locator('.ng-select-container').click({ timeout: T(15_000) });
    await this.page.waitForTimeout(600);
    // ng-select shows "No items found" as a (disabled) option when the list is empty
    const opts = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter((t) => t && !/^No items found$/i.test(t));
    await this.page.keyboard.press('Escape').catch(() => {});
    return opts;
  }

  /**
   * The table dataset (user 04-12-2026): a Header dataset when there is one,
   * else Item Details, Invoice Details, Metal Details, Stone Details, Brand
   * Details (DATASET_TIERS); custom-data sets never. `prefer` (PRINT_DATASET)
   * wins when offered.
   */
  static chooseDataset(datasets, prefer = null) {
    if (!datasets || !datasets.length) return null;
    const exact = prefer && datasets.find((d) => d.toLowerCase() === String(prefer).toLowerCase());
    if (exact) return exact;
    // user 04-12-2026 (3rd rule): "use header dataset when available else item
    // details, invoice details, metal details, stone details, brand details".
    // Custom-data sets stay out; within a tier the shortest (most general) name
    // wins. No match at all -> the first non-custom name.
    const ok = datasets.filter((d) => !/custom/i.test(d));
    const best = (re) => ok.filter((d) => re.test(d)).sort((a, b) => a.length - b.length || a.localeCompare(b))[0];
    for (const re of DATASET_TIERS) {
      const hit = best(re);
      if (hit) return hit;
    }
    return ok[0] || datasets[0];
  }

  /**
   * Table Settings: Table Type "Data Table", the row dataset (prefer a name
   * ending in "Header", then one containing "Item", else the first), Show
   * Header off, Column = columns, ROWS "+ Add" until rows exist (the Row
   * box is disabled - it only mirrors the ROWS list), every added row bound
   * to the same dataset, then the modal's own close button.
   * Returns { dataset, datasets } (dataset null when the type has none).
   */
  async configureDataTable({ columns = 10, rows = 5, preferDataset = null } = {}) {
    const form = this.tableSettingsForm();
    await form.waitFor({ state: 'visible', timeout: T(15_000) });
    const modal = form.locator('xpath=ancestor::div[contains(@class,"modal-content")][1]');
    await this.pickModalOption(form.locator('ng-select[formcontrolname="tableType"]'), 'Data Table', 'Table Type');

    const datasetSelects = () => form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true');
    const datasets = await this.optionsOf(datasetSelects().first());
    const dataset = PrintBuilderPage.chooseDataset(datasets, preferDataset);
    console.log(`print builder: datasets ${JSON.stringify(datasets)} -> "${dataset}"`);
    if (dataset) await this.pickModalOption(datasetSelects().first(), dataset, 'row 1 dataset');

    const showHeader = form.locator('#showHeader');
    if (await showHeader.isChecked().catch(() => false)) { await showHeader.click({ force: true }); await this.settle(400); }
    const colInput = form.getByText(/^\s*Column\s*:?\s*$/).locator('xpath=following::input[1]');
    await colInput.fill(String(columns));
    await colInput.press('Tab');
    await this.settle(600);

    const addRow = form.locator('button').filter({ hasText: /^\s*Add\s*$/ }).locator('visible=true').first();
    for (let i = (await datasetSelects().count()); i < rows; i++) {
      await addRow.click({ timeout: T(15_000) });
      await this.settle(600);
      if (dataset) await this.pickModalOption(datasetSelects().nth(i), dataset, `row ${i + 1} dataset`);
    }
    const rowInput = form.getByText(/^\s*Row\s*:?\s*$/).locator('xpath=following::input[1]');
    const rowCount = await rowInput.inputValue().catch(() => '?');
    console.log(`print builder: table ${rowCount} row(s) x ${columns} column(s), Show Header ${await showHeader.isChecked().catch(() => '?')}`);

    await modal.locator('.btn-close').first().click({ force: true, timeout: T(15_000) });
    await form.waitFor({ state: 'hidden', timeout: T(15_000) }).catch(() => {});
    if (await form.isVisible().catch(() => false)) throw new Error('print builder: Table Settings did not close');
    await this.settle(1_000);
    return { dataset, datasets, rows: Number(rowCount) || rows };
  }

  /**
   * Properties > TRANSFORM of the selected element (X / Y / W / H / R° / Op).
   * The table stays selected after its settings modal closes; when the
   * section is not on screen the table's first cell is clicked to select it.
   * Returns the values read back.
   */
  async setTransform({ x, y, w, h, r } = {}) {
    const section = this.page.getByText(/^\s*TRANSFORM\s*$/i).locator('visible=true').first();
    if (!(await section.isVisible({ timeout: 3_000 }).catch(() => false))) {
      await this.page.locator('button').filter({ hasText: /^\s*Properties\s*$/ }).locator('visible=true').first().click({ timeout: 5_000 }).catch(() => {});
      if (!(await section.isVisible({ timeout: 2_000 }).catch(() => false))) {
        await this.cellInput(0, 0).click({ timeout: T(15_000) }).catch(() => {});
        await this.settle(600);
      }
    }
    await section.waitFor({ state: 'visible', timeout: T(15_000) });
    // the six boxes follow the heading in DOM order: X, Y, W, H, R°, Op
    // (a label-relative XPath landed one field off on 04-12-2026 - X went
    // into Y and the height into the rotation, tilting the saved table)
    const ORDER = ['X', 'Y', 'W', 'H', 'R°', 'Op'];
    const box = (label) => section.locator(`xpath=following::input[${ORDER.indexOf(label) + 1}]`);
    const out = {};
    for (const [label, value] of [['X', x], ['Y', y], ['W', w], ['H', h], ['R°', r]]) {
      if (value === undefined || value === null) continue;
      const input = box(label);
      await input.waitFor({ state: 'visible', timeout: T(10_000) });
      await input.fill(String(value));
      await input.press('Enter');
      await input.press('Tab');
      await this.settle(400);
      out[label] = await input.inputValue().catch(() => '');
    }
    console.log(`print builder: transform set ${JSON.stringify(out)}`);
    return out;
  }

  cellInput(row, col) {
    return this.page.locator(`.builder-canvas-main td.cell-wrapper[rowindex="${row}"][cellindex="${col}"] input.cell-input`).first();
  }

  async tableShape() {
    return this.page.evaluate(() => {
      const tds = [...document.querySelectorAll('.builder-canvas-main td.cell-wrapper')];
      const rows = new Set(tds.map((t) => t.getAttribute('rowindex')));
      const cols = new Set(tds.map((t) => t.getAttribute('cellindex')));
      return { rows: rows.size, cols: cols.size, cells: tds.length };
    });
  }

  /**
   * Some transaction types (Estimation, 04-12-2026) reveal a second
   * CONFIGURATION select, "Data Context", under the Transaction type; a
   * table drop without it toasts "Please select Data Context to insert
   * Table". Picks `prefer` when offered, else the first option. Returns the
   * picked text ('' when the select is not on screen).
   */
  async pickDataContextIfOffered(prefer = null, { repick = false } = {}) {
    // the select right after Transaction type: a Data Context select (label
    // mentions "context", or it is still empty) - the ruler-unit select that
    // follows when there is none always holds "Millimeters (mm)"
    await this.settle(1_500);
    const select = this.transactionTypeSelect().locator('xpath=following::ng-select[1]');
    if (!(await select.isVisible({ timeout: 2_500 }).catch(() => false))) return '';
    const label = await select.evaluate((s) => {
      let n = s; for (let i = 0; i < 5 && n; i++) { const l = n.previousElementSibling && /LABEL|SPAN|DIV/.test(n.previousElementSibling.tagName) ? n.previousElementSibling : null; if (l && l.textContent.trim()) return l.textContent.trim(); n = n.parentElement; }
      return '';
    }).catch(() => '');
    const current = ((await select.locator('.ng-value').first().textContent().catch(() => '')) || '').trim();
    // the ruler-unit select (Millimeters / Centimeters / Inches / Pixels) is not a data context
    if (!/context/i.test(label) && (/millimet|centimet|inch|pixel/i.test(current) || /unit|ruler/i.test(label))) return '';
    if (current && !(repick && prefer && current.replace(/^×/, '').trim().toLowerCase() !== String(prefer).toLowerCase())) {
      console.log(`print builder: data context already "${current}"`);
      return current;
    }
    const options = await this.optionsOf(select);
    // Retail when offered (user 04-12-2026); a type without Retail takes Metal
    // (LotGeneration: Brand | Metal | Stone - "Brand" has NO datasets there,
    // 04-12-2026), else the first option
    const find = (name) => name && options.find((o) => o.toLowerCase() === String(name).toLowerCase());
    const want = find(prefer) || find('Metal') || options[0];
    if (!want) { console.log('print builder: Data Context select offers nothing'); return ''; }
    await this.pickModalOption(select, want, 'Data Context');
    await this.waitForIdle();
    await this.settle(1_500);
    console.log(`print builder: data context "${want}" (of ${JSON.stringify(options)})`);
    return want;
  }

  async waitForOverlayGone(timeout = T(30_000)) {
    await this.page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout }).catch(() => {});
  }

  /**
   * Open the Shift+# picker on a cell and return its dropdown locator. The
   * columns are fetched (GetDtoColumnsByDtoNAme) behind the transparent
   * spinner on the first open, and a keypress that lands meanwhile opens
   * nothing (Account Receivable / Credit, 04-12-2026) - so the overlay is
   * waited out and the click + Shift+# retried.
   */
  async openColumnPicker(row, col) {
    const input = this.cellInput(row, col);
    const dd = this.page.locator('.dataset-dropdown').locator('visible=true').first();
    for (let attempt = 1; attempt <= 4; attempt++) {
      await this.waitForOverlayGone();
      await input.click({ timeout: T(15_000) });
      await this.page.waitForTimeout(150);
      await this.page.keyboard.press('Shift+#');
      const opened = await this.page.waitForFunction(() => [...document.querySelectorAll('.dataset-dropdown')].some((d) => d.offsetParent), null, { timeout: attempt * 4_000 }).then(() => true).catch(() => false);
      if (opened) return dd;
      console.log(`print builder: Shift+# opened no column picker on cell (${row},${col}) (attempt ${attempt})`);
      await this.page.keyboard.press('Escape').catch(() => {});
      await this.page.waitForTimeout(500);
    }
    throw new Error(`print builder: the column picker never opened on cell (${row},${col})`);
  }

  async closeColumnPicker() {
    const dd = this.page.locator('.dataset-dropdown').locator('visible=true').first();
    await this.page.keyboard.press('Escape').catch(() => {});
    if (await dd.isVisible().catch(() => false)) {
      // a click on the empty page below the table closes it
      const sheet = await this.page.locator('.builder-canvas-main').boundingBox();
      if (sheet) await this.page.mouse.click(sheet.x + sheet.width / 2, sheet.y + sheet.height - 40);
    }
    await dd.waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {});
  }

  /** The column names the picker offers for a cell (its first cell). */
  async datasetColumns(row = 0, col = 0) {
    const dd = await this.openColumnPicker(row, col);
    await dd.locator('.dropdown-item').first().waitFor({ state: 'visible', timeout: T(10_000) }).catch(() => {});
    const names = (await dd.locator('.dropdown-item').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    await this.closeColumnPicker();
    return names;
  }

  /** Cell (row, col) <- {{column}} via Shift+# > Search column > the entry. */
  async fillCellWithColumn(row, col, column) {
    const want = `{{${column}}}`;
    const cellValue = () => this.page.evaluate(({ row, col }) => {
      const i = document.querySelector(`.builder-canvas-main td.cell-wrapper[rowindex="${row}"][cellindex="${col}"] input.cell-input`);
      return i ? i.value : '';
    }, { row, col });
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.openColumnPicker(row, col);
      // the entry is clicked by page script, no "Search column" typing: a
      // locator fill / click stalls on the loading overlay (ADPPayment1204,
      // 04-12-2026 - "locator.fill: Timeout 15000ms exceeded")
      const picked = await this.page.waitForFunction((name) => {
        const dd = [...document.querySelectorAll('.dataset-dropdown')].find((d) => d.offsetParent);
        if (!dd) return 'closed';
        const item = [...dd.querySelectorAll('.dropdown-item')].find((x) => (x.textContent || '').trim() === name);
        if (!item) return false;
        item.click();
        return 'clicked';
      }, column, { timeout: 6_000 }).then((h) => h.jsonValue()).catch(() => 'missing');
      if (picked === 'clicked') {
        await this.page.waitForFunction(() => ![...document.querySelectorAll('.dataset-dropdown')].some((d) => d.offsetParent), null, { timeout: 3_000 }).catch(() => {});
        const got = await cellValue().catch(() => '');
        if (got === want) return got;
        console.log(`print builder: cell (${row},${col}) reads "${got}" after picking ${column} (attempt ${attempt})`);
      } else {
        console.log(`print builder: picker had no "${column}" for cell (${row},${col}) (${picked}, attempt ${attempt})`);
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
    throw new Error(`print builder: cell (${row},${col}) never took {{${column}}}`);
  }

  /** The "LAYERS (n)" count on the Layers tab (switches to it). */
  async layerCount() {
    await this.page.locator('button').filter({ hasText: /^\s*Layers\s*$/ }).locator('visible=true').first().click({ timeout: T(15_000) }).catch(() => {});
    await this.settle(800);
    const text = (await this.page.locator('body').innerText()).replace(/\s+/g, ' ');
    const m = text.match(/LAYERS \((\d+)\)/i);
    return m ? Number(m[1]) : -1;
  }

  async layerNames() {
    await this.layerCount();
    return this.page.locator('.builder-canvas-main, body').locator('[class*="layer"]').locator('visible=true').allInnerTexts()
      .then((t) => t.map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean)).catch(() => []);
  }

  /**
   * Save Template and return the CreatePrintTemplate body (throws on an
   * HTTP error, a non-"Saved" message or the "Name required" toast).
   */
  async saveTemplate() {
    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && /PrintTemplate\/(Create|Update)PrintTemplate/i.test(r.url()),
      { timeout: T(120_000) },
    ).catch(() => null);
    // the overlay can sit on Save Template after the last cell pick: click it the moment it exists
    await this.clickNow({ selector: 'button', text: '^Save Template$' }, 'Save Template');
    const toast =this.page.locator('[class*="toast"], .alert').locator('visible=true').filter({ hasText: /required|error|failed/i }).first();
    const r = await Promise.race([resp, toast.waitFor({ state: 'visible', timeout: T(120_000) }).then(() => 'toast').catch(() => null)]);
    if (r === 'toast') {
      const msg = ((await toast.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
      throw new Error(`print builder: Save Template refused - "${msg}"`);
    }
    if (!r) throw new Error('print builder: Save Template fired no CreatePrintTemplate request');
    const body = await r.json().catch(() => null);
    console.log(`print builder save: ${r.status()} ${r.url().split('/').pop()} ${JSON.stringify(body).slice(0, 300)}`);
    // Create answers "Saved successfully!", a re-save of an existing template (UpdatePrintTemplate) "Updated successfully!"
    if (r.status() >= 400 || !body || !/saved|updated/i.test(body.message || '')) {
      throw new Error(`print builder: save rejected (HTTP ${r.status()}): ${body ? body.message || body.error || '' : ''}`);
    }
    // no wait after the response: the template is saved; the caller moves on at once
    return body;
  }

  // ------------------------------------------------- no-reload navigation (user 04-12-2026)

  onPrintBuilder() {
    const u = this.page.url();
    return /\/invoice-dashboard|\/custom-print-template-builder/.test(u);
  }

  onDesigner() {
    return DESIGNER_RE.test(this.page.url());
  }

  /**
   * Designer -> back arrow (ri-arrow-go-back-fill) -> the Templates list
   * (/invoice-dashboard/template-list?type=Template), an in-app route change:
   * no reload, no "leave?" prompt (probed 04-12-2026). Its "+ New Template"
   * opens the next designer directly.
   */
  async backToList() {
    // after saving a NEW template the app returns to the list by itself (the
    // back arrow is gone - Account Receivable1204, 04-12-2026); after an update
    // it stays in the designer and the back arrow is clicked. Whichever comes first.
    const state = await this.page.waitForFunction(() => {
      if (/\/invoice-dashboard/.test(location.pathname)) return 'list';
      return document.querySelector('button i.ri-arrow-go-back-fill') ? 'designer' : false;
    }, null, { timeout: T(60_000) }).then((h) => h.jsonValue());
    if (state === 'list') { console.log('print builder: the app returned to the list after the save'); return; }
    await this.clickNow({ selector: 'button:has(i.ri-arrow-go-back-fill)' }, 'back arrow');
    await this.page.waitForURL((u) => /\/invoice-dashboard/.test(u.pathname), { timeout: T(60_000) });
  }

  /**
   * Where the next template starts: already on the list / dashboard -> stay;
   * on a designer -> back arrow; anywhere else -> the sidebar menu (the only
   * full page load, at the first type or after a failure).
   */
  async ensureStartPage() {
    if (this.onDesigner()) return this.backToList();
    // list / dashboard: stay - newTemplate() waits for its button itself
    if (/\/invoice-dashboard/.test(this.page.url())) return;
    await this.openFromMenu();
  }

  /**
   * The dashboard list API asked directly with the app's own headers:
   * the exact-name row of `name`, or null. Falls back to a screen search
   * when no API call has been seen yet in this page.
   */
  async templateExists(name) {
    const apiHeaders = HEADERS.get(this.page);
    if (apiHeaders) {
      const url = new URL('/sioniq/PrintTemplate/GetPrintTemplateDtlsForPrintbuilderWithPagination', this.page.url()).toString();
      const headers = Object.fromEntries(Object.entries(apiHeaders).filter(([k]) => !/^(content-length|host|cookie|:)/i.test(k)));
      const r = await this.page.request.post(url, {
        headers: { ...headers, 'content-type': 'application/json' },
        data: { pageNumber: 1, recordsPerPage: 50, searchValue: name, isExt: false, transactionTypeID: null, filters: [], sort: [{ columnName: 'ModifiedDate', sortOrder: 'desc' }], aggregateColumns: [] },
        timeout: T(30_000),
      }).catch(() => null);
      if (r && r.ok()) {
        const body = await r.json().catch(() => null);
        if (body && Array.isArray(body.data)) return body.data.find((x) => String(x.name).trim().toLowerCase() === name.toLowerCase()) || null;
      }
      console.log(`print builder: list API check for "${name}" failed (${r ? r.status() : 'no response'}) - searching on screen`);
    }
    // no API headers yet: the dashboard (its search posts the list API we read)
    await this.openFromMenu();
    const { rows } = await this.searchTemplate(name);
    return rows.find((x) => String(x.name).trim().toLowerCase() === name.toLowerCase()) || null;
  }

  /**
   * Designer "more" menu > Clear all: empties the page (an existing template
   * is rebuilt with a fresh table). A confirmation, when the app asks, is
   * accepted. Verified by no table cell left on the page.
   */
  async clearAll() {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.waitForOverlayGone();
      await this.page.locator('button:has(i.ri-more-2-fill)').locator('visible=true').first().click({ timeout: T(30_000) });
      const item = this.page.locator('button.pb-ctx-item, .pb-ctx-item').filter({ hasText: /^\s*Clear all\s*$/i }).locator('visible=true').first();
      await item.waitFor({ state: 'visible', timeout: 5_000 }).catch(() => {});
      await item.click({ timeout: 5_000 }).catch(() => {});
      const confirm = this.page.locator('.modal.show, ngb-modal-window, .swal2-popup, [role=dialog], .p-confirm-popup, .p-dialog').locator('visible=true').last();
      if (await confirm.isVisible({ timeout: 2_500 }).catch(() => false)) {
        const text = ((await confirm.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
        const yes = confirm.locator('button').filter({ hasText: /^\s*(Yes|Ok|OK|Confirm|Clear|Clear all|Continue|Delete)\b/i }).first();
        console.log(`print builder: Clear all asks "${text.slice(0, 120)}"`);
        await yes.click({ timeout: 5_000 }).catch(() => {});
      }
      await this.settle(800);
      const { cells } = await this.tableShape();
      if (!cells) { console.log('print builder: page cleared (Clear all)'); return; }
      console.log(`print builder: ${cells} table cell(s) still on the page after Clear all (attempt ${attempt})`);
      await this.page.keyboard.press('Escape').catch(() => {});
    }
    throw new Error('print builder: Clear all left the old table on the page');
  }

  /** Templates list / dashboard -> search -> Edit on that template -> designer. */
  async openExisting(name) {
    await this.ensureStartPage();
    const onList = /template-list/.test(this.page.url());
    const search = this.page.locator('input[placeholder="Search"]').locator('visible=true').first();
    await search.fill(name);
    await this.settle(2_000);
    const edit = onList
      ? this.page.locator('.template-card').filter({ has: this.page.locator(`h6[title="${name.replace(/"/g, '\\"')}"]`) }).locator('button[title="Edit"]').first()
      : this.rowFor(name).first().locator('button[title="Edit"]');
    await edit.waitFor({ state: 'visible', timeout: T(30_000) });
    await edit.click({ timeout: T(15_000) });
    await this.page.waitForURL((u) => DESIGNER_RE.test(u.pathname), { timeout: T(60_000) });
    await this.waitForButton(/Save Template/);
    await this.waitForIdle();
    await this.settle(2_500);
  }

  // --------------------------------------------------------------- dashboard

  rowFor(name) {
    return this.page.locator('.table-row').locator('visible=true').filter({ has: this.page.locator('.file-name-text', { hasText: new RegExp(`^\\s*${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }) });
  }

  /**
   * Type into the dashboard Search and return { rows (list response data
   * for that search), row (the UI row locator) }.
   */
  async searchTemplate(name) {
    const list = this.listResponse((r) => (r.request().postData() || '').includes(JSON.stringify(name).slice(1, -1)), T(60_000));
    await this.searchBox.first().fill(name);
    const body = await list;
    await this.waitForIdle();
    await this.settle(2_000);
    const rows = (body && body.data) || [];
    const row = this.rowFor(name);
    await row.first().waitFor({ state: 'visible', timeout: T(30_000) }).catch(() => {});
    return { rows, row, total: body ? body.totalRecords : -1 };
  }

  /** The Path cell (= transaction type) of a listed template. */
  async rowPath(name) {
    return ((await this.rowFor(name).first().locator('.th-path').textContent({ timeout: T(15_000) }).catch(() => '')) || '').trim();
  }

  /** Edit (pencil) on the template's row -> the designer. */
  async openTemplateFromDashboard(name) {
    await this.rowFor(name).first().locator('button[title="Edit"]').click({ timeout: T(15_000) });
    await this.page.waitForURL((u) => DESIGNER_RE.test(u.pathname), { timeout: T(60_000) });
    await this.waitForButton(/Save Template/);
    await this.waitForIdle();
    await this.settle(3_000);
    return new URL(this.page.url()).pathname.split('/').pop();
  }
}

module.exports = { PrintBuilderPage };
