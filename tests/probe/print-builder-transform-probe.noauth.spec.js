const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): the Properties > TRANSFORM markup of a selected table
 * (NAME env, default "Metal Inward1203"), then sets X/Y/W/H/R° from env
 * (TX/TY/TW/TH/TR) by the corrected locator, reads them back, screenshots
 * and SAVES the template when SAVE=1.
 * Run: NAME="Metal Inward1203" SAVE=1 npx playwright test tests/probe/print-builder-transform-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('PROBE transform markup + fix', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  const name = process.env.NAME || 'Metal Inward1203';
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.searchTemplate(name);
  await printBuilder.openTemplateFromDashboard(name);
  await printBuilder.cellInput(0, 0).click();
  await page.waitForTimeout(800);
  const section = page.getByText(/^\s*TRANSFORM\s*$/i).locator('visible=true').first();
  console.log(`TRANSFORM section html: ${(await section.evaluate((e) => e.parentElement.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>'))).slice(0, 3000)}`);
  const inputs = section.locator('xpath=following::input[position()<=6]');
  console.log(`first 6 inputs after TRANSFORM: ${JSON.stringify(await inputs.evaluateAll((els) => els.map((e) => `${e.type}|${e.className.slice(0, 30)}|${e.value}|prev=${(e.previousElementSibling || e.parentElement.previousElementSibling || {}).textContent || ''}`)))}`);
  const target = { X: process.env.TX || '88.795', Y: process.env.TY || '127.59', W: process.env.TW || '616.41', H: process.env.TH || '171', 'R°': process.env.TR || '0' };
  const out = await printBuilder.setTransform({ x: target.X, y: target.Y, w: target.W, h: target.H, r: target['R°'] });
  console.log(`set -> ${JSON.stringify(out)}`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: `test-results/screens/probe-prb-transform-${name.replace(/\W+/g, '_')}.png` });
  console.log(`table box: ${JSON.stringify(await page.locator('.builder-canvas-main .table-element').first().boundingBox())}`);
  if (process.env.SAVE === '1') {
    const saved = await printBuilder.saveTemplate();
    console.log(`SAVED: ${JSON.stringify(saved)}`);
  }
});
