const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only): where the Repair Estimation tab lives (11-12-2026, it vanished
// from the Kakkanad Estimations page). Lists the tabs of both routes and what the
// Repair page's "Repair Estimation" tab opens. PROBE_BU picks the login unit.
test('PROBE repair estimation tab', async ({ loginPage, retailRepair: rr, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn(process.env.PROBE_BU ? { bu: process.env.PROBE_BU } : {});
  const tabs = async (what) => console.log(`${what} ${page.url().replace(/^https?:[/][/][^/]+/, '')} tabs: ${JSON.stringify((await page.getByRole('tab').locator('visible=true').allTextContents()).map((t) => t.trim()))}`);
  for (const route of ['/pos/app-order-estimation-setup', '/pos/app-retail-repair-setup']) {
    await rr.goto(route); await rr.waitForSpinner(); await rr.settle(4_000); await tabs(route);
  }
  const t = page.getByRole('tab', { name: /Repair Estimation/i }).locator('visible=true').first();
  if (await t.isVisible().catch(() => false)) { await t.click(); await rr.waitForSpinner(); await rr.settle(4_000); await tabs('after Repair Estimation click'); }
  await page.screenshot({ path: 'C:/Users/ADMIN/AppData/Local/Temp/claude/s/720468111073/scratchpad/repair-est-tab.png' });
});
