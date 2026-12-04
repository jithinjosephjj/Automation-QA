const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): the Print Builder DESIGNER (New Template on
 * /invoice-dashboard -> /custom-print-template-builder/<guid>). Learns how the
 * template is named, what the "more" menu / Page Setup / Data tab hold, how
 * an Insert > Text element lands on the canvas, picks a Transaction type and
 * presses Save Template while logging every non-GET request + response.
 * SAVES one template named "PRB Probe <hhmm>".
 *
 * Run: npx playwright test tests/probe/print-builder-designer-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */

const dump = async (page, label, scope = 'body') => {
  const info = await page.evaluate((sel) => {
    const root = document.querySelector(sel) || document.body;
    const vis = (n) => !!n.offsetParent;
    const txt = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim();
    return {
      url: location.pathname,
      inputs: [...root.querySelectorAll('input, textarea, [contenteditable=true]')].filter(vis).map((i) => `${i.tagName}|${i.getAttribute('formcontrolname') || i.id || i.name || i.className.slice(0, 40)}|${i.type || ''}|${i.placeholder || ''}|${i.type === 'checkbox' ? i.checked : (i.value ?? txt(i))}${i.disabled ? '|disabled' : ''}`),
      selects: [...root.querySelectorAll('ng-select, select')].filter(vis).map((s) => `${s.tagName}|${s.getAttribute('formcontrolname') || s.id || s.className.slice(0, 40)}|${s.tagName === 'SELECT' ? [...s.options].map((o) => o.text.trim()).join('/') : (s.querySelector('.ng-value') ? txt(s.querySelector('.ng-value')) : '')}`),
      buttons: [...root.querySelectorAll('button, a.btn, [role=button], .dropdown-item')].filter(vis).map((b) => txt(b) || b.getAttribute('title') || b.getAttribute('aria-label') || (b.querySelector('i') || {}).className || '').filter(Boolean),
      dialogs: [...document.querySelectorAll('.modal.show, .offcanvas.show, ngb-modal-window, .dropdown-menu.show, .p-dialog, .swal2-popup')].filter(vis).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 800)),
      text: root.innerText.replace(/\s+/g, ' ').trim().slice(0, 1200),
    };
  }, scope);
  console.log(`=== ${label}: ${JSON.stringify(info, null, 1)}`);
  return info;
};

test('PROBE Print Builder designer', async ({ loginPage, metalInward, page }) => {
  test.setTimeout(500_000);
  const name = `PRB Probe ${new Date().toTimeString().slice(0, 5).replace(':', '')}`;
  page.on('response', async (r) => {
    const m = r.request().method();
    if (m === 'GET' || /KeepAlive|Translation/i.test(r.url())) return;
    const body = await r.text().catch(() => '');
    console.log(`NET ${m} ${r.status()} ${r.url()} req=${(r.request().postData() || '').slice(0, 400)} resp=${body.slice(0, 400)}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  await page.locator('button').filter({ hasText: /New Template/ }).locator('visible=true').first().click({ timeout: 30_000 });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(4_000);
  console.log(`DESIGNER url ${page.url()}`);

  // the title "Untitled Template": what element is it?
  const title = page.getByText('Untitled Template').first();
  console.log(`TITLE html: ${(await title.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 400)}`);
  console.log(`TITLE parent html: ${(await title.evaluate((e) => e.parentElement.outerHTML).catch(() => '?')).slice(0, 800)}`);
  await title.click().catch(() => {});
  await page.waitForTimeout(1_000);
  await dump(page, 'after title click');
  await page.screenshot({ path: 'test-results/screens/probe-prb-title-click.png' });
  // try typing a name when an input appeared
  const titleInput = page.locator('input').locator('visible=true').filter({ hasNot: page.locator('[placeholder*="Search"]') }).first();
  const focused = await page.evaluate(() => { const a = document.activeElement; return a ? `${a.tagName}|${a.id}|${a.className.slice(0, 60)}|${a.getAttribute('placeholder') || ''}|${a.isContentEditable}` : 'none'; });
  console.log(`FOCUSED after title click: ${focused}`);
  if (/INPUT|TEXTAREA|true$/.test(focused)) {
    await page.keyboard.press('Control+A');
    await page.keyboard.type(name);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1_000);
    console.log(`TITLE now: ${await page.locator('body').evaluate((b) => b.innerText.slice(0, 120))}`);
  }

  // the "more" menu beside the title
  const more = page.locator('button:has(i.ri-more-2-fill)').locator('visible=true').first();
  if (await more.isVisible().catch(() => false)) {
    await more.click();
    await page.waitForTimeout(1_000);
    await dump(page, 'MORE menu');
    await page.screenshot({ path: 'test-results/screens/probe-prb-more.png' });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }

  // Page Setup
  await page.locator('button').filter({ hasText: /^\s*Page Setup\s*$/ }).locator('visible=true').first().click().catch(() => {});
  await page.waitForTimeout(1_500);
  await dump(page, 'PAGE SETUP');
  await page.screenshot({ path: 'test-results/screens/probe-prb-page-setup.png' });
  await page.keyboard.press('Escape');
  await page.locator('.btn-close, button:has-text("Close"), button:has-text("Cancel")').locator('visible=true').last().click({ timeout: 2_000 }).catch(() => {});
  await page.waitForTimeout(800);

  // Transaction type (first ng-select of the right panel): type to filter, pick Metal Inward
  const tt = page.locator('ng-select').locator('visible=true').first();
  console.log(`TT html: ${(await tt.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 500)}`);
  await tt.locator('.ng-select-container').click();
  await page.waitForTimeout(800);
  const search = tt.locator('input[role="combobox"]');
  if (await search.count()) await search.fill('Metal');
  await page.waitForTimeout(1_200);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
  console.log(`TT options for "Metal": ${JSON.stringify(opts)}`);
  const want = page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*Metal Inward\s*$/ }).first();
  if (await want.isVisible().catch(() => false)) await want.click(); else await page.locator('.ng-dropdown-panel .ng-option').first().click().catch(() => page.keyboard.press('Escape'));
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  await dump(page, 'after Transaction type');
  await page.screenshot({ path: 'test-results/screens/probe-prb-tt.png' });

  // Data tab
  await page.locator('button').filter({ hasText: /^\s*Data\s*$/ }).locator('visible=true').first().click().catch(() => {});
  await page.waitForTimeout(2_000);
  await dump(page, 'DATA tab');
  await page.screenshot({ path: 'test-results/screens/probe-prb-data.png' });
  // Design / Layout tabs
  for (const t of ['Design', 'Layout', 'Insert']) {
    await page.locator('button').filter({ hasText: new RegExp(`^\\s*${t}\\s*$`) }).locator('visible=true').first().click().catch(() => {});
    await page.waitForTimeout(1_500);
    await dump(page, `${t} tab`);
  }

  // Insert > Text: what does the click do?
  const canvasBefore = await page.evaluate(() => document.querySelectorAll('canvas, svg, [class*="element"], [class*="canvas"] *').length);
  await page.locator('button').filter({ hasText: /^\s*Text\s*$/ }).locator('visible=true').first().click();
  await page.waitForTimeout(2_000);
  const canvasAfter = await page.evaluate(() => document.querySelectorAll('canvas, svg, [class*="element"], [class*="canvas"] *').length);
  console.log(`CANVAS nodes before ${canvasBefore} after ${canvasAfter}`);
  await dump(page, 'after Insert Text');
  await page.screenshot({ path: 'test-results/screens/probe-prb-text.png' });
  console.log(`CANVAS html: ${(await page.evaluate(() => { const c = document.querySelector('[class*="canvas"], [class*="paper"], [class*="page-area"], [class*="design-area"]'); return c ? c.outerHTML.slice(0, 2500) : 'no canvas'; }))}`);
  // Layers panel
  await page.locator('button').filter({ hasText: /^\s*Layers\s*$/ }).locator('visible=true').first().click().catch(() => {});
  await page.waitForTimeout(1_000);
  await dump(page, 'LAYERS');

  // Save Template
  await page.locator('button').filter({ hasText: /Save Template/ }).locator('visible=true').first().click();
  await page.waitForTimeout(3_000);
  await dump(page, 'after Save Template');
  await page.screenshot({ path: 'test-results/screens/probe-prb-save.png' });
  // a save dialog asking for the name?
  const dlgInput = page.locator('.modal.show input, ngb-modal-window input, .offcanvas.show input, .swal2-popup input').locator('visible=true').first();
  if (await dlgInput.isVisible().catch(() => false)) {
    await dlgInput.fill(name);
    await page.waitForTimeout(500);
    await dump(page, 'save dialog filled');
    await page.locator('.modal.show button, ngb-modal-window button, .offcanvas.show button, .swal2-popup button').filter({ hasText: /Save|Ok|Confirm|Create/i }).locator('visible=true').last().click().catch(() => {});
    await page.waitForTimeout(4_000);
    await dump(page, 'after save dialog');
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-after-save.png' });
  console.log(`URL after save: ${page.url()}`);

  // back to the dashboard: is the new template listed?
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  await page.getByPlaceholder('Search').first().fill(name.split(' ')[1]);
  await page.waitForTimeout(2_500);
  const rows = await page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => []);
  console.log(`DASHBOARD rows for "${name}": ${JSON.stringify(rows.map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160)).slice(0, 6))}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-dashboard-after.png' });
});
