const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe 3 (07-12-2026): Summary (generated layout, breakdown widget, Add
 * Metric), Pivot generated, Analytics generate + drill click, the Dashboard
 * builder and Intellegence Insights. Saves nothing.
 * Run: npx playwright test tests/probe/report-builder-probe3.noauth.spec.js --project=no-auth --reporter=line
 */
const OUT = process.env.PROBE_OUT || path.join(__dirname, '..', '..', 'probe-out.txt');
const DIR = path.dirname(OUT);
const lines = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); lines.push(s); console.log(s.slice(0, 300)); };
const flush = () => fs.writeFileSync(OUT, lines.join('\n'));

async function dump(page, label) {
  const d = await page.evaluate(() => {
    const vis = (e) => !!e.offsetParent;
    const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
    const btns = [...document.querySelectorAll('button')].filter(vis).filter((b) => !/rb-color-swatch|rb-row-btn|delete-btn|rb-collapse-btn/.test(b.className)).map((b) => ({ t: txt(b).slice(0, 40), cls: (b.className || '').toString().slice(0, 70), i: [...b.querySelectorAll('i')].map((x) => x.className).join('|').slice(0, 50) }));
    const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter(vis).filter((c) => !c.closest('.field-item')).map((c) => ({ id: c.id, cls: c.className.slice(0, 40), checked: c.checked, ctx: txt(c.closest('label, .form-check, div') || { textContent: '' }).slice(0, 80), parent: (c.parentElement || {}).className?.toString().slice(0, 60) }));
    const zones = [...document.querySelectorAll('.pt-dropzone, .drop-panel')].filter(vis).map((z) => ({ cls: z.className.slice(0, 60), t: txt(z).slice(0, 100) }));
    const modal = [...document.querySelectorAll('.modal-content')].filter(vis).map((m) => ({ t: txt(m).slice(0, 300), btns: [...m.querySelectorAll('button')].map((b) => txt(b)) }));
    const toasts = [...document.querySelectorAll('.p-toast-message')].filter(vis).map((t) => txt(t).slice(0, 150));
    return { url: location.href, btns, cbs, zones, modal, toasts, text: txt(document.body).replace(/(ABC){3,}/g, 'ABC…').replace(/(123){3,}/g, '123…').slice(0, 3500) };
  });
  log(`\n===== ${label} =====`);
  for (const k of ['url', 'btns', 'cbs', 'zones', 'modal', 'toasts', 'text']) log(k.toUpperCase(), d[k]);
  flush();
}
const shot = (page, name) => page.screenshot({ path: path.join(DIR, `rb3-${name}.png`), fullPage: false }).catch(() => {});

const pickNg = async (page, fc, text) => {
  const sel = page.locator(`ng-select[formcontrolname="${fc}"]`).locator('visible=true').first();
  await sel.locator('.ng-select-container').click();
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async (t) => {
    const sq = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
    const panel = document.querySelector('.ng-dropdown-panel .ng-dropdown-panel-items');
    if (!panel) return 'no panel';
    for (let i = 0; i < 80; i++) {
      const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => sq(x.textContent) === sq(t));
      if (o) { o.click(); return 'clicked'; }
      const b = panel.scrollTop; panel.scrollTop += 200; await new Promise((r) => setTimeout(r, 120)); if (panel.scrollTop === b) break;
    }
    return 'missing';
  }, text);
  log(`pick ${fc} "${text}": ${r}`);
  await page.waitForTimeout(1500);
};
const waitFields = async (page) => {
  await page.locator('[draggable="true"]:not(.selected-item):not(.db-report-item)').first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(800);
  log('draggable classes', await page.evaluate(() => [...document.querySelectorAll('[draggable="true"]')].filter((e) => e.offsetParent).map((e) => e.className.toString().slice(0, 60)).filter((v, i, a) => a.indexOf(v) === i)));
  log('fields', await page.locator('[draggable="true"]:not(.selected-item):not(.db-report-item)').locator('visible=true').count());
};

const dragField = (page, field, zoneIndex, zoneSel = '.pt-dropzone, .drop-panel') => page.evaluate(({ field, zoneIndex, zoneSel }) => {
  const zones = [...document.querySelectorAll(zoneSel)].filter((z) => { const r = z.getBoundingClientRect(); return r.width > 0 && r.height > 0 && z.offsetParent; })
    .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.round(ra.top / 20) - Math.round(rb.top / 20) || ra.left - rb.left; });
  const nameOf = (it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : it.textContent).trim().replace(/s+(ABC|123)$/, ''); };
  const src = [...document.querySelectorAll('[draggable="true"]:not(.selected-item):not(.db-report-item)')].find((it) => it.offsetParent && nameOf(it) === field);
  const zoneEl = zones[zoneIndex];
  if (!src) return 'field not found: ' + field;
  if (!zoneEl) return 'zone missing ' + zoneIndex + ' of ' + zones.length;
  const dt = new DataTransfer(), sr = src.getBoundingClientRect(), tr = zoneEl.getBoundingClientRect();
  const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  fire(src, 'dragstart', sr.x + sr.width / 2, sr.y + sr.height / 2);
  ['dragenter', 'dragover', 'drop'].forEach((t) => fire(zoneEl, t, tr.x + tr.width / 2, tr.y + tr.height / 2));
  fire(src, 'dragend', tr.x + tr.width / 2, tr.y + tr.height / 2);
  return 'ok ' + field + ' -> zone ' + zoneIndex + ' (' + zoneEl.className.slice(0, 40) + ')';
}, { field, zoneIndex, zoneSel });

const clickBtn = (page, re) => page.evaluate((src) => { const r = new RegExp(src, 'i'); const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && r.test((x.textContent || '').trim())); if (!b) return 'no button ' + src; b.click(); return 'clicked ' + b.textContent.trim(); }, re.source);

const openBuilder = async (page, type) => {
  await page.goto(`/app-report-builder?type=${type}`, { waitUntil: 'commit' });
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await page.locator('ng-select[formcontrolname="transactionType"]').locator('visible=true').first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
};

test('PROBE 3 report builder extras', async ({ loginPage, page }) => {
  test.setTimeout(1_200_000);
  const apis = [];
  page.on('response', async (r) => {
    const u = r.url();
    if (!/\/sioniq\/(ReportManagement|Dashboard|Widget|Report|.*Dataset)/i.test(u)) return;
    const m = r.request().method();
    let body = '';
    if (m !== 'GET' && !/Dataset\//.test(u)) { try { body = (await r.text()).slice(0, 300); } catch { /* */ } }
    apis.push(`${m} ${r.status()} ${u.replace(/^.*\/sioniq\//, '')}${body ? `\n   RES ${body}` : ''}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });

  // ---------------- SUMMARY
  await openBuilder(page, 'summary');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await waitFields(page);
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'SUMMARY after drags');
  const zoneHtml = await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone')].filter((e) => e.offsetParent).map((e) => e.innerHTML.replace(/<!---->/g, '').slice(0, 1200)));
  log('SUMMARY zone html', zoneHtml);
  const sChip = page.locator('.pt-dropzone ng-select').locator('visible=true');
  log('summary chip selects', await sChip.count());
  if (await sChip.count()) {
    await sChip.last().locator('.ng-select-container').click();
    await page.waitForTimeout(1000);
    log('summarize function options', (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts()).map((t) => t.trim()));
    await page.evaluate(() => { const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => /^\s*Sum\s*$/i.test(x.textContent)); if (o) o.click(); });
    await page.waitForTimeout(800);
  }
  log(await clickBtn(page, /Click to Generate/));
  await page.waitForTimeout(7000);
  await dump(page, 'SUMMARY generated');
  await shot(page, 'sum-gen');
  const sumArea = await page.evaluate(() => { const el = [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length === 0 && /Breakdown by/i.test(e.textContent))[0]; let n = el; for (let i = 0; i < 6 && n; i++) { if (n.querySelector('input[type=checkbox]')) break; n = n.parentElement; } return { el: el ? el.outerHTML.slice(0, 300) : null, box: n ? n.outerHTML.replace(/<!---->/g, '').slice(0, 2500) : null }; });
  log('SUMMARY breakdown box', sumArea);
  log(await clickBtn(page, /Add Metric/));
  await page.waitForTimeout(5000);
  await dump(page, 'SUMMARY after Add Metric');
  await shot(page, 'sum-metric');
  const kpi = await page.evaluate(() => { const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.field-item') && c.id !== 'reportWidgetToggle'); return cbs.slice(0, 6).map((c) => { let n = c; for (let i = 0; i < 5 && n; i++) { if (/card|kpi|metric|widget|breakdown/i.test(n.className || '')) break; n = n.parentElement; } return (n || c.parentElement).outerHTML.replace(/<!---->/g, '').slice(0, 900); }); });
  log('SUMMARY checkbox containers', kpi);
  // tick a metric widget to see the dialog pre-fill
  const mcb = page.locator('input[type=checkbox]').locator('visible=true').filter({ hasNot: page.locator('.field-item') });
  const metricCb = await page.evaluate(() => { const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.field-item') && c.id !== 'reportWidgetToggle'); const c = cbs[cbs.length - 1]; if (!c) return 'none'; c.click(); return 'clicked last non-field checkbox in ' + (c.parentElement.className || '').toString().slice(0, 60); });
  log('metric checkbox', metricCb);
  await page.waitForTimeout(1500);
  await dump(page, 'SUMMARY after metric checkbox');
  await shot(page, 'sum-metric-dlg');
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const b = m && [...m.querySelectorAll('button')].find((x) => /Cancel/.test(x.textContent)); if (b) b.click(); });
  await page.waitForTimeout(800);

  // ---------------- PIVOT generated text
  await openBuilder(page, 'pivot');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await waitFields(page);
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'Month', 1, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 2, '.pt-dropzone'));
  await page.waitForTimeout(2500);
  await dump(page, 'PIVOT after drags');
  log(await clickBtn(page, /Click to Generate/));
  await page.waitForTimeout(7000);
  await dump(page, 'PIVOT generated');
  await shot(page, 'piv-gen');

  // ---------------- ANALYTICS
  await openBuilder(page, 'analytics');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await waitFields(page);
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS after drags');
  const chartBtns = await page.evaluate(() => [...document.querySelectorAll('.ar-chart-type-btn')].map((b) => `${b.textContent.trim()}:${b.className.slice(0, 80)}`));
  log('chart type buttons', chartBtns);
  log(await clickBtn(page, /^Line$/));
  await page.waitForTimeout(500);
  log('chart type buttons after Line', await page.evaluate(() => [...document.querySelectorAll('.ar-chart-type-btn')].map((b) => `${b.textContent.trim()}:${b.className.slice(0, 80)}`)));
  const sw = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^Drill Down$/i.test(e.textContent.trim())); let n = l; for (let i = 0; i < 4 && n; i++) { const c = n.querySelector && n.querySelector('input[type=checkbox]'); if (c) { const was = c.checked; if (!was) c.click(); return `switch was ${was}, now ${c.checked}; html ${n.outerHTML.replace(/<!---->/g, '').slice(0, 400)}`; } n = n.parentElement; } return 'no switch'; });
  log('drill down switch', sw);
  await page.waitForTimeout(800);
  log(await clickBtn(page, /Add Selected Field/));
  await page.waitForTimeout(1500);
  const dlgSearch = page.locator('.modal-content input[type=text]').locator('visible=true').first();
  await dlgSearch.fill('Month');
  await page.waitForTimeout(800);
  const rowHtml = await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const body = m.querySelector('.modal-body'); return body.innerHTML.replace(/<!---->/g, '').slice(0, 1500); });
  log('dd dialog body after search', rowHtml);
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const cb = m.querySelector('.modal-body input[type=checkbox]'); if (cb) cb.click(); });
  await page.waitForTimeout(500);
  log(await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const b = [...m.querySelectorAll('button')].find((x) => /^\s*Add/.test(x.textContent)); if (!b) return 'no Add'; b.click(); return 'clicked ' + b.textContent.trim(); }));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS after Add');
  const hier = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /Hierarchy Levels/i.test(e.textContent)); const box = l && l.parentElement.parentElement; return box ? box.outerHTML.replace(/<!---->/g, '').slice(0, 1500) : null; });
  log('hierarchy html', hier);
  log(await clickBtn(page, /Generate/));
  await page.waitForTimeout(8000);
  await dump(page, 'ANALYTICS generated');
  await shot(page, 'ana-gen');
  const chart = await page.evaluate(() => ({ apex: document.querySelectorAll('.apexcharts-canvas').length, series: [...document.querySelectorAll('.apexcharts-series')].map((s) => `${s.getAttribute('seriesName')}:${s.children.length}`), points: document.querySelectorAll('.apexcharts-bar-area, .apexcharts-marker, .apexcharts-pie-area, .apexcharts-area-series path').length, crumbs: [...document.querySelectorAll('[class*="breadcrumb"], [class*="crumb"], [class*="drill"]')].filter((e) => e.offsetParent).map((e) => `${e.className.toString().slice(0, 40)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 80)}`) }));
  log('ANALYTICS chart', chart);
  const pt = page.locator('.apexcharts-marker, .apexcharts-bar-area, .apexcharts-pie-area').first();
  if (await pt.count()) {
    await pt.click({ force: true }).catch((e) => log('point click failed', String(e).slice(0, 100)));
    await page.waitForTimeout(5000);
    await dump(page, 'ANALYTICS after drill click');
    await shot(page, 'ana-drill');
    log('after drill', await page.evaluate(() => ({ crumbs: [...document.querySelectorAll('[class*="breadcrumb"], [class*="crumb"], [class*="drill"]')].filter((e) => e.offsetParent).map((e) => `${e.className.toString().slice(0, 40)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 80)}`), xaxis: [...document.querySelectorAll('.apexcharts-xaxis-label, .apexcharts-pie-label, .apexcharts-datalabel-label')].map((t) => t.textContent.trim()).slice(0, 12) })));
    log(await clickBtn(page, /Reset/));
    await page.waitForTimeout(2500);
    log('after reset', await page.evaluate(() => ({ xaxis: [...document.querySelectorAll('.apexcharts-xaxis-label, .apexcharts-pie-label, .apexcharts-datalabel-label')].map((t) => t.textContent.trim()).slice(0, 12) })));
  } else {
    log('no chart points', await page.evaluate(() => [...document.querySelectorAll('.apexcharts-canvas *')].slice(0, 40).map((e) => e.className.baseVal || e.className).filter(Boolean).slice(0, 40)));
  }

  // ---------------- DASHBOARD builder
  await page.goto('/app-report-dashboard', { waitUntil: 'commit' });
  await page.locator('.rb-card--dashboard').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  const arrows = await page.evaluate(() => [...document.querySelectorAll('button.rb-oc-arrow')].map((b) => b.closest('.rb-card')?.className.slice(0, 40)));
  log('arrows', arrows);
  log('dashboard arrow', await page.evaluate(() => { const b = document.querySelector('button[aria-label="Create Dashboard report"]'); if (!b) return 'none'; b.click(); return 'clicked'; }));
  await page.waitForTimeout(6000);
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await dump(page, 'DASHBOARD BUILDER');
  await shot(page, 'db');
  const db = await page.evaluate(() => ({ itemCount: document.querySelectorAll('.db-report-item').length, items: [...document.querySelectorAll('.db-report-item')].slice(0, 3).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 500)), canvas: document.querySelector('.db-canvas') ? document.querySelector('.db-canvas').outerHTML.slice(0, 400) : null, sidebar: [...document.querySelectorAll('[class*="db-"]')].filter((e) => e.offsetParent).map((e) => e.className.toString().slice(0, 50)).filter((v, i, a) => a.indexOf(v) === i).slice(0, 60) }));
  log('DASHBOARD details', db);
  await page.evaluate(() => [...document.querySelectorAll('button, [role=button], .accordion-button')].filter((b) => b.offsetParent && /Tabular Reports|Summary Reports|Pivot Reports|Analytics Reports/i.test(b.textContent)).forEach((b) => b.click()));
  await page.waitForTimeout(1500);
  const groups = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length < 4 && /^(Tabular|Summary|Pivot|Analytics) Reports/.test((e.textContent || '').trim())).map((e) => `${e.tagName}.${e.className.toString().slice(0, 50)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)} | parent ${e.parentElement.className.toString().slice(0, 50)} | aria ${e.getAttribute('aria-expanded')}`));
  log('DASHBOARD groups', groups);
  const dbItems = await page.evaluate(() => [...document.querySelectorAll('.db-report-item')].map((e) => ({ name: (e.querySelector('.fw-semibold') || e).textContent.replace(/\s+/g, ' ').trim().slice(0, 80), vis: !!e.offsetParent, group: e.closest('[class*="group"], .accordion-item, [class*="section"]')?.querySelector('button, .accordion-button, [class*="title"], [class*="head"]')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40) })));
  log('DASHBOARD widgets listed', dbItems.length, dbItems);
  await shot(page, 'db-expanded');
  const drop = await page.evaluate(() => {
    const item = [...document.querySelectorAll('.db-report-item[draggable="true"]')].find((e) => e.offsetParent);
    const canvas = document.querySelector('.db-canvas');
    if (!item || !canvas) return `item ${!!item} canvas ${!!canvas}`;
    const dt = new DataTransfer();
    const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
    const ir = item.getBoundingClientRect(), cr = canvas.getBoundingClientRect();
    fire(item, 'dragstart', ir.x + 10, ir.y + 10);
    return new Promise((res) => setTimeout(() => {
      const x = cr.x + 150, y = cr.y + 150;
      const under = document.elementFromPoint(x, y) || canvas;
      fire(under, 'dragenter', x, y); fire(under, 'dragover', x, y); fire(under, 'drop', x, y); fire(item, 'dragend', x, y);
      res(`dropped "${(item.querySelector('.fw-semibold') || item).textContent.trim().slice(0, 50)}" on ${under.className.toString().slice(0, 50)}; types ${[...dt.types].join(',')} json ${dt.getData('application/json').slice(0, 200)}`);
    }, 400));
  });
  log('DASHBOARD drop', drop);
  await page.waitForTimeout(5000);
  await dump(page, 'DASHBOARD after drop');
  await shot(page, 'db-drop');
  log('DASHBOARD canvas html', await page.evaluate(() => (document.querySelector('.db-canvas') || {}).outerHTML?.replace(/<!---->/g, '').slice(0, 2500)));
  log('DASHBOARD title/status', await page.evaluate(() => [...document.querySelectorAll('input, h5, h4, span, div')].filter((e) => e.offsetParent && /Dashboard \||Draft|Untitled/.test(e.value || e.textContent || '') && (e.textContent || '').length < 80).map((e) => `${e.tagName}.${e.className.toString().slice(0, 40)}: ${(e.value || e.textContent).trim().slice(0, 60)}`).slice(0, 10)));

  // ---------------- INTELLEGENCE INSIGHTS
  await page.goto('/app-reports-home', { waitUntil: 'commit' });
  await page.waitForTimeout(6000);
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await dump(page, 'INTELLEGENCE INSIGHTS');
  await shot(page, 'insights');
  log('INSIGHTS inputs', await page.evaluate(() => [...document.querySelectorAll('input, ng-select')].filter((i) => i.offsetParent).map((i) => `${i.tagName} ${i.placeholder || ''}|${i.className.toString().slice(0, 50)}`)));
  log('INSIGHTS cards', await page.evaluate(() => [...document.querySelectorAll('[class*="card"]')].filter((e) => e.offsetParent && /View/.test(e.textContent) && e.textContent.length < 400).slice(0, 2).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 900))));
  const search = page.locator('input[placeholder*="earch"]').locator('visible=true').first();
  if (await search.count()) { await search.fill('RB Probe'); await page.waitForTimeout(4000); await dump(page, 'INSIGHTS search RB Probe'); await shot(page, 'insights-search'); }
  log('\nAPIS', apis);
  flush();
});
