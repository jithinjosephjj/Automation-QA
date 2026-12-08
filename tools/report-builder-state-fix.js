// One-off repair of a Report Builder run state (07-12-2026 full run): during the
// Summary phase the running worker kept an older ReportBuilderPage.save() that
// did not recognise the app's "Done Updated successfully!" toast (the Update
// answers on a differently named API), so every scenario 2 that DID update on
// qa was recorded as "UPDATE FAILED (Done Updated successfully!)" with a bug.
//   node tools/report-builder-state-fix.js [e2e-report-builder-state.json]
// - scenario 2 rows whose failure text is the success toast -> saved, with the
//   renamed report name (the report was renamed "<name> R<n>" before Update)
// - the bugs raised for them are removed (and their screenshots deleted)
// - report-builder-run-<date>.csv is rebuilt from the state
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const file = process.argv[2] || path.join(ROOT, 'e2e-report-builder-state.json');
const state = JSON.parse(fs.readFileSync(file, 'utf8'));
// a resumed run's TC-RBT-00 rewrote countsBefore / insightsBefore (07-12-2026):
// the copy taken before the resume holds the run's real starting counts
const backup = path.join(path.dirname(file), 'e2e-report-builder-state-before-resume.json');
if (fs.existsSync(backup)) {
  const b = JSON.parse(fs.readFileSync(backup, 'utf8'));
  if (b.countsBefore) state.countsBefore = b.countsBefore;
  if (b.insightsBefore) state.insightsBefore = b.insightsBefore;
  if (b.modulesBefore) state.modulesBefore = b.modulesBefore;
  console.log('baseline counts restored from the pre-resume backup');
}
const LABEL ={ tabular: 'Tabular', summary: 'Summary', pivot: 'Pivot', analytics: 'Analytics' };
const isFalse = (s2) => s2 && !s2.saved && /Updated successfully/i.test(`${s2.error || ''} ${s2.saveResult || ''}`);

let fixed = 0;
const dropIds = new Set();
for (const row of Object.values((state.results || {}).summary || {})) {
  const s2 = row.scenario2;
  if (!isFalse(s2)) continue;
  s2.saved = true;
  s2.error = '';
  s2.saveResult = `Updated (Updated successfully!)${s2.renamedTo ? ` as "${s2.renamedTo}"` : ''}`;
  if (s2.renamedTo) { s2.reportName = s2.renamedTo; row.reportName = s2.renamedTo; row.renamedOnUpdate = s2.renamedTo; }
  for (const id of s2.bugIds || []) dropIds.add(id);
  s2.bugIds = [];
  fixed++;
}
const before = (state.bugs || []).length;
state.bugs = (state.bugs || []).filter((b) => {
  const drop = dropIds.has(b.id) && /Updated successfully/i.test(b.error || '');
  if (drop && b.screenshot && fs.existsSync(b.screenshot)) fs.unlinkSync(b.screenshot);
  return !drop;
});
fs.writeFileSync(file, JSON.stringify(state, null, 2));

// rebuild the CSV from the state (one row per scenario)
const csvEsc = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
const csv = [['Report Type', 'Scenario', 'Transaction Type', 'Dataset', 'Fields used', 'Chart type', 'Generated?', 'Widget(s) saved?', 'Report saved / updated?', 'Error message', 'Bug ID', 'Run date', 'Report name', 'At'].join(',')];
for (const view of ['tabular', 'summary', 'pivot', 'analytics']) {
  for (const r of Object.values((state.results || {})[view] || {})) {
    const add = (s) => csv.push([LABEL[view], s.scenario, r.type, s.dataset || r.dataset || '', s.fieldsUsed || r.fieldsUsed || '', view === 'analytics' ? r.chartType || '' : '', s.generated ? 'Yes' : 'No', s.widgetsSaved || '', s.saveResult || '', s.error || '', (s.bugIds || []).join(' '), state.runDate || '', s.reportName || r.reportName || '', r.at || ''].map(csvEsc).join(','));
    add(r);
    if (r.scenario2) add(r.scenario2);
  }
}
fs.writeFileSync(path.join(ROOT, `report-builder-run-${state.runDate || 'fixed'}.csv`), csv.join('\r\n') + '\r\n');
console.log(`scenario 2 rows repaired: ${fixed}; bugs ${before} -> ${state.bugs.length}; CSV rebuilt`);
