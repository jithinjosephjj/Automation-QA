const { BasePage } = require('./BasePage');
const { T } = require('../utils/timeouts');

/**
 * Report Builder - Intelligence Engine > Report Builder (probed 07-12-2026).
 *
 * DASHBOARD  /app-report-dashboard: stat tiles (Total / Active / Created This
 *   Month / Drafts), the Report Types cards (button.rb-card--tabular /
 *   --summary / --pivot / --analytics / --dashboard, each with a hover-only
 *   arrow button.rb-oc-arrow aria-label "Create <Type> report"), the
 *   sidebar category counts ("Tabular 21 Summary 3 Pivot 1") and a Recent
 *   Files list. GetAllReportTemplate + GetReportViewTypeCounts feed it.
 *
 * BUILDER    /app-report-builder?type=tabular|summary|pivot|analytics (a
 *   saved report reopens as ?type=..&id=<reportTemplateID>). One Angular
 *   page holds every builder's configuration block; only the active one is
 *   visible. Top bar: input[formcontrolname=reportName] ("Enter Report
 *   name"), the subtitle "<Type> Report | Published" after a save, the
 *   #reportWidgetToggle "Widget" checkbox, Help / Save (reads "Update" once
 *   saved) / View Mode. Right panel CONFIGURATION: ng-select
 *   [formcontrolname=transactionType] (95 types) and [formcontrolname=
 *   dataSet] (appendTo body). Left DATA panel: draggable fields -
 *   div.field-item (Tabular / Pivot: name in a readonly text input, icon
 *   .field-icon--dimension / --measure) or div.sidebar-item (Summary /
 *   Analytics: name in .sidebar-item__name, badge ABC = dimension, 123 =
 *   measure). Drop zones: Tabular div.drop-panel x3 (Column, Group By
 *   Section, Group By Block); the others div.pt-dropzone (--row/--col for
 *   Summary Group By / Summarize, --row/--col/--val for Pivot, --primary/
 *   --col for Analytics X / Y). Drops are HTML5 drag events (a DataTransfer
 *   + dragstart / dragenter / dragover / drop) - mouse drags do nothing. A
 *   dropped chip is div.selected-item; measure / first-column chips carry an
 *   ng-select.functional-option-dropdown (the aggregate function, appended
 *   to body). "Click to Generate" posts <Area>Dataset/GetReport...; Widget
 *   ticks open the "Widget Name" modal (.modal-content, input "Widget
 *   name...", Save). Save -> GET ReportManagement/ValidateWidgetName/<name>
 *   then POST ReportManagement/CreateReportManagementTemplate ->
 *   { code: 1001, message: "Saved successfully!", header: "Done", data:
 *   { reportTemplateID, ... } } + a PrimeNG toast "Done Saved successfully!".
 *   Toasts are .p-toast-message (PrimeNG); the toast × sits where View Mode
 *   is, so nothing here clicks a toast.
 *
 * DASHBOARD BUILDER  /app-dashboard-builder ("Untitled Dashboard" /
 *   "Dashboard Builder | Draft"): left Reports | Saved tabs, groups
 *   "Tabular Reports <n>" etc. of div.db-report-item[draggable] (name in
 *   .fw-semibold), the canvas div.db-canvas (drag data application/json
 *   { reportTemplateID, name, type }), toolbar Undo / Redo / Properties /
 *   Clear / Export / Import / Save / View Mode.
 *
 * INTELLEGENCE INSIGHTS  /app-reports-home: category tabs button.rvh-tab
 *   ("All 33", "Dashboard 2", ...; a category with 0 reports has no tab but
 *   a left div.rvh-nav-item), "Select Modules" ng-select.rvh-module-select,
 *   a Search input, cards div.rvh-card (.rvh-card-title, hover-only
 *   button.rvh-view-btn "View").
 */
const ROUTES = { dashboard: '/app-report-dashboard', builder: '/app-report-builder', dashboardBuilder: '/app-dashboard-builder', insights: '/app-reports-home' };
const HEADERS = new WeakMap(); // page -> last ReportManagement API request headers
const INIT = new WeakSet(); // pages that already carry the toast collector
const REPORT_TYPES = ['tabular', 'summary', 'pivot', 'analytics'];
const FIELD_SEL = '.field-item[draggable="true"], .sidebar-item[draggable="true"]';
const ZONE_SEL = '.pt-dropzone, .drop-panel';
const squeeze = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const firstLine = (e) => String(e).split(/\r?\n/)[0];

class ReportBuilderPage extends BasePage {
  constructor(page) {
    super(page);
    if (!HEADERS.has(page)) {
      HEADERS.set(page, null);
      page.on('request', (req) => {
        if (/\/sioniq\/ReportManagement\//i.test(req.url())) {
          const h = req.headers();
          if (h.authorization || h.Authorization) HEADERS.set(page, h);
        }
      });
    }
    if (!INIT.has(page)) {
      INIT.add(page);
      // every PrimeNG toast the page shows is collected (text + severity) so a
      // step can report the ones it caused - they fade in ~5 s, too fast for a
      // locator read after a long action
      page.addInitScript(() => {
        window.__rbToasts = [];
        const seen = new WeakSet();
        const scan = () => document.querySelectorAll('.p-toast-message').forEach((m) => {
          if (seen.has(m)) return;
          seen.add(m);
          const t = (m.textContent || '').replace(/\s+/g, ' ').trim();
          const sev = (/p-toast-message-(success|error|warn|info)/.exec(m.className) || [])[1] || '';
          if (t) window.__rbToasts.push({ t, sev, at: Date.now() });
        });
        const start = () => { scan(); new MutationObserver(scan).observe(document.body, { childList: true, subtree: true }); };
        if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
      }).catch(() => {});
    }
    this.reportName = page.locator('input[formcontrolname="reportName"]').locator('visible=true').first();
    this.widgetToggle = page.locator('#reportWidgetToggle');
    this.transactionType = page.locator('ng-select[formcontrolname="transactionType"]').locator('visible=true').first();
    this.dataset = page.locator('ng-select[formcontrolname="dataSet"]').locator('visible=true').first();
    this.modal = page.locator('.modal-content').locator('visible=true').first();
  }

  // ------------------------------------------------------------------ common

  /** Set an input's value by page script with the input/change events Angular listens to (first visible match of `selector`). */
  async setInputByScript(selector, value) {
    await this.page.evaluate(({ selector, value }) => {
      const el = [...document.querySelectorAll(selector)].find((e) => e.offsetParent);
      if (!el) throw new Error(`no visible ${selector}`);
      el.focus();
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    }, { selector, value });
  }

  /** Toasts shown since the last call (and clears them). */
  async takeToasts() {
    return this.page.evaluate(() => { const t = window.__rbToasts || []; window.__rbToasts = []; return t; }).catch(() => []);
  }

  /** Toasts currently on screen. */
  async visibleToasts() {
    return (await this.page.locator('.p-toast-message').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  }

  async waitForOverlayGone(timeout = T(60_000)) {
    await this.page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout }).catch(() => {});
  }

  /** Page body text, squeezed, ABC/123 field badges collapsed. */
  async bodyText() {
    return (await this.page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  }

  /** DOM click on the first visible button whose text matches re (works under the overlay). */
  async clickButton(re, { timeout = T(30_000), what = re.source } = {}) {
    const src = re.source;
    await this.page.waitForFunction((s) => { const r = new RegExp(s, 'i'); return [...document.querySelectorAll('button')].some((b) => b.offsetParent && r.test((b.textContent || '').trim())); }, src, { timeout });
    await this.page.evaluate((s) => { const r = new RegExp(s, 'i'); const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && r.test((x.textContent || '').trim())); b.click(); }, src);
    console.log(`report builder: ${what} clicked`);
  }

  async hasButton(re) {
    return this.page.evaluate((s) => { const r = new RegExp(s, 'i'); return [...document.querySelectorAll('button')].some((b) => b.offsetParent && r.test((b.textContent || '').trim())); }, re.source);
  }

  /** Visible button text matching re ('' when none). */
  async buttonText(re) {
    return this.page.evaluate((s) => { const r = new RegExp(s, 'i'); const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && r.test((x.textContent || '').trim())); return b ? b.textContent.replace(/\s+/g, ' ').trim() : ''; }, re.source);
  }

  /**
   * All options of an ng-select (virtual-scrolled panel read window by
   * window), the panel closed afterwards.
   */
  async ngOptions(select, { timeout = T(30_000) } = {}) {
    await select.waitFor({ state: 'visible', timeout });
    await select.locator('.ng-select-container').click({ timeout });
    const panel = this.page.locator('.ng-dropdown-panel .ng-dropdown-panel-items').first();
    if (!(await panel.isVisible({ timeout: 5_000 }).catch(() => false))) { await this.page.keyboard.press('Escape').catch(() => {}); return []; }
    await this.page.waitForTimeout(400);
    await panel.evaluate((p) => { p.scrollTop = 0; });
    const all = [];
    for (let i = 0; i < 120; i++) {
      const seen = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
      for (const s of seen) if (s && !all.includes(s)) all.push(s);
      const atEnd = await panel.evaluate((p) => { const b = p.scrollTop; p.scrollTop += 200; return p.scrollTop === b; });
      await this.page.waitForTimeout(150);
      if (atEnd) break;
    }
    await this.page.keyboard.press('Escape').catch(() => {});
    return all.filter((o) => !/^No items found$/i.test(o));
  }

  /** Pick an ng-select option by (space-insensitive) text; verified against the shown value. */
  async pickNg(select, name, what, { typeahead = true, timeout = T(30_000) } = {}) {
    const want = squeeze(name);
    const firstWord = String(name).trim().split(/\s+/)[0];
    let offered = [];
    for (let attempt = 1; attempt <= 3; attempt++) {
      await select.waitFor({ state: 'visible', timeout });
      await select.locator('.ng-select-container').click({ timeout });
      const search = select.locator('input[role="combobox"]');
      if (typeahead && attempt < 3 && (await search.count())) await search.fill(firstWord);
      await this.page.waitForTimeout(600);
      const picked = await this.page.evaluate(async (target) => {
        const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
        const panel = document.querySelector('.ng-dropdown-panel .ng-dropdown-panel-items');
        if (!panel) return 'no panel';
        panel.scrollTop = 0;
        for (let i = 0; i < 120; i++) {
          const opt = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((o) => sq(o.textContent) === target);
          if (opt) { opt.click(); return 'clicked'; }
          const before = panel.scrollTop;
          panel.scrollTop += 200;
          await new Promise((r) => setTimeout(r, 120));
          if (panel.scrollTop === before) break;
        }
        return 'missing';
      }, want).catch((e) => `error ${firstLine(e)}`);
      if (picked === 'clicked') {
        await this.settle(1_500);
        const got = ((await select.locator('.ng-value').first().textContent().catch(() => '')) || '').replace(/^×/, '').trim();
        if (squeeze(got) === want) { console.log(`report builder: ${what} "${got}"`); return got; }
        console.log(`report builder: ${what} reads "${got}" after picking "${name}" (attempt ${attempt})`);
      } else {
        offered = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
        console.log(`report builder: ${what} "${name}" not offered on open ${attempt} (${picked}; ${JSON.stringify(offered.slice(0, 8))})`);
        await this.page.keyboard.press('Escape').catch(() => {});
      }
    }
    throw new Error(`report builder: ${what} never offered "${name}"`);
  }

  // ----------------------------------------------------- Report Builder home

  async openHome() {
    await this.goto(ROUTES.dashboard);
    await this.page.locator('.rb-card--tabular').waitFor({ state: 'visible', timeout: T(60_000) });
    await this.waitForOverlayGone();
    await this.settle(2_000);
  }

  /**
   * Home the way a user reaches it: sidebar Intelligence Engine > Report
   * Builder; falls back to the route.
   */
  async openHomeFromMenu() {
    if (!this.page.url().startsWith('http')) await this.goto('/');
    const ie = this.page.locator('a.side-nav-link').filter({ hasText: /^\s*Intelligence Engine\s*$/ }).locator('visible=true').first();
    const rb = this.page.locator(`a[href="${ROUTES.dashboard}"]`).locator('visible=true').first();
    if (await ie.isVisible({ timeout: T(10_000) }).catch(() => false)) {
      if ((await ie.getAttribute('aria-expanded')) !== 'true') await ie.click({ timeout: T(15_000) });
      if (await rb.isVisible({ timeout: 5_000 }).catch(() => false)) {
        await rb.click({ timeout: T(15_000) });
        console.log('report builder: opened from the sidebar (Intelligence Engine > Report Builder)');
        await this.page.locator('.rb-card--tabular').waitFor({ state: 'visible', timeout: T(60_000) });
        await this.waitForOverlayGone();
        await this.settle(2_000);
        return;
      }
    }
    console.log('report builder: sidebar entry not visible - using the route');
    await this.openHome();
  }

  /** Stat tiles + sidebar category counts of the Report Builder home. */
  async homeCounts() {
    const text = await this.bodyText();
    const num = (re, from = text) => { const m = from.match(re); return m ? Number(m[1]) : null; };
    // the sidebar: "Categories Tabular 21 Summary 3 Pivot 1 Analytics Dashboard Account"
    // (a category with 0 reports shows no number; the cards below carry sample
    // figures such as "82.04%" that must not be read as counts)
    const cats = (text.match(/Categories(.*?)Account/i) || ['', ''])[1];
    const cat = (name) => { const m = cats.match(new RegExp(`${name}\\s*(\\d+)?`)); return m ? Number(m[1] || 0) : null; };
    return {
      total: num(/(\d+)\s*Total Reports/i),
      active: num(/(\d+)\s*Active Reports/i),
      createdThisMonth: num(/(\d+)\s*Created This Month/i),
      drafts: num(/(\d+)\s*Drafts Pending/i),
      tabular: cat('Tabular'),
      summary: cat('Summary'),
      pivot: cat('Pivot'),
      analytics: cat('Analytics'),
      dashboard: cat('Dashboard'),
    };
  }

  /** The home card's arrow (hover-only) for a report type - opens its builder. */
  async openBuilderFromCard(type) {
    const card = this.page.locator(`.rb-card--${type}`).first();
    await card.waitFor({ state: 'visible', timeout: T(60_000) });
    await card.hover().catch(() => {});
    await this.page.waitForTimeout(300);
    const label = type === 'dashboard' ? 'Create Dashboard report' : `Create ${type[0].toUpperCase()}${type.slice(1)} report`;
    const arrow = this.page.locator(`button[aria-label="${label}"]`).first();
    const target = type === 'dashboard' ? ROUTES.dashboardBuilder : ROUTES.builder;
    const arrived = () => this.page.waitForURL((u) => u.pathname.startsWith(target), { timeout: T(20_000), waitUntil: 'commit' }).then(() => true).catch(() => false);
    if (await arrow.isVisible({ timeout: 1_500 }).catch(() => false)) await arrow.click({ timeout: T(15_000) });
    else await this.page.evaluate((l) => { const b = document.querySelector(`button[aria-label="${l}"]`); if (b) b.click(); }, label);
    if (!(await arrived())) {
      // the arrow is hover-only; the card itself opens the builder too (dashboard card, 07-12-2026)
      console.log(`report builder: the ${type} arrow did not navigate - clicking the card`);
      await card.click({ timeout: T(15_000) });
      if (!(await arrived())) throw new Error(`report builder: the ${type} card did not open ${target}`);
    }
    console.log(`report builder: ${type} card arrow -> ${this.page.url()}`);
  }

  // ------------------------------------------------------------------ builder

  /** A fresh builder of `type` by route (tabular | summary | pivot | analytics). */
  async openBuilder(type) {
    await this.goto(`${ROUTES.builder}?type=${type}`);
    await this.waitForBuilder();
  }

  async waitForBuilder() {
    // waitForFunction, not a locator wait: a locator wait that starts under the
    // transparent spinner overlay hands over to the fixture's overlay handler
    // and sat the full 60 s (Analytics retry, 07-12-2026)
    await this.page.waitForFunction(() => [...document.querySelectorAll('ng-select[formcontrolname="transactionType"]')].some((s) => s.offsetParent), null, { timeout: T(60_000) });
    await this.waitForOverlayGone();
    await this.settle(1_500);
  }

  builderType() {
    const m = /[?&]type=(\w+)/.exec(this.page.url());
    return m ? m[1] : '';
  }

  savedReportId() {
    const m = /[?&]id=([0-9a-f-]{36})/i.exec(this.page.url());
    return m ? m[1] : null;
  }

  async transactionTypes() {
    return this.ngOptions(this.transactionType);
  }

  async pickTransactionType(name) {
    const got = await this.pickNg(this.transactionType, name, 'Transaction Type');
    await this.waitForOverlayGone();
    await this.settle(1_500);
    return got;
  }

  async datasets() {
    const opts = await this.ngOptions(this.dataset);
    return opts;
  }

  /**
   * Dataset rule (skill): a dataset whose name carries the transaction type,
   * else "Report Invoice Header", else the closest related name (a Header set,
   * an Invoice Details set, any non-Custom set, the first). Returns
   * { name, rule } (rule 1 | 2 | 3).
   */
  static chooseDataset(transactionType, datasets) {
    if (!datasets || !datasets.length) return { name: null, rule: 0 };
    const tt = squeeze(transactionType);
    const byType = datasets.filter((d) => squeeze(d).includes(tt));
    if (byType.length) {
      const pick = byType.filter((d) => !/custom/i.test(d)).sort((a, b) => (/header/i.test(b) - /header/i.test(a)) || a.length - b.length)[0] || byType[0];
      return { name: pick, rule: 1 };
    }
    const rih = datasets.find((d) => squeeze(d) === squeeze('Report Invoice Header'));
    if (rih) return { name: rih, rule: 2 };
    const ok = datasets.filter((d) => !/custom/i.test(d));
    const best = (re) => ok.filter((d) => re.test(d)).sort((a, b) => a.length - b.length)[0];
    return { name: best(/invoice\s*header/i) || best(/header/i) || best(/invoice\s*details?/i) || best(/details?/i) || ok[0] || datasets[0], rule: 3 };
  }

  async pickDataset(name) {
    const got = await this.pickNg(this.dataset, name, 'Dataset');
    // "Changing the dataset will clear existing data" -> Confirm (the report is still empty)
    const confirm = this.modal.locator('button').filter({ hasText: /^\s*(Confirm|Yes|OK|Ok)\s*$/ }).first();
    if (await confirm.isVisible({ timeout: 2_000 }).catch(() => false)) {
      console.log(`report builder: dataset change asks "${((await this.modal.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 100)}" - confirmed`);
      await confirm.click({ timeout: T(10_000) });
    }
    await this.waitForOverlayGone();
    await this.page.locator(FIELD_SEL).first().waitFor({ state: 'visible', timeout: T(60_000) });
    await this.settle(1_500);
    return got;
  }

  /** Data Source as the SETTINGS panel shows it ('' when the panel has none). */
  async dataSourceLabel() {
    return this.page.evaluate(() => {
      const l = [...document.querySelectorAll('label, .form-label')].find((e) => e.offsetParent && /^\s*Data Source\s*$/i.test(e.textContent || ''));
      const v = l && l.parentElement && l.parentElement.querySelector('div, span, input');
      return v ? (v.value || v.textContent || '').replace(/\s+/g, ' ').trim() : '';
    }).catch(() => '');
  }

  /** The data panel's fields: [{ name, kind: 'dimension' | 'measure' | 'date' | '' }]. */
  async fields() {
    return this.page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent).map((it) => {
      const i = it.querySelector('input[type="text"]');
      const name = (i ? i.value : (it.querySelector('.sidebar-item__name') || it).textContent).replace(/\s+/g, ' ').trim().replace(/\s+(ABC|123)$/, '');
      const cls = it.innerHTML;
      const badge = (it.querySelector('.sidebar-item__badge, .field-badge') || {}).textContent || '';
      const kind = /--measure|measure/i.test(cls) || /123/.test(badge) ? 'measure' : /--date|calendar/i.test(cls) ? 'date' : /--dimension|dimension/i.test(cls) || /ABC/.test(badge) ? 'dimension' : '';
      return { name, kind };
    }), FIELD_SEL);
  }

  /**
   * Visible drop zones in DOM order - the builder's own order (Tabular:
   * Column, Group By Section, Group By Block; Summary: Group By, Summarize;
   * Pivot: Row, Column, Values; Analytics: X-Axis, Y-Axis). NOT sorted by
   * position: a zone grows a few px once it holds a chip, and a top-then-left
   * sort then swapped X and Y (07-12-2026).
   */
  async zones() {
    return this.page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((z) => { const r = z.getBoundingClientRect(); return z.offsetParent && r.width > 0 && r.height > 0; })
      .map((z) => ({ cls: z.className, text: (z.textContent || '').replace(/\s+/g, ' ').trim() })), ZONE_SEL);
  }

  /** Chip labels inside zone `index`. */
  async zoneChips(index) {
    const zones = await this.zones();
    const z = zones[index];
    if (!z) return [];
    return this.page.evaluate(({ sel, index }) => {
      const zones = [...document.querySelectorAll(sel)].filter((z) => { const r = z.getBoundingClientRect(); return z.offsetParent && r.width > 0 && r.height > 0; });
      const z = zones[index];
      // Tabular chips are div.selected-item (label span); the pt-dropzone
      // builders render chips without that class - their names are read from
      // the zone text ("BusinessUnit ×", "ReceivedAmount Sum ×")
      const chips = [...z.querySelectorAll('.selected-item, .pt-chip, [class*="chip"]')].map((c) => ((c.querySelector('.label') || c).textContent || '').replace(/\s+/g, ' ').replace(/×/g, '').trim());
      if (chips.length) return chips;
      const text = (z.textContent || '').replace(/\s+/g, ' ').replace(/\+\s*(drop|drag) a field|Drop (row|column|value|a column|a dimension) fields?( here)?/gi, '').trim();
      return text ? text.split(/\s*×\s*/).map((t) => t.replace(/\b(Please Select|Sum|Count Records|Average|Max|Min)\b/g, '').trim()).filter(Boolean) : [];
    }, { sel: ZONE_SEL, index });
  }

  /**
   * Drag a data-panel field (exact name) into zone `index` with HTML5 drag
   * events, verified by the chip appearing in the zone. Throws when the field
   * is not in the panel ("field not found") or the chip never lands.
   */
  async dragField(name, index) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      await this.waitForOverlayGone(T(30_000));
      const r = await this.page.evaluate(({ name, index, FIELD_SEL, ZONE_SEL }) => {
        const zones = [...document.querySelectorAll(ZONE_SEL)].filter((z) => { const r = z.getBoundingClientRect(); return z.offsetParent && r.width > 0 && r.height > 0; });
        const nameOf = (it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : (it.querySelector('.sidebar-item__name') || it).textContent).replace(/\s+/g, ' ').trim().replace(/\s+(ABC|123)$/, ''); };
        const src = [...document.querySelectorAll(FIELD_SEL)].find((it) => it.offsetParent && nameOf(it) === name);
        const zoneEl = zones[index];
        if (!src) return 'field not found';
        if (!zoneEl) return `zone ${index} missing (${zones.length} visible)`;
        src.scrollIntoView({ block: 'center' });
        const dt = new DataTransfer(), sr = src.getBoundingClientRect(), tr = zoneEl.getBoundingClientRect();
        const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
        fire(src, 'dragstart', sr.x + sr.width / 2, sr.y + sr.height / 2);
        ['dragenter', 'dragover', 'drop'].forEach((t) => fire(zoneEl, t, tr.x + tr.width / 2, tr.y + tr.height / 2));
        fire(src, 'dragend', tr.x + tr.width / 2, tr.y + tr.height / 2);
        return 'ok';
      }, { name, index, FIELD_SEL, ZONE_SEL });
      if (r === 'field not found') throw new Error(`report builder: field "${name}" is not in the data panel`);
      if (r !== 'ok') throw new Error(`report builder: ${r}`);
      await this.settle(1_200);
      const chips = await this.zoneChips(index);
      if (chips.some((c) => squeeze(c) === squeeze(name) || squeeze(c).startsWith(squeeze(name)))) { console.log(`report builder: "${name}" dropped in zone ${index} (${chips.length} chip${chips.length === 1 ? '' : 's'})`); return chips; }
      console.log(`report builder: "${name}" did not land in zone ${index} (chips ${JSON.stringify(chips)}, attempt ${attempt})`);
    }
    throw new Error(`report builder: "${name}" never landed in zone ${index}`);
  }

  /** The function ng-select of chip `chip` in zone `index` (chips without one: null). */
  chipSelect(index, chip = 0) {
    return this.page.locator(ZONE_SEL).locator('visible=true').nth(index).locator('.selected-item').nth(chip).locator('ng-select');
  }

  /**
   * Open a chip's function dropdown and pick `option` (regex or text);
   * returns { options, picked } - picked '' when the list was empty
   * ("No items found", the Pivot Values bug of 05-12-2026).
   */
  async setChipFunction(index, chip, option) {
    // the zones are not in DOM order (one page holds every builder), so the
    // chip is resolved by page script through the same sorted zone list
    const handle = await this.page.evaluateHandle(({ sel, index, chip }) => {
      const zones = [...document.querySelectorAll(sel)].filter((z) => { const r = z.getBoundingClientRect(); return z.offsetParent && r.width > 0 && r.height > 0; });
      const z = zones[index];
      // chip n = the n-th function ng-select of the zone (Tabular chips are
      // .selected-item; the pt-dropzone builders render chips without a class)
      return (z && z.querySelectorAll('ng-select .ng-select-container')[chip]) || null;
    }, { sel: ZONE_SEL, index, chip });
    const el = handle.asElement();
    if (!el) return { options: [], picked: '', missing: true };
    await el.click({ timeout: T(15_000) });
    await this.page.waitForTimeout(700);
    const options = (await this.page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const real = options.filter((o) => !/^No items found$/i.test(o));
    const re = option instanceof RegExp ? option : new RegExp(`^\\s*${esc(option)}\\s*$`, 'i');
    const want = real.find((o) => re.test(o));
    if (!want) {
      await this.page.keyboard.press('Escape').catch(() => {});
      console.log(`report builder: chip ${chip} of zone ${index} offers ${JSON.stringify(options)} - no "${option}"`);
      return { options: real, picked: '' };
    }
    await this.page.evaluate((w) => { const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => x.textContent.replace(/\s+/g, ' ').trim() === w); if (o) o.click(); }, want);
    await this.settle(800);
    const value = await el.evaluate((c) => ((c.querySelector('.ng-value') || {}).textContent || '').replace(/^×/, '').trim()).catch(() => '');
    console.log(`report builder: chip ${chip} of zone ${index} function "${value || want}" (of ${JSON.stringify(real)})`);
    return { options: real, picked: value || want };
  }

  /** The right-panel Aggregation / Chart Type / Display etc. switch by its label. */
  async switchState(label) {
    return this.page.evaluate((label) => {
      const leaf = [...document.querySelectorAll('span, label, div')].find((e) => e.offsetParent && e.children.length === 0 && (e.textContent || '').trim() === label);
      if (!leaf) return null;
      let n = leaf;
      for (let i = 0; i < 4 && n; i++) {
        const c = n.querySelector && n.querySelector('input[type="checkbox"]');
        if (c) return c.checked;
        n = n.parentElement;
      }
      return null;
    }, label).catch(() => null);
  }

  /** Flip a right-panel switch to `on` (by label); returns the state read back. */
  async setSwitch(label, on) {
    const cur = await this.switchState(label);
    if (cur === null) { console.log(`report builder: no "${label}" switch on screen`); return null; }
    if (cur !== on) {
      await this.page.evaluate((label) => {
        const leaf = [...document.querySelectorAll('span, label, div')].find((e) => e.offsetParent && e.children.length === 0 && (e.textContent || '').trim() === label);
        let n = leaf;
        for (let i = 0; i < 4 && n; i++) { const c = n.querySelector && n.querySelector('input[type="checkbox"]'); if (c) { c.click(); return; } n = n.parentElement; }
      }, label);
      await this.settle(600);
    }
    const got = await this.switchState(label);
    console.log(`report builder: "${label}" switch ${got ? 'on' : 'off'}`);
    return got;
  }

  /**
   * Click to Generate: resolves to { request, status, toasts, text } where
   * request is the dataset POST that answered (null when none fired within
   * 15 s - the builder then refused with a toast).
   */
  async generate() {
    await this.takeToasts();
    const resp = this.page.waitForResponse((r) => r.request().method() === 'POST' && /Dataset\/|ReportManagement\/Get.*Report.*Data|GenerateReport/i.test(r.url()), { timeout: T(90_000) }).catch(() => null);
    await this.clickButton(/Click to Generate|^Generate/, { what: 'Click to Generate' });
    const r = await Promise.race([resp, this.page.waitForTimeout(T(15_000)).then(() => 'none')]);
    let request = null, status = null;
    if (r && r !== 'none') { request = r.url().replace(/^.*\/sioniq\//, ''); status = r.status(); await resp.then(() => {}).catch(() => {}); }
    await this.waitForOverlayGone();
    await this.settle(2_500);
    const toasts = await this.takeToasts();
    const text = await this.bodyText();
    console.log(`report builder: generated - ${request ? `${status} ${request}` : 'no dataset request'}${toasts.length ? `; toasts ${JSON.stringify(toasts.map((t) => t.t))}` : ''}`);
    return { request, status, toasts, text };
  }

  /** The "Widget Name" modal: fill `name` (or keep the pre-filled one) and Save. */
  async completeWidgetDialog(name) {
    const modal = this.modal;
    await modal.waitFor({ state: 'visible', timeout: T(15_000) });
    const title = ((await modal.locator('.modal-title, h5').first().textContent().catch(() => '')) || '').trim();
    const input = modal.locator('input[type="text"]').first();
    await input.waitFor({ state: 'visible', timeout: T(10_000) });
    const prefilled = await input.inputValue().catch(() => '');
    if (name) {
      try {
        await input.fill(name, { timeout: T(10_000) });
      } catch (e) {
        console.log(`report builder: widget name fill stalled (${firstLine(e)}) - setting it by script`);
        await this.setInputByScript('.modal-content input[type="text"]', name);
      }
      const got = await input.inputValue();
      if (got !== name) { await input.press('Control+a'); await input.type(name); }
    }
    const final = await input.inputValue();
    await this.takeToasts();
    await modal.locator('button').filter({ hasText: /^\s*Save\s*$/ }).first().click({ timeout: T(10_000) });
    await modal.waitFor({ state: 'hidden', timeout: T(15_000) }).catch(() => {});
    await this.settle(800);
    const toasts = await this.takeToasts();
    const stillOpen = await modal.isVisible().catch(() => false);
    console.log(`report builder: widget dialog "${title}" ${stillOpen ? 'STILL OPEN' : 'saved'} as "${final}"${prefilled && prefilled !== final ? ` (pre-filled "${prefilled}")` : ''}${toasts.length ? ` toasts ${JSON.stringify(toasts.map((t) => t.t))}` : ''}`);
    if (stillOpen) {
      await modal.locator('button').filter({ hasText: /Cancel/ }).first().click().catch(() => {});
      throw new Error(`report builder: the Widget Name dialog did not accept "${final}"${toasts.length ? ` - ${toasts.map((t) => t.t).join(' | ')}` : ''}`);
    }
    return { name: final, prefilled, toasts };
  }

  /** Top-bar Widget checkbox -> name dialog -> Save; returns { name, checked, label }. */
  async setTopWidget(name) {
    if (await this.widgetToggle.isChecked().catch(() => false)) { console.log('report builder: top Widget already ticked'); }
    else await this.widgetToggle.click({ force: true, timeout: T(15_000) });
    const r = await this.completeWidgetDialog(name);
    const checked = await this.widgetToggle.isChecked().catch(() => false);
    const label = await this.page.evaluate(() => { const c = document.querySelector('#reportWidgetToggle'); const l = c && (c.closest('label') || c.parentElement); return l ? (l.textContent || '').replace(/\s+/g, ' ').trim() : ''; });
    console.log(`report builder: top widget "${r.name}" -> checkbox ${checked ? 'ticked' : 'NOT ticked'}, label "${label}"`);
    return { ...r, checked, label };
  }

  /** Widget checkboxes of generated cards (Summary Breakdown / KPI metric cards): [{ index, context, checked }]. */
  async cardWidgetToggles() {
    return this.page.evaluate(() => [...document.querySelectorAll('label.sr-widget-toggle input[type="checkbox"], .sr-widget-toggle input[type="checkbox"]')].filter((c) => c.offsetParent || c.closest('label')).map((c, index) => {
      let n = c.closest('label');
      for (let i = 0; i < 5 && n; i++) { if ((n.textContent || '').replace(/\s+/g, ' ').trim().length > 12) break; n = n.parentElement; }
      return { index, checked: c.checked, context: ((n || c.parentElement).textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90) };
    }));
  }

  /** Tick card widget `index` (see cardWidgetToggles) and complete its dialog. */
  async setCardWidget(index, name) {
    const box = this.page.locator('.sr-widget-toggle input[type="checkbox"]').nth(index);
    await box.waitFor({ state: 'attached', timeout: T(15_000) });
    if (!(await box.isChecked().catch(() => false))) await box.click({ force: true, timeout: T(15_000) });
    const r = await this.completeWidgetDialog(name);
    const checked = await box.isChecked().catch(() => false);
    console.log(`report builder: card widget ${index} "${r.name}" -> ${checked ? 'ticked' : 'NOT ticked'}`);
    return { ...r, checked };
  }

  /** Report name box (top left), verified. */
  async setReportName(name) {
    await this.reportName.waitFor({ state: 'visible', timeout: T(15_000) });
    try {
      await this.reportName.click({ timeout: T(10_000) });
      await this.reportName.fill(name, { timeout: T(10_000) });
    } catch (e) {
      // a locator action that starts under the transparent spinner overlay
      // hands over to the fixture's overlay handler and can sit past its
      // timeout (Credit / Pivot, 07-12-2026): set the value by page script
      console.log(`report builder: report name box click/fill stalled (${firstLine(e)}) - setting it by script`);
      await this.setInputByScript('input[formcontrolname="reportName"]', name);
    }
    let got = await this.reportName.inputValue();
    if (got !== name) {
      await this.reportName.press('Control+a');
      await this.reportName.press('Delete');
      await this.reportName.type(name);
      got = await this.reportName.inputValue();
    }
    if (got !== name) throw new Error(`report builder: the report name box holds "${got}" instead of "${name}"`);
    await this.reportName.press('Tab').catch(() => {});
    console.log(`report builder: report name "${name}"`);
    return got;
  }

  async subtitle() {
    // the subtitle ("Tabular Report | Published") sits in the name box's parent, under the input
    return this.page.evaluate(() => {
      const i = document.querySelector('input[formcontrolname="reportName"]');
      let n = i;
      for (let k = 0; k < 4 && n; k++) {
        const m = ((n.textContent || '').replace(/\s+/g, ' ').match(/\w+ Report \|\s*\w*/) || [])[0];
        if (m) return m.trim();
        n = n.parentElement;
      }
      return '';
    }).catch(() => '');
  }

  /**
   * Save (or Update): resolves to { ok, api, status, body, toasts, button,
   * subtitle, id }. A save is ok when the Create/Update API answered 2xx with a
   * "saved" message and no "Save failed" toast appeared.
   */
  async save() {
    await this.takeToasts();
    // Create answers on CreateReportManagementTemplate; an Update on another
    // ReportManagement call (its toast "Done Updated successfully!", 07-12-2026)
    const resp = this.page.waitForResponse((r) => ['POST', 'PUT'].includes(r.request().method()) && /ReportManagement\/(Create|Update|Save|Publish)\w*/i.test(r.url()) && !/Validate/i.test(r.url()), { timeout: T(120_000) }).catch(() => null);
    const which = (await this.hasButton(/^Update$/)) ? 'Update' : 'Save';
    await this.clickButton(which === 'Update' ? /^Update$/ : /^Save$/, { what: which });
    const failed = this.page.locator('.p-toast-message').filter({ hasText: /failed|error|already exists|required|duplicat/i }).first();
    const r = await Promise.race([resp, failed.waitFor({ state: 'visible', timeout: T(120_000) }).then(() => 'toast').catch(() => null)]);
    let api = null, status = null, body = null;
    if (r && r !== 'toast') {
      api = r.url().replace(/^.*\/sioniq\//, '');
      status = r.status();
      body = await r.json().catch(async () => ({ raw: (await r.text().catch(() => '')).slice(0, 300) }));
    } else if (r === 'toast') {
      // the API may still answer after the toast
      const late = await Promise.race([resp, this.page.waitForTimeout(5_000).then(() => null)]);
      if (late) { api = late.url().replace(/^.*\/sioniq\//, ''); status = late.status(); body = await late.json().catch(() => null); }
    }
    await this.page.waitForTimeout(5_000); // the skill waits ~5 s: the toast + the post-save re-render
    await this.waitForOverlayGone();
    const toasts = await this.takeToasts();
    const button = (await this.buttonText(/^(Save|Update|Saving\.\.\.)$/)) || '';
    const subtitle = await this.subtitle();
    const id = this.savedReportId();
    const msg = body && (body.message || body.error || body.raw || '');
    const successToast = toasts.some((t) => /saved successfully|updated successfully/i.test(t.t));
    const failToast = toasts.some((t) => /failed|error|already exists/i.test(t.t));
    const ok = ((!!api && status < 400 && /saved|updated|success/i.test(String(msg))) || successToast) && !failToast;
    console.log(`report builder: ${which} -> ${api ? `${status} ${api} "${msg}"` : 'NO save API answered'}; toasts ${JSON.stringify(toasts.map((t) => t.t))}; button "${button}"; subtitle "${subtitle}"${id ? `; id ${id}` : ''}`);
    return { ok, which, api, status, body, message: String(msg || ''), toasts, button, subtitle, id };
  }

  /**
   * "+ Add Metric" card (Summary, after a Generate): opens the "Add Metric"
   * field picker (.modal-content: Search fields..., Measures / Dimensions
   * rows with checkboxes, "Add (n)"). Ticks `field` (else the first measure)
   * and Adds; waits for the KPI card (div.sr-kpi-card, with its own
   * sr-widget-toggle). Returns the card widget toggles.
   */
  async addMetric(field = null) {
    const before = (await this.cardWidgetToggles()).length;
    const clicked = await this.page.evaluate(() => {
      const card = document.querySelector('.sr-kpi-card--add') || [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^\+?\s*Add Metric$/i.test((e.textContent || '').trim()))?.parentElement;
      if (!card) return false;
      card.click();
      return true;
    });
    if (!clicked) throw new Error('report builder: no "+ Add Metric" card on screen');
    const modal = this.modal;
    await modal.waitFor({ state: 'visible', timeout: T(15_000) });
    if (field) { await modal.locator('input[type="text"]').first().fill(field); await this.page.waitForTimeout(700); }
    const picked = await this.page.evaluate((field) => {
      const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent);
      const rows = [...m.querySelectorAll('.modal-body div, .modal-body label')].filter((e) => e.querySelector('input[type="checkbox"]') && (e.textContent || '').replace(/\s+/g, ' ').trim().length < 60);
      const want = field ? rows.find((e) => (e.textContent || '').replace(/\s+/g, ' ').trim() === field) : null;
      const row = want || rows[0];
      if (!row) return '';
      const cb = row.querySelector('input[type="checkbox"]');
      if (!cb.checked) cb.click();
      return (row.textContent || '').replace(/\s+/g, ' ').trim();
    }, field);
    if (!picked) { await modal.locator('button').filter({ hasText: /Cancel/ }).first().click().catch(() => {}); throw new Error(`report builder: the Add Metric dialog offers no ${field ? `"${field}"` : 'field'} row`); }
    await modal.locator('button').filter({ hasText: /^\s*\+?\s*Add/ }).first().click({ timeout: T(10_000) });
    await modal.waitFor({ state: 'hidden', timeout: T(15_000) }).catch(() => {});
    await this.waitForOverlayGone();
    await this.settle(2_500);
    const after = await this.cardWidgetToggles();
    console.log(`report builder: Add Metric "${picked}" -> ${after.length - before} new card widget toggle(s) (${JSON.stringify(after.map((t) => t.context.slice(0, 40)))})`);
    return after;
  }

  /** Analytics chart type button (Bar / Line / Area / Pie / Donut); returns whether it shows as active. */
  async setChartType(name) {
    const btn = this.page.locator('button.ar-chart-type-btn').filter({ hasText: new RegExp(`^\\s*${esc(name)}\\s*$`, 'i') }).first();
    await btn.waitFor({ state: 'visible', timeout: T(15_000) });
    await btn.click({ timeout: T(10_000) });
    await this.settle(600);
    const cls = (await btn.getAttribute('class')) || '';
    const active = /active/i.test(cls);
    console.log(`report builder: chart type ${name} (${active ? 'active' : `class "${cls.slice(0, 60)}"`})`);
    return active;
  }

  /**
   * Drill Down on + "+ Add Selected Field" > search `field` > tick > Add.
   * Returns the Hierarchy Levels text.
   */
  async addDrillDown(field) {
    await this.setSwitch('Drill Down', true);
    await this.clickButton(/Add Selected Field/, { what: '+ Add Selected Field' });
    const modal = this.modal;
    await modal.waitFor({ state: 'visible', timeout: T(15_000) });
    const search = modal.locator('input[type="text"]').first();
    await search.fill(field);
    await this.page.waitForTimeout(800);
    const ticked = await this.page.evaluate((field) => {
      const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent);
      const rows = [...m.querySelectorAll('.modal-body label, .modal-body div')].filter((e) => e.querySelector('input[type="checkbox"]') && (e.textContent || '').replace(/\s+/g, ' ').trim() === field);
      const row = rows.sort((a, b) => a.textContent.length - b.textContent.length)[0] || [...m.querySelectorAll('.modal-body div')].find((e) => e.querySelector('input[type="checkbox"]') && new RegExp(`(^|\\s)${field}(\\s|$)`).test(e.textContent || ''));
      const cb = row && row.querySelector('input[type="checkbox"]');
      if (!cb) return false;
      if (!cb.checked) cb.click();
      return true;
    }, field);
    if (!ticked) { await modal.locator('button').filter({ hasText: /Cancel/ }).first().click().catch(() => {}); throw new Error(`report builder: "${field}" is not offered in the Select Drill Down Field dialog`); }
    await modal.locator('button').filter({ hasText: /^\s*Add/ }).first().click({ timeout: T(10_000) });
    await modal.waitFor({ state: 'hidden', timeout: T(15_000) }).catch(() => {});
    await this.settle(800);
    const levels = await this.page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /Hierarchy Levels/i.test(e.textContent)); const box = l && l.parentElement && l.parentElement.parentElement; return box ? (box.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200) : ''; });
    console.log(`report builder: drill down -> "${levels}"`);
    if (!new RegExp(field, 'i').test(levels)) throw new Error(`report builder: hierarchy levels read "${levels}" after adding ${field}`);
    return levels;
  }

  /** ApexCharts facts: { charts, points, breadcrumb, labels, summaryCard }. */
  async chartInfo() {
    return this.page.evaluate(() => ({
      charts: document.querySelectorAll('.apexcharts-canvas').length,
      points: document.querySelectorAll('.apexcharts-bar-area, .apexcharts-marker, .apexcharts-pie-area, .apexcharts-area-series path, .apexcharts-line-series path').length,
      breadcrumb: [...document.querySelectorAll('.ar-breadcrumb')].filter((e) => e.offsetParent).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()).join(' | '),
      labels: [...document.querySelectorAll('.apexcharts-xaxis-label, .apexcharts-pie-label, .apexcharts-datalabel-label, .apexcharts-legend-text')].map((t) => (t.textContent || '').trim()).filter(Boolean).slice(0, 12),
      summaryCard: ((document.body.innerText || '').match(/SUM\s+\w+[^\n]{0,80}/i) || [''])[0].replace(/\s+/g, ' ').trim(),
    })).catch(() => ({ charts: 0, points: 0, breadcrumb: '', labels: [], summaryCard: '' }));
  }

  /** Click the first bar / marker / slice with the mouse (ApexCharts listens to real pointer events). */
  async drillClick() {
    const pt = this.page.locator('.apexcharts-bar-area, .apexcharts-pie-area, .apexcharts-marker, .apexcharts-area-series path, .apexcharts-line-series path').first();
    await pt.waitFor({ state: 'visible', timeout: T(15_000) });
    const box = await pt.boundingBox();
    if (!box) throw new Error('report builder: the chart point has no bounding box');
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await this.page.waitForTimeout(200);
    await this.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await this.waitForOverlayGone();
    await this.settle(3_000);
    const info = await this.chartInfo();
    console.log(`report builder: drill click -> breadcrumb "${info.breadcrumb}", labels ${JSON.stringify(info.labels)}`);
    return info;
  }

  async resetDrill() {
    if (!(await this.hasButton(/^Reset$/))) {
      const clicked = await this.page.evaluate(() => { const e = [...document.querySelectorAll('button, a, span, .ar-breadcrumb-item')].find((x) => x.offsetParent && /^\s*(Reset|All)\s*$/.test(x.textContent || '')); if (!e) return false; e.click(); return true; });
      console.log(`report builder: Reset ${clicked ? 'clicked (breadcrumb)' : 'not on screen'}`);
    } else await this.clickButton(/^Reset$/, { what: 'Reset' });
    await this.settle(2_000);
    return this.chartInfo();
  }

  // ---------------------------------------------------------------- list API

  apiHeaders() {
    const h = HEADERS.get(this.page);
    if (!h) return null;
    return Object.fromEntries(Object.entries(h).filter(([k]) => !/^(content-length|host|cookie|:)/i.test(k)));
  }

  /** Every report template the app knows (GET ReportManagement/GetAllReportTemplate), [] when the API is not reachable yet. */
  async allReports() {
    const headers = this.apiHeaders();
    if (!headers) return null;
    const url = new URL('/sioniq/ReportManagement/GetAllReportTemplate', this.page.url()).toString();
    const r = await this.page.request.get(url, { headers, timeout: T(30_000) }).catch(() => null);
    if (!r || !r.ok()) { console.log(`report builder: GetAllReportTemplate ${r ? r.status() : 'no response'}`); return null; }
    const body = await r.json().catch(() => null);
    const rows = Array.isArray(body) ? body : (body && (body.data || body.result || body.items)) || [];
    return rows.map((x) => ({ id: x.reportTemplateID || x.id, name: x.name || x.reportName || '', viewType: x.reportViewType || x.viewType || x.masterDataValueID_ReportViewType || '', raw: x }));
  }

  /** The first of base, "base R2", "base R3" ... that no report carries yet. */
  async uniqueReportName(base, taken = null) {
    const list = taken || (await this.allReports());
    if (!list) return base;
    const names = new Set(list.map((r) => squeeze(r.name)));
    if (!names.has(squeeze(base))) return base;
    for (let i = 2; i < 100; i++) {
      const cand = `${base} R${i}`;
      if (!names.has(squeeze(cand))) { console.log(`report builder: "${base}" exists - using "${cand}"`); return cand; }
    }
    return `${base} ${Date.now()}`;
  }

  /** GET ReportManagement/ValidateWidgetName/<name> -> { status, body } (null when unreachable). */
  async validateWidgetName(name) {
    const headers = this.apiHeaders();
    if (!headers) return null;
    const url = new URL(`/sioniq/ReportManagement/ValidateWidgetName/${encodeURIComponent(name)}`, this.page.url()).toString();
    const r = await this.page.request.get(url, { headers, timeout: T(30_000) }).catch(() => null);
    if (!r) return null;
    const body = await r.json().catch(async () => (await r.text().catch(() => '')).slice(0, 200));
    return { status: r.status(), body };
  }

  // ------------------------------------------------------- dashboard builder

  async openDashboardBuilder() {
    await this.goto(ROUTES.dashboardBuilder);
    await this.page.locator('.db-canvas').waitFor({ state: 'visible', timeout: T(60_000) });
    await this.waitForOverlayGone();
    await this.settle(2_000);
  }

  /** Expand every "<Type> Reports" group of the left panel. */
  async expandWidgetGroups() {
    for (let i = 0; i < 3; i++) {
      const toggled = await this.page.evaluate(() => {
        const heads = [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length <= 4 && /^(Tabular|Summary|Pivot|Analytics|Chart) Reports\s*\d*$/.test((e.textContent || '').replace(/\s+/g, ' ').trim()));
        let n = 0;
        for (const h of heads) {
          // collapsed when the group shows a down chevron and no item follows
          const chevron = h.querySelector('i[class*="arrow-down"], i[class*="arrow-right"]');
          const next = h.nextElementSibling;
          const open = next && next.querySelector && next.querySelector('.db-report-item') && next.querySelector('.db-report-item').offsetParent;
          if (chevron && !open) { h.click(); n++; }
        }
        return n;
      });
      if (!toggled) break;
      await this.settle(800);
    }
  }

  /** Widgets the left panel lists: [{ name, type, group }]. */
  async dashboardWidgets() {
    await this.expandWidgetGroups();
    return this.page.evaluate(() => [...document.querySelectorAll('.db-report-item')].map((e) => {
      const name = ((e.querySelector('.fw-semibold') || e).textContent || '').replace(/\s+/g, ' ').trim();
      const type = ((e.querySelector('.fw-semibold') || {}).nextElementSibling || {}).textContent || '';
      let g = e.previousElementSibling, group = '';
      let p = e.parentElement;
      for (let i = 0; i < 4 && p && !group; i++) { const h = p.previousElementSibling; if (h && /Reports/.test(h.textContent || '')) group = (h.textContent || '').replace(/\s+/g, ' ').trim(); p = p.parentElement; }
      return { name, type: type.replace(/\s+/g, ' ').trim(), group, visible: !!e.offsetParent };
    }));
  }

  /** Group headers with their counts: { 'Tabular Reports': 41, ... }. */
  async widgetGroupCounts() {
    const text = await this.bodyText();
    const out = {};
    for (const g of ['Tabular', 'Summary', 'Pivot', 'Analytics', 'Chart']) { const m = text.match(new RegExp(`${g} Reports\\s*(\\d+)`)); if (m) out[g] = Number(m[1]); }
    return out;
  }

  /** Names shown on the canvas (widget headers; title attributes included - headers truncate). */
  async canvasText() {
    const text = (await this.page.locator('.db-canvas').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    const titles = await this.page.evaluate(() => [...document.querySelectorAll('.db-canvas [title]')].map((e) => e.getAttribute('title')).filter(Boolean).join(' | ')).catch(() => '');
    return titles ? `${text} | ${titles}` : text;
  }

  /** Whether `name` (or its first 30 characters) shows in `text` or in any title attribute on the page. */
  async nameShown(name, text) {
    const n = name.toLowerCase();
    if (text.toLowerCase().includes(n) || text.toLowerCase().includes(n.slice(0, 30))) return true;
    return this.page.evaluate((n) => [...document.querySelectorAll('[title]')].some((e) => (e.getAttribute('title') || '').toLowerCase().includes(n)), n.slice(0, 30)).catch(() => false);
  }

  async canvasWidgetCount() {
    return this.page.evaluate(() => { const c = document.querySelector('.db-canvas'); if (!c) return 0; return c.querySelectorAll('[class*="db-widget"], [class*="widget-card"], [class*="db-item"], .card, [class*="gridster-item"], [class*="grid-item"]').length; });
  }

  /**
   * Drag a listed widget onto the canvas (HTML5 drag events, the drag data
   * the item itself sets); verified by its name appearing on the canvas.
   */
  async dropWidget(name) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      const result = await this.page.evaluate(async (name) => {
        const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
        const item = [...document.querySelectorAll('.db-report-item[draggable="true"]')].find((e) => sq((e.querySelector('.fw-semibold') || e).textContent) === sq(name));
        const canvas = document.querySelector('.db-canvas');
        if (!item) return 'item not listed';
        if (!canvas) return 'no canvas';
        item.scrollIntoView({ block: 'center' });
        const dt = new DataTransfer();
        const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
        const ir = item.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
        fire(item, 'dragstart', ir.x + 10, ir.y + 10);
        await new Promise((r) => setTimeout(r, 350));
        // below the widgets already on the canvas
        const x = cr.x + Math.min(200, cr.width / 2), y = Math.min(cr.y + cr.height - 60, cr.y + 120 + 40 * canvas.querySelectorAll('.db-report-item, [class*="widget"]').length);
        const under = document.elementFromPoint(x, y) || canvas;
        const target = under.closest('.db-canvas') ? under : canvas;
        fire(target, 'dragenter', x, y); fire(target, 'dragover', x, y); fire(target, 'drop', x, y); fire(item, 'dragend', x, y);
        return 'ok';
      }, name);
      if (result !== 'ok') throw new Error(`report builder: dashboard drop of "${name}": ${result}`);
      await this.waitForOverlayGone();
      await this.settle(3_000);
      const text = await this.canvasText();
      if (text.toLowerCase().includes(name.toLowerCase())) { console.log(`report builder: widget "${name}" on the canvas`); return true; }
      console.log(`report builder: widget "${name}" not on the canvas after the drop (attempt ${attempt}); canvas "${text.slice(0, 120)}"`);
    }
    return false;
  }

  /** The dashboard title box ("Untitled Dashboard"): set `name`, verified. */
  async renameDashboard(name) {
    let input = this.page.locator('input[formcontrolname*="ashboard" i], input[placeholder*="ashboard" i], input.rb-rename-input').locator('visible=true').first();
    if (!(await input.isVisible({ timeout: 2_000 }).catch(() => false))) {
      const title = this.page.getByText(/Untitled Dashboard|Dashboard$/).locator('visible=true').first();
      await title.click({ timeout: T(10_000) }).catch(() => {});
      await this.settle(500);
      input = this.page.locator('input').locator('visible=true').filter({ hasNot: this.page.locator('[placeholder*="Search"]') }).first();
    }
    await input.waitFor({ state: 'visible', timeout: T(10_000) });
    await input.fill(name);
    let got = await input.inputValue();
    if (got !== name) { await input.press('Control+a'); await input.press('Delete'); await input.type(name); got = await input.inputValue(); }
    await input.press('Tab').catch(() => {});
    console.log(`report builder: dashboard name "${got}"`);
    if (got !== name) throw new Error(`report builder: the dashboard name box holds "${got}" instead of "${name}"`);
    return got;
  }

  async dashboardSubtitle() {
    const t = await this.bodyText();
    const m = t.match(/Dashboard Builder \| (\w+)/);
    return m ? m[1] : '';
  }

  /** Save the dashboard: { ok, api, status, message, toasts, subtitle }. */
  async saveDashboard() {
    await this.takeToasts();
    const resp = this.page.waitForResponse((r) => ['POST', 'PUT'].includes(r.request().method()) && /Dashboard/i.test(r.url()) && !/GetAll/i.test(r.url()), { timeout: T(120_000) }).catch(() => null);
    await this.clickButton(/^Save$/, { what: 'dashboard Save' });
    const failed = this.page.locator('.p-toast-message').filter({ hasText: /failed|error|required|already exists/i }).first();
    const r = await Promise.race([resp, failed.waitFor({ state: 'visible', timeout: T(120_000) }).then(() => 'toast').catch(() => null)]);
    let api = null, status = null, body = null;
    if (r && r !== 'toast') { api = r.url().replace(/^.*\/sioniq\//, ''); status = r.status(); body = await r.json().catch(() => null); }
    await this.page.waitForTimeout(4_000);
    await this.waitForOverlayGone();
    const toasts = await this.takeToasts();
    const message = body ? String(body.message || body.error || '') : '';
    // a saved NEW dashboard returns to the Report Builder home (07-12-2026):
    // its Recent Files list then shows "<name> / Dashboard View"
    const returnedHome = new URL(this.page.url()).pathname === ROUTES.dashboard;
    const subtitle = returnedHome ? '' : await this.dashboardSubtitle();
    const ok = !!api && status < 400 && !toasts.some((t) => /failed|error/i.test(t.t)) && (/saved|updated|success/i.test(message) || toasts.some((t) => /saved|success/i.test(t.t)));
    console.log(`report builder: dashboard Save -> ${api ? `${status} ${api} "${message}"` : 'NO dashboard API answered'}; toasts ${JSON.stringify(toasts.map((t) => t.t))}; ${returnedHome ? 'back on the Report Builder home' : `subtitle "${subtitle}"`}`);
    return { ok, api, status, body, message, toasts, subtitle, returnedHome };
  }

  /** The home's Recent Files row for `name`: { found, type } (type = the line under the name, e.g. "Dashboard View"). */
  async homeRecentRow(name) {
    if (new URL(this.page.url()).pathname !== ROUTES.dashboard) await this.openHome();
    return this.page.evaluate((name) => {
      const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
      const cell = [...document.querySelectorAll('td, .rb-table-row, tr, div')].find((e) => e.offsetParent && e.children.length && e.children.length < 6 && sq((e.children[0] || e).textContent).startsWith(sq(name)) && e.textContent.length < name.length + 60);
      if (!cell) return { found: false, type: '' };
      const t = (cell.textContent || '').replace(/\s+/g, ' ').trim();
      return { found: true, type: t.replace(name, '').trim() };
    }, name).catch(() => ({ found: false, type: '' }));
  }

  /** Saved tab of the left panel: the dashboard names it lists (the Reports tab is restored). */
  async savedDashboards() {
    if (!(await this.page.locator('.db-canvas').isVisible().catch(() => false))) await this.openDashboardBuilder();
    await this.clickButton(/^Saved$/, { what: 'Saved tab' });
    await this.waitForOverlayGone();
    await this.settle(1_500);
    // div.db-saved-item: name in .fw-bold, then "n Widgets · date"
    const names = await this.page.evaluate(() => [...document.querySelectorAll('.db-saved-item, .db-report-item')].filter((e) => e.offsetParent).map((e) => ((e.querySelector('.fw-bold, .fw-semibold') || e).textContent || '').replace(/\s+/g, ' ').trim()));
    console.log(`report builder: Saved tab lists ${names.length} dashboard(s)${names.length ? ` (${JSON.stringify(names.slice(0, 5))})` : ''}`);
    await this.clickButton(/^Reports$/, { what: 'Reports tab' }).catch(() => {});
    return names;
  }

  /** Saved tab > click the dashboard `name` (loads it on the canvas); returns the canvas text. */
  async openSavedDashboard(name) {
    if (!(await this.page.locator('.db-canvas').isVisible().catch(() => false))) await this.openDashboardBuilder();
    await this.clickButton(/^Saved$/, { what: 'Saved tab' });
    await this.waitForOverlayGone();
    await this.settle(1_500);
    const clicked = await this.page.evaluate((name) => {
      const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
      const item = [...document.querySelectorAll('.db-saved-item, .db-report-item')].find((e) => e.offsetParent && sq((e.querySelector('.fw-bold, .fw-semibold') || e).textContent) === sq(name));
      if (!item) return false;
      // the item itself opens the dashboard (its only button is "Delete dashboard")
      (item.querySelector('.fw-bold, .fw-semibold') || item).click();
      return true;
    }, name);
    if (!clicked) throw new Error(`report builder: "${name}" is not in the Saved tab`);
    await this.waitForOverlayGone();
    await this.settle(4_000);
    const text = await this.canvasText();
    console.log(`report builder: saved dashboard "${name}" opened - canvas "${text.slice(0, 100)}"`);
    return text;
  }

  /**
   * View Mode: click, wait, read what it shows; returns { url, text, toasts,
   * empty } (empty = "No data" / empty-state phrases found). Returns to the
   * builder afterwards.
   */
  async viewMode() {
    await this.takeToasts();
    const before = this.page.url();
    await this.clickButton(/^View Mode$/, { what: 'View Mode' });
    await this.waitForOverlayGone();
    await this.settle(4_000);
    const url = this.page.url();
    const text = await this.bodyText();
    const toasts = await this.takeToasts();
    const empty = (text.match(/No data( found)?|No Data|No records|Data Not Found|Something went wrong|error/gi) || []).length;
    console.log(`report builder: View Mode -> ${url}; ${text.length} chars; ${empty} empty/error phrase(s); toasts ${JSON.stringify(toasts.map((t) => t.t))}`);
    const out = { url, text: text.slice(0, 1_500), toasts, empty, changed: url !== before };
    // back: the builder's own Edit / back control, else history
    if (url !== before) { await this.page.goBack({ waitUntil: 'commit' }).catch(() => {}); }
    else {
      // the dashboard View Mode swaps the toolbar for "Edit Design" + "Settings" (07-12-2026)
      const exit = this.page.locator('button').filter({ hasText: /Edit Design|Edit Mode|Exit|Back to (Edit|Builder)|Builder/i }).locator('visible=true').first();
      if (await exit.isVisible({ timeout: 2_000 }).catch(() => false)) await exit.click().catch(() => {});
      else await this.page.keyboard.press('Escape').catch(() => {});
    }
    await this.settle(1_500);
    return out;
  }

  // -------------------------------------------------- Intellegence Insights

  async openInsights() {
    await this.goto(ROUTES.insights);
    await this.page.locator('.rvh-tab, .rvh-nav-item').first().waitFor({ state: 'visible', timeout: T(60_000) });
    await this.waitForOverlayGone();
    await this.settle(2_500);
  }

  /** Sidebar "Intellegence Insights" entry, else the route. */
  async openInsightsFromMenu() {
    if (!this.page.url().startsWith('http')) await this.goto('/');
    const link = this.page.locator(`a[href="${ROUTES.insights}"]`).locator('visible=true').first();
    if (await link.isVisible({ timeout: T(10_000) }).catch(() => false)) {
      await link.click({ timeout: T(15_000) });
      await this.page.locator('.rvh-tab, .rvh-nav-item').first().waitFor({ state: 'visible', timeout: T(60_000) });
      await this.waitForOverlayGone();
      await this.settle(2_500);
      console.log('report builder: Intellegence Insights opened from the sidebar');
      return;
    }
    await this.openInsights();
  }

  /** Category counts: { All, Dashboard, Analytics, Tabular, Summary, Pivot, Standard }. */
  async insightsCounts() {
    return this.page.evaluate(() => {
      const out = {};
      for (const e of document.querySelectorAll('.rvh-nav-item, .rvh-tab')) {
        const m = (e.textContent || '').replace(/\s+/g, ' ').trim().match(/^(All Reports|All|Dashboard|Analytics|Tabular|Summary|Pivot|Standard)\s*(\d+)$/);
        if (m) out[m[1].replace(' Reports', '')] = Number(m[2]);
      }
      return out;
    });
  }

  async insightsModules() {
    const sel = this.page.locator('ng-select.rvh-module-select').first();
    if (!(await sel.isVisible({ timeout: 3_000 }).catch(() => false))) return [];
    return this.ngOptions(sel);
  }

  /** Type into the Search box; returns the cards shown: [{ title, type, age }]. */
  async insightsSearch(text) {
    const search = this.page.locator('input[placeholder="Search"], input[placeholder*="Search" i]').locator('visible=true').first();
    await search.waitFor({ state: 'visible', timeout: T(15_000) });
    await search.fill(text);
    await search.press('Enter').catch(() => {});
    await this.waitForOverlayGone();
    await this.settle(3_000);
    return this.insightsCards();
  }

  async insightsCards() {
    return this.page.evaluate(() => [...document.querySelectorAll('.rvh-card')].filter((c) => c.offsetParent).map((c) => {
      const title = ((c.querySelector('.rvh-card-title') || c).textContent || '').replace(/\s+/g, ' ').trim();
      const rest = (c.textContent || '').replace(/\s+/g, ' ').trim().replace(title, '').trim();
      const type = (rest.match(/\b(Dashboard|Analytics|Tabular|Summary|Pivot|Standard)\b/) || [''])[0];
      return { title, type, text: rest.slice(0, 80) };
    }));
  }

  /** "View" on the card titled `title` (DOM click - the button is hover-only); returns { url, text, toasts }. */
  async insightsView(title) {
    await this.takeToasts();
    const clicked = await this.page.evaluate((title) => {
      const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
      const card = [...document.querySelectorAll('.rvh-card')].find((c) => c.offsetParent && sq((c.querySelector('.rvh-card-title') || c).textContent) === sq(title));
      const b = card && card.querySelector('button.rvh-view-btn, button');
      if (!b) return false;
      b.click();
      return true;
    }, title);
    if (!clicked) throw new Error(`report builder: no Insights card "${title}" to View`);
    await this.waitForOverlayGone();
    await this.settle(5_000);
    const url = this.page.url();
    const text = await this.bodyText();
    const toasts = await this.takeToasts();
    console.log(`report builder: Insights View "${title}" -> ${url}; ${text.length} chars; toasts ${JSON.stringify(toasts.map((t) => t.t))}`);
    return { url, text: text.slice(0, 1_500), toasts, empty: (text.match(/No data( found)?|No Data|No records|Data Not Found|Something went wrong/gi) || []).length };
  }
}

ReportBuilderPage.ROUTES = ROUTES;
ReportBuilderPage.REPORT_TYPES = REPORT_TYPES;
module.exports = { ReportBuilderPage };
