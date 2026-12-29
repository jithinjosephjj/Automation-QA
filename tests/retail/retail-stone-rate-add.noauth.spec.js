const { test, expect } = require('../../fixtures/test-fixtures');

/**
 * RETAIL STONE RATE at Kakkanad (requested 29-12-2026): Retail Operations >
 * Stone Rates > Add - Retail / Business Unit Kakkanad / Direct / Standard Flat
 * Model / Stone Article, a rate per gram for every article of the wanted
 * stones. The barcode page offers only stones that have a retail rate.
 * Env: STONE_RATES='{"Topaz Blue":500,"Black Diamond":50000}', RATE_BU.
 * Every run saves a NEW entry - run it once per rate change.
 */
const BU = process.env.RATE_BU || 'Kakkanad';
const RATES = JSON.parse(process.env.STONE_RATES || '{"Topaz Blue":500,"Black Diamond":50000}');

test('TC-RSR-01 retail stone rate for Topaz and Black Diamond', async ({ loginPage, metalInward: m, page }) => {
  test.setTimeout(300_000);
  let sent = null;
  let wanted = 0;
  // the shared price list: never let a save through that carries another article
  await page.route(/RetailStoneRate\/(Create|Save|Update|Add)/i, async (route) => {
    sent = route.request().postData() || '';
    // the body holds article ids only: its article count must equal the ticked rows
    const n = (sent.match(/"stoneArticleCatalogID"/g) || []).length;
    console.log(`rate save ${route.request().url().split('/').pop()}: ${n} article(s), ${wanted} ticked`);
    if (n !== wanted) { console.log('BLOCKED: the save carries other articles'); return route.abort(); }
    return route.continue();
  });
  await loginPage.ensureLoggedIn({ bu: BU });
  await page.goto('/pos/app-stone-rate-list');
  await m.waitForIdle();
  await m.addBtn.click({ timeout: 60_000 });
  await m.select('businessType').waitFor({ state: 'visible', timeout: 30_000 });
  await m.pick('businessType', 'Retail', { exact: true });
  await m.pick('scope', 'Business Unit', { exact: true });
  await m.pick('mappingType', 'Direct', { exact: true });
  await m.pick('configMode', 'Standard Flat Model', { exact: true });
  await m.pick('businessUnits', BU, { closePanel: true });
  await m.pick('setUpType', 'Stone Article', { exact: true });
  const rows = page.locator('table tbody tr').filter({ has: page.locator('input[type="checkbox"]') });
  await rows.first().waitFor({ state: 'visible', timeout: 30_000 });
  await m.settle(2_000);

  for (const [stone, rate] of Object.entries(RATES)) {
    const mine = rows.filter({ has: page.locator('td:nth-child(2)', { hasText: new RegExp(`^\\s*${stone}\\s*$`) }) });
    const n = await mine.count();
    expect(n, `articles of ${stone} in the rate table`).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const row = mine.nth(i);
      await row.scrollIntoViewIfNeeded();
      await row.locator('input[type="checkbox"]').first().check();
      await row.locator('ng-select .ng-select-container').first().click();
      await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*Gram\s*$/ }).first().click();
      const box = row.locator('td:nth-child(7) input');
      await box.fill(String(rate));
      await box.blur();
      await expect(row.locator('ng-select')).toContainText('Gram');
      wanted++;
    }
    console.log(`${stone}: ${n} article(s) at ${rate} per gram`);
  }
  expect(await page.locator('table tbody input[type="checkbox"]:checked').count(), 'ticked rows').toBe(wanted);
  await page.screenshot({ path: 'logs/retail-stone-rate-before-save.png' });

  const resp = page.waitForResponse((r) => /RetailStoneRate\/(Create|Save|Update|Add)/i.test(r.url()) && r.request().method() !== 'OPTIONS', { timeout: 60_000 }).catch(() => null);
  await page.getByRole('button', { name: /Save/ }).last().click();
  const ok = page.locator('.swal2-popup, .modal.show, [role="dialog"]').getByRole('button', { name: /^(yes|ok|confirm)$/i });
  ok.first().click({ timeout: 6_000 }).then(() => console.log('confirmation accepted')).catch(() => {});
  const r = await resp;
  await page.screenshot({ path: 'logs/retail-stone-rate-after-save.png' });
  if (!r) throw new Error(`no save response - sent ${!!sent}, alerts ${JSON.stringify(await page.getByRole('alert').allTextContents())}, invalid ${JSON.stringify(await m.invalidControls())}`);
  const body = await r.text();
  console.log(`rate save response: ${r.status()} ${body.slice(0, 400)}`);
  expect(body).toMatch(/success/i);
});
