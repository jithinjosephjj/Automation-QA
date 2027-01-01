const fs = require('fs');
const path = require('path');
const { chromium } = require('@playwright/test');
const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const { uniqueInvoiceNo } = require('../../utils/unique');
const sessionCache = require('../../utils/session-cache');
const { runRace, installOverlayHandler } = require('../../utils/tag-race');
const { LoginPage } = require('../../pages/LoginPage');
const { RemodelWorkflowPage } = require('../../pages/RemodelWorkflowPage');
const { InhouseRemodelPage } = require('../../pages/InhouseRemodelPage');
const { TransfersPage } = require('../../pages/TransfersPage');
const { RetailInvoicePage } = require('../../pages/RetailInvoicePage');
const { LogisticsSalesWorkflowPage } = require('../../pages/LogisticsSalesWorkflowPage');

const state = makeState('e2e-tag-concurrency-state.json');

/**
 * TAG CONCURRENCY - "stale idle page saves a tag that already moved on"
 * (requested 17-12-2026). All at Kakkanad.
 *
 *   TC-TCR-01..03  one Metal Inward (12 pcs / 120 g) -> lot -> ONE multi-barcode
 *                  save of 12 tags (1 pc / 10 g each) = the tag pool, one fresh
 *                  tag per race (3 spares for reruns)
 *
 *   Every race (utils/tag-race.js): page A scans the tag and Submits, its save
 *   is HELD at the network (the idle page); page B (a second tab, same login)
 *   scans the same tag and saves; page A's save is then released. The server's
 *   answer to page A is the finding - VALIDATED passes; DUPLICATE_SAVED,
 *   NO_PROPER_VALIDATION ("something went wrong" / 5xx) and REFUSED_UNCLEAR fail
 *   the test (= an app bug to report). NOT_RACED = the race did not happen.
 *
 *   Same screen, two tabs:
 *     TC-TCR-S1  Remodel Issue (TagWise)          x Remodel Issue (TagWise)
 *     TC-TCR-S2  Inhouse Remodel Issue (TagWise)  x Inhouse Remodel Issue (TagWise)
 *     TC-TCR-S3  Transfer Out (Kakkanad -> Aluva) x Transfer Out
 *     TC-TCR-S4  Retail Invoice (Direct, scan)    x Retail Invoice
 *   Cross screen (A idle / B saves):
 *     TC-TCR-X1  Remodel Issue idle         / Transfer Out saves
 *     TC-TCR-X2  Transfer Out idle          / Remodel Issue saves
 *     TC-TCR-X3  Inhouse Remodel Issue idle / Remodel Issue saves
 *     TC-TCR-X4  Retail Invoice idle        / Remodel Issue saves
 *     TC-TCR-X5  Remodel Issue idle         / Retail Invoice saves
 *
 * Results: reports/tag-concurrency/results.json + summary.md (one row per race,
 * last run wins). Counter-bound screens (Approval Issue, Counter Transfer) and
 * Tag Closure / Set Tag Operation have no race here yet.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';
const POOL = Number(process.env.TCR_TAGS || 12);
const REPORT_DIR = path.join(__dirname, '..', '..', 'reports', 'tag-concurrency');
const SHOT_DIR = path.join(REPORT_DIR, 'screens');

const DATA = {
  inward: {
    subTransactionType: 'Invoice', inwardType: 'Stock', purchaseType: 'Direct', vendor: process.env.VENDOR || 'RAJA', purchaser: 'Abc',
    item: { entryMode: 'SINGLE TAG', referenceType: 'Combination', article: 'Tendulkar', purity: '91.60', noOfPcs: POOL, grossWeightWithTare: POOL * 10, rate: 6000 },
  },
  lot: { employee: 'Ubaid', location: HEAD_OFFICE, businessUnit: HEAD_OFFICE },
  barcode: {
    user: { user: 'suja', pwd: '123', bu: HEAD_OFFICE },
    stockIdentityType: 'Stock', pieces: 1, grossWeight: 10,
    descriptions: { Descriptionttest: 'Test2', Decsription2: 'Test', Testdoc: 'Doc' },
    counter: null, // straight from stock: remodel / transfer / retail invoice all take it
  },
  remodel: { type: 'Bangle size alteration', vendor: process.env.REMODEL_VENDOR || 'Luxurio' },
  inhouse: { type: process.env.INHOUSE_REMODEL_TYPE || 'Resize', employee: process.env.INHOUSE_REMODEL_EMPLOYEE || 'Noah' },
  transfer: { destination: 'Aluva', itemType: 'Metal', groupCategory: 'Gold' },
  invoice: { salesman: 'Chandu', helper: 'Chandu', metalRate: 6000, payment: { mode: 'Cash' } },
  counter: { itemType: 'Metal', groupCategory: 'Gold' },
  purchaseReturn: { vendor: process.env.VENDOR || 'RAJA' },
  approval: { customer: 'RAJA', purpose: 'Display', salesman: 'Chandu', helper: 'Chandu', supervisor: 'Azifee', metalRate: 6000 },
};

/** Retail customer for the invoice screens: env, else the retail direct-invoice chain's customer. */
function invoiceCustomer() {
  if (process.env.TCR_CUSTOMER) return { customer: process.env.TCR_CUSTOMER, mobile: process.env.TCR_MOBILE };
  try {
    const s = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'e2e-retail-direct-invoice-state.json'), 'utf8'));
    return { customer: s.customerName, mobile: s.customerMobile };
  } catch (e) {
    return { customer: null, mobile: null };
  }
}

/** The screens a race can put on either page. run(page, tagNo) -> the page object's result. */
const SCREENS = {
  RMI: {
    label: 'Remodel Issue (TagWise)',
    savePattern: /RemodelIssue/i,
    openList: (page) => new RemodelWorkflowPage(page).openTab('/inv/app-issue-list'),
    run: (page, tagNo) => new RemodelWorkflowPage(page).remodelIssueTagWise({ remodelType: DATA.remodel.type, vendor: DATA.remodel.vendor, tagNo }),
  },
  IRM: {
    label: 'Inhouse Remodel Issue (TagWise)',
    savePattern: /Bandini|InhouseRemodel|RemodelIssue/i,
    openList: (page) => new InhouseRemodelPage(page).openTab(),
    run: (page, tagNo) => new InhouseRemodelPage(page).inhouseRemodelIssueTagWise({ remodelType: DATA.inhouse.type, employee: DATA.inhouse.employee, tagNo }),
  },
  TFO: {
    label: 'Transfer Out (TagWise)',
    savePattern: /Transfer/i,
    openList: async (page) => { const t = new TransfersPage(page); await t.open(); await t.openTab('Transfer Out'); },
    run: (page, tagNo) => new TransfersPage(page).transferOut({
      destination: DATA.transfer.destination, itemType: DATA.transfer.itemType, groupCategory: DATA.transfer.groupCategory,
      fromProcess: null, fromTransactionType: null, tag: tagNo,
    }),
  },
  INV: {
    label: 'Retail Invoice (Direct, tag scan)',
    savePattern: /SalesInvoice/i,
    openList: (page) => new RetailInvoicePage(page).open(),
    pos: true,
    run: (page, tagNo) => {
      const c = invoiceCustomer();
      return new RetailInvoicePage(page).createDirectInvoice({
        customer: c.customer, mobile: c.mobile, salesman: DATA.invoice.salesman, helper: DATA.invoice.helper,
        tagNo, metalRate: DATA.invoice.metalRate, payment: DATA.invoice.payment,
      });
    },
  },
};

// Counter Allocation / Purchase Return / Approval Receipt (17-12-2026, the
// "vs Retail Sales" + "Approval Receipt vs Counter Allocation" list)
SCREENS.CAL = {
  label: 'Counter Allocation (tag scan)',
  savePattern: /CounterAllocation/i,
  openList: (page) => new LogisticsSalesWorkflowPage(page).goto('/sls/view-counter-allocation'),
  run: (page, tagNo) => new LogisticsSalesWorkflowPage(page).counterAllocation({ ...DATA.counter, tagNo }),
};
SCREENS.PRT = {
  label: 'Purchase Return (TagWise)',
  savePattern: /PurchaseReturn/i,
  openList: (page) => new LogisticsSalesWorkflowPage(page).goto('/prc/view-purchase-return'),
  run: (page, tagNo) => new LogisticsSalesWorkflowPage(page).purchaseReturn({ itemType: 'Metal', vendor: DATA.purchaseReturn.vendor, tagNo }),
};
SCREENS.APR = {
  label: 'Approval Receipt (tag back from customer)',
  savePattern: /ApprovalReceipt/i,
  openList: (page) => new LogisticsSalesWorkflowPage(page).goto('/sls/view-approval-receipt'),
  run: (page, tagNo) => new LogisticsSalesWorkflowPage(page).approvalReceipt({
    customer: DATA.approval.customer, rcNo: (state.readState().approvalRc || {})[tagNo], tagNo, metalRate: DATA.approval.metalRate,
  }),
};

SCREENS.CTR = {
  label: 'Counter Transfer (Return to Counter)',
  savePattern: /CounterTransfer|Return/i,
  openList: (page) => new LogisticsSalesWorkflowPage(page).goto('/sls/view-counter-transfer'),
  run: (page, tagNo) => new LogisticsSalesWorkflowPage(page).returnToCounter({ tagNo }),
};

/** Race set-up: allocate the tag (qa parks it on the Default Stock Accept Counter). */
async function prepAllocated(page, tagNo) {
  const alloc = await new LogisticsSalesWorkflowPage(page).counterAllocation({ ...DATA.counter, tagNo });
  console.log(`prep: tag ${tagNo} allocated (${alloc}) - on the Default Stock Accept Counter`);
}

/** Race set-up: put the tag out on approval (allocation -> Return to Counter -> Approval Issue). */
async function prepOnApproval(page, tagNo) {
  const ls = new LogisticsSalesWorkflowPage(page);
  const alloc = await ls.counterAllocation({ ...DATA.counter, tagNo });
  console.log(`prep: tag ${tagNo} allocated (${alloc})`);
  await ls.returnToCounter({ tagNo, optional: true });
  const rcNo = await ls.approvalIssue({ ...DATA.approval, tagNo });
  expect(rcNo, 'approval issue RC number').toBeTruthy();
  const s = state.readState();
  state.writeState({ approvalRc: { ...(s.approvalRc || {}), [tagNo]: rcNo } });
  console.log(`prep: tag ${tagNo} out on approval ${rcNo}`);
}

// Transfer Out to a named destination business unit (multi-location races, 17-12-2026)
for (const dest of ['Aluva', 'Cochin', 'Palakkad']) {
  SCREENS[`TFO_${dest.toUpperCase()}`] = {
    ...SCREENS.TFO,
    label: `Transfer Out (TagWise) to ${dest}`,
    run: (page, tagNo) => new TransfersPage(page).transferOut({
      destination: dest, itemType: DATA.transfer.itemType, groupCategory: DATA.transfer.groupCategory,
      fromProcess: null, fromTransactionType: null, tag: tagNo,
    }),
  };
}

function docOf(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  return RetailInvoicePage.numberOf(v) || (v.data && (v.data.receiptNo || v.data.docNo)) || '';
}

const RACES = [
  { id: 'S1', a: 'RMI', b: 'RMI' },
  { id: 'S2', a: 'IRM', b: 'IRM' },
  { id: 'S3', a: 'TFO', b: 'TFO' },
  { id: 'S4', a: 'INV', b: 'INV' },
  { id: 'X1', a: 'RMI', b: 'TFO' },
  { id: 'X2', a: 'TFO', b: 'RMI' },
  { id: 'X3', a: 'IRM', b: 'RMI' },
  { id: 'X4', a: 'INV', b: 'RMI' },
  { id: 'X5', a: 'RMI', b: 'INV' },
  // two SEPARATE browsers, each with its own login (17-12-2026): page A in the
  // test's Chromium, page B in Microsoft Edge after a fresh form login
  { id: 'M1', a: 'IRM', b: 'IRM', separate: true },
  { id: 'M2', a: 'IRM', b: 'RMI', separate: true },
  // Transfer Out, separate browsers, the same Kakkanad tag to DIFFERENT destinations
  { id: 'T1', a: 'TFO_ALUVA', b: 'TFO_COCHIN', separate: true },
  { id: 'T2', a: 'TFO_COCHIN', b: 'TFO_PALAKKAD', separate: true },
  { id: 'T3', a: 'TFO_PALAKKAD', b: 'TFO_ALUVA', separate: true },
  // vs Retail Sales (17-12-2026): both directions, separate browsers (two
  // POS tabs of one login share the invoice state - S4 Submit stayed disabled)
  { id: 'R1', a: 'CAL', b: 'INV', separate: true },
  { id: 'R2', a: 'INV', b: 'CAL', separate: true },
  { id: 'R3', a: 'TFO', b: 'INV', separate: true },
  { id: 'R4', a: 'INV', b: 'TFO', separate: true },
  { id: 'R5', a: 'PRT', b: 'INV', separate: true },
  { id: 'R6', a: 'INV', b: 'PRT', separate: true },
  // Approval Receipt vs Counter Allocation: the tag is out on approval; the
  // receipt is pending on page A while page B allocates the same tag
  { id: 'A1', a: 'APR', b: 'CAL', separate: true, prep: prepOnApproval },
  // Counter Transfer vs Counter Allocation (user 17-12-2026: "Counter Return" = Counter Transfer)
  { id: 'K1', a: 'CTR', b: 'CAL', separate: true, prep: prepAllocated },
  { id: 'K2', a: 'CTR', b: 'CTR', separate: true, prep: prepAllocated },
  // Purchase Return vs Counter Allocation (17-12-2026): both directions + each screen against itself
  { id: 'P1', a: 'PRT', b: 'CAL', separate: true },
  { id: 'P2', a: 'CAL', b: 'PRT', separate: true },
  { id: 'P3', a: 'PRT', b: 'PRT', separate: true },
  { id: 'C1', a: 'CAL', b: 'CAL', separate: true },
];

/** Next pool tag no race has used yet (a rerun of a race gets a fresh tag). */
function takeTag(raceId) {
  const s = state.readState();
  const used = new Set(Object.values(s.used || {}).flat());
  const tag = (s.tags || []).find((t) => !used.has(t));
  if (!tag) return null;
  state.writeState({ used: { ...(s.used || {}), [raceId]: [...((s.used || {})[raceId] || []), tag] } });
  return tag;
}

function saveReport(row) {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, 'results.json');
  let all = {};
  try { all = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { all = {}; }
  all[row.scenario] = { ...row, at: new Date().toISOString() };
  fs.writeFileSync(file, JSON.stringify(all, null, 2));
  const lines = ['# Tag concurrency - stale idle page saves after the tag moved on', '',
    '| Race | Page A (idle, saves late) | Page B (saves first) | Tag | Page B doc | Verdict | What page A got | Page A alerts |',
    '|---|---|---|---|---|---|---|---|'];
  for (const r of Object.values(all).sort((x, y) => x.scenario.localeCompare(y.scenario))) {
    lines.push(`| ${r.scenario} | ${r.a.label} | ${r.b.label} | ${r.tagNo} | ${r.b.doc || (r.b.error ? `failed: ${String(r.b.error).slice(0, 60)}` : '-')} | **${r.verdict}** | ${String(r.why || '').replace(/\|/g, '/').slice(0, 220)} | ${(r.a.alerts || []).join(' / ').replace(/\|/g, '/').slice(0, 160)} |`);
  }
  fs.writeFileSync(path.join(REPORT_DIR, 'summary.md'), `${lines.join('\n')}\n`);
}

async function freshPosLogin(loginPage, page) {
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
}

test.describe('Tag concurrency - idle page saves a tag another page already saved', () => {
  test('TC-TCR-01 Kakkanad: metal inward for the tag pool', async ({ loginPage, metalInward, page }) => {
    test.setTimeout(600_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await metalInward.open();
    await metalInward.openAddWizard();
    await metalInward.fillBasicDetails({
      subTransactionType: DATA.inward.subTransactionType, businessUnit: HEAD_OFFICE, inwardType: DATA.inward.inwardType,
      purchaseType: DATA.inward.purchaseType, vendor: DATA.inward.vendor, purchaser: DATA.inward.purchaser, invoiceNo: uniqueInvoiceNo(),
    });
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await metalInward.fillItem(DATA.inward.item);
    await metalInward.addItem();
    await metalInward.waitForIdle();
    await metalInward.clickNext();
    await metalInward.waitForIdle();
    await expect(metalInward.gridRows.filter({ hasText: DATA.inward.item.article })).toHaveCount(1, { timeout: 30_000 });
    const saved = await metalInward.submit();
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const inwardVoucherNo = await metalInward.voucherNumber();
    expect(inwardVoucherNo, 'inward voucher number').toBeTruthy();
    state.writeState({ inwardVoucherNo, lotNo: null, tags: [], used: {} });
    console.log(`Metal inward saved: ${inwardVoucherNo} (${POOL} pcs)`);
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 3_000 }).catch(() => {});
  });

  test('TC-TCR-02 Kakkanad: lot from the inward', async ({ loginPage, lotGeneration }) => {
    test.setTimeout(600_000);
    const { inwardVoucherNo } = state.readState();
    expect(inwardVoucherNo, 'run TC-TCR-01 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    const lotNo = await lotGeneration.generateLot({ vendor: DATA.inward.vendor, inwardNo: inwardVoucherNo, employee: DATA.lot.employee, location: DATA.lot.location, businessUnit: DATA.lot.businessUnit });
    expect(lotNo, 'lot number').toBeTruthy();
    state.writeState({ lotNo });
    console.log(`Lot generated: ${lotNo}`);
  });

  test('TC-TCR-03 Kakkanad: multi barcode - the tag pool (as suja)', async ({ loginPage, barcodeGeneration }) => {
    test.setTimeout(600_000);
    const { lotNo } = state.readState();
    expect(lotNo, 'run TC-TCR-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn(DATA.barcode.user);
    const b = DATA.barcode;
    const saved = await barcodeGeneration.generateTag({
      stockIdentityType: b.stockIdentityType, vendor: DATA.inward.vendor, lotNo, pieces: b.pieces, grossWeight: b.grossWeight,
      multiBarcode: POOL, additionalCharges: true, descriptions: b.descriptions, counter: b.counter,
    });
    expect(JSON.stringify(saved)).toMatch(/success/i);
    const refs = (saved && saved.data && Array.isArray(saved.data.tagReferences)) ? saved.data.tagReferences : [];
    const tags = refs.map((r) => r.tagNo).filter(Boolean);
    console.log(`Tag pool: ${tags.length} tag(s) ${JSON.stringify(tags)}`);
    expect(tags.length, `the save must return ${POOL} tags (body ${JSON.stringify(saved).slice(0, 300)})`).toBe(POOL);
    state.writeState({ tags, used: {} });
  });

  for (const race of RACES) {
    const A = SCREENS[race.a];
    const B = SCREENS[race.b];
    test(`TC-TCR-${race.id} ${A.label} idle / ${B.label} saves first - late save must be refused with a proper message`, async ({ loginPage, page }) => {
      test.setTimeout(1_200_000);
      expect(state.readState().tags?.length, 'run TC-TCR-01..03 first (the tag pool)').toBeTruthy();
      if (A.pos || B.pos) {
        const c = invoiceCustomer();
        expect(c.customer, 'retail invoice races need a customer: TCR_CUSTOMER / TCR_MOBILE, or run the retail direct invoice chain once').toBeTruthy();
        await freshPosLogin(loginPage, page); // the POS "+" needs a form login; page B replays this session
      } else {
        await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
      }
      const tagNo = process.env[`TCR_TAG_${race.id}`] || takeTag(race.id);
      expect(tagNo, 'a fresh pool tag (rerun TC-TCR-01..03 for a new pool)').toBeTruthy();
      console.log(`race ${race.id}: tag ${tagNo} - A ${A.label} / B ${B.label}`);
      if (race.prep) await race.prep(page, tagNo);

      let browserB = null;
      let pageB;
      if (race.separate) {
        // a second, independent browser: Edge (channel msedge), its own context and its own form login
        const use = test.info().project.use || {};
        browserB = await chromium.launch({ channel: process.env.TCR_BROWSER_B || 'msedge', headless: false });
        const ctxB = await browserB.newContext({ baseURL: use.baseURL, viewport: use.viewport || { width: 1920, height: 945 }, ignoreHTTPSErrors: true });
        pageB = await ctxB.newPage();
        console.log(`race ${race.id}: page B runs in a separate browser (${process.env.TCR_BROWSER_B || 'msedge'} ${browserB.version()})`);
      } else {
        pageB = await page.context().newPage();
      }
      try {
        await installOverlayHandler(pageB);
        if (race.separate) {
          sessionCache.clear(process.env.SIONIQ_USER || 'admin', HEAD_OFFICE); // no replay: page B logs in through the form = a session of its own
          await new LoginPage(pageB).ensureLoggedIn({ bu: HEAD_OFFICE });
          // page A must still be logged in after page B's login (single-session apps revoke the first one)
          await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
          await page.waitForTimeout(3_000);
          const aAlive = !page.url().includes('/login');
          console.log(`race ${race.id}: page A session after page B's form login: ${aAlive ? 'still live' : 'LOGGED OUT'}`);
          expect(aAlive, 'page A was logged out when page B logged in (one session per user)').toBe(true);
        } else {
          await new LoginPage(pageB).ensureLoggedIn({ bu: HEAD_OFFICE });
        }
        const result = await runRace({
          scenario: race.id,
          tagNo,
          a: { page, label: A.label, savePattern: A.savePattern, run: () => A.run(page, tagNo) },
          b: { page: pageB, label: B.label, savePattern: B.savePattern, run: () => B.run(pageB, tagNo) },
          docOf,
          shotDir: (fs.mkdirSync(SHOT_DIR, { recursive: true }), SHOT_DIR),
          // evidence: page A's screen list (the newest rows: page B's document and, on a duplicate, page A's)
          afterRace: async (r, file) => {
            await A.openList(page);
            await page.waitForTimeout(3_000);
            await page.screenshot({ path: file }).catch(() => {});
            if (race.a !== race.b) {
              const fileB = file.replace('5-evidence', '6-evidence-pageB-screen');
              await B.openList(pageB);
              await pageB.waitForTimeout(3_000);
              await pageB.screenshot({ path: fileB }).catch(() => {});
            }
            return file;
          },
        });
        saveReport(result);
        await page.screenshot({ path: `test-results/screens/tag-concurrency-${race.id}-pageA.png`, fullPage: true }).catch(() => {});
        await pageB.screenshot({ path: `test-results/screens/tag-concurrency-${race.id}-pageB.png`, fullPage: true }).catch(() => {});
        test.info().annotations.push({ type: result.verdict, description: result.why });
        console.log(`RESULT ${race.id}: ${JSON.stringify(result)}`);
        expect(result.verdict, `race ${race.id} did not happen - ${result.why}`).not.toBe('NOT_RACED');
        expect(result.verdict, `tag ${tagNo}: ${A.label} saved late after ${B.label} -> ${result.why}`).toBe('VALIDATED');
      } finally {
        await pageB.close().catch(() => {});
        if (browserB) await browserB.close().catch(() => {});
      }
    });
  }
});
