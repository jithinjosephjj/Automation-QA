const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (30-11-2026): the EMA Report
 * (/app-reports-home/ema-scheme-report-standard). The page opens on "Select
 * filters to view the report"; the toolbar beside the From - To date bar
 * holds the filter drawer toggle, a green run button and a red refresh. Dumps
 * those buttons (title / aria-label / icon classes), presses the run one and
 * dumps the tiles, the summary grid and the report data request / response.
 */
test('PROBE EMA report toolbar and tiles', async ({ loginPage, emaEnrollment: base, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  page.on('request', (q) => { if (/EMASchemeReport/i.test(q.url()) && !/Dropdown|Options/i.test(q.url())) console.log(`  API ${q.method()} ${q.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${(q.postData() || '').slice(0, 900)}`); });
  page.on('response', async (r) => { if (/EMASchemeReport/i.test(r.url()) && !/Dropdown|Options/i.test(r.url())) console.log(`  RESP ${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${(await r.text().catch(() => '')).slice(0, 3000)}`); });

  await base.goto('/app-reports-home/ema-scheme-report-standard');
  await base.waitForIdle();
  await base.settle(6_000);
  const toolbar = await page.evaluate(() => {
    const bar = [...document.querySelectorAll('input')].find((i) => /\d{2}-\d{2}-\d{4} - \d{2}-\d{2}-\d{4}/.test(i.value));
    const box = bar ? bar.closest('div[class*=d-flex], div') : null;
    const scope = box ? box.parentElement.parentElement : document.body;
    return [...scope.querySelectorAll('button, a')].filter((b) => b.offsetParent).map((b) => ({ text: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 30), title: b.getAttribute('title') || b.getAttribute('aria-label') || b.getAttribute('ngbtooltip') || '', cls: (b.className || '').toString().slice(0, 80), icon: [...b.querySelectorAll('i, svg')].map((i) => (i.className || '').toString().slice(0, 60)).join('|') })).slice(0, 15);
  });
  console.log(`TOOLBAR: ${JSON.stringify(toolbar)}`);
  // run: the button titled view/run/apply, else the green (success) one, else the one right after the calendar
  const candidates = page.locator('button').locator('visible=true');
  let runBtn = page.locator('button[title*="View" i], button[aria-label*="View" i], button[ngbtooltip*="View" i], button[title*="Run" i], button[title*="Apply" i], button[title*="Load" i]').locator('visible=true').first();
  if (!(await runBtn.count())) runBtn = page.locator('button.btn-success, button[class*="success"]').locator('visible=true').first();
  console.log(`run button: ${await runBtn.count() ? await runBtn.evaluate((b) => `${b.outerHTML.slice(0, 200)}`) : 'none found'}`);
  if (await runBtn.count()) await runBtn.click({ timeout: 15_000 }).catch((e) => console.log(`run click: ${String(e).split('\n')[0]}`));
  await base.waitForIdle();
  await base.settle(8_000);
  void candidates;
  const info = await page.evaluate(() => ({
    tiles: [...document.querySelectorAll('.card, [class*=tile], [class*=kpi], [class*=stat], [class*=summary], [class*=metric]')].filter((n) => n.offsetParent).map((n) => n.innerText.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 200).slice(0, 24),
    headers: [...document.querySelectorAll('th')].filter((h) => h.offsetParent).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 40),
    rows: [...document.querySelectorAll('tbody tr')].filter((r) => r.offsetParent).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 6),
    text: document.body.innerText.replace(/\s+/g, ' ').replace(/^.*?EMA Report Standard/, 'EMA Report Standard').slice(0, 2000),
  }));
  console.log(`REPORT AFTER RUN: ${JSON.stringify(info)}`);
  await page.screenshot({ path: 'test-results/adhoc/probe-ema-report-run.png', fullPage: true });
});
