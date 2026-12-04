const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (04-12-2026): reopen a saved Print Builder template
 * (NAME env, default "Metal Inward1203"), select its table and log the
 * Properties > TRANSFORM values + a screenshot (test-results/screens/
 * probe-prb-reopen-<name>.png). Nothing is saved.
 * Run: NAME="Metal Inward1203" npx playwright test tests/probe/print-builder-reopen-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('PROBE reopen a saved print template', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  const name = process.env.NAME || 'Metal Inward1203';
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.searchTemplate(name);
  await printBuilder.openTemplateFromDashboard(name);
  console.log(`title "${await printBuilder.templateTitle()}" transaction type "${await printBuilder.transactionTypeValue()}" layers ${await printBuilder.layerCount()}`);
  await page.locator('button').filter({ hasText: /^\s*Properties\s*$/ }).locator('visible=true').first().click().catch(() => {});
  console.log(`table shape ${JSON.stringify(await printBuilder.tableShape())}`);
  await printBuilder.cellInput(0, 0).click().catch(() => {});
  await page.waitForTimeout(800);
  const section = page.getByText(/^\s*TRANSFORM\s*$/i).locator('visible=true').first();
  console.log(`TRANSFORM visible: ${await section.isVisible().catch(() => false)}`);
  const vals = {};
  for (const l of ['X', 'Y', 'W', 'H', 'R°', 'Op']) {
    vals[l] = await section.locator(`xpath=following::*[self::label or self::span or self::div][normalize-space(.)="${l}"][1]/following::input[1]`).inputValue().catch(() => '?');
  }
  console.log(`TRANSFORM ${JSON.stringify(vals)}`);
  console.log(`cell values row 0: ${JSON.stringify(await page.locator('.builder-canvas-main td.cell-wrapper[rowindex="0"] input.cell-input').evaluateAll((els) => els.map((e) => e.value)))}`);
  console.log(`table box: ${JSON.stringify(await page.locator('.builder-canvas-main .table-element').first().boundingBox())}`);
  await page.screenshot({ path: `test-results/screens/probe-prb-reopen-${name.replace(/\W+/g, '_')}.png` });
});
