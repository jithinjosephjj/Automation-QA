const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

// PROBE (may SAVE the issue): why the retail repair issue Submit fires no save (10-12-2026).
// Logs console errors, every non-GET request and the visible alerts after Submit.
test('PROBE retail repair issue submit', async ({ loginPage, retailRepair: rr, page }) => {
  test.setTimeout(600_000);
  const { repairNo } = makeState('e2e-retail-repair-state.json').readState();
  await loginPage.ensureLoggedIn();
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`CONSOLE ${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on('request', (r) => { if (r.method() !== 'GET' && !/KeepAlive|Translation/.test(r.url())) console.log(`REQ ${r.method()} ${r.url().replace(/^https?:[/][/][^/]+/, '')} ${(r.postData() || '').slice(0, 300)}`); });
  await rr.openTab('/prc/view-samplejobwork-issue', 'Repair');
  await rr.openAddForm('masterDataValueID_JobWorkMode');
  await rr.pick('masterDataValueID_JobWorkMode', 'Inhouse', { exact: true });
  await rr.settle(2_000);
  await rr.pickOrFirst('productionUnitID', 'Cochin', { exact: true });
  await rr.pick('masterDataValueID_DeliveryMode', 'In Person', { exact: true });
  await rr.settle(2_000);
  const vals = await page.evaluate(() => [...document.querySelectorAll('input, textarea')].filter((n) => n.offsetParent && n.type !== 'checkbox').map((n) => `${n.id || n.getAttribute('formcontrolname') || n.placeholder}=${n.value}`));
  console.log('inputs before rows:', JSON.stringify(vals));
  await rr.checkRow(`${repairNo}.1`);
  console.log('--- Submit');
  await page.getByRole('button', { name: /Submit\s*$/ }).locator('visible=true').last().click();
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(2_500);
    const alerts = await page.evaluate(() => [...document.querySelectorAll('.toast, .toast-container *, [role="alert"], .swal2-popup, .modal.show, .invalid-feedback, .text-danger, .error')].filter((n) => n.offsetParent || n.getClientRects().length).map((n) => n.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));
    console.log(`after ${(i + 1) * 2.5}s alerts: ${JSON.stringify([...new Set(alerts)]).slice(0, 600)}`);
  }
  await page.screenshot({ path: 'C:/Users/ADMIN/AppData/Local/Temp/claude/s/720468111073/scratchpad/issue-after-submit.png' });
});
