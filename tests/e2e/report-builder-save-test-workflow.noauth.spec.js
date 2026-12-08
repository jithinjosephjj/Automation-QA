const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { ReportBuilderPage } = require('../../pages/ReportBuilderPage');
const sessionCache = require('../../utils/session-cache');
const env = require('../../utils/env');

const state = makeState('e2e-report-builder-state.json');

/**
 * E2E WORKFLOW — REPORT BUILDER SAVE TEST (the jos-report-save-test skill as
 * a Playwright chain, 07-12-2026). After a major JOS update: for EVERY
 * transaction type a report is built, generated, turned into a widget and
 * SAVED - Tabular for all types, then Summary (two scenarios), Pivot and
 * Analytics; then 3 dashboards from the widgets; then Intellegence Insights;
 * every result in an Excel workbook, every issue a bug sheet with a
 * screenshot.
 *
 *   TC-RBT-00      Report Builder home (sidebar Intelligence Engine > Report
 *                  Builder): starting counts, the live Transaction Type list
 *                  vs fixtures/report-builder-transaction-types.json,
 *                  Intellegence Insights category counts
 *   TC-RBT-T-<n>   Tabular per type: Column ReceiptNo / PayerType /
 *                  ApprovalStatus / VendorName, Section BusinessUnit, Block
 *                  Month, first column Count Records, Generate, top widget,
 *                  report name, Save
 *   TC-RBT-S-<n>   Summary per type: scenario 1 Group By BusinessUnit,
 *                  Summarize ReceivedAmount Sum, Generate, top widget + the
 *                  Breakdown widget, Save (widget boxes + Sparklines checked
 *                  afterwards); scenario 2 Generate, + Add Metric, one metric
 *                  widget (pre-filled name), Update
 *   TC-RBT-P-<n>   Pivot per type: Row BusinessUnit, Column Month, Values
 *                  ReceivedAmount (Sum), Generate, top widget, Save
 *   TC-RBT-A-<n>   Analytics per type: X BusinessUnit, Y ReceivedAmount,
 *                  chart type rotating Bar / Line / Area / Pie / Donut, Drill
 *                  Down Month, Generate, drill click + Reset, top widget, Save
 *   TC-RBT-D-01..03  Dashboard builder: the run's widgets listed, 3
 *                  dashboards built by drag-and-drop, renamed, saved, View Mode
 *   TC-RBT-I-01    Intellegence Insights: counts, every saved report found
 *                  under its category, View, Select Modules
 *   TC-RBT-XL      the Excel workbook (tools/report-builder-xlsx.js)
 *
 * Names: "<Transaction Type> - <Dataset without 'Report '> - <Report Type>
 * <REPORT_SUFFIX>" (suffix = the run's DDMM by default); a name that exists
 * already gets " R2", " R3" ... (user 07-12-2026: "report name and widget
 * name should not duplicate"). Widgets carry the report name (+ " - Summary
 * Breakdown", or the metric card's pre-filled "<Field>_<report name>").
 * A failed item is logged with a screenshot (bug-reports/report-builder/
 * <run date>/) and the chain moves to the next item.
 *   REPORT_TYPES="Account Receivable,Metal Inward"   only these transaction types
 *   REPORT_VIEWS=tabular,summary                     only these report types
 *   REPORT_SUFFIX=0712   REPORT_RESUME=1 (keep an interrupted run's results)
 *   REPORT_RETRIES=1     REPORT_INSIGHTS_VIEWS=6 (reports opened with View)
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = process.env.SIONIQ_BU || 'Kakkanad';
const today = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
const RUN_DATE = process.env.REPORT_RUN_DATE || today();
const SUFFIX = process.env.REPORT_SUFFIX ?? RUN_DATE.slice(8, 10) + RUN_DATE.slice(5, 7); // DDMM
const ALL_TYPES = require(path.join(__dirname, '..', '..', 'fixtures', 'report-builder-transaction-types.json'));
const ONLY = (process.env.REPORT_TYPES || '').split(',').map((s) => s.trim()).filter(Boolean);
const TYPES = ONLY.length ? ALL_TYPES.filter((t) => ONLY.some((o) => o.toLowerCase() === t.toLowerCase())) : ALL_TYPES;
const VIEWS = (process.env.REPORT_VIEWS || 'tabular,summary,pivot,analytics').split(',').map((s) => s.trim().toLowerCase()).filter((v) => ReportBuilderPage.REPORT_TYPES.includes(v));
const ATTEMPTS = 1 + Number(process.env.REPORT_RETRIES || 1);
const CHART_TYPES = ['Bar', 'Line', 'Area', 'Pie', 'Donut'];
const VIEW_LABEL = { tabular: 'Tabular', summary: 'Summary', pivot: 'Pivot', analytics: 'Analytics' };
const SESSION_MAX_MS = Number(process.env.REPORT_SESSION_MAX_MIN || 75) * 60_000;
const ROOT = path.join(__dirname, '..', '..');
const BUG_DIR = path.join(ROOT, 'bug-reports', 'report-builder', RUN_DATE);
const CSV = path.join(ROOT, `report-builder-run-${RUN_DATE}.csv`);
const DEFAULT_FIELDS = {
  columns: ['ReceiptNo', 'PayerType', 'ApprovalStatus', 'VendorName'],
  org: ['BusinessUnit', 'Organisation', 'OrganisationUnit', 'RefLocationName'],
  time: ['Month', 'FinancialYearQuarter', 'FinancialYear', 'Year'],
  measure: ['ReceivedAmount'],
};

const squeeze = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
const firstLine = (e) => String(e && e.message || e).split(/\r?\n/)[0].slice(0, 300);
const safe = (s) => String(s).replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 120);
const datasetShort = (d) => String(d || '').replace(/^Report\s+/i, '').trim();
const baseName = (type, dataset, view) => `${type} - ${datasetShort(dataset)} - ${VIEW_LABEL[view]}${SUFFIX ? ` ${SUFFIX}` : ''}`;

// ------------------------------------------------------------ bookkeeping

const readResults = () => state.readState().results || {};
const saveRow = (view, type, row) => {
  const results = readResults();
  results[view] = results[view] || {};
  results[view][type] = { ...(results[view][type] || {}), ...row, at: new Date().toISOString() };
  state.writeState({ results });
  return results[view][type];
};
const csvEsc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
function csvRow(view, scenario, type, row) {
  if (!fs.existsSync(CSV)) fs.writeFileSync(CSV, ['Report Type', 'Scenario', 'Transaction Type', 'Dataset', 'Fields used', 'Chart type', 'Generated?', 'Widget(s) saved?', 'Report saved / updated?', 'Error message', 'Bug ID', 'Run date', 'Report name', 'At'].join(',') + '\r\n');
  fs.appendFileSync(CSV, [VIEW_LABEL[view] || view, scenario, type, row.dataset || '', row.fieldsUsed || '', row.chartType || '', row.generated ? 'Yes' : 'No', row.widgetsSaved || '', row.saveResult || '', row.error || '', (row.bugIds || []).join(' '), RUN_DATE, row.reportName || '', new Date().toISOString()].map(csvEsc).join(',') + '\r\n');
}

/** Log a bug: screenshot now, a numbered entry in the state. Returns its id. */
async function logBug(page, { title, reportType, transactionType, step, error, steps = [], expected = '', actual = '' }) {
  const bugs = state.readState().bugs || [];
  // max + 1, not length + 1: a repaired state (bugs removed) must not reuse ids
  const next = bugs.reduce((m, b) => Math.max(m, Number((String(b.id).match(/(\d+)$/) || [])[1]) || 0), 0) + 1;
  const id = `RB-${String(next).padStart(3, '0')}`;
  fs.mkdirSync(BUG_DIR, { recursive: true });
  const file = path.join(BUG_DIR, `${id} ${safe(title)}.png`);
  await page.screenshot({ path: file, fullPage: false }).catch((e) => console.log(`bug ${id}: screenshot failed - ${firstLine(e)}`));
  const text = String((error && error.message) || error || '').replace(/^Error:\s*/, '').replace(/^report builder:\s*/, '').slice(0, 600);
  bugs.push({ id, title, reportType, transactionType, step, error: text, steps, expected, actual: actual || text, screenshot: file, url: page.url(), at: new Date().toISOString() });
  state.writeState({ bugs });
  console.log(`BUG ${id}: ${title}${error ? ` - ${firstLine(error)}` : ''}`);
  return id;
}

/** Login only when needed (session age, /login, retry); the page then opens its builder by route. */
async function ensureSession(loginPage, page, attempt = 1) {
  const cached = sessionCache.load(env.USER, HEAD_OFFICE);
  const fresh = !!cached && Date.now() - cached.savedAt < SESSION_MAX_MS;
  const expired = /\/login/.test(page.url());
  // already inside the Report Builder on a fresh session: the next item opens
  // its builder by route (a session replay from here cost 30 s + a form login
  // on 07-12-2026)
  if (attempt === 1 && fresh && !expired && /app-report|app-dashboard-builder|app-reports-home/.test(page.url())) return;
  if (!fresh || expired || attempt > 1) {
    console.log(`session: fresh login (${!cached ? 'no cached session' : !fresh ? `session ${Math.round((Date.now() - cached.savedAt) / 60_000)} min old` : expired ? 'the app shows the login page' : `retry attempt ${attempt}`})`);
    sessionCache.clear(env.USER, HEAD_OFFICE);
    await page.goto('about:blank').catch(() => {});
  }
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

/** The first of `wanted` the dataset offers, else the first field of `kind` not in `used`. */
function pickField(fields, wanted, kind, used = []) {
  const names = fields.map((f) => f.name);
  const hit = wanted.find((w) => names.some((n) => squeeze(n) === squeeze(w)));
  if (hit) return { name: names.find((n) => squeeze(n) === squeeze(hit)), fallback: false };
  const alt = fields.find((f) => (kind ? f.kind === kind : true) && !used.some((u) => squeeze(u) === squeeze(f.name)));
  return alt ? { name: alt.name, fallback: true } : { name: null, fallback: true };
}

/** Builder opened, transaction type + dataset picked (rule logged), fields read. */
async function prepare(rb, view, type) {
  await rb.openBuilder(view);
  await rb.pickTransactionType(type);
  const datasets = await rb.datasets();
  const { name: dataset, rule } = ReportBuilderPage.chooseDataset(type, datasets);
  if (!dataset) throw new Error(`no dataset offered for ${type} (${JSON.stringify(datasets)})`);
  await rb.pickDataset(dataset);
  const fields = await rb.fields();
  console.log(`${type} / ${view}: dataset "${dataset}" (rule ${rule} of ${datasets.length}); ${fields.length} field(s), ${fields.filter((f) => f.kind === 'measure').length} measure(s)`);
  return { dataset, rule, datasets, fields };
}

/** Top-bar widget + report name + Save, with the duplicate guard; fills row. */
async function nameWidgetSave(rb, page, ctx, row, { extraWidgets = [] } = {}) {
  const name = await rb.uniqueReportName(baseName(ctx.type, row.dataset, ctx.view));
  row.reportName = name;
  const widgets = [];
  if (row.generateFailed) {
    // "Action failed - Failed to generate preview": the Widget dialog never
    // opens without a preview (ADPPayment / BarcodeRePrint, 07-12-2026) - the
    // report is still named and saved, the widget step is reported as skipped
    console.log(`${ctx.type}: the preview failed - widget skipped, saving the report anyway`);
  } else {
    const topW = await rb.setTopWidget(name);
    widgets.push({ kind: 'top', ...topW });
    for (const w of extraWidgets) {
      const r = await rb.setCardWidget(w.index, w.name);
      widgets.push({ kind: w.kind, ...r });
    }
  }
  await rb.setReportName(name);
  const saved = await rb.save();
  row.widgets = widgets.map((w) => ({ kind: w.kind, name: w.name, checked: w.checked }));
  row.widgetsSaved = row.generateFailed ? 'skipped (the preview failed)' : widgets.map((w) => `${w.name}${w.checked ? '' : ' (box unticked)'}`).join(' | ');
  row.saved = saved.ok;
  row.saveApi = saved.api; row.saveStatus = saved.status; row.saveMessage = saved.message; row.reportId = saved.id;
  row.saveResult = saved.ok ? `Saved (${saved.message || 'ok'})` : `FAILED (${saved.message || saved.toasts.map((t) => t.t).join(' | ') || 'no save API'})`;
  row.subtitle = saved.subtitle; row.saveButton = saved.button;
  row.toasts = (row.toasts || []).concat(saved.toasts.map((t) => t.t));
  if (!saved.ok) {
    row.bugIds.push(await logBug(page, { title: `${VIEW_LABEL[ctx.view]} report Save fails for ${ctx.type}`, reportType: VIEW_LABEL[ctx.view], transactionType: ctx.type, step: 'Save', error: saved.message || saved.toasts.map((t) => t.t).join(' | ') || 'no Create/Update API answered', steps: ctx.steps.concat(['Click Save (top right)']), expected: '"Done - Saved successfully!" and the subtitle "<Type> Report | Published"; the button reads Update' }));
    throw new Error(`save failed: ${saved.message || saved.toasts.map((t) => t.t).join(' | ') || 'no save API'}`);
  }
  // settings kept after the save? (05-12-2026: widget boxes came back unticked)
  const postTop = row.generateFailed ? null : await rb.widgetToggle.isChecked().catch(() => null);
  row.postSave = { topWidgetTicked: postTop, subtitle: saved.subtitle, button: saved.button };
  if (postTop === false) {
    row.bugIds.push(await logBug(page, { title: `${VIEW_LABEL[ctx.view]} report: the Widget checkbox is unticked again after Save (${ctx.type})`, reportType: VIEW_LABEL[ctx.view], transactionType: ctx.type, step: 'after Save', error: 'top-bar Widget checkbox came back unticked', steps: ctx.steps.concat(['Tick Widget, name it, Save the report', 'Look at the Widget checkbox after the save']), expected: 'The Widget box stays ticked with "Widget ✓ – <name>"', actual: 'The Widget box is unticked after the save' }));
  }
  if (!/Published/i.test(saved.subtitle || '')) console.log(`${ctx.type}: subtitle after save reads "${saved.subtitle}"`);
  return saved;
}

// the worker's shared browser context is recycled every N built items: it
// otherwise lives for the whole run and the browser died of memory on this
// 8 GB laptop after ~260 reports (07-12-2026, 550 MB free)
const CONTEXT_EVERY = Number(process.env.REPORT_CONTEXT_EVERY || 20);
let builtSinceRecycle = 0;
async function recycleContext(page) {
  builtSinceRecycle++;
  if (builtSinceRecycle < CONTEXT_EVERY) return;
  builtSinceRecycle = 0;
  console.log(`memory: closing the browser context after ${CONTEXT_EVERY} items - the next item opens a fresh one`);
  await page.context().close().catch(() => {});
}

/** Shared skeleton: one report of `view` for `type`; `body` fills the row. */
async function runItem({ loginPage, reportBuilder: rb, page }, view, type, body) {
  const scenarioLabel = view === 'summary' ? 'Scenario 1 - create and save with both widgets' : 'One scenario';
  const existing = (readResults()[view] || {})[type];
  const { runStartedAt } = state.readState();
  if (existing && existing.saved && runStartedAt && existing.at >= runStartedAt && !process.env.REPORT_FORCE) {
    // a saved Summary whose scenario 2 is still open resumes with scenario 2 on the saved report
    if (view === 'summary' && existing.reportId && !(existing.scenario2 && existing.scenario2.saved)) {
      console.log(`${type} / summary: "${existing.reportName}" saved earlier - resuming with scenario 2 (+ Add Metric, Update)`);
      const row = { ...existing, bugIds: existing.bugIds || [], toasts: existing.toasts || [] };
      const ctx = { view, type, steps: [`Report Builder > reopen "${existing.reportName}"`] };
      await ensureSession(loginPage, page, 1);
      await rb.goto(`${ReportBuilderPage.ROUTES.builder}?type=summary&id=${existing.reportId}`);
      await rb.waitForBuilder();
      await summaryScenario2(rb, page, ctx, row, (row.fieldsUsed.match(/Group By: (\S+)/) || [])[1] || 'BusinessUnit', (row.fieldsUsed.match(/Summarize: (\S+)/) || [])[1] || null);
      saveRow(view, type, row);
      csvRow(view, row.scenario2.scenario, type, row.scenario2);
      if (!row.scenario2.saved) throw new Error(row.scenario2.error || row.scenario2.saveResult);
      return;
    }
    console.log(`${type} / ${view}: already saved in this run as "${existing.reportName}" - skipped`);
    return;
  }
  const row = { view, type, scenario: scenarioLabel, bugIds: [], toasts: [], startedAt: new Date().toISOString() };
  const ctx = { view, type, steps: [`Intelligence Engine > Report Builder > ${VIEW_LABEL[view]} card arrow`, `Transaction Type "${type}"`] };
  let lastError;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      await ensureSession(loginPage, page, attempt);
      await body(rb, page, ctx, row);
      row.error = row.error || '';
      saveRow(view, type, row);
      csvRow(view, row.scenario, type, row);
      if (row.scenario2) csvRow(view, row.scenario2.scenario, type, row.scenario2);
      await recycleContext(page);
      return;
    } catch (e) {
      lastError = e;
      row.error = firstLine(e);
      console.log(`${type} / ${view}: attempt ${attempt}/${ATTEMPTS} failed - ${row.error}`);
      if (!row.bugIds.length || !/save failed|unticked/.test(row.error)) {
        row.bugIds.push(await logBug(page, { title: `${VIEW_LABEL[view]} report for ${type}: ${row.error.replace(/^report builder: /, '')}`, reportType: VIEW_LABEL[view], transactionType: type, step: ctx.step || 'build', error: e, steps: ctx.steps, expected: 'The report builds, generates, saves its widget and saves' }));
      }
      if (row.saved) break; // the report exists: no second copy
      if (row.generateFailed) break; // the app refused the preview: a retry repeats the same refusal
      if (/Menu Not Found|Setup required|enable the report menu/i.test(row.saveMessage || row.error || '')) break; // no report menu for this type on qa
    }
  }
  saveRow(view, type, row);
  csvRow(view, row.scenario, type, row);
  throw lastError;
}

// ------------------------------------------------------------------- bodies

async function tabularBody(rb, page, ctx, row) {
  ctx.step = 'dataset';
  const { dataset, rule, fields } = await prepare(rb, ctx.view, ctx.type);
  row.dataset = dataset; row.datasetRule = rule;
  ctx.steps.push(`Dataset "${dataset}"`);
  ctx.step = 'fields';
  const section = pickField(fields, DEFAULT_FIELDS.org, 'dimension');
  const block = pickField(fields, DEFAULT_FIELDS.time, 'date', [section.name]) .name ? pickField(fields, DEFAULT_FIELDS.time, 'date', [section.name]) : pickField(fields, DEFAULT_FIELDS.time, 'dimension', [section.name]);
  const used = [section.name, block.name];
  const columns = [];
  for (const w of DEFAULT_FIELDS.columns) { const f = fields.find((x) => squeeze(x.name) === squeeze(w)); if (f) columns.push(f.name); }
  for (const f of fields) { if (columns.length >= 4) break; if (f.kind !== 'measure' && !columns.includes(f.name) && !used.includes(f.name)) columns.push(f.name); }
  if (!columns.length || !section.name || !block.name) throw new Error(`fields missing: columns ${JSON.stringify(columns)}, section ${section.name}, block ${block.name}`);
  for (const c of columns) await rb.dragField(c, 0);
  await rb.dragField(section.name, 1);
  await rb.dragField(block.name, 2);
  row.fieldsUsed = `Column: ${columns.join(', ')}; Section: ${section.name}; Block: ${block.name}${section.fallback || block.fallback || columns.some((c) => !DEFAULT_FIELDS.columns.includes(c)) ? ' (fallback fields)' : ''}`;
  ctx.steps.push(`Drag ${row.fieldsUsed}`);
  ctx.step = 'function';
  const fn = await rb.setChipFunction(0, 0, 'Count Records');
  row.functionOptions = fn.options;
  if (!fn.picked) {
    row.bugIds.push(await logBug(page, { title: `Tabular: the first Column chip offers no Count Records function (${ctx.type})`, reportType: 'Tabular', transactionType: ctx.type, step: 'column function', error: `options ${JSON.stringify(fn.options)}`, steps: ctx.steps.concat(['Open the dropdown on the first Column chip']), expected: 'Count Records can be chosen' }));
  }
  ctx.steps.push('First Column chip > Count Records');
  ctx.step = 'generate';
  const gen = await rb.generate();
  row.toasts.push(...gen.toasts.map((t) => t.t));
  row.generateFailed = gen.toasts.some((t) => /Action failed|Load failed|Failed to generate|Failed to load/i.test(t.t));
  const grouped = new RegExp(`${section.name}\\s*:`, 'i').test(gen.text);
  const summary = /Summary\s*Count\s*:\s*\d+/i.test(gen.text) || /Count\s*:\s*\d+/i.test(gen.text);
  row.generated = grouped;
  row.generateNote = `${grouped ? `${section.name} sections` : 'no sections'}${summary ? ', section summary Count' : ', no Count summary'}${gen.request ? `; ${gen.status} ${gen.request.split('/').pop()}` : '; no dataset request'}`;
  if (!grouped || gen.toasts.some((t) => /error|not found|failed/i.test(t.t))) {
    row.bugIds.push(await logBug(page, { title: `Tabular Generate shows ${grouped ? 'an error toast' : 'no grouped rows'} for ${ctx.type}`, reportType: 'Tabular', transactionType: ctx.type, step: 'Generate', error: gen.toasts.map((t) => t.t).join(' | ') || row.generateNote, steps: ctx.steps.concat(['Click to Generate']), expected: `Rows grouped as "${section.name}: …" sections with ${block.name} blocks and "<Section> Summary – Count: N"` }));
  }
  ctx.steps.push('Click to Generate');
  ctx.step = 'save';
  await nameWidgetSave(rb, page, ctx, row);
}

async function summaryBody(rb, page, ctx, row) {
  ctx.step = 'dataset';
  const { dataset, rule, fields } = await prepare(rb, ctx.view, ctx.type);
  row.dataset = dataset; row.datasetRule = rule;
  ctx.steps.push(`Dataset "${dataset}"`);
  ctx.step = 'fields';
  const group = pickField(fields, DEFAULT_FIELDS.org, 'dimension');
  // a dataset without a numeric field (CAD ProcessApproval Details, 07-12-2026)
  // summarizes a dimension with Count Records instead
  let measure = pickField(fields, DEFAULT_FIELDS.measure, 'measure', [group.name]);
  const countOnly = !measure.name;
  if (countOnly) measure = pickField(fields, ['ReceiptNo'], 'dimension', [group.name]);
  if (!group.name || !measure.name) throw new Error(`fields missing: group ${group.name}, measure ${measure.name} (${fields.filter((f) => f.kind === 'measure').length} measures)`);
  await rb.dragField(group.name, 0);
  await rb.dragField(measure.name, 1);
  row.fieldsUsed = `Group By: ${group.name}; Summarize: ${measure.name} (${countOnly ? 'Count Records - no measure in the dataset' : 'Sum'})${group.fallback || measure.fallback ? ' (fallback fields)' : ''}`;
  ctx.steps.push(`Drag ${row.fieldsUsed}`);
  const fn = await rb.setChipFunction(1, 0, countOnly ? 'Count Records' : 'Sum');
  row.functionOptions = fn.options;
  if (!fn.picked) row.bugIds.push(await logBug(page, { title: `Summary: the Summarize chip offers no Sum function (${ctx.type})`, reportType: 'Summary', transactionType: ctx.type, step: 'summarize function', error: `options ${JSON.stringify(fn.options)}`, steps: ctx.steps.concat(['Open the "Please Select" dropdown on the Summarize chip']), expected: 'Max, Std Dev, Sum, Variance, Average, Min, Count are offered and Sum can be chosen' }));
  const sparklinesBefore = await rb.switchState('Sparklines');
  ctx.step = 'generate';
  const gen = await rb.generate();
  row.toasts.push(...gen.toasts.map((t) => t.t));
  row.generateFailed = gen.toasts.some((t) => /Action failed|Load failed|Failed to generate|Failed to load/i.test(t.t));
  const breakdown = new RegExp(`Breakdown by ${group.name}`, 'i').test(gen.text);
  const groups = (gen.text.match(/(\d+)\s*groups?/i) || [])[1];
  row.generated = breakdown;
  row.generateNote = `${breakdown ? `Breakdown by ${group.name} – ${groups || '?'} groups` : 'no Breakdown'}${/Add Metric/i.test(gen.text) ? ', + Add Metric card' : ', no Add Metric card'}`;
  if (!breakdown || gen.toasts.some((t) => /error|not found|failed/i.test(t.t))) {
    row.bugIds.push(await logBug(page, { title: `Summary Generate shows ${breakdown ? 'an error toast' : 'no Breakdown table'} for ${ctx.type}`, reportType: 'Summary', transactionType: ctx.type, step: 'Generate', error: gen.toasts.map((t) => t.t).join(' | ') || row.generateNote, steps: ctx.steps.concat(['Click to Generate']), expected: `"Breakdown by ${group.name} – N groups" and a "+ Add Metric" card` }));
  }
  ctx.steps.push('Click to Generate');
  ctx.step = 'save';
  const toggles = await rb.cardWidgetToggles();
  const breakdownToggle = toggles.find((t) => /Breakdown/i.test(t.context)) || toggles[0];
  const name = await rb.uniqueReportName(baseName(ctx.type, dataset, ctx.view));
  const extra = breakdownToggle ? [{ index: breakdownToggle.index, name: `${name} - Summary Breakdown`, kind: 'breakdown' }] : [];
  if (!breakdownToggle && !row.generateFailed) row.bugIds.push(await logBug(page, { title: `Summary: the Breakdown table has no Widget checkbox (${ctx.type})`, reportType: 'Summary', transactionType: ctx.type, step: 'Breakdown widget', error: 'no sr-widget-toggle in the generated preview', steps: ctx.steps, expected: 'A Widget checkbox on the Breakdown table header' }));
  const saved = await nameWidgetSave(rb, page, ctx, row, { extraWidgets: extra });
  const after = await rb.cardWidgetToggles();
  const sparklinesAfter = await rb.switchState('Sparklines');
  row.postSave.breakdownTicked = after.find((t) => /Breakdown/i.test(t.context))?.checked ?? null;
  row.postSave.sparklinesBefore = sparklinesBefore; row.postSave.sparklinesAfter = sparklinesAfter;
  if (row.postSave.breakdownTicked === false) row.bugIds.push(await logBug(page, { title: `Summary: the Breakdown Widget checkbox is unticked again after Save (${ctx.type})`, reportType: 'Summary', transactionType: ctx.type, step: 'after Save', error: 'Breakdown widget box came back unticked', steps: ctx.steps.concat(['Tick both widgets, name them, Save']), expected: 'Both widget boxes stay ticked after the save' }));
  if (sparklinesBefore === true && sparklinesAfter === false) row.bugIds.push(await logBug(page, { title: `Summary: Display > Sparklines turns off after Save (${ctx.type})`, reportType: 'Summary', transactionType: ctx.type, step: 'after Save', error: 'Sparklines switch on before the save, off after it', steps: ctx.steps.concat(['Save the report', 'Look at Display > Sparklines']), expected: 'Sparklines stays on' }));

  await summaryScenario2(rb, page, ctx, row, group.name, measure.name);
  return saved;
}

/** Summary scenario 2 on the saved (open) report: Generate, + Add Metric, one metric widget, Update. */
async function summaryScenario2(rb, page, ctx, row, groupName, measureName) {
  const s2 = { view: ctx.view, type: ctx.type, scenario: 'Scenario 2 - add one metric and Update', dataset: row.dataset, fieldsUsed: row.fieldsUsed, bugIds: [], toasts: [], reportName: row.reportName };
  row.scenario2 = s2;
  try {
    ctx.step = 'scenario 2 generate';
    const gen2 = await rb.generate();
    s2.toasts.push(...gen2.toasts.map((t) => t.t));
    s2.generated = new RegExp(`Breakdown by ${groupName}`, 'i').test(gen2.text);
    ctx.step = 'Add Metric';
    const cards = await rb.addMetric(measureName);
    const metric = cards.filter((t) => !/Breakdown/i.test(t.context)).pop();
    if (!metric) throw new Error('report builder: + Add Metric added no KPI card with a Widget checkbox');
    ctx.step = 'metric widget';
    const mw = await rb.setCardWidget(metric.index, null);
    s2.widgets = [{ kind: 'metric', name: mw.name, checked: mw.checked, prefilled: mw.prefilled }];
    s2.widgetsSaved = `${mw.name}${mw.checked ? '' : ' (box unticked)'}`;
    if (!new RegExp(`_${row.reportName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).test(mw.prefilled || '')) console.log(`${ctx.type}: metric widget pre-filled "${mw.prefilled}" (expected "<Field>_${row.reportName}")`);
    ctx.step = 'Update';
    // the app's Update checks the report name against every saved report, its
    // own included, and refuses "Name … Duplicated" (05-12 baseline, 07-12 run):
    // user 07-12-2026 "summary report, name should not duplicate - save should
    // work" -> the report gets the next free R-name before Update
    const base0 = row.reportName.replace(/ R\d+$/, '');
    const taken = new Set(((await rb.allReports()) || []).map((r) => squeeze(r.name)).concat(squeeze(row.reportName)));
    let renamed = `${base0} R2`;
    for (let i = 2; taken.has(squeeze(renamed)) && i < 100; i++) renamed = `${base0} R${i + 1}`;
    console.log(`${ctx.type}: scenario 2 renames the report to "${renamed}" before Update (${taken.size} names known)`);
    await rb.setReportName(renamed);
    s2.renamedTo = renamed;
    const upd = await rb.save();
    s2.toasts.push(...upd.toasts.map((t) => t.t));
    if (upd.ok && s2.renamedTo) { s2.reportName = renamed; row.reportName = renamed; row.renamedOnUpdate = renamed; }
    s2.saved = upd.ok; s2.saveApi = upd.api; s2.saveStatus = upd.status; s2.saveMessage = upd.message;
    s2.saveResult = upd.ok ? `Updated (${upd.message || 'ok'})${s2.renamedTo ? ` as "${s2.renamedTo}"` : ''}` : `UPDATE FAILED (${upd.message || upd.toasts.map((t) => t.t).join(' | ') || 'no API'})${s2.renamedTo ? ` even renamed to "${s2.renamedTo}"` : ''}`;
    if (!upd.ok) {
      s2.bugIds.push(await logBug(page, { title: `Summary scenario 2: Update after + Add Metric fails for ${ctx.type}`, reportType: 'Summary', transactionType: ctx.type, step: 'Update', error: upd.message || upd.toasts.map((t) => t.t).join(' | ') || 'no Update API answered', steps: ctx.steps.concat(['Save the report', 'Click to Generate again', '+ Add Metric', 'Tick Widget on one metric card, keep the pre-filled name, Save', 'Click Update']), expected: '"Saved successfully" and the metric widget kept' }));
      s2.error = s2.saveResult;
    }
  } catch (e) {
    s2.error = firstLine(e);
    s2.saveResult = s2.saveResult || 'not reached';
    s2.bugIds.push(await logBug(page, { title: `Summary scenario 2 (+ Add Metric, Update) fails for ${ctx.type}: ${s2.error.replace(/^report builder: /, '')}`, reportType: 'Summary', transactionType: ctx.type, step: ctx.step, error: e, steps: ctx.steps.concat(['Save the report', 'Click to Generate again', '+ Add Metric', 'Tick Widget on one metric card', 'Update']), expected: 'KPI cards appear, the metric widget saves, Update answers "Saved successfully"' }));
  }
  return s2;
}

async function pivotBody(rb, page, ctx, row) {
  ctx.step = 'dataset';
  const { dataset, rule, fields } = await prepare(rb, ctx.view, ctx.type);
  row.dataset = dataset; row.datasetRule = rule;
  ctx.steps.push(`Dataset "${dataset}"`);
  ctx.step = 'fields';
  const rowF = pickField(fields, DEFAULT_FIELDS.org, 'dimension');
  const colF = pickField(fields, DEFAULT_FIELDS.time, 'date', [rowF.name]).name ? pickField(fields, DEFAULT_FIELDS.time, 'date', [rowF.name]) : pickField(fields, DEFAULT_FIELDS.time, 'dimension', [rowF.name]);
  let valF = pickField(fields, DEFAULT_FIELDS.measure, 'measure');
  const countOnly = !valF.name;
  if (countOnly) valF = pickField(fields, ['ReceiptNo'], 'dimension', [rowF.name, colF.name]);
  if (!rowF.name || !colF.name || !valF.name) throw new Error(`fields missing: row ${rowF.name}, column ${colF.name}, value ${valF.name}`);
  await rb.takeToasts();
  await rb.dragField(rowF.name, 0);
  await rb.dragField(colF.name, 1);
  await rb.dragField(valF.name, 2);
  const dropToasts = await rb.takeToasts();
  row.toasts.push(...dropToasts.map((t) => t.t));
  row.fieldsUsed = `Row: ${rowF.name}; Column: ${colF.name}; Values: ${valF.name} (${countOnly ? 'Count - no measure in the dataset' : 'Sum'})${rowF.fallback || colF.fallback || valF.fallback ? ' (fallback fields)' : ''}`;
  ctx.steps.push(`Drag ${row.fieldsUsed}`);
  if (dropToasts.some((t) => /not found|error|failed/i.test(t.t))) row.bugIds.push(await logBug(page, { title: `Pivot: "${dropToasts.find((t) => /not found|error|failed/i.test(t.t)).t}" toast when fields are dropped (${ctx.type})`, reportType: 'Pivot', transactionType: ctx.type, step: 'drop fields', error: dropToasts.map((t) => t.t).join(' | '), steps: ctx.steps, expected: 'The chips land without an error toast' }));
  const fn = await rb.setChipFunction(2, 0, countOnly ? /Count/ : 'Sum');
  row.functionOptions = fn.options;
  if (!fn.picked && !fn.missing) row.bugIds.push(await logBug(page, { title: `Pivot: the Values chip function dropdown shows "No items found" (${ctx.type})`, reportType: 'Pivot', transactionType: ctx.type, step: 'values function', error: `options ${JSON.stringify(fn.options)}`, steps: ctx.steps.concat(['Open the "Please Select" dropdown on the Values chip']), expected: 'Sum / Average / Count / Max / Min are offered' }));
  row.aggregation = (await rb.page.locator('.rb-right-section').filter({ hasText: /Aggregation/ }).locator('.active, [class*="active"]').first().textContent().catch(() => '')) || 'Sum (default)';
  ctx.step = 'generate';
  const gen = await rb.generate();
  row.toasts.push(...gen.toasts.map((t) => t.t));
  row.generateFailed = gen.toasts.some((t) => /Action failed|Load failed|Failed to generate|Failed to load/i.test(t.t));
  const matrix = new RegExp(`${rowF.name}\\s*×\\s*${colF.name}`, 'i').test(gen.text) || /×/.test(gen.text);
  const grand = /Grand Total/i.test(gen.text);
  row.generated = matrix && grand;
  row.generateNote = `${matrix ? `${rowF.name} × ${colF.name} — Total ${valF.name}` : 'no matrix header'}${grand ? ', Grand Total' : ', no Grand Total'}`;
  if (!row.generated || gen.toasts.some((t) => /error|not found|failed/i.test(t.t))) row.bugIds.push(await logBug(page, { title: `Pivot Generate ${row.generated ? 'shows an error toast' : 'renders no matrix'} for ${ctx.type}`, reportType: 'Pivot', transactionType: ctx.type, step: 'Generate', error: gen.toasts.map((t) => t.t).join(' | ') || row.generateNote, steps: ctx.steps.concat(['Click to Generate']), expected: `"${rowF.name} × ${colF.name} — Total ${valF.name}" with a Grand Total` }));
  ctx.steps.push('Click to Generate');
  ctx.step = 'save';
  await nameWidgetSave(rb, page, ctx, row);
}

async function analyticsBody(rb, page, ctx, row, chartType) {
  ctx.step = 'dataset';
  const { dataset, rule, fields } = await prepare(rb, ctx.view, ctx.type);
  row.dataset = dataset; row.datasetRule = rule;
  ctx.steps.push(`Dataset "${dataset}"`);
  ctx.step = 'fields';
  const x = pickField(fields, DEFAULT_FIELDS.org, 'dimension');
  let y = pickField(fields, DEFAULT_FIELDS.measure, 'measure');
  const countOnly = !y.name;
  if (countOnly) y = pickField(fields, ['ReceiptNo'], 'dimension', [x.name]);
  const drill = pickField(fields, DEFAULT_FIELDS.time, 'date', [x.name]).name ? pickField(fields, DEFAULT_FIELDS.time, 'date', [x.name]) : pickField(fields, DEFAULT_FIELDS.time, 'dimension', [x.name]);
  if (!x.name || !y.name) throw new Error(`fields missing: x ${x.name}, y ${y.name}`);
  await rb.dragField(x.name, 0);
  await rb.dragField(y.name, 1);
  if (countOnly) await rb.setChipFunction(1, 0, /Count/).catch((e) => console.log(`${ctx.type}: Y function - ${firstLine(e)}`));
  row.fieldsUsed = `X-Axis: ${x.name}; Y-Axis: ${y.name} (${countOnly ? 'Count - no measure in the dataset' : 'Sum'}); Drill Down: ${drill.name || '-'}${x.fallback || y.fallback || drill.fallback ? ' (fallback fields)' : ''}`;
  ctx.steps.push(`Drag ${row.fieldsUsed}`);
  ctx.step = 'chart type';
  row.chartType = chartType;
  row.chartTypeActive = await rb.setChartType(chartType);
  ctx.steps.push(`Chart Type ${chartType}`);
  ctx.step = 'drill down';
  if (drill.name) {
    try { row.hierarchy = await rb.addDrillDown(drill.name); ctx.steps.push(`Drill Down on, + Add Selected Field "${drill.name}", Add`); }
    catch (e) { row.bugIds.push(await logBug(page, { title: `Analytics: Drill Down field ${drill.name} cannot be added (${ctx.type})`, reportType: 'Analytics', transactionType: ctx.type, step: 'Drill Down', error: e, steps: ctx.steps.concat(['Drill Down on', '+ Add Selected Field', `search ${drill.name}, tick, Add`]), expected: `Hierarchy level 1 = ${drill.name}` })); }
  }
  ctx.step = 'generate';
  const gen = await rb.generate();
  row.toasts.push(...gen.toasts.map((t) => t.t));
  row.generateFailed = gen.toasts.some((t) => /Action failed|Load failed|Failed to generate|Failed to load/i.test(t.t));
  const info = await rb.chartInfo();
  row.generated = info.charts > 0;
  row.generateNote = `${info.charts} chart(s), ${info.points} point(s); ${info.summaryCard || 'no SUM card'}; breadcrumb "${info.breadcrumb}"`;
  if (!row.generated || gen.toasts.some((t) => /error|not found|failed/i.test(t.t))) row.bugIds.push(await logBug(page, { title: `Analytics Generate ${row.generated ? 'shows an error toast' : 'renders no chart'} for ${ctx.type}`, reportType: 'Analytics', transactionType: ctx.type, step: 'Generate', error: gen.toasts.map((t) => t.t).join(' | ') || row.generateNote, steps: ctx.steps.concat(['Click to Generate']), expected: `A ${chartType} chart by ${x.name} and a "SUM ${y.name.toUpperCase()}" card` }));
  ctx.steps.push('Click to Generate');
  if (row.generated && row.hierarchy) {
    ctx.step = 'drill click';
    try {
      const before = info;
      const after = await rb.drillClick();
      const drilled = (after.breadcrumb !== before.breadcrumb && /›|>|\//.test(after.breadcrumb)) || JSON.stringify(after.labels) !== JSON.stringify(before.labels);
      row.drillDown = `${drilled ? 'drilled' : 'NOT drilled'}: breadcrumb "${after.breadcrumb}", labels ${after.labels.slice(0, 4).join(', ')}`;
      if (!drilled) row.bugIds.push(await logBug(page, { title: `Analytics: clicking a ${chartType} point does not drill down to ${drill.name} (${ctx.type})`, reportType: 'Analytics', transactionType: ctx.type, step: 'drill click', error: row.drillDown, steps: ctx.steps.concat(['Click a bar / segment of the chart']), expected: `Breadcrumb "All › <value>" and the chart switches to ${drill.name}` }));
      const reset = await rb.resetDrill();
      row.drillDown += `; after Reset: "${reset.breadcrumb}"`;
    } catch (e) { row.drillDown = `drill click failed: ${firstLine(e)}`; row.bugIds.push(await logBug(page, { title: `Analytics: the drill-down click fails for ${ctx.type}`, reportType: 'Analytics', transactionType: ctx.type, step: 'drill click', error: e, steps: ctx.steps.concat(['Click a bar / segment']), expected: 'The chart drills into the next level' })); }
  }
  ctx.step = 'save';
  await nameWidgetSave(rb, page, ctx, row);
}

// --------------------------------------------------------------------- tests

test.describe('Report Builder - save test per transaction type - Workflow', () => {
  test.describe.configure({ retries: 0 });

  test('TC-RBT-00 Kakkanad: Report Builder home - counts, transaction types, Insights counts', async ({ loginPage, reportBuilder: rb, page }) => {
    test.setTimeout(600_000);
    const resume = process.env.REPORT_RESUME && state.readState().runStartedAt;
    if (!resume) { state.reset(); state.writeState({ runStartedAt: new Date().toISOString(), runDate: RUN_DATE, suffix: SUFFIX, results: {}, bugs: [], dashboards: [], views: VIEWS, types: TYPES.length }); }
    await ensureSession(loginPage, page);
    await rb.openHomeFromMenu();
    expect(new URL(page.url()).pathname, 'Report Builder route').toBe(ReportBuilderPage.ROUTES.dashboard);
    const counts = await rb.homeCounts();
    console.log(`Report Builder home counts: ${JSON.stringify(counts)}`);
    await rb.openBuilderFromCard('tabular');
    await rb.waitForBuilder();
    const live = await rb.transactionTypes();
    const added = live.filter((t) => !ALL_TYPES.includes(t));
    const gone = ALL_TYPES.filter((t) => !live.includes(t));
    console.log(`Transaction types on qa: ${live.length} (fixture ${ALL_TYPES.length}); new ${JSON.stringify(added)}; gone ${JSON.stringify(gone)}`);
    await rb.openInsightsFromMenu();
    const insights = await rb.insightsCounts();
    const modules = await rb.insightsModules();
    console.log(`Intellegence Insights counts: ${JSON.stringify(insights)}; modules ${JSON.stringify(modules)}`);
    // a resumed run keeps the original baseline; its own counts go to countsAtResume
    if (resume) state.writeState({ countsAtResume: counts, insightsAtResume: insights, liveTypes: live, liveTypesAdded: added, liveTypesGone: gone });
    else state.writeState({ countsBefore: counts, insightsBefore: insights, modulesBefore: modules, liveTypes: live, liveTypesAdded: added, liveTypesGone: gone });
    expect(live.length, 'transaction types offered').toBeGreaterThan(0);
    expect(counts.total, 'Total Reports tile').not.toBeNull();
  });

  const views = [
    ['tabular', 'T', tabularBody],
    ['summary', 'S', summaryBody],
    ['pivot', 'P', pivotBody],
    ['analytics', 'A', analyticsBody],
  ].filter(([v]) => VIEWS.includes(v));

  for (const [view, code, body] of views) {
    TYPES.forEach((type, i) => {
      const n = String(ALL_TYPES.indexOf(type) + 1).padStart(2, '0');
      const chart = CHART_TYPES[ALL_TYPES.indexOf(type) % CHART_TYPES.length];
      test(`TC-RBT-${code}-${n} Kakkanad: ${VIEW_LABEL[view]} report for ${type}${view === 'analytics' ? ` (${chart})` : ''}`, async ({ loginPage, reportBuilder, page }) => {
        test.setTimeout(ATTEMPTS * 600_000);
        await runItem({ loginPage, reportBuilder, page }, view, type, (rb, page, ctx, row) => body(rb, page, ctx, row, chart));
      });
    });
  }

  // ---------------------------------------------------------------- dashboards
  const DASHBOARDS = [
    { n: 1, pick: (w) => w.tabular.slice(0, 2).concat(w.summary.slice(0, 2)), label: 'Tabular + Summary widgets' },
    { n: 2, pick: (w) => w.pivot.slice(0, 2).concat(w.analytics.slice(0, 2)), label: 'Pivot + Analytics widgets' },
    { n: 3, pick: (w) => [w.tabular[0], w.summary[0], w.pivot[0], w.analytics[0]].filter(Boolean), label: 'one widget of every type' },
  ];
  const savedWidgets = () => {
    const results = readResults();
    const out = { tabular: [], summary: [], pivot: [], analytics: [] };
    for (const view of Object.keys(out)) for (const r of Object.values(results[view] || {})) {
      if (!r.saved) continue;
      for (const w of r.widgets || []) out[view].push({ name: w.name, kind: w.kind, type: r.type });
      if (r.scenario2 && r.scenario2.saved) for (const w of r.scenario2.widgets || []) out[view].push({ name: w.name, kind: w.kind, type: r.type });
    }
    return out;
  };

  test('TC-RBT-D-00 Kakkanad: Dashboard builder lists every widget saved in this run', async ({ loginPage, reportBuilder: rb, page }) => {
    test.setTimeout(600_000);
    const want = savedWidgets();
    const all = Object.values(want).flat();
    expect(all.length, 'widgets saved by this run').toBeGreaterThan(0);
    await ensureSession(loginPage, page);
    await rb.openHome();
    await rb.openBuilderFromCard('dashboard');
    await page.locator('.db-canvas').waitFor({ state: 'visible', timeout: 60_000 });
    const groups = await rb.widgetGroupCounts();
    const listed = await rb.dashboardWidgets();
    const names = new Set(listed.map((w) => squeeze(w.name)));
    const missing = all.filter((w) => !names.has(squeeze(w.name)));
    console.log(`Dashboard builder groups ${JSON.stringify(groups)}; ${listed.length} widget(s) listed; ${all.length} expected; missing ${JSON.stringify(missing.map((w) => w.name))}`);
    const bugIds = [];
    for (const m of missing) bugIds.push(await logBug(page, { title: `Dashboard builder does not list the saved ${m.kind} widget "${m.name}"`, reportType: 'Dashboard', transactionType: m.type, step: 'widget list', error: 'not under any Reports group', steps: ['Report Builder > Dashboard card arrow', 'Expand the Tabular / Summary / Pivot / Analytics Reports groups'], expected: `"${m.name}" listed under its report type` }));
    state.writeState({ dashboardWidgetCheck: { groups, listed: listed.length, expected: all.length, missing: missing.map((w) => w.name), bugIds } });
    expect(missing, 'saved widgets missing from the Dashboard builder').toEqual([]);
  });

  for (const d of DASHBOARDS) {
    test(`TC-RBT-D-0${d.n} Kakkanad: dashboard ${d.n} (${d.label}) - drop, rename, Save, View Mode`, async ({ loginPage, reportBuilder: rb, page }) => {
      test.setTimeout(900_000);
      const pool = savedWidgets();
      const widgets = d.pick(pool).filter(Boolean);
      const rec = { n: d.n, label: d.label, widgets: widgets.map((w) => w.name), dropped: [], notDropped: [], bugIds: [] };
      const done = (patch) => { const list = (state.readState().dashboards || []).filter((x) => x.n !== d.n); list.push({ ...rec, ...patch, at: new Date().toISOString() }); state.writeState({ dashboards: list }); };
      if (!widgets.length) { done({ error: 'no widgets of these types were saved' }); test.skip(true, 'no widgets of these types were saved'); return; }
      try {
        await ensureSession(loginPage, page);
        await rb.openDashboardBuilder();
        await rb.dashboardWidgets();
        for (const w of widgets) {
          const ok = await rb.dropWidget(w.name).catch(async (e) => { console.log(`dashboard ${d.n}: ${firstLine(e)}`); return false; });
          (ok ? rec.dropped : rec.notDropped).push(w.name);
        }
        if (rec.notDropped.length) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: ${rec.notDropped.length} widget(s) cannot be dropped on the canvas`, reportType: 'Dashboard', transactionType: '', step: 'drag-and-drop', error: `not on the canvas: ${rec.notDropped.join(' | ')}`, steps: ['Report Builder > Dashboard card arrow', `Drag ${widgets.map((w) => w.name).join(', ')} onto the canvas`], expected: 'Every dropped widget shows on the canvas with its own report data' }));
        if (!rec.dropped.length) throw new Error('no widget landed on the canvas');
        const canvas = await rb.canvasText();
        rec.canvasText = canvas.slice(0, 600);
        rec.ownData = rec.dropped.map((n) => `${n}: ${canvas.toLowerCase().includes(n.toLowerCase()) ? 'shown' : 'missing'}`);
        const sample = /Ruby Red Earrings|Total Revenue|₹67,89,800/i.test(canvas);
        if (sample) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: dropping a widget inserts sample blocks instead of the report`, reportType: 'Dashboard', transactionType: '', step: 'drag-and-drop', error: 'sample data (Ruby Red Earrings / Total Revenue) on the canvas', steps: ['Drag a saved widget onto the canvas'], expected: 'The widget shows its own report data' }));
        const base = `JOS Report Save Test ${RUN_DATE} - ${d.n}`;
        const existing = (state.readState().dashboardNames || []).concat(await rb.savedDashboards().catch(() => []));
        let name = base;
        for (let i = 2; existing.some((x) => squeeze(x) === squeeze(name)) && i < 50; i++) name = `${base} R${i}`;
        rec.name = name;
        await rb.renameDashboard(name);
        const draftsBefore = state.readState().lastDrafts ?? (state.readState().countsBefore || {}).drafts;
        let saved = await rb.saveDashboard();
        // a name the server already holds ("Already exists ... Duplicated", 501) gets the next R-suffix - never a duplicate name
        for (let i = 2; !saved.ok && /duplicat|already exists/i.test(`${saved.message} ${saved.toasts.map((t) => t.t).join(' ')}`) && i < 8; i++) {
          name = `${base} R${i}`;
          console.log(`dashboard ${d.n}: the name is taken - retrying as "${name}"`);
          rec.name = name;
          await rb.renameDashboard(name);
          saved = await rb.saveDashboard();
        }
        rec.saved = saved.ok; rec.saveMessage = saved.message; rec.saveApi = saved.api; rec.subtitle = saved.subtitle; rec.toasts = saved.toasts.map((t) => t.t);
        if (saved.ok) state.writeState({ dashboardNames: (state.readState().dashboardNames || []).concat(name) });
        if (!saved.ok) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: Save fails`, reportType: 'Dashboard', transactionType: '', step: 'Save', error: saved.message || saved.toasts.map((t) => t.t).join(' | ') || 'no dashboard API answered', steps: ['Build the dashboard', `Rename it "${name}"`, 'Click Save'], expected: 'A success message, the status is no longer Draft, the dashboard appears in the Saved tab' }));
        // a saved new dashboard returns to the Report Builder home: its Recent Files row + the Drafts tile tell the status
        if (saved.returnedHome) {
          const recent = await rb.homeRecentRow(name);
          const counts = await rb.homeCounts();
          rec.homeRecent = recent; rec.homeCountsAfter = counts;
          console.log(`dashboard ${d.n}: Recent Files row ${recent.found ? `"${recent.type}"` : 'NOT found'}; Drafts ${draftsBefore} -> ${counts.drafts}`);
          if (!recent.found) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: "${name}" missing from Recent Files after Save`, reportType: 'Dashboard', transactionType: '', step: 'after Save', error: 'not in the Report Builder home Recent Files list', steps: ['Save the dashboard (the app returns to the Report Builder home)'], expected: `"${name}" listed as Dashboard View` }));
          if (counts.drafts != null && draftsBefore != null && counts.drafts > draftsBefore) rec.draft = true;
          if (counts.drafts != null) state.writeState({ lastDrafts: counts.drafts });
        }
        if (/Draft/i.test(saved.subtitle) || rec.draft) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: still counted as a Draft after Save`, reportType: 'Dashboard', transactionType: '', step: 'after Save', error: saved.subtitle ? `subtitle "${saved.subtitle}"` : `Drafts Pending tile ${draftsBefore} -> ${rec.homeCountsAfter && rec.homeCountsAfter.drafts}`, steps: ['Save the dashboard', 'Look at the status / the Drafts Pending tile'], expected: 'The status is no longer Draft' }));
        const savedList = await rb.savedDashboards();
        rec.inSavedTab = savedList.some((x) => squeeze(x) === squeeze(name));
        if (!rec.inSavedTab) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: "${name}" missing from the Saved tab`, reportType: 'Dashboard', transactionType: '', step: 'Saved tab', error: `Saved tab lists ${JSON.stringify(savedList.slice(0, 8))}`, steps: ['Save the dashboard', 'Open the Dashboard builder > Saved tab'], expected: `"${name}" listed` }));
        if (rec.inSavedTab) {
          const canvas = await rb.openSavedDashboard(name).catch((e) => { console.log(`dashboard ${d.n}: ${firstLine(e)}`); return ''; });
          rec.reopened = [];
          for (const n of rec.dropped) rec.reopened.push(`${n}: ${(await rb.nameShown(n, canvas)) ? 'shown' : 'missing'}`);
        }
        const view = await rb.viewMode();
        const shown = [];
        for (const n of rec.dropped) shown.push(`${n}: ${(await rb.nameShown(n, view.text)) ? 'shown' : 'missing'}`);
        rec.viewMode = { url: view.url, empty: view.empty, toasts: view.toasts.map((t) => t.t), widgetsShown: shown };
        rec.viewModeOk = view.toasts.every((t) => !/error|failed/i.test(t.t)) && rec.viewMode.widgetsShown.every((s) => /shown$/.test(s));
        if (!rec.viewModeOk) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: View Mode ${view.toasts.some((t) => /error|failed/i.test(t.t)) ? 'shows an error' : 'does not show every widget'}`, reportType: 'Dashboard', transactionType: '', step: 'View Mode', error: `${rec.viewMode.widgetsShown.join(' | ')}; toasts ${rec.viewMode.toasts.join(' | ')}`, steps: ['Save the dashboard', 'Click View Mode'], expected: 'Every widget shows its data, no errors, no empty widget' }));
        done({});
        expect(saved.ok, 'dashboard saved').toBe(true);
        expect(rec.notDropped, 'widgets that did not drop').toEqual([]);
        expect(rec.viewModeOk, 'View Mode shows every widget').toBe(true);
      } catch (e) {
        if (!rec.bugIds.length) rec.bugIds.push(await logBug(page, { title: `Dashboard ${d.n}: ${firstLine(e).replace(/^report builder: /, '')}`, reportType: 'Dashboard', transactionType: '', step: 'build', error: e, steps: ['Report Builder > Dashboard card arrow', 'Drag widgets, rename, Save, View Mode'], expected: 'The dashboard builds, saves and opens in View Mode' }));
        done({ error: firstLine(e) });
        throw e;
      }
    });
  }

  // ------------------------------------------------------------------ insights
  test('TC-RBT-I-01 Kakkanad: Intellegence Insights lists every saved report and dashboard', async ({ loginPage, reportBuilder: rb, page }) => {
    test.setTimeout(3_600_000);
    const results = readResults();
    const reports = [];
    for (const view of ReportBuilderPage.REPORT_TYPES) for (const r of Object.values(results[view] || {})) if (r.saved) reports.push({ name: r.reportName, category: VIEW_LABEL[view], type: r.type });
    const dashboards = (state.readState().dashboards || []).filter((d) => d.saved).map((d) => ({ name: d.name, category: 'Dashboard', type: '' }));
    expect(reports.length + dashboards.length, 'saved reports / dashboards to look for').toBeGreaterThan(0);
    await ensureSession(loginPage, page);
    await rb.openInsightsFromMenu();
    const before = state.readState().insightsBefore || {};
    const counts = await rb.insightsCounts();
    const modules = await rb.insightsModules();
    console.log(`Insights counts before ${JSON.stringify(before)} -> after ${JSON.stringify(counts)}; modules ${JSON.stringify(modules)}`);
    const rec = { countsBefore: before, countsAfter: counts, modules, found: [], notFound: [], wrongCategory: [], viewed: [], bugIds: [] };
    for (const r of reports.concat(dashboards)) {
      const cards = await rb.insightsSearch(r.name).catch(() => []);
      const hit = cards.find((c) => squeeze(c.title) === squeeze(r.name));
      if (!hit) { rec.notFound.push(`${r.category}: ${r.name}`); continue; }
      rec.found.push(`${r.category}: ${r.name}`);
      if (hit.type && hit.type !== r.category) rec.wrongCategory.push(`${r.name}: listed as ${hit.type}, expected ${r.category}`);
    }
    console.log(`Insights: ${rec.found.length} found, ${rec.notFound.length} not found, ${rec.wrongCategory.length} under a wrong category`);
    if (rec.notFound.length) rec.bugIds.push(await logBug(page, { title: `Intellegence Insights does not list ${rec.notFound.length} of ${reports.length + dashboards.length} saved reports / dashboards`, reportType: 'Intellegence Insights', transactionType: '', step: 'search', error: rec.notFound.slice(0, 12).join(' | ') + (rec.notFound.length > 12 ? ` (+${rec.notFound.length - 12} more)` : ''), steps: ['Left menu Intellegence Insights', 'Search each saved report by name'], expected: 'Every saved report under its category, the 3 dashboards under Dashboard' }));
    if (rec.wrongCategory.length) rec.bugIds.push(await logBug(page, { title: `Intellegence Insights lists ${rec.wrongCategory.length} report(s) under the wrong category`, reportType: 'Intellegence Insights', transactionType: '', step: 'category', error: rec.wrongCategory.slice(0, 12).join(' | '), steps: ['Search the report in Intellegence Insights'], expected: 'The report sits under its own report type' }));
    // View a sample of the found reports
    const max = Number(process.env.REPORT_INSIGHTS_VIEWS || 6);
    const toView = reports.concat(dashboards).filter((r) => rec.found.includes(`${r.category}: ${r.name}`)).filter((r, i, a) => a.findIndex((x) => x.category === r.category) === i || i < max).slice(0, max);
    for (const r of toView) {
      await rb.openInsights();
      await rb.insightsSearch(r.name);
      try {
        const v = await rb.insightsView(r.name);
        const ok = v.toasts.every((t) => !/error|failed/i.test(t.t)) && !v.empty;
        rec.viewed.push(`${r.name}: ${ok ? 'OK' : `PROBLEM (${v.toasts.map((t) => t.t).join(' | ') || `${v.empty} empty phrase(s)`})`}`);
        if (!ok) rec.bugIds.push(await logBug(page, { title: `Intellegence Insights View shows no data for "${r.name}"`, reportType: r.category, transactionType: r.type, step: 'View', error: v.toasts.map((t) => t.t).join(' | ') || `${v.empty} empty/error phrase(s)`, steps: ['Intellegence Insights', `Search "${r.name}"`, 'Click View'], expected: 'The report opens with the right data' }));
      } catch (e) { rec.viewed.push(`${r.name}: View failed (${firstLine(e)})`); }
    }
    // the module the reports were saved under
    rec.moduleListed = modules.length ? modules : [];
    state.writeState({ insights: rec, insightsAfter: counts, modulesAfter: modules });
    expect(rec.notFound, 'saved reports missing from Intellegence Insights').toEqual([]);
    expect(rec.wrongCategory, 'reports under a wrong category').toEqual([]);
  });

  // --------------------------------------------------------------------- excel
  test('TC-RBT-XL: the Excel workbook of the run', async () => {
    test.setTimeout(300_000);
    const out = execFileSync(process.execPath, [path.join(ROOT, 'tools', 'report-builder-xlsx.js'), state.STATE_FILE], { encoding: 'utf8' });
    console.log(out.trim());
    const file = out.trim().split(/\r?\n/).pop();
    expect(fs.existsSync(file), `workbook ${file}`).toBe(true);
    state.writeState({ workbook: file });
  });
});
