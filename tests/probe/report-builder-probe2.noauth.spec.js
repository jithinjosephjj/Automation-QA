const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe 2 (07-12-2026): Report Builder save flow + the per-type extras.
 * Saves ONE Tabular report ("RB Probe <stamp> - Tabular") to learn the save
 * API / toast / post-save state; the other builders are exercised without
 * saving. Also dumps the Dashboard builder and Intellegence Insights.
 * Run: npx playwright test tests/probe/report-builder-probe2.noauth.spec.js --project=no-auth --reporter=line
 */
const OUT = process.env.PROBE_OUT || path.join(__dirname, '..', '..', 'probe-out.txt');
const DIR = path.dirname(OUT);
const lines = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); lines.push(s); console.log(s.slice(0, 300)); };
const flush = () => fs.writeFileSync(OUT, lines.join('\n'));
const stamp = () => { const d = new Date(); const p = (n) => String(n).padStart(2, '0'); return `${p(d.getDate())}${p(d.getMonth() + 1)}-${p(d.getHours())}${p(d.getMinutes())}`; };

async function dump(page, label) {
  const d = await page.evaluate(() => {
    const vis = (e) => !!e.offsetParent;
    const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
    const sel = [...document.querySelectorAll('ng-select')].filter(vis).map((s) => ({ fc: s.getAttribute('formcontrolname'), cls: s.className.slice(0, 60), value: txt(s.querySelector('.ng-value') || { textContent: '' }), ph: txt(s.querySelector('.ng-placeholder') || { textContent: '' }) }));
    const btns = [...document.querySelectorAll('button')].filter(vis).filter((b) => !/rb-color-swatch|rb-row-btn|delete-btn/.test(b.className)).map((b) => ({ t: txt(b).slice(0, 40), cls: (b.className || '').toString().slice(0, 70), title: b.getAttribute('title') || '', i: [...b.querySelectorAll('i')].map((x) => x.className).join('|').slice(0, 60) }));
    const inputs = [...document.querySelectorAll('input, textarea')].filter(vis).filter((i) => !/font-11$/.test(i.className) && !(i.type === 'checkbox' && !i.className && !i.id)).map((i) => ({ type: i.type, id: i.id, ph: i.placeholder, fc: i.getAttribute('formcontrolname'), val: String(i.value).slice(0, 40), cls: i.className.slice(0, 60), checked: i.type === 'checkbox' ? i.checked : undefined, lab: (i.id && txt(document.querySelector(`label[for="${i.id}"]`) || { textContent: '' })) || txt(i.closest('label') || i.parentElement || { textContent: '' }).slice(0, 50) }));
    const zones = [...document.querySelectorAll('.pt-dropzone, .drop-panel')].filter(vis).map((z) => { const r = z.getBoundingClientRect(); return { cls: z.className.slice(0, 60), t: txt(z).slice(0, 100), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width) }; });
    const modal = [...document.querySelectorAll('.modal.show, .modal-content, .swal2-popup, [role=dialog], .p-dialog, .offcanvas.show')].filter(vis).map((m) => ({ cls: m.className.slice(0, 60), t: txt(m).slice(0, 400), inputs: [...m.querySelectorAll('input')].map((i) => `${i.type}:${i.placeholder}:${i.value}`), btns: [...m.querySelectorAll('button')].map((b) => txt(b) + '|' + b.className.slice(0, 40)) }));
    const toasts = [...document.querySelectorAll('[class*="toast"], .alert, .swal2-container')].filter(vis).map((t) => ({ cls: t.className.slice(0, 60), t: txt(t).slice(0, 200) }));
    return { url: location.href, sel, btns, inputs, zones, modal, toasts, text: txt(document.body).replace(/(ABC){3,}/g, 'ABC…').replace(/(123){3,}/g, '123…').slice(0, 3000) };
  });
  log(`\n===== ${label} =====`);
  for (const k of ['url', 'sel', 'btns', 'inputs', 'zones', 'modal', 'toasts', 'text']) log(k.toUpperCase(), d[k]);
  flush();
}
const shot = (page, name) => page.screenshot({ path: path.join(DIR, `rb2-${name}.png`), fullPage: false }).catch(() => {});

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
  await page.waitForTimeout(2500);
};

const dragField = (page, field, zoneIndex, zoneSel = '.pt-dropzone, .drop-panel') => page.evaluate(({ field, zoneIndex, zoneSel }) => {
  const zones = [...document.querySelectorAll(zoneSel)].filter((z) => { const r = z.getBoundingClientRect(); return r.width > 0 && r.height > 0 && z.offsetParent; })
    .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.round(ra.top / 20) - Math.round(rb.top / 20) || ra.left - rb.left; });
  const nameOf = (it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : it.textContent).trim(); };
  const src = [...document.querySelectorAll('.field-item[draggable="true"]')].find((it) => it.offsetParent && nameOf(it) === field);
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

test('PROBE 2 report builder save + extras', async ({ loginPage, page }) => {
  test.setTimeout(1_200_000);
  const apis = [];
  page.on('response', async (r) => {
    const u = r.url();
    if (!/\/sioniq\/(ReportManagement|Dashboard|Widget|Report)/i.test(u)) return;
    const m = r.request().method();
    let body = '';
    if (m !== 'GET') { try { body = (await r.text()).slice(0, 400); } catch { /* */ } }
    const req = m !== 'GET' ? String(r.request().postData() || '').slice(0, 600) : '';
    apis.push(`${m} ${r.status()} ${u.replace(/^.*\/sioniq\//, '')}${req ? `\n   REQ ${req}` : ''}${body ? `\n   RES ${body}` : ''}`);
  });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });

  // ---------------- TABULAR: full save
  await openBuilder(page, 'tabular');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await dump(page, 'TABULAR after dataset (dialog?)');
  for (const f of ['ReceiptNo', 'PayerType', 'ApprovalStatus', 'VendorName']) log(await dragField(page, f, 0, '.drop-panel'));
  log(await dragField(page, 'BusinessUnit', 1, '.drop-panel'));
  log(await dragField(page, 'Month', 2, '.drop-panel'));
  await page.waitForTimeout(1500);
  // chip function dropdown on the first column chip
  const chip = page.locator('.drop-panel .selected-item').first().locator('ng-select.functional-option-dropdown');
  log('chip select count', await chip.count());
  await chip.first().locator('.ng-select-container').click();
  await page.waitForTimeout(1200);
  const fnOpts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts()).map((t) => t.trim());
  log('chip function options', fnOpts);
  await page.evaluate(() => { const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => /Count Records/i.test(x.textContent)); if (o) o.click(); });
  await page.waitForTimeout(1000);
  log(await clickBtn(page, /Click to Generate/));
  await page.waitForTimeout(6000);
  await dump(page, 'TABULAR generated');
  await shot(page, 'tab-gen');
  // widget
  await page.locator('#reportWidgetToggle').click({ force: true });
  await page.waitForTimeout(1200);
  await dump(page, 'TABULAR widget dialog');
  const name = `RB Probe ${stamp()} - Tabular`;
  const wInput = page.locator('.modal.show input, .modal-content input, [role=dialog] input').locator('visible=true').first();
  await wInput.fill(name);
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .modal-content, [role=dialog]')].find((x) => x.offsetParent); const b = m && [...m.querySelectorAll('button')].find((x) => /^\s*Save\s*$/.test(x.textContent)); if (b) b.click(); });
  await page.waitForTimeout(1500);
  await dump(page, 'TABULAR after widget save');
  // report name
  const nameInput = page.locator('input[formcontrolname="reportName"]').locator('visible=true').first();
  await nameInput.click();
  await nameInput.fill(name);
  log('report name value', await nameInput.inputValue());
  await page.waitForTimeout(500);
  log(await clickBtn(page, /^Save$/));
  await page.waitForTimeout(1500);
  await dump(page, 'TABULAR 1.5 s after Save');
  await shot(page, 'tab-save1');
  await page.waitForTimeout(5000);
  await dump(page, 'TABULAR 6.5 s after Save');
  await shot(page, 'tab-save2');
  log('APIS so far', apis);
  flush();

  // ---------------- SUMMARY: generate, breakdown widget, add metric (no save)
  await openBuilder(page, 'summary');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'SUMMARY after drags');
  const zoneHtml = await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone')].filter((e) => e.offsetParent).map((e) => e.innerHTML.replace(/<!---->/g, '').slice(0, 900)));
  log('SUMMARY zone html', zoneHtml);
  // function select on the summarize chip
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
  await page.waitForTimeout(6000);
  await dump(page, 'SUMMARY generated');
  await shot(page, 'sum-gen');
  const sumHtml = await page.evaluate(() => { const el = [...document.querySelectorAll('*')].find((e) => e.offsetParent && /Breakdown by/i.test(e.textContent) && e.children.length < 6 && e.textContent.length < 200); const card = el && el.closest('.card, [class*="card"], [class*="breakdown"], [class*="group"]'); return { el: el ? el.outerHTML.slice(0, 500) : null, card: card ? card.outerHTML.replace(/<!---->/g, '').slice(0, 1500) : null }; });
  log('SUMMARY breakdown html', sumHtml);
  log(await clickBtn(page, /Add Metric/));
  await page.waitForTimeout(4000);
  await dump(page, 'SUMMARY after Add Metric');
  await shot(page, 'sum-metric');
  const kpi = await page.evaluate(() => [...document.querySelectorAll('[class*="kpi"], [class*="metric"]')].filter((e) => e.offsetParent && e.querySelector('input[type=checkbox]')).slice(0, 3).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 900)));
  log('SUMMARY kpi cards with checkbox', kpi);
  const allCb = await page.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.field-item')).map((c) => ({ id: c.id, cls: c.className.slice(0, 40), checked: c.checked, ctx: (c.closest('label, .form-check, div') || {}).textContent?.replace(/\s+/g, ' ').trim().slice(0, 60) })));
  log('SUMMARY checkboxes (non-field)', allCb);

  // ---------------- PIVOT: values function (no save)
  await openBuilder(page, 'pivot');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'Month', 1, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 2, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'PIVOT after drags');
  const pChip = page.locator('.pt-dropzone ng-select').locator('visible=true');
  log('pivot chip selects', await pChip.count());
  if (await pChip.count()) {
    await pChip.last().locator('.ng-select-container').click();
    await page.waitForTimeout(1000);
    log('pivot value function options', (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts()).map((t) => t.trim()));
    await page.keyboard.press('Escape');
  }
  // aggregation control in the right panel
  const agg = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^Aggregation$/i.test(e.textContent.trim())); const box = l && l.closest('div').parentElement; return box ? box.outerHTML.replace(/<!---->/g, '').slice(0, 1200) : null; });
  log('PIVOT aggregation html', agg);
  log(await clickBtn(page, /Click to Generate/));
  await page.waitForTimeout(6000);
  await dump(page, 'PIVOT generated');
  await shot(page, 'piv-gen');

  // ---------------- ANALYTICS: chart type, drill down dialog (no save)
  await openBuilder(page, 'analytics');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS after drags');
  log(await clickBtn(page, /^Line$/));
  await page.waitForTimeout(500);
  const ddToggle = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^Drill Down$/i.test(e.textContent.trim())); const box = l && l.closest('div').parentElement; return box ? box.outerHTML.replace(/<!---->/g, '').slice(0, 1500) : null; });
  log('ANALYTICS drill down html', ddToggle);
  // turn the Drill Down switch on: the switch input nearest the label
  const sw = await page.evaluate(() => { const l = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /^Drill Down$/i.test(e.textContent.trim())); let n = l; for (let i = 0; i < 4 && n; i++) { const c = n.querySelector && n.querySelector('input[type=checkbox]'); if (c) { const was = c.checked; if (!was) c.click(); return `switch was ${was}, now ${c.checked}`; } n = n.parentElement; } return 'no switch'; });
  log('drill down switch', sw);
  await page.waitForTimeout(800);
  log(await clickBtn(page, /Add Selected Field/));
  await page.waitForTimeout(1500);
  await dump(page, 'ANALYTICS drill-down dialog');
  await shot(page, 'ana-dd');
  const ddDlg = await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .modal-content, [role=dialog], .offcanvas.show, [class*="dd-"]')].filter((x) => x.offsetParent); return m.map((x) => x.outerHTML.replace(/<!---->/g, '').slice(0, 1500)); });
  log('ANALYTICS dd dialog html', ddDlg);
  // search Month, tick, Add
  const dlgSearch = page.locator('.modal.show input[type=text], .modal-content input[type=text], [role=dialog] input[type=text]').locator('visible=true').first();
  if (await dlgSearch.count()) { await dlgSearch.fill('Month'); await page.waitForTimeout(800); }
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .modal-content, [role=dialog]')].find((x) => x.offsetParent); if (!m) return; const row = [...m.querySelectorAll('*')].find((e) => e.children.length < 4 && /^Month$/.test((e.textContent || '').trim())); const cb = row && (row.querySelector('input[type=checkbox]') || row.closest('label, div')?.querySelector('input[type=checkbox]')); if (cb) cb.click(); });
  await page.waitForTimeout(500);
  await dump(page, 'ANALYTICS dd dialog after tick');
  await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .modal-content, [role=dialog]')].find((x) => x.offsetParent); const b = m && [...m.querySelectorAll('button')].find((x) => /^\s*Add\s*$/.test(x.textContent)); if (b) b.click(); });
  await page.waitForTimeout(1200);
  await dump(page, 'ANALYTICS after Add');
  log(await clickBtn(page, /Click to Generate|Generate/));
  await page.waitForTimeout(7000);
  await dump(page, 'ANALYTICS generated');
  await shot(page, 'ana-gen');
  const chart = await page.evaluate(() => ({ apex: document.querySelectorAll('.apexcharts-canvas').length, bars: document.querySelectorAll('.apexcharts-bar-area, .apexcharts-line-series path, .apexcharts-area-series path, .apexcharts-pie-area').length, breadcrumb: [...document.querySelectorAll('[class*="breadcrumb"], [class*="crumb"]')].filter((e) => e.offsetParent).map((e) => e.textContent.replace(/\s+/g, ' ').trim().slice(0, 80)) }));
  log('ANALYTICS chart', chart);
  // click a data point
  const pt = page.locator('.apexcharts-bar-area, .apexcharts-marker, .apexcharts-pie-area').first();
  if (await pt.count()) { await pt.click({ force: true }).catch((e) => log('point click failed', String(e).slice(0, 100))); await page.waitForTimeout(4000); await dump(page, 'ANALYTICS after drill click'); await shot(page, 'ana-drill'); log(await clickBtn(page, /Reset/)); await page.waitForTimeout(2000); }

  // ---------------- DASHBOARD builder
  await page.goto('/app-report-dashboard', { waitUntil: 'commit' });
  await page.locator('.rb-card--dashboard').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(2000);
  await page.locator('.rb-card--dashboard button.rb-oc-arrow, .rb-card--dashboard button').last().click();
  await page.waitForTimeout(5000);
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await dump(page, 'DASHBOARD BUILDER');
  await shot(page, 'db');
  const db = await page.evaluate(() => ({ items: [...document.querySelectorAll('.db-report-item')].slice(0, 4).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 400)), itemCount: document.querySelectorAll('.db-report-item').length, canvas: document.querySelector('.db-canvas') ? document.querySelector('.db-canvas').outerHTML.slice(0, 300) : null, groups: [...document.querySelectorAll('.accordion-button, [class*="group-header"], [class*="db-group"], [class*="db-section"]')].filter((e) => e.offsetParent).map((e) => `${e.className.slice(0, 40)}: ${(e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 60)}`), left: (document.querySelector('[class*="db-sidebar"], [class*="db-left"], [class*="db-panel"]') || {}).outerHTML?.replace(/<!---->/g, '').slice(0, 2500) }));
  log('DASHBOARD details', db);
  // expand all groups and list items
  await page.evaluate(() => [...document.querySelectorAll('.accordion-button.collapsed, [class*="db-group"] button, [aria-expanded="false"]')].forEach((b) => b.click()));
  await page.waitForTimeout(1500);
  const dbItems = await page.evaluate(() => [...document.querySelectorAll('.db-report-item')].map((e) => ({ name: (e.querySelector('.fw-semibold') || e).textContent.replace(/\s+/g, ' ').trim().slice(0, 80), group: (e.closest('[class*="group"], .accordion-item') || {}).querySelector?.('button, .accordion-button, [class*="title"]')?.textContent?.replace(/\s+/g, ' ').trim().slice(0, 40) })));
  log('DASHBOARD widgets listed', dbItems.length, dbItems);
  await shot(page, 'db-expanded');
  // try one drop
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
  await page.waitForTimeout(4000);
  await dump(page, 'DASHBOARD after drop');
  await shot(page, 'db-drop');
  const canvasHtml = await page.evaluate(() => (document.querySelector('.db-canvas') || {}).outerHTML?.replace(/<!---->/g, '').slice(0, 2500));
  log('DASHBOARD canvas html', canvasHtml);

  // ---------------- INTELLEGENCE INSIGHTS
  await page.goto('/app-reports-home', { waitUntil: 'commit' });
  await page.waitForTimeout(6000);
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await dump(page, 'INTELLEGENCE INSIGHTS');
  await shot(page, 'insights');
  const ins = await page.evaluate(() => ({ cats: [...document.querySelectorAll('button, a, li, .nav-link, [class*="tab"], [class*="chip"], [class*="pill"]')].filter((e) => e.offsetParent && /^(All|Dashboard|Analytics|Tabular|Summary|Pivot|Standard)\b/.test((e.textContent || '').trim())).map((e) => `${e.tagName}.${e.className.toString().slice(0, 40)}: ${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}`), search: [...document.querySelectorAll('input')].filter((i) => i.offsetParent).map((i) => `${i.placeholder}|${i.className.slice(0, 40)}`), cards: [...document.querySelectorAll('[class*="card"]')].filter((e) => e.offsetParent && /View/.test(e.textContent)).slice(0, 3).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 700)) }));
  log('INSIGHTS details', ins);
  const search = page.locator('input[placeholder*="earch"]').locator('visible=true').first();
  if (await search.count()) { await search.fill('RB Probe'); await page.waitForTimeout(3000); await dump(page, 'INSIGHTS search RB Probe'); await shot(page, 'insights-search'); }
  log('\nAPIS', apis);
  flush();
});
