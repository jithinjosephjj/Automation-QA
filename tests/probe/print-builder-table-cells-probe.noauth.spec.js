const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): Print Builder table CELLS. New Template -> TT ->
 * drag Table onto the page -> Table Settings: Table Type "Data Table",
 * row dataset = first option ending in "Header" else containing "Item" else
 * first, Show Header off, Column 10 / Row 5 -> close -> dumps the table
 * element markup -> clicks cell 1, presses Shift+#, dumps what opens, picks
 * an entry, dumps the cell. Also lists ALL transaction types (panel scrolled
 * from the top). Nothing is saved.
 * Run: TT="Metal Inward" npx playwright test tests/probe/print-builder-table-cells-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
const FORM = 'form.table-settings-form';

test('PROBE print builder table cells', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(600_000);
  const tt = process.env.TT || 'Metal Inward';
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.newTemplate();

  // all transaction types: open the panel, scroll from the top
  const select = printBuilder.transactionTypeSelect();
  await select.locator('.ng-select-container').click();
  await page.waitForTimeout(1_000);
  const panelItems = page.locator('.ng-dropdown-panel .ng-dropdown-panel-items').first();
  await panelItems.evaluate((p) => { p.scrollTop = 0; });
  const all = [];
  for (let i = 0; i < 60; i++) {
    const seen = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
    for (const s of seen) if (!all.includes(s)) all.push(s);
    const done = await panelItems.evaluate((p) => { const before = p.scrollTop; p.scrollTop += 200; return p.scrollTop === before; });
    await page.waitForTimeout(250);
    if (done) break;
  }
  await page.keyboard.press('Escape');
  console.log(`TRANSACTION TYPES (${all.length}): ${JSON.stringify(all)}`);
  await printBuilder.pickTransactionType(tt);

  // drag Table onto the page
  const tableBtn = page.locator('button.pb-insert-btn').filter({ hasText: /^\s*Table\s*$/ }).locator('visible=true').first();
  const hint = page.getByText('Add elements from the left panel').first();
  const box = await hint.boundingBox().catch(() => null) || await page.locator('.builder-canvas-main').boundingBox();
  const sb = await tableBtn.boundingBox();
  await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
  await page.mouse.down();
  await page.mouse.move(sb.x + 60, sb.y, { steps: 5 });
  await page.mouse.move(box.x + box.width / 2, box.y - 150, { steps: 15 });
  await page.mouse.move(box.x + box.width / 2 + 5, box.y - 145, { steps: 5 });
  await page.mouse.up();
  await page.waitForTimeout(2_500);
  const form = page.locator(FORM).locator('visible=true').first();
  console.log(`settings form visible: ${await form.isVisible().catch(() => false)}`);

  // Table Type
  const tableType = form.locator('ng-select[formcontrolname="tableType"]');
  await tableType.locator('.ng-select-container').click();
  await page.waitForTimeout(600);
  console.log(`tableType options: ${JSON.stringify(await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts())}`);
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*Data Table\s*$/ }).first().click();
  await page.waitForTimeout(1_000);
  console.log(`after Data Table: rows datasets ${await form.locator('ng-select[formcontrolname="dataset"]').count()}, visible ${await form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').count()}`);
  // dataset of row 1
  const ds = form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').first();
  await ds.locator('.ng-select-container').click();
  await page.waitForTimeout(800);
  const dsOpts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts()).map((t) => t.trim());
  console.log(`dataset options (${dsOpts.length}): ${JSON.stringify(dsOpts)}`);
  const want = dsOpts.find((o) => /header$/i.test(o)) || dsOpts.find((o) => /item/i.test(o)) || dsOpts[0];
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first().click();
  await page.waitForTimeout(1_000);
  console.log(`dataset picked: ${want}; row1 dataset now "${(await ds.locator('.ng-value').first().textContent().catch(() => '')) || ''}"`);
  // Show Header off
  const sh = form.locator('#showHeader');
  console.log(`showHeader checked before: ${await sh.isChecked()}`);
  if (await sh.isChecked()) { await sh.click({ force: true }); await page.waitForTimeout(400); }
  console.log(`showHeader checked after: ${await sh.isChecked()}`);
  // Column / Row
  const colInput = form.getByText(/^\s*Column\s*:?\s*$/).locator('xpath=following::input[1]');
  const rowInput = form.getByText(/^\s*Row\s*:?\s*$/).locator('xpath=following::input[1]');
  console.log(`Column input html: ${(await colInput.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 200)}`);
  await colInput.fill('10'); await colInput.press('Tab');
  console.log(`Row input disabled: ${await rowInput.isDisabled().catch(() => '?')} value ${await rowInput.inputValue().catch(() => '?')}`);
  // ROWS > Add once: what does a new row look like?
  const addRow = form.locator('button').filter({ hasText: /^\s*Add\s*$/ }).locator('visible=true').first();
  await addRow.click().catch((e) => console.log('Add click: ' + String(e).split('\n')[0]));
  await page.waitForTimeout(1_000);
  console.log(`after Add: row value ${await rowInput.inputValue().catch(() => '?')}; datasets ${JSON.stringify(await form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').evaluateAll((els) => els.map((e) => (e.querySelector('.ng-value') || {}).textContent || '')))}`);
  console.log(`ROWS section html: ${(await form.locator('ng-select[formcontrolname="dataset"]').first().evaluate((e) => e.parentElement.parentElement.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 1500)).catch(() => '?'))}`);
  await page.waitForTimeout(1_500);
  console.log(`after Column/Row: dataset selects visible ${await form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').count()}; datasets ${JSON.stringify(await form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').evaluateAll((els) => els.map((e) => (e.querySelector('.ng-value') || {}).textContent || '')))}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-table-settings-filled.png' });
  // row 2 dataset = the same
  const ds2 = form.locator('ng-select[formcontrolname="dataset"]').locator('visible=true').nth(1);
  await ds2.locator('.ng-select-container').click();
  await page.waitForTimeout(600);
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first().click();
  await page.waitForTimeout(800);
  // close: the header X
  const panel = form.locator('xpath=ancestor::*[contains(@class,"offcanvas") or contains(@class,"modal") or contains(@class,"drawer") or contains(@class,"settings-panel")][1]');
  console.log(`PANEL tag: ${await panel.evaluate((e) => `${e.tagName}.${e.className}`).catch(() => '?')}`);
  const header = page.getByText('Table Settings', { exact: true }).locator('visible=true').first().locator('xpath=ancestor::*[2]');
  console.log(`HEADER html: ${(await header.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 1200)}`);
  const closeBtn = header.locator('button, i, a, span[role=button], [class*="close"]').locator('visible=true').last();
  console.log(`CLOSE candidate: ${(await closeBtn.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 300)}`);
  await closeBtn.click().catch((e) => console.log(`close click: ${String(e).split('\n')[0]}`));
  await page.waitForTimeout(1_500);
  console.log(`settings form still visible: ${await form.isVisible().catch(() => false)}`);
  if (await form.isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(1_000); console.log(`after Escape still visible: ${await form.isVisible().catch(() => false)}`); }
  await page.screenshot({ path: 'test-results/screens/probe-prb-table-closed.png' });

  // the table element markup
  const markup = await page.evaluate(() => {
    const main = document.querySelector('.builder-canvas-main');
    const press = [...main.querySelectorAll('*')].filter((n) => n.children.length === 0 && /Press/.test(n.textContent || '') && n.offsetParent);
    const first = press[0];
    const host = first && (first.closest('[class*="element"]') || first.parentElement.parentElement.parentElement);
    return { pressCount: press.length, first: first ? first.outerHTML.slice(0, 400) : 'none', chain: first ? (() => { const c = []; let n = first; for (let i = 0; i < 6 && n; i++) { c.push(`${n.tagName}.${n.className.toString().slice(0, 50)}`); n = n.parentElement; } return c; })() : [], host: host ? host.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 2500) : '' };
  });
  console.log(`TABLE markup: ${JSON.stringify(markup, null, 1)}`);

  console.log(`CANVAS element hosts: ${JSON.stringify(await page.evaluate(() => [...document.querySelector('.builder-canvas-main').querySelectorAll('[class*="element"], table, [class*="cell"]')].filter((n) => n.offsetParent).slice(0, 8).map((n) => `${n.tagName}.${n.className.toString().slice(0, 60)} "${(n.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40)}"`)))}`);
  // cell 1: click, Shift+#
  const cell = page.locator('.builder-canvas-main').locator('td, th, [class*="cell"]').locator('visible=true').first();
  console.log(`CELL html: ${(await cell.evaluate((e) => e.outerHTML).catch(() => 'no cell')).slice(0, 500)}`);
  await cell.click();
  await page.waitForTimeout(800);
  const focused = () => page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.className.toString().slice(0, 60)}|editable=${a.isContentEditable}|${(a.value ?? a.textContent ?? '').slice(0, 40)}` : 'none'; });
  console.log(`FOCUSED after cell click: ${await focused()}`);
  const dumpOpen = async (label) => {
    const info = await page.evaluate(() => {
      const vis = (n) => !!n.offsetParent;
      const rect = (n) => n.getBoundingClientRect();
      return [...document.querySelectorAll('body *')].filter((n) => vis(n) && n.children.length >= 2 && !n.closest('.left-menu, .builder-canvas-main, app-topbar, .side-nav') && /list|menu|popup|suggest|dropdown|panel|picker|mention|column|field/i.test(n.className.toString()) && rect(n).width > 80 && rect(n).height > 40)
        .slice(-4).map((n) => `${n.tagName}.${n.className.toString().slice(0, 70)} @${Math.round(rect(n).left)},${Math.round(rect(n).top)}: ${n.innerText.replace(/\s+/g, ' ').trim().slice(0, 500)}`);
    });
    console.log(`${label}: ${JSON.stringify(info, null, 1)}`);
    return info;
  };
  await dumpOpen('after cell click (open panels)');
  await page.screenshot({ path: 'test-results/screens/probe-prb-cell-click.png' });
  await page.keyboard.press('Shift+#');
  await page.waitForTimeout(1_500);
  console.log(`FOCUSED after Shift+#: ${await focused()}`);
  let open = await dumpOpen('after Shift+#');
  await page.screenshot({ path: 'test-results/screens/probe-prb-cell-hash.png' });
  if (!open.length) {
    await page.keyboard.type('#');
    await page.waitForTimeout(1_500);
    open = await dumpOpen("after typing '#'");
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-hash2.png' });
  }
  if (!open.length) {
    await cell.dblclick();
    await page.waitForTimeout(800);
    console.log(`FOCUSED after dblclick: ${await focused()}`);
    await page.keyboard.press('Shift+#');
    await page.waitForTimeout(1_500);
    open = await dumpOpen('after dblclick + Shift+#');
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-hash3.png' });
  }
  console.log(`CELL html now: ${await cell.evaluate((c) => (c.closest('td') || c.parentElement).outerHTML.slice(0, 800)).catch(() => '?')}`);
  // pick the first entry of whatever list opened
  const entry = page.locator('li, .dropdown-item, .ng-option, [class*="item"]').locator('visible=true').filter({ hasNot: page.locator('.left-menu') }).filter({ hasText: /\S/ }).last();
  const list = page.locator('[class*="suggest"], [class*="mention"], [class*="picker"], .dropdown-menu.show, [class*="column-list"], [class*="field-list"]').locator('visible=true').last();
  if (await list.isVisible().catch(() => false)) {
    const items = list.locator('li, button, a, .item, div[class*="item"]').locator('visible=true');
    console.log(`LIST items (${await items.count()}): ${JSON.stringify((await items.allInnerTexts()).map((t) => t.trim()).slice(0, 40))}`);
    await items.first().click();
    await page.waitForTimeout(1_000);
    console.log(`CELL after pick: ${await cell.evaluate((c) => (c.closest('td') || c.parentElement).outerHTML.slice(0, 600)).catch(() => '?')}`);
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-picked.png' });
  } else {
    console.log(`no list matched; entry candidate: ${(await entry.innerText().catch(() => '?')).slice(0, 80)}`);
  }
});
