const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe 5 (07-12-2026): Summary + Analytics with the sidebar-item fields,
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
const shot = (page, name) => page.screenshot({ path: path.join(DIR, `rb5-${name}.png`), fullPage: false }).catch(() => {});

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

test('PROBE 5 analytics y-drop, add metric, saved tab', async ({ loginPage, page }) => {
  test.setTimeout(900_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  // ---- Analytics: drop X then Y, dump after each
  await openBuilder(page, 'analytics');
  await pickNg(page, 'transactionType', 'Account Receivable');
  await pickNg(page, 'dataSet', 'Report Invoice Header');
  await waitFields(page);
  const zoneState = () => page.evaluate(() => [...document.querySelectorAll('.pt-dropzone')].filter((e) => e.offsetParent).map((e) => ({ cls: e.className.slice(0, 50), html: e.innerHTML.replace(/<!---->/g, '').slice(0, 500) })));
  log(await dragField(page, 'BusinessUnit', 0, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  log('zones after X', await zoneState());
  log('visible measures after X', await page.evaluate(() => [...document.querySelectorAll('[draggable="true"]')].filter((e) => e.offsetParent && /123/.test(e.textContent)).map((e) => e.textContent.replace(/s+/g, ' ').trim()).slice(0, 6)));
  log(await dragField(page, 'ReceivedAmount', 1, '.pt-dropzone'));
  await page.waitForTimeout(1500);
  log('zones after Y', await zoneState());
  log('toasts', await page.evaluate(() => [...document.querySelectorAll('.p-toast-message')].map((t) => t.textContent.replace(/s+/g, ' ').trim())));
  await shot(page, 'ana-y');
  // ---- Summary saved report: Generate, Add Metric
  await page.goto('/app-report-builder?type=summary&id=12a44f6a-fb04-42f2-9262-1bb375295f1f', { waitUntil: 'commit' });
  await page.locator('ng-select[formcontrolname="transactionType"]').locator('visible=true').first().waitFor({ timeout: 60_000 });
  await page.waitForTimeout(4000);
  await dump(page, 'SUMMARY reopened');
  log(await clickBtn(page, /Click to Generate/));
  await page.waitForTimeout(7000);
  await dump(page, 'SUMMARY reopened generated');
  log('add metric el', await page.evaluate(() => { const leaf = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /Add Metric/i.test((e.textContent || '').trim())); if (!leaf) return null; let n = leaf, out = []; for (let i = 0; i < 4 && n; i++) { out.push(n.tagName + '.' + n.className.toString().slice(0, 60)); n = n.parentElement; } return out; }));
  await page.evaluate(() => { const leaf = [...document.querySelectorAll('*')].find((e) => e.offsetParent && e.children.length === 0 && /Add Metric/i.test((e.textContent || '').trim())); leaf.parentElement.click(); });
  await page.waitForTimeout(3000);
  await dump(page, 'after Add Metric click (parent)');
  await shot(page, 'add-metric');
  const kpiHtml = await page.evaluate(() => [...document.querySelectorAll('[class*="kpi"], [class*="metric"]')].filter((e) => e.offsetParent).slice(0, 6).map((e) => e.tagName + '.' + e.className.toString().slice(0, 60) + ' :: ' + e.textContent.replace(/s+/g, ' ').trim().slice(0, 80)));
  log('kpi/metric elements', kpiHtml);
  log('all widget toggles', await page.evaluate(() => [...document.querySelectorAll('input[type=checkbox]')].filter((c) => c.offsetParent && !c.closest('.sidebar-item, .field-item')).map((c) => (c.parentElement.className || '').toString().slice(0, 40) + ' | ' + (c.closest('label, div') || {}).textContent?.replace(/s+/g, ' ').trim().slice(0, 60))));
  // ---- Dashboard builder Saved tab items
  await page.goto('/app-dashboard-builder', { waitUntil: 'commit' });
  await page.locator('.db-canvas').waitFor({ timeout: 60_000 });
  await page.waitForTimeout(3000);
  log(await clickBtn(page, /^Saved$/));
  await page.waitForTimeout(2500);
  log('saved items html', await page.evaluate(() => [...document.querySelectorAll('.db-report-item, [class*="db-"]')].filter((e) => e.offsetParent && /JOS Report/.test(e.textContent) && e.textContent.length < 200).slice(0, 3).map((e) => e.outerHTML.replace(/<!---->/g, '').slice(0, 900))));
  // open one and dump + view mode
  await page.evaluate(() => { const it = [...document.querySelectorAll('.db-report-item')].find((e) => e.offsetParent && /JOS Report Save Test 2026-12-07 - 2/.test(e.textContent)); if (it) it.click(); });
  await page.waitForTimeout(5000);
  await dump(page, 'saved dashboard 2 opened');
  await shot(page, 'saved-open');
  log(await clickBtn(page, /^View Mode$/));
  await page.waitForTimeout(5000);
  await dump(page, 'VIEW MODE');
  await shot(page, 'view-mode');
  log('view mode titles', await page.evaluate(() => [...document.querySelectorAll('[title]')].filter((e) => e.offsetParent).map((e) => e.getAttribute('title')).filter((t) => /Account Receivable|JOS/.test(t)).slice(0, 8)));
  flush();
});
