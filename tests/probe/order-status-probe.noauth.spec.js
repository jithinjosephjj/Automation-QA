const { test } = require('../../fixtures/test-fixtures');

/**
 * PROBE - what does the Order list say about one order? Prints the header row
 * and the order's row (status / approval columns included) at the given BU.
 * 20-11-2026: the outsource Issue grid at Kakkanad does not list the stock
 * order CC119 although the inhouse Issue grid at Cochin lists CC118.
 *
 *   ORDER_NO=CC119 BU=Kakkanad npx playwright test tests/probe/order-status-probe.noauth.spec.js --project=no-auth
 */
const ORDER_NO = process.env.ORDER_NO || 'CC119';
const BU = process.env.BU || 'Kakkanad';

test('PROBE order list row and status', async ({ loginPage, page }) => {
  test.setTimeout(240_000);
  await loginPage.ensureLoggedIn({ bu: BU });
  await page.goto('/sls/order-booking', { waitUntil: 'commit' });
  await page.locator('.ngx-spinner-overlay').first().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(3_000);
  const search = page.locator('input[placeholder="Search"], input[type="search"]').locator('visible=true').first();
  if (await search.isVisible({ timeout: 5_000 }).catch(() => false)) {
    await search.fill(ORDER_NO);
    await search.press('Enter').catch(() => {});
    await page.waitForTimeout(4_000);
  }
  const headers = (await page.locator('thead th').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const rows = (await page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
  console.log(`ORDER LIST @${BU} headers: ${JSON.stringify(headers)}`);
  console.log(`ORDER LIST @${BU} rows (${rows.length}): ${JSON.stringify(rows.slice(0, 5))}`);
  const hit = rows.find((r) => r.includes(ORDER_NO));
  console.log(`ORDER ${ORDER_NO}: ${hit || '(not listed)'}`);
});
