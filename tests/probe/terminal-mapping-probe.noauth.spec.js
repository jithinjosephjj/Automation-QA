const os = require('os');
const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only unless PROBE_APPLY=1): Admin > Utilities > Day End > Terminal.
// Finds this machine's terminal row, opens its Edit panel and dumps the
// controls (cash counter / business unit selects, Update button) so the
// retail estimation chain can flip the terminal's cash counter between
// Cochin and Kakkanad. Cancels the panel at the end.
test('PROBE terminal cash counter mapping panel', async ({ loginPage, counterPage, page }) => {
  test.setTimeout(300_000);
  const host = process.env.TERMINAL_NAME || os.hostname();
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Cochin' });
  await counterPage.goto('/adm/dayend-setup');
  await counterPage.waitForIdle();
  await counterPage.settle(2_000);

  const dumpButtons = async (label) => {
    const btns = await page.evaluate(() => [...document.querySelectorAll('button, a[role=button]')].filter((b) => b.offsetParent).map((b) => ({
      text: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), title: b.getAttribute('title') || b.getAttribute('ngbtooltip') || '', icon: (b.querySelector('i') || {}).className || '', cls: (b.className || '').slice(0, 60),
    })));
    console.log(`${label} buttons: ${JSON.stringify(btns)}`);
  };
  const dumpFields = async (label) => {
    const f = await page.evaluate(() => {
      const vis = (el) => !!(el && el.offsetParent);
      const name = (el) => (el.closest('[controlname]') || el).getAttribute('controlname') || el.getAttribute('formcontrolname') || el.getAttribute('placeholder') || el.id || '-';
      return {
        selects: [...document.querySelectorAll('ng-select')].filter(vis).map((n) => `${name(n)}=${n.querySelector('.ng-value') ? [...n.querySelectorAll('.ng-value')].map((v) => v.textContent.trim()).join('|') : ''}`),
        inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).map((i) => `${name(i)}="${i.value}"${i.disabled || i.readOnly ? '(ro)' : ''}`),
        labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
        headings: [...document.querySelectorAll('h1,h2,h3,h4,h5,.offcanvas-title,.modal-title')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
      };
    });
    console.log(`${label} fields: ${JSON.stringify(f)}`);
  };

  // sub tabs: Day End | Day-End Checkpoint | Terminal | Cash Counter | Dayend Config
  const tabs = await page.locator('a, button, li, span').filter({ hasText: /^\s*Terminal\s*$/ }).locator('visible=true').allInnerTexts();
  console.log(`tab candidates: ${JSON.stringify(tabs)}`);
  await page.locator('a, button, li, span').filter({ hasText: /^\s*Terminal\s*$/ }).locator('visible=true').first().click({ timeout: 60_000 });
  await counterPage.waitForIdle();
  await counterPage.settle(2_000);
  await dumpButtons('TERMINAL toolbar');

  // 22 terminals over 2 pages: show 50 per page, then look for the host row
  const per = page.locator('select').filter({ has: page.locator('option[value="50"]') }).locator('visible=true').first();
  if (await per.count()) { await per.selectOption('50'); await counterPage.settle(2_500); }
  const search = page.locator('.table-responsive, app-datatable, .datatable').locator('input[placeholder*="Search" i]').locator('visible=true').first();
  console.log('grid search boxes: ' + (await page.locator('input[placeholder*="Search" i]').locator('visible=true').count()));
  if (await search.count()) { await search.fill(host); await search.press('Enter'); await counterPage.settle(2_500); }
  const headers = (await page.locator('th').locator('visible=true').allInnerTexts()).map((h) => h.replace(/ Sort Ascending.*$/, '').trim()).filter(Boolean);
  const rows = (await page.locator('tbody tr').locator('visible=true').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 200));
  console.log(`host ${host} - headers ${JSON.stringify(headers)}`);
  console.log(`rows (${rows.length}): ${JSON.stringify(rows)}`);

  const row = page.locator('tbody tr').filter({ hasText: host }).locator('visible=true').first();
  if (!(await row.count())) { console.log('NO ROW for this host'); return; }
  const cb = row.locator('input[type=checkbox], .form-check-input, td:first-child').first();
  await cb.click({ timeout: 15_000 });
  await counterPage.settle(1_500);
  await dumpButtons('after row tick');

  // the Edit control: a pencil icon in the toolbar, or inside the "..." menu
  let edit = page.locator('button:has(i[class*="edit"]), button:has(i[class*="pencil"]), button[title*="Edit" i], a[title*="Edit" i]').locator('visible=true').first();
  if (!(await edit.count())) {
    const more = page.locator('button.dropdown-toggle.table-button').locator('visible=true').first();
    if (await more.count()) { await more.click(); await counterPage.settle(1_000); const items = await page.locator('.dropdown-menu.show *, .dropdown-menu *').locator('visible=true').allInnerTexts(); console.log('... menu items: ' + JSON.stringify(items.map((t) => t.replace(/s+/g, ' ').trim()).filter(Boolean))); }
    edit = page.locator('button, a, li').filter({ hasText: /^\s*Edit\s*$/ }).locator('visible=true').first();
  }
  if (!(await edit.count())) { await row.dblclick(); console.log('no edit control - double-clicked the row'); } else await edit.click({ timeout: 15_000 });
  await counterPage.settle(2_500);
  await dumpFields('EDIT PANEL');
  await dumpButtons('EDIT PANEL');

  // what the Cash Counter select offers
  const cc = page.locator('xpath=//label[normalize-space(text())="Cash Counter"]/following::ng-select[1]').locator('visible=true').first();
  if (await cc.count()) {
    await cc.locator('.ng-select-container').click();
    await counterPage.settle(1_200);
    const opts = await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts();
    console.log(`Cash Counter options: ${JSON.stringify(opts.map((o) => o.trim()))}`);
    await page.keyboard.press('Escape');
  }
  const bu = page.locator('xpath=//label[normalize-space(text())="Business Unit"]/following::ng-select[1]').locator('visible=true').first();
  if (await bu.count()) {
    await bu.locator('.ng-select-container').click();
    await counterPage.settle(1_200);
    const opts = await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts();
    console.log(`Business Unit options: ${JSON.stringify(opts.map((o) => o.trim()))}`);
    await page.keyboard.press('Escape');
  }
  const cancel = page.getByRole('button', { name: /Cancel/ }).locator('visible=true').last();
  if (await cancel.count()) await cancel.click().catch(() => {});
});
