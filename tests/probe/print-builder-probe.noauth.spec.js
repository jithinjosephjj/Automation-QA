const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (04-12-2026): Intelligence Engine > Print Builder.
 * Finds the sidebar link, opens the page, logs tabs / headers / rows /
 * buttons / selects (with options) / inputs, then opens the Add form (if
 * any) and logs it the same way, plus screenshots. Nothing is saved.
 *
 * Run: npx playwright test tests/probe/print-builder-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */

async function describe(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const txt = (n) => (n.textContent || '').replace(/\s+/g, ' ').trim();
    const labelOf = (el) => {
      const wrap = el.closest('sioniq-ng-select, sioniq-input, app-sioniq-input, .form-group, .col, .mb-3, .mb-2, div');
      const l = wrap && wrap.querySelector('label');
      return l ? txt(l) : '';
    };
    const selects = [...document.querySelectorAll('ng-select')].filter(vis).map((s) => {
      const wrap = s.closest('sioniq-ng-select');
      return `${labelOf(s)}|${s.getAttribute('formcontrolname') || (wrap && wrap.getAttribute('controlname')) || s.id || ''}|${s.querySelector('.ng-value') ? txt(s.querySelector('.ng-value')) : ''}|${s.classList.contains('ng-select-disabled') ? 'disabled' : ''}`;
    });
    const nativeSelects = [...document.querySelectorAll('select')].filter(vis).map((s) => `${labelOf(s)}|${s.getAttribute('formcontrolname') || s.id || s.name}|${[...s.options].map((o) => o.text.trim()).join('/')}`);
    const inputs = [...document.querySelectorAll('input:not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select'))
      .map((i) => `${labelOf(i)}|${i.getAttribute('formcontrolname') || i.id || i.name || ''}|${i.type}|${i.placeholder || ''}|${i.type === 'checkbox' || i.type === 'radio' ? i.checked : i.value}${i.disabled ? '|disabled' : ''}`);
    const buttons = [...document.querySelectorAll('button, a.btn')].filter(vis).map((b) => txt(b) || b.getAttribute('title') || b.getAttribute('aria-label') || (b.querySelector('i') || {}).className || '').filter(Boolean);
    const tabs = [...document.querySelectorAll('[role=tab], .nav-tabs .nav-link, .nav-pills .nav-link')].filter(vis).map(txt).filter(Boolean);
    const heads = [...document.querySelectorAll('thead th')].filter(vis).map((t) => txt(t).replace(/ Sort Ascending.*$/, ''));
    const rows = [...document.querySelectorAll('tbody tr')].filter(vis).slice(0, 6).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 200));
    const sections = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, .card-title, .section-title, legend, .page-title')].filter(vis).map(txt).filter(Boolean);
    const dialogs = [...document.querySelectorAll('.modal.show, .offcanvas.show, ngb-modal-window')].filter(vis).map((d) => d.innerText.replace(/\s+/g, ' ').trim().slice(0, 600));
    const iframes = [...document.querySelectorAll('iframe')].map((f) => f.src || f.id || 'iframe');
    const bodyText = document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 1500);
    return { url: location.pathname, tabs, sections, heads, rows, buttons, selects, nativeSelects, inputs, dialogs, iframes, bodyText };
  });
  console.log(`=== ${label}: ${JSON.stringify(info, null, 1)}`);
  return info;
}

async function optionsOf(page, index) {
  const sel = page.locator('ng-select').locator('visible=true').nth(index);
  await sel.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(1_500);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return opts;
}

test('PROBE Intelligence Engine > Print Builder', async ({ loginPage, metalInward, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });

  // 1. the sidebar: expand everything and list every link mentioning print / builder
  const links = await page.evaluate(async () => {
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    for (let pass = 0; pass < 8; pass++) {
      const tog = [...document.querySelectorAll('#sidebar-menu a,.side-nav a,.leftside-menu a,.sidebar a')]
        .filter((a) => { const h = a.getAttribute('href'); return (!h || h.includes('void')) && a.getAttribute('aria-expanded') !== 'true'; });
      if (!tog.length) break;
      for (const t of tog) { try { t.click(); } catch (e) { /* keep expanding */ } }
      await sleep(350);
    }
    const out = [];
    for (const a of document.querySelectorAll('a')) {
      const h = a.getAttribute('href');
      const t = (a.textContent || '').replace(/\s+/g, ' ').trim();
      // the parent menu chain (li > a text up the tree)
      const chain = [];
      let li = a.closest('li');
      while (li) { const pa = li.parentElement && li.parentElement.closest('li'); if (!pa) break; const pl = pa.querySelector(':scope > a'); if (pl) chain.unshift((pl.textContent || '').replace(/\s+/g, ' ').trim()); li = pa; }
      if (/print|builder|intelli/i.test(t) || /print|builder|invoice-dashboard/i.test(h || '')) out.push(`${chain.join(' > ')} > ${t} -> ${h}`);
    }
    return [...new Set(out)];
  });
  console.log(`MENU print/builder links:\n${links.join('\n')}`);

  const link = page.locator('a').filter({ hasText: /^\s*Print Builder\s*$/i }).locator('visible=true').first();
  if (await link.isVisible({ timeout: 3_000 }).catch(() => false)) {
    console.log(`Print Builder link href: ${await link.getAttribute('href')}`);
    await link.click();
  } else {
    console.log('Print Builder link not visible - going to /invoice-dashboard');
    await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  }
  await metalInward.waitForSpinner();
  await page.waitForTimeout(4_000);
  await page.screenshot({ path: 'test-results/screens/probe-print-builder-list.png' });
  const list = await describe(page, 'PRINT BUILDER page');
  for (let i = 0; i < list.selects.length; i++) console.log(`LIST OPTIONS[${i}] ${list.selects[i]}: ${JSON.stringify(await optionsOf(page, i))}`);

  // tabs, if any: visit each and describe
  for (const t of list.tabs) {
    const tab = page.locator('[role=tab], .nav-tabs .nav-link, .nav-pills .nav-link').filter({ hasText: new RegExp(`^\\s*${t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).locator('visible=true').first();
    await tab.click({ timeout: 10_000 }).catch(() => {});
    await metalInward.waitForSpinner();
    await page.waitForTimeout(2_500);
    await describe(page, `TAB ${t}`);
    await page.screenshot({ path: `test-results/screens/probe-print-builder-tab-${t.replace(/\W+/g, '_')}.png` });
  }

  // 1b. the Templates category in the left nav
  const templatesNav = page.locator('a, li, div, button').filter({ hasText: /^s*Templatess*d*s*$/ }).locator('visible=true').first();
  if (await templatesNav.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await templatesNav.click().catch(() => {});
    await metalInward.waitForSpinner();
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: 'test-results/screens/probe-print-builder-templates.png' });
    await describe(page, 'TEMPLATES category');
  }
  // the Settings button
  const settings = page.locator('button, a').filter({ hasText: /^s*Settingss*$/ }).locator('visible=true').first();
  if (await settings.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await settings.click().catch(() => {});
    await page.waitForTimeout(3_000);
    await page.screenshot({ path: 'test-results/screens/probe-print-builder-settings.png' });
    await describe(page, 'SETTINGS');
    await page.keyboard.press('Escape').catch(() => {});
    await page.locator('.btn-close').locator('visible=true').last().click({ timeout: 2_000 }).catch(() => {});
    await page.waitForTimeout(1_000);
  }

  // 2. the Add control
  const add = page.locator('button:has(i.ri-add-fill), button:has(i.ri-add-line), button, a.btn').filter({ hasText: /^\s*(Add|New|Create|\+)\s*(New|Template|Print)?\s*$/i }).locator('visible=true').first();
  const addIcon = page.locator('button:has(i.ri-add-fill), button:has(i.ri-add-line), button:has(i.mdi-plus), button[title*="Add" i], a[title*="Add" i]').locator('visible=true').first();
  let opened = false;
  for (const cand of [add, addIcon]) {
    if (await cand.isVisible({ timeout: 2_000 }).catch(() => false)) {
      console.log(`ADD control: "${((await cand.innerText().catch(() => '')) || '').trim()}" html=${(await cand.evaluate((e) => e.outerHTML).catch(() => '')).slice(0, 300)}`);
      await cand.click({ timeout: 30_000 });
      opened = true;
      break;
    }
  }
  if (!opened) console.log('NO Add control found on the Print Builder page');
  await metalInward.waitForSpinner();
  await page.waitForTimeout(4_000);
  await page.screenshot({ path: 'test-results/screens/probe-print-builder-add.png' });
  const form = await describe(page, 'PRINT BUILDER after Add');
  for (let i = 0; i < form.selects.length; i++) console.log(`FORM OPTIONS[${i}] ${form.selects[i]}: ${JSON.stringify(await optionsOf(page, i))}`);

  // 3. wizard steps / next buttons: click Next-like buttons up to 4 times, describing each
  for (let step = 1; step <= 4; step++) {
    const next = page.locator('button').filter({ hasText: /^\s*(Next|Continue|Proceed)\s*$/i }).locator('visible=true').last();
    if (!(await next.isVisible({ timeout: 2_000 }).catch(() => false))) break;
    await next.click().catch(() => {});
    await metalInward.waitForSpinner();
    await page.waitForTimeout(3_000);
    const f = await describe(page, `after Next ${step}`);
    for (let i = 0; i < f.selects.length; i++) console.log(`STEP${step} OPTIONS[${i}] ${f.selects[i]}: ${JSON.stringify(await optionsOf(page, i))}`);
    await page.screenshot({ path: `test-results/screens/probe-print-builder-step-${step}.png` });
  }
});
