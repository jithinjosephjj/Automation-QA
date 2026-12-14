const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

// PROBE (read-only, nothing saved): Transfer Out / Transfer In (/sls/view-transfer)
// for a RETAIL REPAIR (11-12-2026, user: transfer the repair Kakkanad -> Cochin
// before the issue and back after the worker receipt). Lists the Transaction
// Mode options, then with a repair-like mode the grid columns / rows.
// PROBE_BU = login unit (default SIONIQ_BU), PROBE_DEST = destination.
test('PROBE repair transfer out / in', async ({ loginPage, transfers: t, page }) => {
  test.setTimeout(600_000);
  const { repairNo } = makeState('e2e-retail-repair-state.json').readState();
  await loginPage.ensureLoggedIn(process.env.PROBE_BU ? { bu: process.env.PROBE_BU } : {});
  const dest = process.env.PROBE_DEST || 'Cochin';
  page.on('response', async (r) => {
    if (r.request().method() === 'GET' || !/Transfer/i.test(r.url()) || /KeepAlive/.test(r.url())) return;
    console.log(`API ${r.status()} ${r.url().replace(/^https?:[/][/][^/]+/, '')} req=${(r.request().postData() || '').slice(0, 200)} res=${(await r.text().catch(() => '')).slice(0, 400)}`);
  });
  const optionsOf = async (label) => {
    await t.closePanel();
    await t.selectByLabel(label).locator('.ng-select-container').first().click({ timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(1_500);
    const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((s) => s.trim());
    console.log(`  ${label}: ${JSON.stringify(opts.slice(0, 25))}`);
    await t.closePanel();
    return opts;
  };
  const labels = async (what) => console.log(`${what} labels: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('label')].filter((n) => n.offsetParent).map((n) => n.textContent.trim()).filter(Boolean)))}`);
  const grid = async (what) => {
    const g = page.locator('table').locator('visible=true').last();
    const headers = (await g.locator('thead th').allInnerTexts().catch(() => [])).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rows = (await g.locator('tbody tr').allInnerTexts().catch(() => [])).map((s) => s.replace(/\s+/g, ' ').trim());
    console.log(`${what} grid: ${JSON.stringify(headers.slice(0, 16))} rows ${JSON.stringify(rows.slice(0, 5))}`);
  };

  for (const tab of ['Transfer Out', 'Transfer In']) {
    await t.open();
    await t.openTab(tab);
    await t.addBtn.click({ timeout: 30_000 });
    await t.settle(2_500);
    await labels(tab);
    if (tab === 'Transfer Out') {
      await optionsOf('Transfer Mode');
      await t.pickByLabelText('Transfer Mode', /^\s*Confirmed\s*$/).catch((e) => console.log(String(e)));
      await optionsOf('Destination Business Unit');
      await t.pickByLabelText('Destination Business Unit', new RegExp(dest)).catch((e) => console.log(String(e)));
    } else {
      await optionsOf('From Business Unit');
      await t.pickByLabelText('From Business Unit', new RegExp(process.env.PROBE_FROM || 'Kakkanad')).catch((e) => console.log(String(e)));
    }
    const modes = await optionsOf('Transaction Mode');
    const repairMode = modes.find((m) => /repair/i.test(m));
    console.log(`${tab}: repair mode = ${repairMode || '(none)'}`);
    if (repairMode) {
      await t.pickByLabelText('Transaction Mode', new RegExp(`^\\s*${repairMode}\\s*$`));
      await t.settle(3_000);
      await labels(`${tab} after ${repairMode}`);
      for (const l of ['Item Type', 'Group Category', 'Business Type', 'Repair Type', 'Transfer Out ID']) {
        if (await t.selectByLabel(l).count()) await optionsOf(l);
      }
      await grid(`${tab} ${repairMode}`);
      if (repairNo) console.log(`our repair ${repairNo} on the page: ${await page.getByText(new RegExp(repairNo.replace(/^[A-Za-z]+-/, ''))).count()}`);
    }
  }
});
