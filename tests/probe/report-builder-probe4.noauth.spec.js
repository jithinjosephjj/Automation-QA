const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe 4 (07-12-2026): Summary + Analytics with the sidebar-item fields,
 * the Dashboard builder route, an Insights View. Saves nothing.
 * Run: npx playwright test tests/probe/report-builder-probe4.noauth.spec.js --project=no-auth --reporter=line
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
    const btns = [...document.querySelectorAll('button')].filter(vis).filter((b) => !/rb-color-swatch|rb-row-btn|delete-btn|rb-collapse-btn|rvh-view-btn/.test(b.className)).map((b) => ({ t: txt(b).slice(0, 40), cls: (b.className || '').toString().slice(0, 70), i: [...b.querySelectorAll('i')].map((x) => x.className).join('|').slice(0, 50) }));
    const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter(vis).filter((c) => !c.closest('.field-item, .sidebar-item')).map((c) => ({ id: c.id, cls: c.className.slice(0, 40), checked: c.checked, ctx: txt(c.closest('label, .form-check, div') || { textContent: '' }).slice(0, 80), parent: (c.parentElement || {}).className?.toString().slice(0, 60) }));
    const zones = [...document.querySelectorAll('.pt-dropzone, .drop-panel')].filter(vis).map((z) => ({ cls: z.className.slice(0, 60), t: txt(z).slice(0, 100) }));
    const modal = [...document.querySelectorAll('.modal-content')].filter(vis).map((m) => ({ t: txt(m).slice(0, 300), inputs: [...m.querySelectorAll('input')].map((i) => `${i.type}:${i.placeholder}:${i.value}`), btns: [...m.querySelectorAll('button')].map((b) => txt(b)) }));
    const toasts = [...document.querySelectorAll('.p-toast-message')].filter(vis).map((t) => txt(t).slice(0, 150));
    return { url: location.href, btns, cbs, zones, modal, toasts, text: txt(document.body).replace(/(ABC){3,}/g, 'ABC…').replace(/(123){3,}/g, '123…').slice(0, 3500) };
  });
  log(`\n===== ${label} =====`);
  for (const k of ['url', 'btns', 'cbs', 'zones', 'modal', 'toasts', 'text']) log(k.toUpperCase(), d[k]);
  flush();
}
const shot = (page, name) => page.screenshot({ path: path.join(DIR, `rb4-${name}.png`), fullPage: false }).catch(() => {});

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
const FIELD = '[draggable="true"]:not(.selected-item):not(.db-report-item)';
const waitFields = async (page) => {
  await page.locator(FIELD).first().waitFor({ state: 'visible', timeout: 60_000 });
  await page.waitForTimeout(800);
  log('first field html', await page.evaluate((sel) => { const e = [...document.querySelectorAll(sel)].find((x) => x.offsetParent); return e ? e.outerHTML.replace(/<!---->/g, '').slice(0, 700) : null; }, FIELD));
  log('field names sample', await page.evaluate((sel) => [...document.querySelectorAll(sel)].filter((x) => x.offsetParent).map((it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : it.textContent).replace(/\s+/g, ' ').trim(); }).filter((n) => /BusinessUnit|ReceivedAmount|Month|ReceiptNo/.test(n)), FIELD));
};

const dragField = (page, field, zoneIndex, zoneSel = '.pt-dropzone, .drop-panel') => page.evaluate(({ field, zoneIndex, zoneSel, FIELD }) => {
  const zones = [...document.querySelectorAll(zoneSel)].filter((z) => { const r = z.getBoundingClientRect(); return r.width > 0 && r.height > 0 && z.offsetParent; })
    .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.round(ra.top / 20) - Math.round(rb.top / 20) || ra.left - rb.left; });
  const nameOf = (it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : it.textContent).replace(/\s+/g, ' ').trim().replace(/\s+(ABC|123)$/, '').replace(/^(ABC|123)\s+/, ''); };
  const src = [...document.querySelectorAll(FIELD)].find((it) => it.offsetParent && nameOf(it) === field);
  const zoneEl = zones[zoneIndex];
  if (!src) return 'field not found: ' + field;
  if (!zoneEl) return 'zone missing ' + zoneIndex + ' of ' + zones.length;
  const dt = new DataTransfer(), sr = src.getBoundingClientRect(), tr = zoneEl.getBoundingClientRect();
  const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
  fire(src, 'dragstart', sr.x + sr.width / 2, sr.y + sr.height / 2);
  ['dragenter', 'dragover', 'drop'].forEach((t) => fire(zoneEl, t, tr.x + tr.width / 2, tr.y + tr.height / 2));
  fire(src, 'dragend', tr.x + tr.width / 2, tr.y + tr.height / 2);
  return 'ok ' + field + ' -> zone ' + zoneIndex + ' (' + zoneEl.className.slice(0, 40) + ')';
}, { field, zoneIndex, zoneSel, FIELD });

const clickBtn = (page, re) => page.evaluate((src) => { const r = new RegExp(src, 'i'); const b = [...document.querySelectorAll('button')].find((x) => x.offsetParent && r.test((x.textContent || '').trim())); if (!b) return 'no button ' + src; b.click(); return 'clicked ' + b.textContent.trim(); }, re.source);

const openBuilder = async (page, type) => {
  await page.goto(`/app-report-builder?type=${type}`, { waitUntil: 'commit' });
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await page.locator('ng-select[formcontrolname="transactionType"]').locator('visible=true').first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(1500);
};

test('PROBE 4 summary analytics dashboard insights', async ({ loginPage, page }) => {
  test.setTimeout(1_200_000);
  const apis = [];
  page.on('response', async (r) => {
    const u = r.url();
    if (!/\/sioniq\/(ReportManagement|Dashboard|Widget|Report)/i.test(u)) return;
    apis.push(`${r.request().method()} ${r.status()} ${u.replace(/^.*\/sioniq\//, '')}`);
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
  log('SUMMARY zone html', await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone')].filter((e) => e.offsetParent).map((e) => e.innerHTML.replace(/<!---->/g, '').slice(0, 1200))));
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
  log('SUMMARY breakdown box', await page.evaluate(() => { const el = [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length === 0 && /Breakdown by/i.test(e.textContent))[0]; let n = el; for (let i = 0; i < 7 && n; i++) { if (n.querySelector('input[type=checkbox]')) break; n = n.parentElement; } return { el: el ? el.outerHTML.slice(0, 300) : null, box: n ? n.outerHTML.replace(/<!---->/g, '').slice(0, 2500) : null }; }));
  log(await clickBtn(page, /Add Metric/));
  await page.waitForTimeout(5000);
  await dump(page, 'SUMMARY after Add Metric');
  await shot(page, 'sum-metric');
  log('SUMMARY metric cards', await page.evaluate(() => { const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.field-item, .sidebar-item, .rb-aside-card') && c.id !== 'reportWidgetToggle'); return cbs.slice(0, 6).map((c) => { let n = c; for (let i = 0; i < 5 && n; i++) { if (/card|kpi|metric|widget|breakdown/i.test(n.className || '')) break; n = n.parentElement; } return (n || c.parentElement).outerHTML.replace(/<!---->/g, '').slice(0, 900); }); }));
  const metricCb = await page.evaluate(() => { const cbs = [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.field-item, .sidebar-item, .rb-aside-card') && c.id !== 'reportWidgetToggle'); const c = cbs[cbs.length - 1]; if (!c) return 'none'; c.click(); return 'clicked last widget-ish checkbox in ' + (c.parentElement.className || '').toString().slice(0, 60) + ' / ' + (c.parentElement.parentElement.className || '').toString().slice(0, 60); });
  log('metric checkbox', metricCb);
  await page.waitForTimeout(1500);
  await dump(page, 'SUMMARY after metric checkbox');
  await shot(page, 'sum-metric-dlg');
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const b = m && [...m.querySelectorAll('button')].find((x) => /Cancel/.test(x.textContent)); if (b) b.click(); });
  await page.waitForTimeout(800);

  // ---------------- ANALYTICS
  await openBuilder(page, 'analytics');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await waitFields(page);
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS after drags');
  log('ANALYTICS zone html', await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone')].filter((e) => e.offsetParent).map((e) => e.innerHTML.replace(/<!---->/g, '').slice(0, 800))));
  log(await clickBtn(page, /^Line$/));
  await page.waitForTimeout(500);
  log('chart btn classes', await page.evaluate(() => [...document.querySelectorAll('.ar-chart-type-btn')].map((b) => `${b.textContent.trim()}:${b.className.replace(/ar-chart-type-btn p-1 rounded d-flex flex-column align-items-center justify-content-center/, '').trim()}`)));
  const sw = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^Drill Down$/i.test(e.textContent.trim())); let n = l; for (let i = 0; i < 4 && n; i++) { const c = n.querySelector && n.querySelector('input[type=checkbox]'); if (c) { const was = c.checked; if (!was) c.click(); return `switch was ${was}, now ${c.checked}`; } n = n.parentElement; } return 'no switch'; });
  log('drill down switch', sw);
  await page.waitForTimeout(800);
  log(await clickBtn(page, /Add Selected Field/));
  await page.waitForTimeout(1500);
  await page.locator('.modal-content input[type=text]').locator('visible=true').first().fill('Month');
  await page.waitForTimeout(800);
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const cb = m.querySelector('.modal-body input[type=checkbox]'); if (cb) cb.click(); });
  await page.waitForTimeout(500);
  log(await page.evaluate(() => { const m = [...document.querySelectorAll('.modal-content')].find((x) => x.offsetParent); const b = [...m.querySelectorAll('button')].find((x) => /^\s*Add/.test(x.textContent)); if (!b) return 'no Add'; b.click(); return 'clicked ' + b.textContent.trim(); }));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS after Add');
  log('hierarchy html', await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /Hierarchy Levels/i.test(e.textContent)); const box = l && l.parentElement.parentElement; return box ? box.outerHTML.replace(/<!---->/g, '').slice(0, 1500) : null; }));
  log(await clickBtn(page, /Generate/));
  await page.waitForTimeout(8000);
  await dump(page, 'ANALYTICS generated');
  await shot(page, 'ana-gen');
  const chart = await page.evaluate(() => ({ apex: document.querySelectorAll('.apexcharts-canvas').length, series: [...document.querySelectorAll('.apexcharts-series')].map((s) => `${s.getAttribute('seriesName')}:${s.children.length}`), points: document.querySelectorAll('.apexcharts-bar-area, .apexcharts-marker, .apexcharts-pie-area, .apexcharts-area-series path').length, crumbs: [...document.querySelectorAll('[class*="breadcrumb"], [class*="crumb"], [class*="drill"]')].filter((e) => e.offsetParent).map((e) => `${e.className.toString().slice(0, 40)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 80)}`), xaxis: [...document.querySelectorAll('.apexcharts-xaxis-label, .apexcharts-pie-label, .apexcharts-datalabel-label')].map((t) => t.textContent.trim()).slice(0, 12) }));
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
  }

  // ---------------- DASHBOARD builder: hover the card, click its arrow with the mouse
  await page.goto('/app-report-dashboard', { waitUntil: 'commit' });
  const card = page.locator('.rb-card--dashboard');
  await card.waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2500);
  await card.hover();
  await page.waitForTimeout(500);
  const arrow = page.locator('button[aria-label="Create Dashboard report"]');
  log('dashboard arrow visible after hover', await arrow.isVisible().catch(() => false), await arrow.evaluate((b) => b.outerHTML.slice(0, 300)).catch(() => ''));
  if (await arrow.isVisible().catch(() => false)) await arrow.click(); else await card.click();
  await page.waitForTimeout(6000);
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  log('after dashboard click URL', page.url());
  if (/app-report-dashboard$/.test(page.url())) {
    for (const route of ['/app-report-builder?type=dashboard', '/app-dashboard-builder', '/app-report-dashboard-builder']) {
      await page.goto(route, { waitUntil: 'commit' }).catch(() => {});
      await page.waitForTimeout(5000);
      log(`route ${route} ->`, page.url(), (await page.locator('.db-canvas').count()));
      if (await page.locator('.db-canvas').count()) break;
    }
  }
  await dump(page, 'DASHBOARD BUILDER');
  await shot(page, 'db');
  log('DASHBOARD details', await page.evaluate(() => ({ itemCount: document.querySelectorAll('.db-report-item').length, items: [...document.querySelectorAll('.db-report-item')].slice(0, 3).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 500)), canvas: document.querySelector('.db-canvas') ? document.querySelector('.db-canvas').outerHTML.slice(0, 400) : null, dbClasses: [...document.querySelectorAll('[class*="db-"]')].filter((e) => e.offsetParent).map((e) => e.className.toString().slice(0, 50)).filter((v, i, a) => a.indexOf(v) === i).slice(0, 60) })));
  await page.evaluate(() => [...document.querySelectorAll('button, [role=button], .accordion-button, [class*="db-group"]')].filter((b) => b.offsetParent && /Tabular Reports|Summary Reports|Pivot Reports|Analytics Reports/i.test(b.textContent) && b.textContent.length < 60).forEach((b) => b.click()));
  await page.waitForTimeout(1500);
  log('DASHBOARD groups', await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length < 4 && /^(Tabular|Summary|Pivot|Analytics) Reports/.test((e.textContent || '').trim()) && e.textContent.length < 60).map((e) => `${e.tagName}.${e.className.toString().slice(0, 50)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 60)} | parent ${e.parentElement.className.toString().slice(0, 50)}`)));
  log('DASHBOARD widgets listed', await page.evaluate(() => [...document.querySelectorAll('.db-report-item')].map((e) => ({ name: (e.querySelector('.fw-semibold') || e).textContent.replace(/\s+/g, ' ').trim().slice(0, 80), vis: !!e.offsetParent }))));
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

  // ---------------- INSIGHTS: View a Tabular card
  await page.goto('/app-reports-home', { waitUntil: 'commit' });
  await page.waitForTimeout(6000);
  log('INSIGHTS card html', await page.evaluate(() => { const c = [...document.querySelectorAll('.rvh-card')].find((e) => e.offsetParent && /Tabular/.test(e.textContent)); return c ? c.outerHTML.replace(/<!---->/g, '').slice(0, 1500) : null; }));
  log('INSIGHTS tabs', await page.evaluate(() => [...document.querySelectorAll('.rvh-tab')].map((b) => b.textContent.replace(/\s+/g, ' ').trim())));
  log('INSIGHTS left categories', await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length < 4 && /^(All Reports|Dashboard|Analytics|Tabular|Summary|Pivot|Standard)\s*\d+$/.test((e.textContent || '').replace(/\s+/g, ' ').trim())).map((e) => `${e.tagName}.${e.className.toString().slice(0, 40)}: ${e.textContent.replace(/\s+/g, ' ').trim()}`)));
  const view = page.locator('.rvh-card').filter({ hasText: 'Tabular' }).first().locator('button.rvh-view-btn');
  if (await view.count()) { await view.first().click(); await page.waitForTimeout(8000); log('INSIGHTS view URL', page.url()); await dump(page, 'INSIGHTS VIEW'); await shot(page, 'insights-view'); }
  log('\nAPIS', apis.filter((v, i, a) => a.indexOf(v) === i));
  flush();
});
