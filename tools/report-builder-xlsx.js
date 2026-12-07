// Builds the "JOS Report Save Test YYYY-MM-DD.xlsx" workbook of a Report
// Builder save-test run (tests/e2e/report-builder-save-test-workflow) from
// its state file, with exceljs (no Python on this laptop).
//
//   node tools/report-builder-xlsx.js [e2e-report-builder-state.json] [out dir]
//
// Sheets: Summary (tested / passed / failed per report type, dashboards,
// Insights, run date), Results (one row per transaction type x report type x
// scenario, failed rows light red / passed light green, header frozen,
// filters on), Dashboards & Insights, Bug List (id, title, type, transaction
// type, step, error, link to the bug's sheet), one sheet per bug in the
// sioniq-bug-report layout (Bug Title / Steps to Reproduce / Actual Result /
// Expected Result / Screenshot + the screenshot embedded from row 6).
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const ROOT = path.join(__dirname, '..');
const stateFile = process.argv[2] || path.join(ROOT, 'e2e-report-builder-state.json');
const outDir = process.argv[3] || path.join(ROOT, 'reports');
const state = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
const runDate = state.runDate || new Date().toISOString().slice(0, 10);

const FONT = { name: 'Aptos Narrow', size: 11 };
const BOLD = { ...FONT, bold: true };
const GREEN = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2F0D9' } };
const RED = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8D7DA' } };
const HEAD = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFD9E1F2' } };
const VIEWS = ['tabular', 'summary', 'pivot', 'analytics'];
const LABEL = { tabular: 'Tabular', summary: 'Summary', pivot: 'Pivot', analytics: 'Analytics' };
const yesNo = (v) => (v === true ? 'Yes' : v === false ? 'No' : v == null ? '' : String(v));
const estRowHeight = (text, charsPerLine = 42, linePts = 15, pad = 6) => {
  let lines = 0;
  for (const seg of String(text || '').split('\n')) lines += Math.max(1, Math.ceil((seg || ' ').length / charsPerLine));
  return Math.max(15, lines * linePts + pad);
};
const sheetName = (s) => s.replace(/[\\/*?:[\]]/g, '-').slice(0, 31);

function header(ws, cols) {
  ws.columns = cols.map((c) => ({ header: c.h, key: c.k, width: c.w || 18 }));
  const row = ws.getRow(1);
  row.font = BOLD;
  row.fill = HEAD;
  row.alignment = { vertical: 'middle', wrapText: true };
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
}

(async () => {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Sioniq QA automation';
  const results = state.results || {};
  const bugs = state.bugs || [];
  const bugSheet = {};
  bugs.forEach((b) => { bugSheet[b.id] = sheetName(`${b.id} ${b.title}`); });

  // ---------------------------------------------------------------- Summary
  const sum = wb.addWorksheet('Summary');
  sum.getColumn(1).width = 34; sum.getColumn(2).width = 14; sum.getColumn(3).width = 14; sum.getColumn(4).width = 14; sum.getColumn(5).width = 60;
  let r = 1;
  const put = (a, b, c, d, e, bold = false) => { const row = sum.getRow(r++); [a, b, c, d, e].forEach((v, i) => { if (v !== undefined) { const cell = row.getCell(i + 1); cell.value = v; cell.font = bold ? BOLD : FONT; cell.alignment = { vertical: 'top', wrapText: true }; } }); };
  put(`JOS Report Save Test ${runDate}`, undefined, undefined, undefined, undefined, true);
  put('Run date', runDate, '', '', `qa.sioniq.com, business unit ${process.env.SIONIQ_BU || 'Kakkanad'}; name suffix "${state.suffix || ''}"`);
  put('Started', state.runStartedAt || '', '', '', `state file ${path.basename(stateFile)}`);
  r++;
  put('Report type', 'Tested', 'Passed', 'Failed', 'Notes', true);
  const rows = [];
  for (const v of VIEWS) {
    const items = Object.values(results[v] || {});
    const passed = items.filter((x) => x.saved && !x.error).length;
    const notes = [];
    const s2 = items.filter((x) => x.scenario2);
    if (v === 'summary' && s2.length) notes.push(`scenario 2 (Add Metric + Update): ${s2.filter((x) => x.scenario2.saved).length}/${s2.length} updated`);
    const bugCount = items.reduce((n, x) => n + (x.bugIds || []).length + ((x.scenario2 && x.scenario2.bugIds) || []).length, 0);
    if (bugCount) notes.push(`${bugCount} bug(s)`);
    put(LABEL[v], items.length, passed, items.length - passed, notes.join('; '));
    for (const x of items) rows.push({ view: v, ...x });
  }
  r++;
  const dashboards = state.dashboards || [];
  put('Dashboards', dashboards.length, dashboards.filter((d) => d.saved && d.viewModeOk && !d.notDropped?.length).length, dashboards.filter((d) => !(d.saved && d.viewModeOk && !d.notDropped?.length)).length, dashboards.map((d) => `${d.name || `#${d.n}`}: ${d.saved ? 'saved' : 'NOT saved'}, View Mode ${d.viewModeOk ? 'OK' : 'problem'}`).join('\n'), true);
  const ins = state.insights || {};
  put('Intellegence Insights', (ins.found || []).length + (ins.notFound || []).length, (ins.found || []).length, (ins.notFound || []).length, `counts before ${JSON.stringify(state.insightsBefore || {})} -> after ${JSON.stringify(ins.countsAfter || state.insightsAfter || {})}; modules ${JSON.stringify(ins.modules || [])}${(ins.wrongCategory || []).length ? `; wrong category: ${ins.wrongCategory.join(' | ')}` : ''}`, true);
  const dc = state.dashboardWidgetCheck;
  if (dc) put('Dashboard builder widget list', dc.expected, dc.expected - (dc.missing || []).length, (dc.missing || []).length, (dc.missing || []).length ? `missing: ${dc.missing.join(' | ')}` : 'every saved widget listed');
  put('Bugs', bugs.length, '', '', bugs.map((b) => `${b.id} ${b.title}`).join('\n'));
  put('Report Builder counts', '', '', '', `before ${JSON.stringify(state.countsBefore || {})}`);
  if (state.liveTypesAdded?.length || state.liveTypesGone?.length) put('Transaction type list', '', '', '', `new on qa: ${JSON.stringify(state.liveTypesAdded)}; gone: ${JSON.stringify(state.liveTypesGone)}`);
  for (let i = 1; i < r; i++) sum.getRow(i).height = estRowHeight(sum.getRow(i).getCell(5).value || '', 70);

  // ---------------------------------------------------------------- Results
  const res = wb.addWorksheet('Results');
  header(res, [
    { h: '#', k: 'n', w: 5 }, { h: 'Report Type', k: 'view', w: 12 }, { h: 'Scenario', k: 'scenario', w: 34 }, { h: 'Transaction Type', k: 'type', w: 26 },
    { h: 'Dataset', k: 'dataset', w: 30 }, { h: 'Fields used', k: 'fields', w: 48 }, { h: 'Chart type', k: 'chart', w: 10 },
    { h: 'Generated?', k: 'generated', w: 11 }, { h: 'Widget(s) saved?', k: 'widgets', w: 44 }, { h: 'Report saved / updated?', k: 'saved', w: 28 },
    { h: 'Error message', k: 'error', w: 50 }, { h: 'Bug ID', k: 'bug', w: 12 }, { h: 'Run date', k: 'date', w: 11 }, { h: 'Report name', k: 'name', w: 44 }, { h: 'Notes', k: 'notes', w: 50 },
  ]);
  let n = 0;
  const addResult = (x, s) => {
    const failed = !s.saved || !!s.error;
    const row = res.addRow({ n: ++n, view: LABEL[x.view], scenario: s.scenario, type: x.type, dataset: s.dataset || x.dataset || '', fields: s.fieldsUsed || x.fieldsUsed || '', chart: x.view === 'analytics' ? x.chartType || '' : '', generated: yesNo(s.generated), widgets: s.widgetsSaved || '', saved: s.saveResult || (s.saved ? 'Saved' : 'Not saved'), error: s.error || (s.toasts || []).filter((t) => /error|failed|not found/i.test(t)).join(' | ') || '', bug: (s.bugIds || []).join(', '), date: runDate, name: s.reportName || x.reportName || '', notes: [s.generateNote, s.drillDown, s.postSave && `after save: top widget ${yesNo(s.postSave.topWidgetTicked)}${s.postSave.breakdownTicked != null ? `, breakdown ${yesNo(s.postSave.breakdownTicked)}` : ''}${s.postSave.sparklinesAfter != null ? `, sparklines ${yesNo(s.postSave.sparklinesAfter)}` : ''}; "${s.postSave.subtitle || ''}"`, s.datasetRule && `dataset rule ${s.datasetRule}`].filter(Boolean).join('; ') });
    row.font = FONT;
    row.alignment = { vertical: 'top', wrapText: true };
    row.fill = failed ? RED : GREEN;
  };
  for (const x of rows) {
    addResult(x, x);
    if (x.scenario2) addResult(x, { ...x.scenario2, postSave: null });
  }

  // ------------------------------------------------- Dashboards & Insights
  const di = wb.addWorksheet('Dashboards & Insights');
  header(di, [{ h: 'Item', k: 'item', w: 44 }, { h: 'Detail', k: 'detail', w: 70 }, { h: 'Saved?', k: 'saved', w: 10 }, { h: 'View Mode / View OK?', k: 'view', w: 20 }, { h: 'Error / notes', k: 'notes', w: 60 }, { h: 'Bug ID', k: 'bug', w: 12 }]);
  for (const d of dashboards) {
    const row = di.addRow({ item: `Dashboard ${d.n}: ${d.name || ''}`, detail: `${d.label}\nwidgets: ${(d.widgets || []).join(' | ')}\ndropped: ${(d.dropped || []).join(' | ')}${d.notDropped?.length ? `\nNOT dropped: ${d.notDropped.join(' | ')}` : ''}`, saved: yesNo(d.saved), view: d.viewModeOk == null ? '' : yesNo(d.viewModeOk), notes: [d.error, d.saveMessage, d.subtitle && `status "${d.subtitle}"`, d.homeRecent && `Recent Files: ${d.homeRecent.found ? d.homeRecent.type || 'listed' : 'NOT listed'}`, d.draft && 'still a Draft after Save', d.inSavedTab != null && `in Saved tab: ${yesNo(d.inSavedTab)}`, d.reopened && `reopened: ${d.reopened.join(' | ')}`, d.viewMode && d.viewMode.widgetsShown && `View Mode: ${d.viewMode.widgetsShown.join(' | ')}`].filter(Boolean).join('\n'), bug: (d.bugIds || []).join(', ') });
    row.font = FONT; row.alignment = { vertical: 'top', wrapText: true }; row.fill = d.saved && d.viewModeOk && !d.notDropped?.length ? GREEN : RED;
  }
  if (dc) { const row = di.addRow({ item: 'Dashboard builder widget list', detail: `groups ${JSON.stringify(dc.groups)}; ${dc.listed} listed, ${dc.expected} expected`, saved: '', view: '', notes: (dc.missing || []).length ? `missing: ${dc.missing.join(' | ')}` : 'every saved widget listed', bug: (dc.bugIds || []).join(', ') }); row.font = FONT; row.alignment = { vertical: 'top', wrapText: true }; row.fill = (dc.missing || []).length ? RED : GREEN; }
  const insRow = (item, detail, ok, notes, bug) => { const row = di.addRow({ item, detail, saved: '', view: ok == null ? '' : yesNo(ok), notes, bug }); row.font = FONT; row.alignment = { vertical: 'top', wrapText: true }; row.fill = ok === false ? RED : GREEN; };
  insRow('Intellegence Insights category counts', `before ${JSON.stringify(state.insightsBefore || {})}\nafter ${JSON.stringify(ins.countsAfter || state.insightsAfter || {})}`, null, '', '');
  for (const f of ins.found || []) insRow(`Insights: ${f}`, 'found under its category', true, '', '');
  for (const f of ins.notFound || []) insRow(`Insights: ${f}`, 'NOT found by name', false, '', (ins.bugIds || []).join(', '));
  for (const w of ins.wrongCategory || []) insRow('Insights category', w, false, '', (ins.bugIds || []).join(', '));
  for (const v of ins.viewed || []) insRow('Insights View', v, !/PROBLEM|failed/.test(v), '', '');
  insRow('Select Modules', JSON.stringify(ins.modules || state.modulesAfter || []), null, 'modules offered in Select Modules', '');

  // ----------------------------------------------------------- Bug List
  const bl = wb.addWorksheet('Bug List');
  header(bl, [{ h: 'Bug ID', k: 'id', w: 10 }, { h: 'Title', k: 'title', w: 70 }, { h: 'Report type', k: 'rt', w: 14 }, { h: 'Transaction type', k: 'tt', w: 24 }, { h: 'Step', k: 'step', w: 16 }, { h: 'Error text', k: 'err', w: 60 }, { h: 'Sheet', k: 'sheet', w: 30 }, { h: 'When', k: 'at', w: 20 }]);
  for (const b of bugs) {
    const row = bl.addRow({ id: b.id, title: b.title, rt: b.reportType, tt: b.transactionType, step: b.step, err: b.error, sheet: { text: bugSheet[b.id], hyperlink: `#'${bugSheet[b.id]}'!A1` }, at: b.at });
    row.font = FONT; row.alignment = { vertical: 'top', wrapText: true };
    row.getCell('sheet').font = { ...FONT, color: { argb: 'FF0563C1' }, underline: true };
  }

  // ------------------------------------------------------- one sheet per bug
  for (const b of bugs) {
    const ws = wb.addWorksheet(bugSheet[b.id]);
    ws.getColumn(1).width = 22.85;
    ws.getColumn(2).width = 42.85;
    const nav = `Intelligence Engine → Report Builder${b.reportType && !/Dashboard|Insights/.test(b.reportType) ? ` → ${b.reportType}` : b.reportType ? ` → ${b.reportType}` : ''}`;
    const rowsB = [
      ['Bug Title', `${nav} - ${b.title}`, false],
      ['Steps to Reproduce', (b.steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n'), true],
      ['Actual Result', b.actual || b.error || '', true],
      ['Expected Result', b.expected || '', true],
      ['Screenshot', '', false],
    ];
    rowsB.forEach(([label, value, wrap], i) => {
      const rr = i + 1;
      const a = ws.getCell(rr, 1); a.value = label; a.font = BOLD; a.alignment = { vertical: 'top', horizontal: 'left' };
      const c = ws.getCell(rr, 2); c.value = value; c.font = FONT;
      if (wrap) { c.alignment = { vertical: 'top', wrapText: true }; ws.getRow(rr).height = estRowHeight(value); }
    });
    if (b.screenshot && fs.existsSync(b.screenshot)) {
      const ext = path.extname(b.screenshot).replace('.', '').toLowerCase();
      const id = wb.addImage({ filename: b.screenshot, extension: ext === 'jpg' ? 'jpeg' : ext });
      ws.addImage(id, { tl: { col: 1, row: 5 }, br: { col: 20.25, row: 41.2 }, editAs: 'oneCell' });
    } else {
      ws.getCell(6, 2).value = `(screenshot missing: ${b.screenshot || 'none taken'})`;
    }
  }

  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `JOS Report Save Test ${runDate}.xlsx`);
  await wb.xlsx.writeFile(out);
  console.log(`rows: results ${res.rowCount - 1}, dashboards ${dashboards.length}, bugs ${bugs.length}`);
  console.log(out);
})().catch((e) => { console.error(e); process.exit(1); });
