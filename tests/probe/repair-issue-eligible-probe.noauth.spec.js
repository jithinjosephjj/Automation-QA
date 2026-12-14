const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

// PROBE (read-only): which repairs the Repair Issue form offers (RepairIssue/GetEligibleRepairRecords)
// at PROBE_BU (default Cochin) - 11-12-2026, a repair transferred in from Kakkanad was missing.
test('PROBE repair issue eligible records', async ({ loginPage, retailRepair: rr, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: process.env.PROBE_BU || 'Cochin' });
  page.on('response', async (r) => {
    if (!/GetEligibleRepairRecords/.test(r.url())) return;
    const b = await r.json().catch(() => null);
    const rows = ((b && b.data) || []).map((d) => `${d.repairNo} ${d.businessType || ''} ${d.businessUnit || d.businessUnitName || ''} ${String(d.transactionDate || d.date || '').slice(0, 10)}`);
    console.log(`ELIGIBLE total ${b && b.totalRecords}: ${JSON.stringify(rows)}`);
    if (b && b.data && b.data[0]) console.log(`keys: ${Object.keys(b.data[0]).join(',')}`);
  });
  await rr.openTab('/prc/view-samplejobwork-issue', 'Repair');
  await rr.openAddForm('masterDataValueID_JobWorkMode');
  await rr.settle(5_000);
  const { repairNo } = makeState('e2e-retail-repair-state.json').readState();
  if (repairNo) {
    await rr.pick('masterDataValueID_JobWorkMode', 'Inhouse', { exact: true }).catch(() => {});
    await rr.settle(3_000);
    const inGrid = await rr.rowMatcher(`${repairNo}.1`).first().isVisible({ timeout: 15_000 }).catch(() => false);
    console.log(`OUR REPAIR ${repairNo}.1 in the Repair Issue grid at ${process.env.PROBE_BU || 'Cochin'}: ${inGrid ? 'YES' : 'NO'}`);
    await page.screenshot({ path: 'bug-reports/retail-repair/repair-issue-' + (process.env.PROBE_BU || 'Cochin').toLowerCase() + '-check.png' });
  }
});
