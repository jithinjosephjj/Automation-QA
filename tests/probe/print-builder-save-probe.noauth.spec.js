const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): Print Builder designer SAVE path. Rename via the
 * "more" menu, Transaction type Metal Inward, a Heading text element added
 * by click then by drag onto the page, Save Template; logs every non-GET
 * request/response, the toasts and the dashboard row afterwards.
 * SAVES one template named "PRB Probe <hhmm>".
 *
 * Run: npx playwright test tests/probe/print-builder-save-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */

const dialogs = async (page) => page.evaluate(() => {
  const vis = (n) => !!n.offsetParent;
  return [...document.querySelectorAll('.modal.show, .offcanvas.show, ngb-modal-window, .dropdown-menu.show, .p-dialog, .swal2-popup, [role=dialog]')].filter(vis).map((d) => ({
    text: d.innerText.replace(/\s+/g, ' ').trim().slice(0, 600),
    inputs: [...d.querySelectorAll('input, textarea')].filter(vis).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.name || i.className.slice(0, 30)}|${i.type}|${i.placeholder || ''}|${i.value}`),
    buttons: [...d.querySelectorAll('button')].filter(vis).map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim() || (b.querySelector('i') || {}).className || ''),
    html: d.outerHTML.slice(0, 1500),
  }));
});
const toasts = async (page) => page.evaluate(() => [...document.querySelectorAll('.toast-container, .toast, #toast-container, [class*="toast"], .alert')].filter((n) => !!n.offsetParent).map((n) => n.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));
const layers = async (page) => page.evaluate(() => (document.body.innerText.match(/LAYERS \((\d+)\)/) || [])[1] || '?');
const canvasInfo = async (page) => page.evaluate(() => {
  const main = document.querySelector('.builder-canvas-main');
  if (!main) return 'no .builder-canvas-main';
  const els = [...main.querySelectorAll('[class*="element"], [class*="item"], [class*="widget"], [contenteditable]')].filter((n) => !!n.offsetParent && !n.closest('.left-menu'));
  return { count: els.length, sample: els.slice(0, 5).map((e) => `${e.tagName}.${e.className.toString().slice(0, 60)}: ${(e.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60)}`) };
});

test('PROBE Print Builder save', async ({ loginPage, metalInward, page }) => {
  test.setTimeout(500_000);
  const name = `PRB Probe ${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
  page.on('response', async (r) => {
    const m = r.request().method();
    if (m === 'GET' || /KeepAlive|Translation|WithPagination/i.test(r.url())) return;
    const body = await r.text().catch(() => '');
    console.log(`NET ${m} ${r.status()} ${r.url()} req=${(r.request().postData() || '').slice(0, 1200)} resp=${body.slice(0, 600)}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  await page.locator('button').filter({ hasText: /New Template/ }).locator('visible=true').first().click({ timeout: 30_000 });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(4_000);

  // 1. Rename
  await page.locator('button:has(i.ri-more-2-fill)').locator('visible=true').first().click();
  await page.waitForTimeout(800);
  const rename = page.locator('button, a, .dropdown-item, li').filter({ hasText: /^\s*Rename\s*$/ }).locator('visible=true').first();
  console.log(`RENAME html: ${(await rename.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 300)}`);
  await rename.click();
  await page.waitForTimeout(1_200);
  console.log(`RENAME dialogs: ${JSON.stringify(await dialogs(page), null, 1)}`);
  const focused = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.id}|${a.className.slice(0, 60)}|${a.getAttribute('placeholder') || ''}|${a.value || ''}` : 'none'; });
  console.log(`FOCUSED after Rename: ${focused}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-rename.png' });
  const nameInput = page.locator('.modal.show input, ngb-modal-window input, [role=dialog] input, .swal2-popup input, .popover input, input[placeholder*="name" i]').locator('visible=true').first();
  if (await nameInput.isVisible().catch(() => false)) {
    await nameInput.fill(name);
  } else if (/INPUT/.test(focused)) {
    await page.keyboard.press('Control+A');
    await page.keyboard.type(name);
  } else {
    console.log('RENAME: no input found');
  }
  await page.waitForTimeout(500);
  console.log(`RENAME filled dialogs: ${JSON.stringify(await dialogs(page), null, 1)}`);
  const ok = page.locator('.modal.show button, ngb-modal-window button, [role=dialog] button, .swal2-popup button, .popover button').filter({ hasText: /Save|Ok|Confirm|Rename|Apply|Update/i }).locator('visible=true').last();
  if (await ok.isVisible().catch(() => false)) await ok.click(); else await page.keyboard.press('Enter');
  await page.waitForTimeout(1_500);
  console.log(`TITLE after rename: ${await page.evaluate(() => document.body.innerText.slice(0, 80).replace(/\s+/g, ' '))}`);
  console.log(`TOASTS after rename: ${JSON.stringify(await toasts(page))}`);

  // 2. Transaction type
  const tt = page.locator('ng-select').locator('visible=true').first();
  await tt.locator('.ng-select-container').click();
  await tt.locator('input[role="combobox"]').fill('Metal Inward');
  await page.waitForTimeout(1_000);
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*Metal Inward\s*$/ }).first().click();
  await page.waitForTimeout(2_000);

  // 3. Heading: click
  await page.locator('button').filter({ hasText: /^\s*Text\s*$/ }).locator('visible=true').first().click();
  await page.waitForTimeout(1_200);
  const heading = page.locator('button').filter({ hasText: /^\s*Heading\s*$/ }).locator('visible=true').first();
  console.log(`HEADING html: ${(await heading.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 300)}`);
  await heading.click();
  await page.waitForTimeout(2_000);
  console.log(`after Heading CLICK: layers ${await layers(page)} canvas ${JSON.stringify(await canvasInfo(page))} dialogs ${JSON.stringify((await dialogs(page)).map((d) => d.text))}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-heading-click.png' });
  // a sub-dialog / placement click on the canvas?
  const sheet = page.getByText('Add elements from the left panel').first();
  const sheetVisible = await sheet.isVisible().catch(() => false);
  if (sheetVisible) {
    const box = await sheet.boundingBox();
    console.log(`SHEET hint box ${JSON.stringify(box)}`);
    // drag Heading onto the page
    await heading.hover();
    await page.mouse.down();
    await page.mouse.move(box.x + 20, box.y - 200, { steps: 10 });
    await page.mouse.move(box.x + 40, box.y - 180, { steps: 10 });
    await page.mouse.up();
    await page.waitForTimeout(2_000);
    console.log(`after Heading DRAG (mouse): layers ${await layers(page)} canvas ${JSON.stringify(await canvasInfo(page))}`);
    if ((await layers(page)) === '0') {
      const target = page.locator('.builder-canvas-main').locator('[class*="page"], [class*="paper"], [class*="sheet"], [class*="canvas"]').locator('visible=true').last();
      console.log(`DRAG target html: ${(await target.evaluate((e) => e.outerHTML.slice(0, 300)).catch(() => '?'))}`);
      await heading.dragTo(target, { targetPosition: { x: 200, y: 150 } }).catch((e) => console.log(`dragTo failed: ${String(e).split('\n')[0]}`));
      await page.waitForTimeout(2_000);
      console.log(`after Heading dragTo: layers ${await layers(page)} canvas ${JSON.stringify(await canvasInfo(page))}`);
    }
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-heading-drag.png' });
  // the Layers tab
  await page.locator('button').filter({ hasText: /^\s*Layers\s*$/ }).locator('visible=true').first().click().catch(() => {});
  await page.waitForTimeout(800);
  console.log(`LAYERS panel: ${await page.evaluate(() => (document.body.innerText.match(/LAYERS \(\d+\)[\s\S]{0,300}/) || [''])[0].replace(/\s+/g, ' '))}`);
  console.log(`CANVAS page html: ${await page.evaluate(() => { const m = document.querySelector('.builder-canvas-main'); const c = m && [...m.querySelectorAll('*')].find((n) => /page|paper|sheet|canvas-page|design/i.test(n.className.toString()) && n.offsetWidth > 400); return c ? c.outerHTML.slice(0, 3000) : 'none'; })}`);

  // 4. Save Template
  await page.locator('button').filter({ hasText: /Save Template/ }).locator('visible=true').first().click();
  await page.waitForTimeout(4_000);
  console.log(`after Save: url ${page.url()} toasts ${JSON.stringify(await toasts(page))} dialogs ${JSON.stringify(await dialogs(page), null, 1)}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-saved.png' });
  const dlgInput = page.locator('.modal.show input, ngb-modal-window input, [role=dialog] input, .swal2-popup input').locator('visible=true').first();
  if (await dlgInput.isVisible().catch(() => false)) {
    await dlgInput.fill(name);
    await page.locator('.modal.show button, ngb-modal-window button, [role=dialog] button, .swal2-popup button').filter({ hasText: /Save|Ok|Confirm|Create/i }).locator('visible=true').last().click().catch(() => {});
    await page.waitForTimeout(4_000);
    console.log(`after save dialog: url ${page.url()} toasts ${JSON.stringify(await toasts(page))}`);
  }

  // 5. the dashboard
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  await page.getByPlaceholder('Search').first().fill('PRB Probe');
  await page.waitForTimeout(3_000);
  const rows = await page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => []);
  console.log(`DASHBOARD rows for "PRB Probe": ${JSON.stringify(rows.map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160)).slice(0, 6))}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-dashboard-after.png' });
});
