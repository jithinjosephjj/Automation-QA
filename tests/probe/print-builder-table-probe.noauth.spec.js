const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): Print Builder designer - the TABLE element.
 * New Template -> Transaction type (TT env, default Metal Inward) -> Insert >
 * Table (click, else drag onto the page) -> dumps the Table Settings dialog
 * (every select with its options, checkboxes, rows), unticks Show Header,
 * closes it -> dumps the table cells on the page -> clicks the first cell,
 * presses Shift+# and dumps what opens -> picks the first entry. Also logs
 * the transaction-type list API body. Nothing is saved.
 *
 * Run: TT="Metal Inward" npx playwright test tests/probe/print-builder-table-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */

const dumpDialog = async (page, label) => {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const txt = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim();
    const roots = [...document.querySelectorAll('.modal.show, .offcanvas.show, ngb-modal-window, [role=dialog], .p-dialog, .drawer, [class*="settings"]')].filter(vis);
    const root = roots.sort((a, b) => b.innerText.length - a.innerText.length)[0];
    if (!root) return null;
    const labelOf = (el) => { const w = el.closest('.form-group, .col, .mb-2, .mb-3, .d-flex, div'); const l = w && w.querySelector('label'); return l ? txt(l) : ''; };
    return {
      tag: `${root.tagName}.${root.className.toString().slice(0, 80)}`,
      heading: txt(root.querySelector('h1,h2,h3,h4,h5,h6,.modal-title,.offcanvas-title') || root).slice(0, 80),
      selects: [...root.querySelectorAll('ng-select, select')].filter(vis).map((s, i) => `[${i}] ${labelOf(s)}|${s.getAttribute('formcontrolname') || s.id || s.getAttribute('placeholder') || ''}|${s.tagName === 'SELECT' ? [...s.options].map((o) => o.text.trim()).join('/') : (s.querySelector('.ng-value') ? txt(s.querySelector('.ng-value')) : (s.querySelector('.ng-placeholder') ? 'ph:' + txt(s.querySelector('.ng-placeholder')) : ''))}`),
      checks: [...root.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(vis).map((c) => `${c.id || c.name || ''}|${(c.closest('label') || c.parentElement).textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      inputs: [...root.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox])')].filter(vis).map((i) => `${labelOf(i)}|${i.id || i.name || i.placeholder || ''}=${i.value}`),
      buttons: [...root.querySelectorAll('button')].filter(vis).map((b) => txt(b) || b.getAttribute('title') || (b.querySelector('i') || {}).className || '').filter(Boolean),
      text: root.innerText.replace(/\s+/g, ' ').trim().slice(0, 1500),
    };
  });
  console.log(`=== ${label}: ${JSON.stringify(info, null, 1)}`);
  return info;
};

const optionsOfNth = async (page, root, index, filterText = '') => {
  const sel = page.locator(`${root} ng-select, ${root} select`).locator('visible=true').nth(index);
  if ((await sel.evaluate((e) => e.tagName).catch(() => '')) === 'SELECT') return (await sel.locator('option').allInnerTexts()).map((t) => t.trim());
  await sel.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  const search = sel.locator('input[role="combobox"]');
  if (filterText && await search.count()) await search.fill(filterText);
  await page.waitForTimeout(1_200);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return opts;
};

test('PROBE print builder table element', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(600_000);
  const tt = process.env.TT || 'Metal Inward';
  page.on('response', async (r) => {
    if (/TransactionTypeByDataType|GetDataContextByTransactionType|GetAllPrintDataSetConfigurationsByTransactionType|GetAllPrintVariable/i.test(r.url())) {
      const body = await r.text().catch(() => '');
      console.log(`NET ${r.status()} ${r.url().replace(/^.*\/sioniq\//, '')} resp=${body.slice(0, 3000)}`);
    }
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.newTemplate();
  await printBuilder.pickTransactionType(tt);

  // the full transaction type list via the ng-select panel (scrolls)
  const select = printBuilder.transactionTypeSelect();
  await select.locator('.ng-select-container').click();
  await page.waitForTimeout(1_000);
  const all = new Set();
  for (let i = 0; i < 30; i++) {
    const seen = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
    const before = all.size;
    seen.forEach((s) => all.add(s));
    await page.locator('.ng-dropdown-panel .ng-dropdown-panel-items, .ng-dropdown-panel .scrollable-content, .ng-dropdown-panel').first().evaluate((p) => { const s = p.querySelector('.ng-dropdown-panel-items') || p; s.scrollTop += 300; }).catch(() => {});
    await page.waitForTimeout(300);
    if (all.size === before && i > 3) break;
  }
  await page.keyboard.press('Escape');
  console.log(`TRANSACTION TYPES (${all.size}): ${JSON.stringify([...all])}`);

  // Insert > Table: click first
  const before = await page.locator('.builder-canvas-main table, .builder-canvas-main [class*="table-element"], .builder-canvas-main [class*="-element"]').locator('visible=true').count();
  const tableBtn = page.locator('button.pb-insert-btn').filter({ hasText: /^\s*Table\s*$/ }).locator('visible=true').first();
  await tableBtn.click();
  await page.waitForTimeout(2_000);
  let drawer = (await page.locator('button.pb-drawer-item').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.trim());
  console.log(`after Table click: drawer items ${JSON.stringify(drawer)}; dialog? ${!!(await dumpDialog(page, 'after Table click'))}`);
  let after = await page.locator('.builder-canvas-main table, .builder-canvas-main [class*="table-element"], .builder-canvas-main [class*="-element"]').locator('visible=true').count();
  console.log(`elements ${before} -> ${after}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-table-click.png' });
  if (drawer.length && after === before) {
    // a drawer opened: click its first entry
    await page.locator('button.pb-drawer-item').locator('visible=true').first().click();
    await page.waitForTimeout(2_000);
    after = await page.locator('.builder-canvas-main table, .builder-canvas-main [class*="-element"]').locator('visible=true').count();
    console.log(`after drawer entry click: elements ${after}`);
    await dumpDialog(page, 'after drawer entry click');
  }
  if (after === before) {
    // drag onto the page
    const hint = page.getByText('Add elements from the left panel').first();
    const box = await hint.boundingBox().catch(() => null) || await page.locator('.builder-canvas-main').boundingBox();
    console.log(`DRAG target ${JSON.stringify(box)}`);
    const src = (await tableBtn.isVisible().catch(() => false)) ? tableBtn : page.locator('button.pb-drawer-item').locator('visible=true').first();
    const sb = await src.boundingBox();
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height / 2);
    await page.mouse.down();
    await page.mouse.move(sb.x + 60, sb.y, { steps: 5 });
    await page.mouse.move(box.x + box.width / 2, box.y - 150, { steps: 15 });
    await page.mouse.move(box.x + box.width / 2 + 5, box.y - 145, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(2_500);
    after = await page.locator('.builder-canvas-main table, .builder-canvas-main [class*="-element"]').locator('visible=true').count();
    console.log(`after drag: elements ${after}`);
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-table-added.png' });
  const dlg = await dumpDialog(page, 'TABLE SETTINGS');
  if (dlg) {
    const root = '.modal.show, .offcanvas.show, ngb-modal-window, [role=dialog], .p-dialog, .drawer, [class*="settings"]';
    for (let i = 0; i < Math.min(dlg.selects.length, 8); i++) {
      console.log(`DLG OPTIONS ${dlg.selects[i]}: ${JSON.stringify((await optionsOfNth(page, root, i)).slice(0, 60))}`);
    }
    // Show Header: untick when ticked
    const sh = page.locator('label, div').filter({ hasText: /^\s*Show Header\s*$/ }).locator('visible=true').first();
    const shBox = page.locator('input[type=checkbox]').locator('visible=true').filter({ has: page.locator('xpath=.') }).first();
    console.log(`Show Header label html: ${(await sh.evaluate((e) => e.parentElement.outerHTML).catch(() => '?')).slice(0, 400)}`);
    await page.screenshot({ path: 'test-results/screens/probe-prb-table-settings.png' });
    // close
    const close = page.locator('.btn-close, button:has(i.ri-close-line), button[aria-label="Close"]').locator('visible=true').last();
    console.log(`close html: ${(await close.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 200)}`);
    await close.click().catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(1_500);
  } else {
    console.log('NO Table Settings dialog after the insert - looking for a settings control on the element');
    const el = page.locator('.builder-canvas-main table').locator('visible=true').first();
    if (await el.isVisible().catch(() => false)) { await el.dblclick(); await page.waitForTimeout(1_500); await dumpDialog(page, 'after dblclick'); }
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-table-canvas.png' });

  // the table on the page
  const tbl = await page.evaluate(() => {
    const main = document.querySelector('.builder-canvas-main');
    const t = main && main.querySelector('table');
    if (!t) return 'no <table> on the page';
    const host = t.closest('[class*="element"]') || t.parentElement;
    const cells = [...t.querySelectorAll('td, th')];
    return { host: host.outerHTML.slice(0, 600), rows: t.rows.length, cols: t.rows[0] ? t.rows[0].cells.length : 0, cell0: cells[0] ? cells[0].outerHTML.slice(0, 500) : '', cellTexts: cells.slice(0, 12).map((c) => (c.innerText || '').trim()) };
  });
  console.log(`TABLE on page: ${JSON.stringify(tbl, null, 1)}`);

  // click the first cell, Shift+#
  const cell = page.locator('.builder-canvas-main table td, .builder-canvas-main table th').locator('visible=true').first();
  if (await cell.isVisible().catch(() => false)) {
    await cell.click();
    await page.waitForTimeout(800);
    const focused = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.className.toString().slice(0, 60)}|editable=${a.isContentEditable}|${(a.value ?? a.textContent ?? '').slice(0, 40)}` : 'none'; });
    console.log(`FOCUSED after cell click: ${focused}`);
    await dumpDialog(page, 'after cell click');
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-click.png' });
    await page.keyboard.press('Shift+#');
    await page.waitForTimeout(1_500);
    const popup = await page.evaluate(() => {
      const vis = (n) => !!n.offsetParent;
      const cands = [...document.querySelectorAll('.dropdown-menu.show, .popover, [class*="suggest"], [class*="mention"], [class*="popup"], [class*="picker"], ul, .ng-dropdown-panel')].filter(vis).filter((n) => n.innerText.trim().length > 0 && !n.closest('.left-menu'));
      return cands.slice(-4).map((n) => `${n.tagName}.${n.className.toString().slice(0, 60)}: ${n.innerText.replace(/\s+/g, ' ').trim().slice(0, 400)}`);
    });
    console.log(`after Shift+#: ${JSON.stringify(popup, null, 1)}`);
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-hash.png' });
    const cellNow = await cell.evaluate((c) => c.outerHTML.slice(0, 800)).catch(() => '?');
    console.log(`CELL after Shift+#: ${cellNow}`);
    // try typing '#' as a character instead
    if (!popup.length) {
      await page.keyboard.type('#');
      await page.waitForTimeout(1_500);
      const p2 = await page.evaluate(() => [...document.querySelectorAll('*')].filter((n) => n.offsetParent && n.children.length > 2 && /list|menu|popup|suggest|dropdown|panel/i.test(n.className.toString()) && !n.closest('.left-menu') && n.getBoundingClientRect().top > 60).slice(-3).map((n) => `${n.tagName}.${n.className.toString().slice(0, 60)}: ${n.innerText.replace(/\s+/g, ' ').trim().slice(0, 400)}`));
      console.log(`after typing '#': ${JSON.stringify(p2, null, 1)}`);
      await page.screenshot({ path: 'test-results/screens/probe-prb-cell-hash2.png' });
    }
    // pick the first entry when a list opened
    const entry = page.locator('.dropdown-menu.show li, .dropdown-menu.show a, .dropdown-menu.show button, [class*="suggest"] li, [class*="mention"] li, [class*="picker"] li, .ng-dropdown-panel .ng-option').locator('visible=true').first();
    if (await entry.isVisible().catch(() => false)) {
      console.log(`FIRST ENTRY: ${await entry.innerText()}`);
      await entry.click();
      await page.waitForTimeout(1_000);
      console.log(`CELL after pick: ${await cell.evaluate((c) => c.outerHTML.slice(0, 600)).catch(() => '?')}`);
    }
    await page.screenshot({ path: 'test-results/screens/probe-prb-cell-picked.png' });
  }
});
