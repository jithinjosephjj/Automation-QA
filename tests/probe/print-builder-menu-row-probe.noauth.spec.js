const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (04-12-2026): the sidebar markup for Intelligence Engine >
 * Print Builder (menu-driven navigation) and the dashboard list row markup
 * for a template (Edit / Delete actions, search behaviour).
 * Run: npx playwright test tests/probe/print-builder-menu-row-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('PROBE print builder menu + row', async ({ loginPage, metalInward, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await page.goto('/', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  const menu = await page.evaluate(() => {
    const a = [...document.querySelectorAll('a')].find((n) => /^\s*Intelligence Engine\s*$/.test(n.textContent || ''));
    if (!a) return 'no Intelligence Engine anchor';
    const li = a.closest('li') || a.parentElement;
    return { anchor: a.outerHTML.slice(0, 500), visible: !!a.offsetParent, li: li.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 2500), sidebar: (a.closest('#sidebar-menu, .side-nav, .leftside-menu, .sidebar, nav') || {}).className };
  });
  console.log(`MENU: ${JSON.stringify(menu, null, 1)}`);
  const ie = page.locator('a').filter({ hasText: /^\s*Intelligence Engine\s*$/ }).locator('visible=true').first();
  console.log(`IE visible: ${await ie.isVisible().catch(() => false)}`);
  if (await ie.isVisible().catch(() => false)) {
    await ie.click();
    await page.waitForTimeout(1_200);
    const pb = page.locator('a').filter({ hasText: /^\s*Print Builder\s*$/ }).locator('visible=true').first();
    console.log(`PB visible after IE click: ${await pb.isVisible().catch(() => false)}`);
    await page.screenshot({ path: 'test-results/screens/probe-prb-menu.png' });
    if (await pb.isVisible().catch(() => false)) {
      await pb.click();
      await page.waitForTimeout(3_000);
      console.log(`after PB click url: ${page.url()}`);
    }
  }
  if (!/invoice-dashboard/.test(page.url())) await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await metalInward.waitForSpinner();
  await page.waitForTimeout(3_000);
  const searchBox = page.getByPlaceholder('Search').first();
  console.log(`SEARCH html: ${(await searchBox.evaluate((e) => e.outerHTML)).slice(0, 300)}`);
  const listResp = page.waitForResponse((r) => /GetPrintTemplateDtlsForPrintbuilderWithPagination/.test(r.url()), { timeout: 15_000 }).catch(() => null);
  await searchBox.fill('PRB Probe');
  const lr = await listResp;
  console.log(`SEARCH request fired: ${lr ? `${lr.status()} req=${lr.request().postData()}` : 'none in 15 s'}`);
  await page.waitForTimeout(2_000);
  const row = await page.evaluate(() => {
    const t = [...document.querySelectorAll('*')].filter((n) => n.children.length === 0 && /PRB Probe/.test(n.textContent || '') && n.offsetParent).pop();
    if (!t) return 'no PRB Probe text';
    let n = t; let depth = 0;
    while (n && depth < 8 && !n.querySelector('button, a[title], i.ri-pencil-line, i.ri-edit-line, i.ri-delete-bin-line, [title="Edit"]')) { n = n.parentElement; depth++; }
    return { text: t.outerHTML.slice(0, 300), row: n ? n.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 3000) : 'no row ancestor', tag: n && n.tagName };
  });
  console.log(`ROW: ${JSON.stringify(row, null, 1)}`);
  const listHead = await page.evaluate(() => { const h = [...document.querySelectorAll('*')].find((n) => n.children.length === 0 && /^\s*NAME\s*$/i.test(n.textContent || '') && n.offsetParent); return h ? h.parentElement.parentElement.outerHTML.slice(0, 1200) : 'no NAME header'; });
  console.log(`HEAD: ${listHead}`);
});
