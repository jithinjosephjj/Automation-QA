const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');
const sessionCache = require('../../utils/session-cache');

// PROBE (read-only, never submits): can the RETAIL sales invoice
// (/pos/view-sales-invoice) scan a BRAND tag? The B2B Invoice page only has a
// Metal Invoice and answers "Tag not found" for brand tags (16-11-2026, tag
// 26-07-0200027 on counter c196, accepted by hand). Scans the brand chain's tag
// by tag number, then by RFID, and prints the scan response + toasts.
//   RUN_NOT_IMPLEMENTED=1 npx playwright test tests/probe/brand-retail-invoice-scan-probe.noauth.spec.js --project=no-auth --reporter=line
const BU = 'Kakkanad';
test('PROBE brand tag on the retail invoice', async ({ loginPage, retailInvoice, page }) => {
  test.setTimeout(400_000);
  const st = makeState(process.env.STATE_FILE || 'e2e-brand-sales-state.json').readState();
  const tagNo = process.env.TAG_NO || st.tagNo;
  const rfidNo = process.env.RFID_NO || st.rfidNo;
  console.log(`probe: tag ${tagNo} rfid ${rfidNo}`);
  sessionCache.clear(process.env.SIONIQ_USER || 'admin', BU);
  page.context()[Symbol.for('sioniq.session')] = null;
  await loginPage.ensureLoggedIn({ bu: BU });

  await retailInvoice.open();
  await retailInvoice.openAddForm();
  await retailInvoice.pickOrFirst('customerID', process.env.CUSTOMER || 'SioniqCustomernineteen');
  await retailInvoice.settle(2_000);
  console.log(`probe: customer "${await retailInvoice.selectValue('customerID').catch(() => '')}"`);
  await retailInvoice.pickUnlessSet('masterDataValueID_InvoiceSource', 'Direct');
  await retailInvoice.settle(1_500);
  await retailInvoice.pickSalesExecutive('Chandu');
  await retailInvoice.closeStalePanels();

  for (const attempt of [{ label: 'TAG NUMBER' }, { label: 'RFID', rfidNo }]) {
    try {
      await retailInvoice.scanTag(tagNo, attempt.rfidNo ? { rfidNo: attempt.rfidNo } : {});
      console.log(`probe: scan by ${attempt.label} LANDED in Scanned Tags - ${JSON.stringify(retailInvoice.lastScan || {}).slice(0, 400)}`);
      break;
    } catch (e) {
      console.log(`probe: scan by ${attempt.label} refused - ${String(e.message).slice(0, 300)} | last scan ${JSON.stringify(retailInvoice.lastScan || {}).slice(0, 400)} | toasts ${JSON.stringify(await retailInvoice.toasts())}`);
    }
  }
  await page.screenshot({ path: 'test-results/screens/brand-retail-invoice-probe.png', fullPage: true }).catch(() => {});
});
