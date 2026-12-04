const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): Print Builder table - column picks + save.
 * New Template -> TT -> drag Table -> Table Settings (Data Table, dataset,
 * Show Header off, Column 10, one row) -> close via the modal's own
 * btn-close -> cell (0,0): click input, Shift+#, dump the dataset-dropdown
 * markup/items/network, pick column 1 -> cell (0,1) pick column 2 -> rename
 * "PRB Table Probe <hhmm>" -> Save Template -> log the save body.
 * SAVES one template.
 * Run: TT="Metal Inward" npx playwright test tests/probe/print-builder-table-pick-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
const FORM = 'form.table-settings-form';

test('PROBE print builder table pick + save', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(600_000);
  const tt = process.env.TT || 'Metal Inward';
  page.on('response', async (r) => {
    if (r.request().method() === 'GET' && /KeepAlive|Translation|\.(js|css|png|svg|woff2?|ttf|ico)(\?|$)|Notification|ShortCut|GetPrintBuilderDtls|StyleProperty|MasterData|PaperSize|PrintVariable|DataSetConfigurations/i.test(r.url())) return;
    if (/CreatePrintTemplate|Column|Field|Dataset|DataSet/i.test(r.url())) console.log(`NET ${r.request().method()} ${r.status()} ${r.url().replace(/^.*\/sioniq\//, '')} resp=${(await r.text().catch(() => '')).slice(0, 800)}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.newTemplate();
  await printBuilder.pickTransactionType(tt);

  const tableBtn = page.locator('button.pb-insert-btn').filter({ hasText: /^\s*Table\s*$/ }).locator('visible=true').first();
  const hint = page.getByText('Add elements from the left panel').first();
  const box = await hint.boundingBox();
  const sb = await tableBtn.boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + 60, sb.y, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y - 150, { steps: 15 });
  await page.mouse.move(box.x + box.width / 2 + 5, box.y - 145, { steps: 5 });
  await page.mouse.up();
  const form = page.locator(FORM).locator('visible=true').first();
  await form.waitFor({ state: 'visible', timeout: 15_000 });
  const modal = form.locator('xpath=ancestor::div[contains(@class,"modal-content")][1]');
  console.log(`MODAL buttons: ${JSON.stringify(await modal.locator('button').locator('visible=true').evaluateAll((els) => els.map((e) => `${(e.textContent || '').trim() || (e.querySelector('i') || {}).className || ''}|${e.className.slice(0, 40)}|${e.getAttribute('aria-label') || ''}`)))}`);
  console.log(`MODAL btn-close count: ${await modal.locator('.btn-close').count()} html=${(await modal.locator('.btn-close').first().evaluate((e) => e.parentElement.outerHTML).catch(() => '?')).slice(0, 500)}`);

  await form.locator('ng-select[formcontrolname="tableType"] .ng-select-container').click();
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*Data Table\s*$/ }).first().click();
  await page.waitForTimeout(800);
  const ds = form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').first();
  await ds.locator('.ng-select-container').click();
  await page.waitForTimeout(600);
  const dsOpts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts()).map((t) => t.trim());
  const want = dsOpts.find((o) => /header$/i.test(o)) || dsOpts.find((o) => /item/i.test(o)) || dsOpts[0];
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first().click();
  await page.waitForTimeout(600);
  const sh = form.locator('#showHeader');
  if (await sh.isChecked()) await sh.click({ force: true });
  const colInput = form.getByText(/^\s*Column\s*:?\s*$/).locator('xpath=following::input[1]');
  await colInput.fill('10'); await colInput.press('Tab');
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'test-results/screens/probe-prb-pick-settings.png' });
  // close via the modal's own btn-close
  await modal.locator('.btn-close').first().click({ force: true });
  await page.waitForTimeout(1_200);
  console.log(`form visible after modal btn-close: ${await form.isVisible().catch(() => false)}`);
  if (await form.isVisible().catch(() => false)) {
    await page.mouse.click(1893, 26);
    await page.waitForTimeout(1_200);
    console.log(`form visible after clicking the X spot: ${await form.isVisible().catch(() => false)}`);
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-pick-closed.png' });

  const cellInput = (r, c) => page.locator(`.builder-canvas-main td.cell-wrapper[rowindex="${r}"][cellindex="${c}"] input.cell-input`).first();
  console.log(`cells: ${await page.locator('.builder-canvas-main td.cell-wrapper').count()} inputs: ${await page.locator('.builder-canvas-main td.cell-wrapper input.cell-input').count()}`);
  await cellInput(0, 0).click();
  await page.waitForTimeout(500);
  await page.keyboard.press('Shift+#');
  const dd = page.locator('.dataset-dropdown').locator('visible=true').first();
  await dd.waitFor({ state: 'visible', timeout: 10_000 });
  console.log(`DROPDOWN html: ${(await dd.evaluate((e) => e.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>'))).slice(0, 3000)}`);
  const items = dd.locator('li, .dropdown-item, .list-group-item, [class*="item"], button');
  console.log(`DROPDOWN items (${await items.count()}): ${JSON.stringify((await items.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).slice(0, 60))}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-pick-dropdown.png' });
  // type to filter?
  const search = dd.locator('input').first();
  if (await search.isVisible().catch(() => false)) {
    await search.fill('Receipt');
    await page.waitForTimeout(600);
    console.log(`after filter "Receipt": ${JSON.stringify((await items.allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim()).slice(0, 20))}`);
    await search.fill('');
    await page.waitForTimeout(400);
  }
  const first = items.filter({ hasText: /\S/ }).filter({ hasNotText: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first();
  console.log(`picking: "${(await first.innerText()).trim()}"`);
  await first.click();
  await page.waitForTimeout(800);
  console.log(`cell(0,0) value: "${await cellInput(0, 0).inputValue()}" td value attr: ${await page.locator('.builder-canvas-main td.cell-wrapper[rowindex="0"][cellindex="0"]').getAttribute('value')}`);
  console.log(`dropdown still visible: ${await dd.isVisible().catch(() => false)}`);
  // second cell
  await cellInput(0, 1).click();
  await page.waitForTimeout(400);
  await page.keyboard.press('Shift+#');
  await dd.waitFor({ state: 'visible', timeout: 10_000 });
  const second = items.filter({ hasText: /\S/ }).filter({ hasNotText: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).nth(1);
  console.log(`picking 2: "${(await second.innerText()).trim()}"`);
  await second.click();
  await page.waitForTimeout(800);
  console.log(`cell(0,1) value: "${await cellInput(0, 1).inputValue()}"`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-pick-cells.png' });

  const name = `PRB Table Probe ${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
  await printBuilder.rename(name);
  const saved = await printBuilder.saveTemplate();
  console.log(`SAVED: ${JSON.stringify(saved)}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-pick-saved.png' });
});
