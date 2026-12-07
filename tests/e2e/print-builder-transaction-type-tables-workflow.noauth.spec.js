const path = require('path');
const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const sessionCache = require('../../utils/session-cache');
const env = require('../../utils/env');

const state = makeState('e2e-print-builder-tables-state.json');

/**
 * E2E WORKFLOW — PRINT BUILDER: one data-table template per TRANSACTION TYPE, at Kakkanad.
 * Requested 04-12-2026: "go to print builder and click on create new template
 * and in right side transaction types are listed. i want to create print
 * template for each transaction type. from left side drag a table to the
 * center grid. select data table and select dataset with last name header or
 * item name. show header disabled. close the section ... click on each cell
 * and shift + # show each columns. fill each cell with column names. Save
 * template with name of transaction type with suffix 1203" (now 1204) + "add 5 rows in
 * table, add + button is there".
 *
 *   TC-PRT-00     Intelligence Engine > Print Builder > New Template: the
 *                 Transaction type list on qa vs fixtures/print-builder-
 *                 transaction-types.json (new / gone names are logged)
 *   TC-PRT-<n>    per transaction type: New Template -> Transaction type ->
 *                 Data Context "Retail" (when the type shows one) ->
 *                 drag Table onto the page -> Table Settings: Data Table,
 *                 dataset: a Header set, else Item Details, Invoice Details,
 *                 Metal Details, Stone Details, Brand Details (no Custom sets), Show Header off, Column 10, "+ Add" to 5 rows
 *                 (each row the same dataset), close -> TRANSFORM X 88.795 /
 *                 Y 127.59 / W 616.41 / H 171 / R° 0 (PRINT_TABLE_X/Y/W/H/R) -> every cell gets a
 *                 column via Shift+# (columns in order, wrapping round when
 *                 the dataset has fewer than 50) -> Rename "<type>1204" ->
 *                 Save Template ("Saved successfully!")
 *   TC-PRT-ZZ     the dashboard search by the suffix lists every saved name
 *
 * The transaction type list is static (one test per entry, run in list order);
 * TC-PRT-00 says when qa differs. Each type retries inside its own step (2
 * extra attempts, PRINT_RETRIES) so the order holds. A template whose name
 * already exists is reopened, set to Data Context Retail and re-saved in its
 * turn, never duplicated: Clear all, the table built again, saved as an
 * update. After a save the back arrow returns to the Templates list and the
 * next type clicks "+ New Template" at once (no reload, no wait). PRINT_RESUME=1 continues an interrupted full run
 * (types done in that run are skipped).
 *   PRINT_DATA_CONTEXT=Retail
 *   PRINT_TYPES="Metal Inward,Estimation"   only these types
 *   PRINT_SUFFIX=1204  PRINT_TABLE_ROWS=5  PRINT_TABLE_COLS=10
 *   PRINT_DATASET=<name>  prefer this dataset name when the type offers it
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';
const SUFFIX = process.env.PRINT_SUFFIX || '1204'; // user 04-12-2026: '1203' run replaced by '1204' from the start
const ROWS = Number(process.env.PRINT_TABLE_ROWS || 5);
const COLS = Number(process.env.PRINT_TABLE_COLS || 10);
// the table's Properties > TRANSFORM box, exactly the user's image (04-12-2026):
// X 88.795, Y 127.59, W 616.41 (the app keeps 616), H 171, R° 0, Op 100
const SIZE = { x: process.env.PRINT_TABLE_X || '88.795', y: process.env.PRINT_TABLE_Y || '127.59', w: process.env.PRINT_TABLE_W || '616.41', h: process.env.PRINT_TABLE_H || '171', r: process.env.PRINT_TABLE_R || '0' };
const ALL_TYPES = require(path.join(__dirname, '..', '..', 'fixtures', 'print-builder-transaction-types.json'));
const ONLY = (process.env.PRINT_TYPES || '').split(',').map((s) => s.trim()).filter(Boolean);
// labels can be spaced differently from the list (Unregistered Purchase Estimation, 04-12-2026)
const squeeze = (v) => String(v || '').replace(/\s+/g, '').toLowerCase();
// PRINT_SKIP="Cash Accept,Sales Invoice" - types other people build (user 07-12-2026), matched ignoring spaces/case
const SKIP = (process.env.PRINT_SKIP || '').split(',').map(squeeze).filter(Boolean);
const TYPES = (ONLY.length ? ALL_TYPES.filter((t) => ONLY.some((o) => o.toLowerCase() === t.toLowerCase())) : ALL_TYPES)
  .filter((t) => !SKIP.includes(squeeze(t)));
const templateName = (type) => `${type}${SUFFIX}`;

// Data Context, for the types that show one (Estimation: B2C | Retail | EMA) - user 04-12-2026: "it should be retail"
const DATA_CONTEXT = process.env.PRINT_DATA_CONTEXT || 'Retail';
// qa loading hiccups (user 04-12-2026: "if it happens please try again and create
// print template"): each type retries INSIDE its own step, so a retry never moves
// it behind the next type ("create print template in correct order of transaction type")
const ATTEMPTS = 1 + Number(process.env.PRINT_RETRIES || 2);

/**
 * Log in only when needed: while the page is on Print Builder and the cached
 * session is not near expiry, the next type starts right where the last save
 * left it (user 04-12-2026: "after save, no need to refresh the page, click on
 * new template"). A retry, or a session about to expire, logs in again.
 */
// qa ends the login session ("login?sessionExpired=1") before the cached JWT
// says it should (MeltingIssue1204, 04-12-2026, ~2 h into the run): a fresh
// form login is taken at a type boundary once the session is this old
const SESSION_MAX_MS = Number(process.env.PRINT_SESSION_MAX_MIN || 75) * 60_000;

async function ensureSession(loginPage, printBuilder, attempt) {
  const page = printBuilder.page;
  const cached = sessionCache.load(env.USER, HEAD_OFFICE);
  const fresh = !!cached && Date.now() - cached.savedAt < SESSION_MAX_MS;
  const expired = /\/login/.test(page.url());
  if (attempt === 1 && fresh && !expired && printBuilder.onPrintBuilder()) return;
  if (!fresh || expired || attempt > 1) {
    // a clean form login: no cached session replay, and from a blank page so the
    // app's own redirect to /login?sessionExpired=1 cannot interrupt the login navigation
    console.log(`session: fresh login (${!cached ? 'no cached session' : !fresh ? `session ${Math.round((Date.now() - cached.savedAt) / 60_000)} min old` : expired ? 'the app shows the login page' : `retry attempt ${attempt}`})`);
    sessionCache.clear(env.USER, HEAD_OFFICE);
    await page.goto('about:blank').catch(() => {});
  }
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

/**
 * Reopen an existing template and REBUILD it (it may carry an older dataset
 * choice or Data Context): Clear all -> Data Context Retail -> the same table
 * as a new template -> Save (an update, same name) -> back to the list.
 * Keeps the order, never a duplicate.
 */
async function rebuildExisting(printBuilder, type, name) {
  await printBuilder.openExisting(name);
  expect(squeeze(await printBuilder.transactionTypeValue()), 'Transaction type of the saved template').toBe(squeeze(type));
  await printBuilder.clearAll();
  const dataContext = await printBuilder.pickDataContextIfOffered(DATA_CONTEXT, { repick: true });
  const table = await buildTable(printBuilder, type);
  expect(await printBuilder.templateTitle(), 'template name kept').toBe(name);
  const saved = await printBuilder.saveTemplate();
  expect(saved.message, 're-save message').toMatch(/saved successfully|updated successfully/i);
  console.log(`${type}: "${name}" already existed - rebuilt with "${table.dataset}"${dataContext ? `, data context "${dataContext}"` : ''} and saved in order`);
  await printBuilder.backToList().catch((e) => console.log(`${type}: back to the list after the save failed - ${String(e).split(/\r?\n/)[0]} (the next type recovers)`));
  return { saved: true, name, id: (saved.data && saved.data.transactionRefernceID) || null, dataContext, ...table, rebuilt: true };
}

/** The whole creation: New Template ... Save Template -> back arrow to the list. Returns the state record. */
async function createTemplate(printBuilder, type, name) {
  await printBuilder.ensureStartPage();
  await printBuilder.newTemplate();
  await printBuilder.pickTransactionType(type);
  expect(squeeze(await printBuilder.transactionTypeValue()), 'Transaction type').toBe(squeeze(type));
  const dataContext = await printBuilder.pickDataContextIfOffered(DATA_CONTEXT);
  const table = await buildTable(printBuilder, type);

  await printBuilder.rename(name);
  const saved = await printBuilder.saveTemplate();
  expect(saved.message, 'save message').toMatch(/saved successfully|updated successfully/i);
  expect(saved.data && saved.data.receiptNo, 'saved template name').toBe(name);
  const record = { saved: true, name, id: saved.data.transactionRefernceID, dataContext, ...table };
  // back arrow -> Templates list, whose "+ New Template" starts the next type (no reload)
  await printBuilder.backToList().catch((e) => console.log(`${type}: back to the list after the save failed - ${String(e).split(/\r?\n/)[0]} (the next type recovers)`));
  return record;
}

/** Table drag -> Table Settings -> TRANSFORM -> every cell a column. */
async function buildTable(printBuilder, type) {
  await printBuilder.dragTableOntoPage();
  const { dataset, datasets, rows } = await printBuilder.configureDataTable({ columns: COLS, rows: ROWS, preferDataset: process.env.PRINT_DATASET || null });
  const transform = await printBuilder.setTransform(SIZE);
  const shape = await printBuilder.tableShape();
  console.log(`${type}: dataset "${dataset}" of ${datasets.length}; table on the page ${JSON.stringify(shape)}`);
  expect(shape.rows, 'table rows on the page').toBe(ROWS);
  expect(shape.cols, 'table columns on the page').toBe(COLS);

  let columns = [];
  const filled = [];
  if (dataset) {
    columns = await printBuilder.datasetColumns(0, 0);
    console.log(`${type}: ${columns.length} column(s) in "${dataset}"`);
    expect(columns.length, `columns offered by "${dataset}"`).toBeGreaterThan(0);
    // user 04-12-2026: "if the column name completed, it is ok, save the template" -
    // a cell that will not take its column after its own retries is left empty
    // and logged; the template is still saved (no rebuild of the whole type)
    const missed = [];
    for (let r = 0; r < shape.rows; r++) {
      for (let c = 0; c < shape.cols; c++) {
        const column = columns[(r * shape.cols + c) % columns.length];
        try {
          filled.push(await printBuilder.fillCellWithColumn(r, c, column));
        } catch (e) {
          missed.push(`(${r},${c}) ${column}`);
          console.log(`${type}: cell (${r},${c}) left empty - ${String(e).split(/\r?\n/)[0]}`);
          await printBuilder.closeColumnPicker().catch(() => {});
        }
      }
    }
    console.log(`${type}: ${filled.length} cell(s) filled${missed.length ? `, ${missed.length} left empty ${JSON.stringify(missed)}` : ''}, first row ${JSON.stringify(filled.slice(0, shape.cols))}`);
    return { dataset, columns: columns.length, cells: filled.length, missedCells: missed, rows, transform };
  }
  console.log(`${type}: NO dataset offered - the table is saved with empty cells`);
  return { dataset, columns: columns.length, cells: filled.length, rows, transform };
}

test.describe('Print Builder - data table template per transaction type - Workflow', () => {
  test.describe.configure({ retries: 0 });

  test('TC-PRT-00 Kakkanad: the designer lists the expected transaction types', async ({ loginPage, printBuilder }) => {
    test.setTimeout(300_000);
    if (process.env.PRINT_FORCE && !ONLY.length) state.reset();
    // a full run marks its start: types saved before it are re-saved in order, not skipped
    // (PRINT_RESUME=1 keeps the mark of an interrupted run so its saved types are skipped)
    if (!ONLY.length && !(process.env.PRINT_RESUME && state.readState().runStartedAt)) state.writeState({ runStartedAt: new Date().toISOString() });
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await printBuilder.openFromMenu();
    await printBuilder.newTemplate();
    const live = await printBuilder.transactionTypes();
    const added = live.filter((t) => !ALL_TYPES.includes(t));
    const gone = ALL_TYPES.filter((t) => !live.includes(t));
    console.log(`Transaction types on qa: ${live.length} (fixture ${ALL_TYPES.length}); new ${JSON.stringify(added)}; gone ${JSON.stringify(gone)}`);
    state.writeState({ liveTypes: live, liveTypesAt: new Date().toISOString(), suffix: SUFFIX });
    expect(live.length, 'transaction types offered').toBeGreaterThan(0);
    expect(gone, 'fixture types no longer offered on qa').toEqual([]);
  });

  TYPES.forEach((type, i) => {
    const n = String(ALL_TYPES.indexOf(type) + 1).padStart(2, '0');
    test(`TC-PRT-${n} Kakkanad: data table template "${templateName(type)}" for ${type}`, async ({ loginPage, printBuilder }) => {
      test.setTimeout(ATTEMPTS * 900_000);
      const name = templateName(type);
      const { results = {}, runStartedAt } = state.readState();
      const done = results[type];
      if (done && done.saved && !process.env.PRINT_FORCE && runStartedAt && done.at >= runStartedAt) {
        console.log(`${type}: already done in this run as "${done.name}" (${done.id}) - skipped`);
        return;
      }
      const record = (r) => state.writeState({ results: { ...(state.readState().results || {}), [type]: { ...r, at: new Date().toISOString() } } });

      let lastError;
      for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
        try {
          await ensureSession(loginPage, printBuilder, attempt);
          // a template of this name may exist already (an earlier run, or an
          // attempt whose save went through before it failed): reopen and
          // REBUILD it in its turn (current dataset rule + Data Context) -
          // never a second template with the same name.
          // Asked through the list API, so the screen stays where it is.
          const existing = await printBuilder.templateExists(name);
          if (existing) {
            const r = await rebuildExisting(printBuilder, type, name);
            record({ ...r, id: existing.printBuilderID || r.id || (done && done.id) });
            return;
          }
          const r = await createTemplate(printBuilder, type, name);
          record(r);
          console.log(`${type}: template "${name}" saved (${r.id})${attempt > 1 ? ` on attempt ${attempt}` : ''}`);
          return;
        } catch (e) {
          lastError = e;
          console.log(`${type}: attempt ${attempt}/${ATTEMPTS} failed - ${String(e).split(/\r?\n/)[0]}`);
          if (attempt < ATTEMPTS) await printBuilder.page.reload({ waitUntil: 'commit' }).catch(() => {});
        }
      }
      throw lastError;
    });
  });

  test('TC-PRT-ZZ Kakkanad: the dashboard lists every saved template', async ({ loginPage, printBuilder }) => {
    test.setTimeout(300_000);
    const results = state.readState().results || {};
    const names = Object.values(results).filter((r) => r.saved).map((r) => r.name);
    expect(names.length, 'templates saved by this chain').toBeGreaterThan(0);
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await printBuilder.openFromMenu();
    const { rows, total } = await printBuilder.searchTemplate(SUFFIX);
    const listed = rows.map((r) => String(r.name).trim().toLowerCase());
    const missing = names.filter((n) => !listed.includes(n.toLowerCase()));
    console.log(`Search "${SUFFIX}": ${total} record(s), ${rows.length} on page 1; saved ${names.length}; missing from page 1 ${JSON.stringify(missing)}`);
    expect(total, `templates matching "${SUFFIX}"`).toBeGreaterThanOrEqual(names.length);
    if (rows.length < total) console.log('the list is paged (50 per page) - only page 1 was compared by name');
    else expect(missing, 'saved templates missing from the list').toEqual([]);
  });
});
