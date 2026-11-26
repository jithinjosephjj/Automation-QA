const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026): ChequeRequest/CreateChequeRequest answered
 * 501 "No currency is set for this business unit." with Prepare At = Cochin.
 * Dumps Finance > Setup > Currency (/fin/currency-setup) and the Business
 * Unit list, and the Cheque Request form's Prepare At options. Saves nothing.
 */
test('PROBE currency per business unit', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  const base = logisticsSales;
  page.on('response', async (r) => {
    if (!/Currency|Location/i.test(r.url()) || /KeepAlive|\.js/i.test(r.url())) return;
    console.log(`  RESP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${(await r.text().catch(() => '')).slice(0, 1500)}`);
  });
  for (const route of ['/fin/currency-setup', '/adm/view-location']) {
    await base.goto(route);
    await base.waitForIdle();
    await base.waitForSpinner().catch(() => {});
    await base.settle(3_000);
    const info = await page.evaluate(() => ({
      url: location.pathname,
      headers: [...document.querySelectorAll('th')].filter((h) => h.offsetParent).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 250)).slice(0, 15),
      text: document.body.innerText.replace(/\s+/g, ' ').replace(/^.*?Sioniq QA POWERED BY © 2026 /, '').slice(0, 1200),
    }));
    console.log(`${route}: ${JSON.stringify(info)}`);
    await page.screenshot({ path: `test-results/adhoc/probe-${route.replace(/\W+/g, '-')}.png`, fullPage: true });
  }
});
