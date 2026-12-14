const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only): the Salesman Code / Salesman Name selects (both controlname
// salesExecutiveID) on the Repair Estimation form, and salesCode / salesExecutiveID
// on the Retail Repair Delivery form (10-12-2026). PROBE_BU picks the login unit.
test('PROBE retail repair salesman selects', async ({ loginPage, retailRepair: rr, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn(process.env.PROBE_BU ? { bu: process.env.PROBE_BU } : {});
  page.on('response', async (r) => {
    if (!/Sales(man|men|Executive|Code)/i.test(r.url()) || r.request().method() === 'GET') return;
    console.log(`API ${r.url().replace(/^https?:[/][/][^/]+/, '')} req=${(r.request().postData() || '').slice(0, 200)} res=${(await r.text().catch(() => '')).slice(0, 700)}`);
  });
  const listOf = async (host, label, typed = '') => {
    await host.locator('.ng-select-container').click();
    if (typed) await host.locator('input[role="combobox"]').fill(typed).catch(() => {});
    await page.waitForTimeout(2_500);
    const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
    console.log(`${label} typed "${typed}": ${JSON.stringify(opts.slice(0, 20))}`);
    await page.keyboard.press('Escape');
  };
  await rr.openEstimation();
  const hosts = page.locator('sioniq-ng-select[controlname="salesExecutiveID"]').locator('visible=true');
  console.log(`estimation salesExecutiveID hosts: ${await hosts.count()}`);
  await rr.pick('customerID', 'Abhilash Attayam', { search: true });
  await rr.settle(2_500);
  for (let i = 0; i < await hosts.count(); i++) {
    const h = hosts.nth(i).locator('ng-select');
    await listOf(h, `estimation host ${i}`);
    await listOf(h, `estimation host ${i}`, 'Jaya');
  }
  // pick the name on host 1 and see whether host 0 (code) follows
  await hosts.nth(1).locator('ng-select .ng-select-container').click();
  await page.waitForTimeout(2_000);
  const opt = page.locator('.ng-dropdown-panel .ng-option').first();
  console.log(`picking host 1 first option "${(await opt.textContent().catch(() => '')).trim()}"`);
  await opt.click().catch(() => {});
  await page.waitForTimeout(2_500);
  for (let i = 0; i < await hosts.count(); i++) console.log(`after: host ${i} = "${((await hosts.nth(i).locator('.ng-value').allTextContents()).join('|')).trim()}"`);

  await rr.openTab('/pos/app-retail-repair-setup', /Repair Delivery/i);
  await rr.openAddForm('masterDataValueID_RepairEntryMode');
  await listOf(rr.select('salesCode'), 'delivery salesCode');
  await listOf(rr.select('salesExecutiveID'), 'delivery salesExecutiveID');
  await listOf(rr.select('salesExecutiveID'), 'delivery salesExecutiveID', 'Jaya');
});
