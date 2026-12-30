const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

/**
 * READ-ONLY probe (30-12-2026, saves nothing): run between TC-BRF-01 and
 * TC-BRF-02 - which Rate Fix tab offers an UNFIX bullion inward: the Bullion
 * tab (expected) and / or the Vendor tab with Sub Transaction Type UnFixInvoice.
 */
test('PROBE which rate fix tab offers the unfixed bullion inward', async ({ loginPage, rateFix, page }) => {
  test.setTimeout(600_000);
  const { inwardNo, vendor } = makeState('e2e-bullion-rate-fix-state.json').readState();
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  page.on('response', async (r) => {
    if (!/RateFix/i.test(r.url()) || /\.js|Translation|FixWithPagination/.test(r.url())) return;
    const b = await r.text().catch(() => '');
    console.log(`RESP ${r.status()} ${new URL(r.url()).pathname} body=${(r.request().postData() || '').slice(0, 300)} -> ${b.slice(0, 1500)}`);
  });
  console.log(`inward under test: ${inwardNo}`);
  const pending = await rateFix.pendingBullionInwards({ vendor });
  console.log(`BULLION TAB offers ${inwardNo}: ${pending.includes(inwardNo)} ${JSON.stringify(pending)}`);

  await rateFix.openRateFix(/^Vendor$/);
  await rateFix.clickVisibleAdd();
  await rateFix.pick('transactionSubType', 'UnFixInvoice');
  await rateFix.settle(2_000);
  await rateFix.pick('vendor', vendor, { search: true });
  await rateFix.settle(2_000);
  await rateFix.pick('groupCategory', 'Gold', { exact: true });
  await rateFix.settle(3_000);
  const selects = await page.locator('sioniq-ng-select').locator('visible=true').evaluateAll((n) => n.map((x) => x.getAttribute('controlname')));
  console.log(`VENDOR TAB selects ${JSON.stringify(selects)}`);
  const ctl = selects.find((c) => /rc|invoice|receipt/i.test(c || ''));
  if (ctl) {
    await rateFix.select(ctl).locator('.ng-select-container').click();
    await page.waitForTimeout(4_000);
    const o = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
    console.log(`VENDOR TAB ${ctl} offers ${inwardNo}: ${o.includes(inwardNo)} ${JSON.stringify(o)}`);
  }
});
