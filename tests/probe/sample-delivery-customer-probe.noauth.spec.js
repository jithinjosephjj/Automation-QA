const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only, never submits): Sample Delivery (/sls/app-sample-setup,
// "Sample Delivery" tab) - what the B2B Customer list offers, before and after
// the other selects, and which request feeds it.
test('PROBE sample delivery customer list', async ({ loginPage, sampleWorkflow, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: 'Cochin' });
  const sw = sampleWorkflow;
  page.on('response', async (r) => {
    if (!/customer|vendor|delivery|sample/i.test(r.url()) || /Translation|KeepAlive|MasterData/i.test(r.url())) return;
    const t = await r.text().catch(() => '');
    console.log(`NET ${r.request().method()} ${r.status()} ${r.url().replace(/^.*\/sioniq\//, '')} ${r.request().postData() ? 'sent ' + r.request().postData().slice(0, 200) : ''} -> ${t.slice(0, 300)}`);
  });
  await sw.openTab('/sls/app-sample-setup', 'Sample Delivery');
  await sw.clickVisibleAdd();
  await sw.settle(3_000);
  const opts = async (name) => {
    await sw.select(name).locator('.ng-select-container').click();
    await page.waitForTimeout(3_000);
    const o = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    console.log(`OPTIONS ${name}: ${JSON.stringify(o.slice(0, 30))}`);
    return o;
  };
  await opts('sampleRefType').catch((e) => console.log('sampleRefType: ' + e.message.split('\n')[0]));
  await opts('b2bCustomerID');
  await opts('masterDataValueID_JewelleryItemType');
  await sw.pick('masterDataValueID_JewelleryItemType', 'Metal', { exact: true }).catch((e) => console.log('item type: ' + e.message.split('\n')[0]));
  await sw.settle(2_500);
  await opts('b2bCustomerID');
  if (process.env.PROBE_SHOT) {
    // the open B2B Customer list, as the user sees it
    await sw.select('b2bCustomerID').locator('.ng-select-container').click();
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: process.env.PROBE_SHOT });
    console.log(`screenshot: ${process.env.PROBE_SHOT}`);
    await page.keyboard.press('Escape');
  }
  if (process.env.PROBE_SHOT_LIST) {
    // the Sample Registration list row of the received sample
    await sw.openTab('/sls/app-sample-setup', 'Sample Registration');
    await sw.settle(3_000);
    const search = page.getByRole('textbox', { name: /search/i }).locator('visible=true').first();
    if (process.env.PROBE_SAMPLE && await search.count()) { await search.fill(process.env.PROBE_SAMPLE); await search.press('Enter'); await sw.settle(2_500); }
    console.log('LIST ' + JSON.stringify((await page.locator('table tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).slice(0, 3)));
    await page.screenshot({ path: process.env.PROBE_SHOT_LIST });
    console.log(`screenshot: ${process.env.PROBE_SHOT_LIST}`);
  }
});
