const { test } = require('../../fixtures/test-fixtures');

/** READ-ONLY (03-12-2026): what the EMA report page shows for its KPI tiles after View (the tile scraper read "" for all six). */
test('PROBE ema report tiles', async ({ loginPage, emaReport, page }) => {
  test.setTimeout(240_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  const r = await emaReport.read();
  console.log(`READ: ${JSON.stringify({ ...r, tiles: r.tiles })}`);
  const text = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' '));
  const i = text.search(/Members in Scope|Opening Fund|New Enrollments|KPI|Fund Outstanding/i);
  console.log(`TEXT around tiles (${i}): ${text.slice(Math.max(0, i - 200), i + 900)}`);
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card, .kpi, [class*="kpi"], [class*="tile"], [class*="stat"]')].filter((n) => n.offsetParent).map((n) => n.innerText.replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 12));
  console.log(`CARDS: ${JSON.stringify(cards)}`);
  await page.screenshot({ path: 'test-results/screens/probe-ema-report-tiles.png', fullPage: true });
});
