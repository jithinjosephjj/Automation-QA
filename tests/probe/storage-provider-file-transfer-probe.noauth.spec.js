const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only, 08-12-2026): Admin > Storage Provider -> Edit a record ->
// File Transfer Setup: list the file upload functionality types offered.
// Nothing is saved. Run:
//   npx playwright test tests/probe/storage-provider-file-transfer-probe.noauth.spec.js --project=no-auth --headed --reporter=line
test('PROBE storage provider file transfer setup', async ({ loginPage, metalInward, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn();
  const shot = (n) => page.screenshot({ path: `test-results/screens/probe-storage-${n}.png`, fullPage: true }).catch(() => {});

  const dump = async (label) => {
    await metalInward.waitForSpinner().catch(() => {});
    await page.waitForTimeout(3_000);
    const info = await page.evaluate(() => {
      const vis = (n) => !!n.offsetParent;
      const t = (n) => n.textContent.replace(/\s+/g, ' ').trim();
      const labelOf = (el) => { const l = el.closest('.form-group, .mb-3, [class*=col], div')?.querySelector('label'); return l ? t(l) : ''; };
      return {
        url: location.pathname,
        tabs: [...document.querySelectorAll('[role=tab], .nav-link')].filter(vis).map(t).filter(Boolean).slice(0, 30),
        headings: [...document.querySelectorAll('h3, h4, h5, h6, legend, .card-header')].filter(vis).map(t).filter(Boolean).slice(0, 30),
        headers: [...document.querySelectorAll('th')].filter(vis).map(t).filter(Boolean).slice(0, 25),
        rows: [...document.querySelectorAll('table tbody tr')].filter(vis).slice(0, 8).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 200)),
        selects: [...document.querySelectorAll('ng-select')].filter(vis).map((n) => `${(n.closest('[controlname]') || n).getAttribute('controlname') || n.getAttribute('formcontrolname') || '-'}[${labelOf(n)}]=${n.querySelector('.ng-value') ? t(n.querySelector('.ng-value')).replace(/×/g, '') : ''}`),
        nativeSelects: [...document.querySelectorAll('select')].filter(vis).map((s) => `${s.getAttribute('formcontrolname') || s.id}[${labelOf(s)}]: ${[...s.options].map((o) => o.text.trim()).join(' | ')}`),
        checks: [...document.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(vis).map((c) => `${labelOf(c) || c.id || c.name}${c.checked ? ' [x]' : ''}`),
        buttons: [...document.querySelectorAll('button, a.btn')].filter(vis).map((b) => t(b) || b.getAttribute('title') || b.getAttribute('ngbtooltip') || b.className.slice(0, 40)).filter(Boolean).slice(0, 40),
      };
    });
    console.log(`=== ${label}: ${JSON.stringify(info, null, 1)}`);
    return info;
  };

  await page.goto('/adm/view-storage-provider', { waitUntil: 'commit' }).catch(() => {});
  await dump('LIST');
  await shot('1-list');

  // edit the first record: a pencil / Edit control in the first row
  const row = page.locator('table tbody tr').locator('visible=true').first();
  const edit = row.locator('td[ptooltip="Click to edit"], [title*="Edit" i], [ngbtooltip*="Edit" i], button:has(i[class*="edit" i]), button:has(i[class*="pencil" i]), a:has(i[class*="edit" i]), i[class*="edit" i], i[class*="pencil" i]').first();
  if (await edit.count()) await edit.click();
  else {
    console.log(`ROW HTML: ${(await row.evaluate((e) => e.outerHTML).catch(() => '')).replace(/\s+/g, ' ').slice(0, 3000)}`);
    await row.click();
  }
  await dump('EDIT OPEN');
  await shot('2-edit');

  const fts = page.getByText(/File Transfer Setup/i).locator('visible=true').first();
  if (await fts.count()) { await fts.click().catch(() => {}); }
  else console.log('no visible "File Transfer Setup" text');
  const info = await dump('FILE TRANSFER SETUP');
  await shot('3-file-transfer');

  // open every visible ng-select and list its options (Escape closes, nothing picked)
  const selects = page.locator('ng-select').locator('visible=true');
  const n = await selects.count();
  for (let i = 0; i < n; i++) {
    const s = selects.nth(i);
    await s.locator('.ng-select-container').click().catch(() => {});
    await page.waitForTimeout(1_500);
    const opts = await page.locator('ng-dropdown-panel .ng-option').allTextContents().catch(() => []);
    console.log(`OPTIONS ${info.selects[i] || i}: ${opts.map((o) => o.replace(/\s+/g, ' ').trim()).join(' | ')}`);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
  await shot('4-done');
});
