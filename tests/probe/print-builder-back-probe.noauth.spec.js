const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (04-12-2026): from the Print Builder designer, where does
 * the back arrow (ri-arrow-go-back-fill) lead, does a "leave?" prompt show,
 * and what does the Templates list (/invoice-dashboard/template-list?type=Template)
 * offer: New Template button, Create New Template card, search box, Edit per
 * card, and the list API. Nothing is saved.
 * Run: npx playwright test tests/probe/print-builder-back-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('PROBE designer back arrow + template list', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  page.on('dialog', async (d) => { console.log(`DIALOG ${d.type()}: ${d.message()}`); await d.dismiss().catch(() => {}); });
  page.on('response', async (r) => {
    if (/PrintTemplate\/(Get|Create|Update)/i.test(r.url()) && r.request().method() !== 'GET') console.log(`NET ${r.request().method()} ${r.status()} ${r.url().replace(/^.*\/sioniq\//, '')} req=${(r.request().postData() || '').slice(0, 300)}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.open();
  await printBuilder.newTemplate();
  console.log(`designer url ${page.url()}`);
  await printBuilder.pickTransactionType('ADP Closing');
  const back = page.locator('button:has(i.ri-arrow-go-back-fill)').locator('visible=true').first();
  console.log(`back html: ${(await back.evaluate((e) => e.outerHTML).catch(() => '?')).slice(0, 300)}`);
  await back.click();
  await page.waitForTimeout(3_000);
  console.log(`after back: url ${page.url()}`);
  const modal = page.locator('.modal.show, ngb-modal-window, .swal2-popup, [role=dialog]').locator('visible=true').first();
  if (await modal.isVisible().catch(() => false)) {
    console.log(`after back MODAL: ${(await modal.innerText()).replace(/\s+/g, ' ').slice(0, 400)} buttons ${JSON.stringify(await modal.locator('button').allInnerTexts())}`);
    await page.screenshot({ path: 'test-results/screens/probe-prb-back-modal.png' });
    const leave = modal.locator('button').filter({ hasText: /leave|discard|yes|ok|continue/i }).first();
    if (await leave.isVisible().catch(() => false)) { await leave.click(); await page.waitForTimeout(2_500); console.log(`after leave: url ${page.url()}`); }
  }
  await page.screenshot({ path: 'test-results/screens/probe-prb-after-back.png' });
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    return {
      url: location.pathname + location.search,
      buttons: [...document.querySelectorAll('button, a.btn')].filter(vis).map((b) => (b.textContent || '').replace(/\s+/g, ' ').trim() || b.getAttribute('title') || '').filter(Boolean).slice(0, 30),
      inputs: [...document.querySelectorAll('input')].filter(vis).map((i) => `${i.placeholder}|${i.className.slice(0, 40)}`),
      cards: [...document.querySelectorAll('[class*="card"]')].filter(vis).slice(0, 4).map((c) => `${c.className.toString().slice(0, 50)}: ${c.innerText.replace(/\s+/g, ' ').trim().slice(0, 80)}`),
    };
  });
  console.log(`AFTER BACK PAGE: ${JSON.stringify(info, null, 1)}`);

  // the Templates list page directly
  await page.goto('/invoice-dashboard/template-list?type=Template', { waitUntil: 'commit' });
  await printBuilder.waitForButton(/New Template/);
  await page.waitForTimeout(2_000);
  const list = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const card = [...document.querySelectorAll('*')].find((n) => n.children.length === 0 && /1203$/.test((n.textContent || '').trim()) && vis(n));
    let c = card; for (let i = 0; i < 6 && c && !c.querySelector('button'); i++) c = c.parentElement;
    return {
      url: location.pathname + location.search,
      search: [...document.querySelectorAll('input')].filter(vis).map((i) => `${i.placeholder}|${i.className.slice(0, 40)}`),
      createCard: (() => { const n = [...document.querySelectorAll('*')].find((x) => x.children.length === 0 && /Create New Template/.test(x.textContent || '') && vis(x)); return n ? n.parentElement.outerHTML.slice(0, 400) : 'none'; })(),
      card: c ? c.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg/>').slice(0, 1500) : 'no *1203 card',
    };
  });
  console.log(`TEMPLATE LIST: ${JSON.stringify(list, null, 1)}`);
  await page.screenshot({ path: 'test-results/screens/probe-prb-template-list.png' });
  // New Template from the list
  await page.locator('button').filter({ hasText: /New Template/ }).locator('visible=true').first().click();
  await page.waitForTimeout(3_000);
  console.log(`after New Template on the list: url ${page.url()}`);
  // and back once more, to see where the designer returns to when opened from the list
  await page.locator('button:has(i.ri-arrow-go-back-fill)').locator('visible=true').first().click().catch(() => {});
  await page.waitForTimeout(3_000);
  console.log(`after back (opened from the list): url ${page.url()}`);
});
