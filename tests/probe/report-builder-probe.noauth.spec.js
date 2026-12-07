const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (07-12-2026): Intelligence Engine > Report Builder
 * (/app-report-dashboard) and its four builders (Tabular / Summary / Pivot /
 * Analytics), the Dashboard builder and Intellegence Insights. Dumps the DOM
 * facts the ReportBuilderPage needs (selects, zones, draggable fields,
 * buttons, API calls). Nothing is saved.
 * Run: npx playwright test tests/probe/report-builder-probe.noauth.spec.js --project=no-auth --reporter=line
 */
const OUT = process.env.PROBE_OUT || path.join(__dirname, '..', '..', 'probe-out.txt');
const lines = [];
const log = (...a) => { const s = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '); lines.push(s); console.log(s); };
const flush = () => fs.writeFileSync(OUT, lines.join('\n'));

async function dump(page, label) {
  const d = await page.evaluate(() => {
    const vis = (e) => !!e.offsetParent || e.tagName === 'BODY';
    const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim();
    const sel = [...document.querySelectorAll('ng-select')].filter(vis).map((s) => {
      let lab = '';
      let n = s;
      for (let i = 0; i < 4 && n && !lab; i++) { const p = n.previousElementSibling; if (p && txt(p) && txt(p).length < 60) lab = txt(p); n = n.parentElement; }
      return { id: s.id, fc: s.getAttribute('formcontrolname'), ph: s.getAttribute('placeholder'), label: lab, value: txt(s.querySelector('.ng-value') || { textContent: '' }), cls: s.className.slice(0, 80) };
    });
    const btns = [...document.querySelectorAll('button, a.btn, [role=button]')].filter(vis).map((b) => ({ t: txt(b).slice(0, 40), cls: (b.className || '').toString().slice(0, 60), title: b.getAttribute('title') || '', i: [...b.querySelectorAll('i')].map((x) => x.className).join('|') }));
    const inputs = [...document.querySelectorAll('input, textarea')].filter(vis).map((i) => ({ type: i.type, id: i.id, ph: i.placeholder, fc: i.getAttribute('formcontrolname'), val: String(i.value).slice(0, 40), cls: i.className.slice(0, 60), checked: i.type === 'checkbox' ? i.checked : undefined, lab: i.id ? txt(document.querySelector(`label[for="${i.id}"]`) || { textContent: '' }) : txt(i.closest('label') || { textContent: '' }).slice(0, 40) }));
    const zones = [...document.querySelectorAll('.pt-dropzone, .drop-panel, [class*="dropzone"], [class*="drop-zone"]')].filter(vis).map((z) => { const r = z.getBoundingClientRect(); return { cls: z.className.slice(0, 80), t: txt(z).slice(0, 80), x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; });
    const drags = [...document.querySelectorAll('[draggable="true"]')].filter(vis).map((it) => { const i = it.querySelector('input[type="text"]'); return { n: (i ? i.value : txt(it)).slice(0, 50), cls: it.className.slice(0, 60) }; });
    const toggles = [...document.querySelectorAll('.form-check, .form-switch, [class*="toggle"]')].filter(vis).map((t) => ({ t: txt(t).slice(0, 50), cls: t.className.slice(0, 50), on: (t.querySelector('input') || {}).checked }));
    const heads = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,.card-title,.fw-bold,.fw-semibold')].filter(vis).map(txt).filter(Boolean).slice(0, 80);
    return { url: location.href, title: document.title, sel, btns, inputs, zones, drags, toggles, heads, text: txt(document.body).slice(0, 2500) };
  });
  log(`\n===== ${label} =====`);
  log('URL', d.url);
  log('HEADS', d.heads);
  log('SELECTS', d.sel);
  log('BUTTONS', d.btns);
  log('INPUTS', d.inputs);
  log('ZONES', d.zones);
  log('DRAGGABLE', d.drags.length, d.drags.slice(0, 60));
  log('TOGGLES', d.toggles);
  log('TEXT', d.text);
  flush();
}

async function ngOptions(page, label) {
  // read all options of the currently open panel (virtual scroll)
  const panel = page.locator('.ng-dropdown-panel .ng-dropdown-panel-items').first();
  if (!(await panel.isVisible({ timeout: 3000 }).catch(() => false))) { log(`${label}: no panel`); return []; }
  await panel.evaluate((p) => { p.scrollTop = 0; });
  const all = [];
  for (let i = 0; i < 80; i++) {
    const seen = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
    for (const s of seen) if (s && !all.includes(s)) all.push(s);
    const atEnd = await panel.evaluate((p) => { const b = p.scrollTop; p.scrollTop += 200; return p.scrollTop === b; });
    await page.waitForTimeout(150);
    if (atEnd) break;
  }
  log(`${label}: ${all.length} options`, all);
  return all;
}

test('PROBE report builder screens', async ({ loginPage, page }) => {
  test.setTimeout(900_000);
  const apis = new Set();
  page.on('response', (r) => { const u = r.url(); if (/\/sioniq\//i.test(u)) apis.add(`${r.request().method()} ${r.status()} ${u.replace(/^.*\/sioniq\//, '')}`); });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });

  // sidebar entries
  const side = await page.evaluate(() => [...document.querySelectorAll('a.side-nav-link, a[href]')].map((a) => `${(a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40)} -> ${a.getAttribute('href')}`).filter((s) => /report|intell|insight|dashboard/i.test(s)));
  log('SIDEBAR report links', side);

  await page.goto('/app-report-dashboard', { waitUntil: 'commit' });
  await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(4000);
  await dump(page, 'REPORT BUILDER DASHBOARD');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-dashboard.png'), fullPage: true }).catch(() => {});
  // cards and arrows
  const cards = await page.evaluate(() => [...document.querySelectorAll('.card, [class*="card"]')].filter((c) => c.offsetParent && /Tabular|Summary|Pivot|Analytics|Dashboard/.test(c.textContent)).map((c) => ({ cls: c.className.slice(0, 60), t: (c.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80), arrows: [...c.querySelectorAll('button, a, i')].map((x) => `${x.tagName}.${(x.className || '').toString().slice(0, 50)}`).slice(0, 8) })));
  log('CARDS', cards);

  const openBuilder = async (type) => {
    await page.goto('/app-report-dashboard', { waitUntil: 'commit' });
    await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const clicked = await page.evaluate((type) => {
      const cards = [...document.querySelectorAll('*')].filter((c) => c.offsetParent && c.children.length && (c.textContent || '').trim().startsWith(type) && c.getBoundingClientRect().height < 400 && c.getBoundingClientRect().height > 60);
      const card = cards.sort((a, b) => a.getBoundingClientRect().height - b.getBoundingClientRect().height)[0];
      if (!card) return 'no card';
      const arrow = card.querySelector('button, a, i[class*="arrow"]');
      if (!arrow) return 'no arrow: ' + card.innerHTML.slice(0, 300);
      arrow.click();
      return 'clicked ' + arrow.tagName + '.' + arrow.className;
    }, type);
    log(`open ${type}: ${clicked}`);
    await page.waitForTimeout(4000);
    await page.locator('.ngx-spinner-overlay').last().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  };

  // ---------------- Tabular builder, deep
  await openBuilder('Tabular');
  await dump(page, 'TABULAR BUILDER (fresh)');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-tabular.png'), fullPage: true }).catch(() => {});
  // Transaction Type select
  const tt = page.locator('ng-select').locator('visible=true').first();
  const ttInfo = await page.evaluate(() => [...document.querySelectorAll('ng-select')].filter((s) => s.offsetParent).map((s) => s.outerHTML.slice(0, 250)));
  log('NG-SELECT html', ttInfo);
  await tt.locator('.ng-select-container').click();
  await page.waitForTimeout(1500);
  const types = await ngOptions(page, 'Transaction Type');
  // pick Account Receivable
  await page.evaluate(() => { const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => /^Account Receivable$/i.test(x.textContent.trim())); if (o) o.click(); });
  await page.waitForTimeout(3000);
  await dump(page, 'TABULAR after Transaction Type');
  const ds = page.locator('ng-select').locator('visible=true').nth(1);
  await ds.locator('.ng-select-container').click();
  await page.waitForTimeout(1500);
  const datasets = await ngOptions(page, 'Dataset');
  const want = datasets.find((d) => /invoice header/i.test(d)) || datasets[0];
  await page.evaluate((w) => { const o = [...document.querySelectorAll('.ng-dropdown-panel .ng-option')].find((x) => x.textContent.trim() === w); if (o) o.click(); }, want);
  await page.waitForTimeout(3000);
  // confirm dialog?
  const dlg = await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .swal2-popup, [role=dialog], .p-dialog')].find((x) => x.offsetParent); return m ? { t: m.innerText.slice(0, 300), btns: [...m.querySelectorAll('button')].map((b) => b.textContent.trim()) } : null; });
  log('after dataset pick dialog', dlg);
  if (dlg) await page.evaluate(() => { const m = [...document.querySelectorAll('.modal.show, .swal2-popup, [role=dialog], .p-dialog')].find((x) => x.offsetParent); const b = [...m.querySelectorAll('button')].find((x) => /confirm|yes|ok/i.test(x.textContent)); if (b) b.click(); });
  await page.waitForTimeout(3000);
  await dump(page, `TABULAR after Dataset "${want}"`);
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-tabular-ds.png'), fullPage: true }).catch(() => {});
  // field icons (ABC/123)
  const fieldHtml = await page.evaluate(() => [...document.querySelectorAll('[draggable="true"]')].filter((e) => e.offsetParent).slice(0, 3).map((e) => e.outerHTML.slice(0, 400)));
  log('FIELD html', fieldHtml);
  const zoneHtml = await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone, .drop-panel')].filter((e) => e.offsetParent).map((e) => e.outerHTML.slice(0, 300)));
  log('ZONE html', zoneHtml);
  // try the drag helper
  const drag = await page.evaluate(() => {
    const zones = [...document.querySelectorAll('.pt-dropzone, .tabular-config-body .drop-panel')].filter((z) => { const r = z.getBoundingClientRect(); return r.width > 0 && r.height > 0; })
      .sort((a, b) => { const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect(); return Math.round(ra.top / 20) - Math.round(rb.top / 20) || ra.left - rb.left; });
    const nameOf = (it) => { const i = it.querySelector('input[type="text"]'); return (i ? i.value : it.textContent).trim().replace(/\s+(ABC|123)$/, ''); };
    const dragTo = (fieldName, zoneEl) => {
      const src = [...document.querySelectorAll('[draggable="true"]')].find((it) => it.getBoundingClientRect().width > 0 && nameOf(it) === fieldName);
      if (!src) return 'field not found: ' + fieldName;
      if (!zoneEl) return 'zone missing';
      const dt = new DataTransfer(), sr = src.getBoundingClientRect(), tr = zoneEl.getBoundingClientRect();
      const fire = (el, t, x, y) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: x, clientY: y }));
      fire(src, 'dragstart', sr.x + sr.width / 2, sr.y + sr.height / 2);
      ['dragenter', 'dragover', 'drop'].forEach((t) => fire(zoneEl, t, tr.x + tr.width / 2, tr.y + tr.height / 2));
      fire(src, 'dragend', tr.x + tr.width / 2, tr.y + tr.height / 2);
      return 'ok: ' + fieldName;
    };
    const names = [...document.querySelectorAll('[draggable="true"]')].filter((e) => e.offsetParent).map(nameOf);
    const out = { zones: zones.length, names: names.slice(0, 40) };
    const pick = (re) => names.find((n) => re.test(n));
    out.r1 = dragTo(pick(/ReceiptNo/i) || names[0], zones[0]);
    out.r2 = dragTo(pick(/BusinessUnit/i) || names[1], zones[1]);
    out.r3 = dragTo(pick(/Month/i) || names[2], zones[2]);
    return out;
  });
  log('DRAG result', drag);
  await page.waitForTimeout(2000);
  await dump(page, 'TABULAR after drags');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-tabular-drag.png'), fullPage: true }).catch(() => {});
  // chip dropdown on first column chip
  const chipHtml = await page.evaluate(() => [...document.querySelectorAll('.pt-dropzone, .tabular-config-body .drop-panel')].filter((e) => e.offsetParent).map((e) => e.innerHTML.slice(0, 1200)));
  log('ZONE inner html after drags', chipHtml);
  // generate
  const gen = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => /Generate/i.test(x.textContent)); if (b) { b.click(); return b.textContent.trim(); } return 'no generate button'; });
  log('Generate', gen);
  await page.waitForTimeout(6000);
  await dump(page, 'TABULAR after Generate');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-tabular-gen.png'), fullPage: true }).catch(() => {});
  // widget checkbox + name dialog
  const widget = await page.evaluate(() => { const c = [...document.querySelectorAll('input[type=checkbox]')].filter((x) => x.offsetParent || x.closest('label')); return c.map((x) => ({ id: x.id, cls: x.className, lab: (x.closest('label') || x.parentElement || {}).textContent?.replace(/\s+/g, ' ').trim().slice(0, 50) })); });
  log('CHECKBOXES', widget);
  await page.evaluate(() => { const c = [...document.querySelectorAll('input[type=checkbox]')].find((x) => /widget/i.test(((x.closest('label') || x.parentElement || {}).textContent || ''))); if (c) c.click(); });
  await page.waitForTimeout(1500);
  await dump(page, 'TABULAR after Widget tick (dialog?)');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-tabular-widget.png'), fullPage: true }).catch(() => {});
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(800);
  // report name element
  const nameEl = await page.evaluate(() => [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length === 0 && /Enter Report name/i.test(e.textContent || e.placeholder || '')).map((e) => e.outerHTML.slice(0, 300)));
  log('REPORT NAME element', nameEl);
  // right panel sections
  const right = await page.evaluate(() => { const els = [...document.querySelectorAll('*')].filter((e) => e.offsetParent && e.children.length === 0 && /^(CONFIGURATION|SETTINGS|Data Source|Transaction Type|Dataset|Aggregation|KPI Layout|Display|Chart Type|Drill Down)/i.test((e.textContent || '').trim())); return els.map((e) => `${e.tagName}.${(e.className || '').toString().slice(0, 40)}: ${e.textContent.trim().slice(0, 40)}`); });
  log('RIGHT PANEL labels', right);

  // ---------------- other builders (fresh, no interaction)
  for (const t of ['Summary', 'Pivot', 'Analytics']) {
    await openBuilder(t);
    await dump(page, `${t.toUpperCase()} BUILDER (fresh)`);
    await page.screenshot({ path: path.join(path.dirname(OUT), `rb-${t.toLowerCase()}.png`), fullPage: true }).catch(() => {});
  }
  await openBuilder('Dashboard');
  await dump(page, 'DASHBOARD BUILDER (fresh)');
  await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-dashboard-builder.png'), fullPage: true }).catch(() => {});
  const dbItems = await page.evaluate(() => ({ items: [...document.querySelectorAll('.db-report-item')].slice(0, 5).map((e) => e.outerHTML.slice(0, 300)), canvas: (document.querySelector('.db-canvas') || {}).className, groups: [...document.querySelectorAll('[class*="group"], .accordion-button, [class*="collapse"]')].filter((e) => e.offsetParent).map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 50)).slice(0, 30) }));
  log('DASHBOARD items', dbItems);

  // ---------------- Intellegence Insights
  const insight = await page.evaluate(() => [...document.querySelectorAll('a')].map((a) => ({ t: (a.textContent || '').replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') })).filter((a) => /insight|intell/i.test(a.t + a.href)));
  log('INSIGHT links', insight);
  if (insight[0] && insight[0].href) {
    await page.goto(insight[0].href, { waitUntil: 'commit' });
    await page.waitForTimeout(5000);
    await dump(page, 'INTELLEGENCE INSIGHTS');
    await page.screenshot({ path: path.join(path.dirname(OUT), 'rb-insights.png'), fullPage: true }).catch(() => {});
  }
  log('\nAPIS', [...apis]);
  flush();
});
