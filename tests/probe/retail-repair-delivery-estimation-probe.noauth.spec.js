const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

// PROBE (read-only): what the Delivery-type Repair Estimation's "Repair ID" offers (10-12-2026).
test('PROBE delivery estimation Repair ID', async ({ loginPage, retailRepair: rr, page }) => {
  test.setTimeout(600_000);
  const { repairNo } = makeState('e2e-retail-repair-state.json').readState();
  await loginPage.ensureLoggedIn(process.env.PROBE_BU ? { bu: process.env.PROBE_BU } : {});
  page.on('response', async (r) => {
    if (r.request().method() === 'GET' || !/RepairEstimation|Ledger|Repair/i.test(r.url()) || /KeepAlive/.test(r.url())) return;
    console.log(`API ${r.status()} ${r.url().replace(/^https?:[/][/][^/]+/, '')} req=${(r.request().postData() || '').slice(0, 250)} res=${(await r.text().catch(() => '')).slice(0, 500)}`);
  });
  await rr.openTab('/pos/app-retail-repair-setup', /Repair Registration/i);
  await rr.settle(3_000);
  console.log('REG LIST: ' + JSON.stringify((await page.locator('tbody tr').locator('visible=true').allInnerTexts()).slice(0, 4).map((t) => t.replace(/\s+/g, ' '))));
  await rr.openEstimation();
  console.log(`header chip: ${await rr.processDate().catch(() => '?')}`);
  await rr.pick('masterDataValueID_RepairEstimationType', 'Delivery', { exact: true });
  await rr.settle(2_000);
  await rr.pickHeader({ customer: 'Abhilash Attayam', mobile: '8778894889' });
  await rr.settle(3_000);
  const host = rr.select('repairLedgerID');
  for (const typed of ['', 'RE', repairNo, repairNo.replace(/^RE-/, ''), '16']) {
    await host.locator('.ng-select-container').click();
    await host.locator('input[role="combobox"]').fill(typed).catch(() => {});
    await page.waitForTimeout(3_000);
    const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
    console.log(`typed "${typed}": ${JSON.stringify(opts.slice(0, 15))}`);
    await page.keyboard.press('Escape');
  }
});
