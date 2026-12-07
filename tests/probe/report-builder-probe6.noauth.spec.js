const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe 6 (07-12-2026): ReportBuilderPage against the live Analytics zones
 * (zone order after a drop), the Summary "Add Metric" modal and a saved
 * dashboard's View Mode. Saves nothing.
 */
test('PROBE 6 page object: analytics zones, add metric modal, view mode', async ({ loginPage, reportBuilder: rb, page }) => {
  test.setTimeout(900_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await rb.openBuilder('analytics');
  await rb.pickTransactionType('Account Receivable');
  await rb.pickDataset('Report Invoice Header');
  console.log('zones fresh', JSON.stringify(await rb.zones()));
  const rects = () => page.evaluate(() => [...document.querySelectorAll('.pt-dropzone, .drop-panel')].filter((z) => z.offsetParent).map((z) => { const r = z.getBoundingClientRect(); return `${z.className.slice(0, 40)} top ${Math.round(r.top)} left ${Math.round(r.left)} h ${Math.round(r.height)}`; }));
  console.log('rects fresh', JSON.stringify(await rects()));
  await rb.dragField('BusinessUnit', 0).catch((e) => console.log('X drop', String(e).split('\n')[0]));
  console.log('rects after X', JSON.stringify(await rects()));
  console.log('zones after X', JSON.stringify(await rb.zones()));
  console.log('chips 0 / 1 after X', JSON.stringify(await rb.zoneChips(0)), JSON.stringify(await rb.zoneChips(1)));
  await rb.dragField('ReceivedAmount', 1).catch((e) => console.log('Y drop', String(e).split('\n')[0]));
  console.log('rects after Y', JSON.stringify(await rects()));
  console.log('zones after Y', JSON.stringify(await rb.zones()));
  console.log('chips 0 / 1 after Y', JSON.stringify(await rb.zoneChips(0)), JSON.stringify(await rb.zoneChips(1)));
  console.log('chip fn', JSON.stringify(await rb.setChipFunction(1, 0, 'Sum')));

  // Summary saved report: Generate -> Add Metric modal -> tick ReceivedAmount -> Add
  await page.goto('/app-report-builder?type=summary&id=12a44f6a-fb04-42f2-9262-1bb375295f1f', { waitUntil: 'commit' });
  await rb.waitForBuilder();
  await page.waitForTimeout(3000);
  const gen = await rb.generate();
  console.log('reopened generate', gen.request, gen.status, JSON.stringify(gen.toasts));
  console.log('toggles before', JSON.stringify(await rb.cardWidgetToggles()));
  await page.evaluate(() => { const c = document.querySelector('.sr-kpi-card--add'); if (c) c.click(); });
  await page.waitForTimeout(1500);
  const modal = page.locator('.modal-content').locator('visible=true').first();
  console.log('modal', await modal.isVisible(), ((await modal.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 120));
  await modal.locator('input[type="text"]').first().fill('ReceivedAmount');
  await page.waitForTimeout(800);
  console.log('modal rows', await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); return [...m.querySelectorAll('.modal-body label, .modal-body div')].filter((e) => e.querySelector('input[type=checkbox]') && e.textContent.length < 40).map((e) => e.className.slice(0, 40) + ' :: ' + e.textContent.replace(/\s+/g, ' ').trim()); }));
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const cb = m.querySelector('.modal-body input[type=checkbox]'); cb.click(); });
  await page.waitForTimeout(500);
  console.log('modal buttons', await modal.locator('button').allInnerTexts());
  await modal.locator('button').filter({ hasText: /^\s*\+?\s*Add/ }).first().click();
  await page.waitForTimeout(4000);
  console.log('toggles after add', JSON.stringify(await rb.cardWidgetToggles()));
  console.log('kpi cards', await page.evaluate(() => [...document.querySelectorAll('.sr-kpi-card')].filter((e) => e.offsetParent).map((e) => e.className.slice(0, 50) + ' :: ' + e.textContent.replace(/\s+/g, ' ').trim().slice(0, 80))));
  console.log('kpi card html', await page.evaluate(() => { const c = [...document.querySelectorAll('.sr-kpi-card')].find((e) => e.offsetParent && !/--add/.test(e.className)); return c ? c.outerHTML.replace(/<!---->/g, '').slice(0, 1200) : null; }));
  await page.screenshot({ path: 'C:/Users/ADMIN/AppData/Local/Temp/claude/s/268422967230/scratchpad/rb6-kpi.png' });
  // tick the metric widget (keep the pre-filled name) but CANCEL
  const toggles = await rb.cardWidgetToggles();
  const metric = toggles.filter((t) => !/Breakdown/i.test(t.context)).pop();
  if (metric) {
    await page.locator('.sr-widget-toggle input[type="checkbox"]').nth(metric.index).click({ force: true });
    await page.waitForTimeout(1200);
    const dlg = page.locator('.modal-content').locator('visible=true').first();
    console.log('metric widget dialog', await dlg.isVisible(), await dlg.locator('input[type="text"]').first().inputValue().catch(() => ''));
    await dlg.locator('button').filter({ hasText: /Cancel/ }).first().click().catch(() => {});
  }

  // saved dashboard: open from the Saved tab, View Mode, Edit Design
  await rb.openDashboardBuilder();
  console.log('saved list', JSON.stringify(await rb.savedDashboards()));
  const canvas = await rb.openSavedDashboard('JOS Report Save Test 2026-12-07 - 2').catch((e) => String(e).split('\n')[0]);
  console.log('opened canvas', String(canvas).slice(0, 200));
  console.log('title', await page.evaluate(() => (document.querySelector('input.rb-rename-input, input[placeholder*="ashboard" i]') || {}).value));
  const view = await rb.viewMode();
  console.log('view', JSON.stringify({ url: view.url, changed: view.changed, empty: view.empty, text: view.text.slice(0, 300) }));
  console.log('after view URL', page.url(), 'buttons', await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).filter(Boolean).slice(0, 12)));
});
