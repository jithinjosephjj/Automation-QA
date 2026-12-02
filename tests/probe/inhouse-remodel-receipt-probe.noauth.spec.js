const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (02-12-2026): the Inhouse Remodel (Bandini) RECEIPT menu
 * added under Inventory > Operations (user, 02-12). Fresh form login (the
 * session cache was cleared so the new menu shows), every /inv/ menu link,
 * the receipt route's tabs, its blank form with every select's options, and
 * what the Tag Wise selection reveals. Nothing is saved.
 */

async function describeForm(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const selects = [...document.querySelectorAll('ng-select')].filter(vis).map((s) => {
      const wrap = s.closest('sioniq-ng-select');
      const grp = s.closest('.form-group, .col, .col-md-3, .col-md-4, .col-lg-3, div');
      const lbl = (grp && grp.querySelector('label')) ? grp.querySelector('label').textContent.replace(/\s+/g, ' ').trim() : '';
      const val = s.querySelector('.ng-value') ? s.querySelector('.ng-value').textContent.replace(/\s+/g, ' ').trim() : '';
      return `${lbl}|${s.getAttribute('formcontrolname') || (wrap && wrap.getAttribute('controlname')) || ''}|${val}|${s.classList.contains('ng-select-disabled') ? 'disabled' : ''}`;
    });
    const inputs = [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select'))
      .map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type}=${i.value}${i.disabled ? ' (disabled)' : ''}`);
    const buttons = [...document.querySelectorAll('button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const heads = [...document.querySelectorAll('thead th')].filter(vis).map((t) => t.textContent.replace(/\s+/g, ' ').trim().replace(/ Sort Ascending.*$/, '')).filter(Boolean);
    const rows = [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 160)).slice(0, 5);
    const sections = [...document.querySelectorAll('h4, h5, h6, .card-title, .section-title, legend')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const labels = [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return { selects, inputs, buttons, heads, rows, sections, labels, url: location.pathname };
  });
  console.log(`FORM ${label}: ${JSON.stringify(info)}`);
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

async function pickOn(page, index, text) {
  const sel = page.locator('ng-select').locator('visible=true').nth(index);
  await sel.locator('.ng-select-container').click({ timeout: 5_000 });
  await page.waitForTimeout(1_200);
  await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).first().click();
  await page.waitForTimeout(2_500);
}

test('PROBE inhouse remodel receipt', async ({ loginPage, inhouseRemodel, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await page.waitForTimeout(3_000);

  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') })).filter((l) => l.href && l.href.startsWith('/')));
  console.log('ALL RECEIPT LINKS: ' + JSON.stringify([...new Set(links.filter((l) => /receipt|inhouse|bandini/i.test(l.text + ' ' + l.href)).map((l) => l.text + ' ' + l.href))]));
  const sidebarText = await page.evaluate(() => (document.querySelector('aside, app-sidebar, .sidebar, nav') || document.body).innerText.replace(/s+/g, ' ').trim().slice(0, 3000));
  console.log('SIDEBAR TEXT: ' + sidebarText);
  { await inhouseRemodel.goto('/inv/app-receipt-list'); await inhouseRemodel.waitForIdle(); await page.waitForTimeout(2500); console.log('RECEIPT LIST TABS NOW: ' + JSON.stringify((await page.getByRole('tab').allInnerTexts().catch(() => [])).map((t) => t.trim()))); }
  console.log(`INV MENU: ${JSON.stringify([...new Set(links.map((l) => l.text + ' ' + l.href))])}`);
  const hit = { text: 'Inhouse Remodel Receipt', href: '/inv/app-receipt-list' };
  if (!hit) { console.log('NO new receipt menu link found under /inv/'); return; }
  console.log(`RECEIPT ROUTE: ${hit.text} ${hit.href}`);

  await inhouseRemodel.goto(hit.href);
  await inhouseRemodel.waitForIdle();
  await page.waitForTimeout(2_500);
  const tabs = (await page.getByRole('tab').allInnerTexts().catch(() => [])).map((t) => t.trim());
  console.log(`RECEIPT TABS: ${JSON.stringify(tabs)}`);
  const tab = page.getByRole('tab', { name: /Inhouse Remodel Receipt|Bandini Receipt/i });
  if (await tab.count()) { await tab.first().click({ timeout: 60_000 }); await inhouseRemodel.waitForIdle(); await page.waitForTimeout(2_000); }
  await describeForm(page, 'receipt list');
  await inhouseRemodel.clickVisibleAdd();
  await page.screenshot({ path: 'test-results/screens/probe-inhouse-remodel-receipt-blank.png', fullPage: true });
  const form = await describeForm(page, 'receipt blank');
  const optionLists = [];
  for (let i = 0; i < form.selects.length; i++) { optionLists[i] = await optionsOf(page, i); console.log(`OPTIONS[${i}] ${form.selects[i]}: ${JSON.stringify(optionLists[i])}`); }

  // walk the header: first option of each empty select until a tag-wise choice shows up
  for (let i = 0; i < form.selects.length; i++) {
    const opts = optionLists[i];
    if (!opts.length || /No items found/i.test(opts[0])) continue;
    const want = opts.find((o) => /tag\s*wise|tag number/i.test(o)) || (opts.find((o) => /Noah/i.test(o))) || (opts.find((o) => /Resize/i.test(o))) || null;
    if (!want) continue;
    await pickOn(page, i, want);
    console.log(`PICKED "${want}" on select ${i}`);
    const f = await describeForm(page, `after ${want}`);
    for (let j = 0; j < f.selects.length; j++) if (!f.selects[j].split('|')[2]) console.log(`  OPTIONS[${j}] ${f.selects[j]}: ${JSON.stringify(await optionsOf(page, j))}`);
  }
  await page.screenshot({ path: 'test-results/screens/probe-inhouse-remodel-receipt-tagwise.png', fullPage: true });
});
