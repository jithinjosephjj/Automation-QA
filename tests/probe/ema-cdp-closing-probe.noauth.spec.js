const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (30-11-2026, saves nothing): (1) the EMA Enrollment form with
 * Plan Type "Customer Deposit Plan" - the EMA Plan / group options it offers and
 * what the financial entry shows; (2) Layaway / EMA Plans > Closing & Payments
 * (/ema/app-closing-payment-setup) - its tabs (ADP Closing / ADP Payment ...),
 * each list's headers / rows and each "+" form's selects (with options), inputs
 * and buttons, plus every API call.
 */
async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent && !n.closest('header, .topbar, nav, .navbar, aside, app-sidebar, .sidebar');
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    return {
      url: location.pathname,
      selects: [...document.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}`; }),
      inputs: [...document.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}`).slice(0, 40),
      checks: [...document.querySelectorAll('input[type=checkbox], input[type=radio]')].filter((c) => c.offsetParent && !c.closest('table')).map((c) => `${c.type}:${c.getAttribute('formcontrolname') || c.id || ''}:${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      headers: [...document.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/ Sort Ascending.*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 220)).slice(0, 6),
      headings: [...document.querySelectorAll('h3, h4, h5, h6, .card-title, .page-title')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 60),
      buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 50),
      labels: [...document.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 60),
      text: (document.querySelector('.main-content, .page-content, main') || document.body).innerText.replace(/\s+/g, ' ').replace(/^.*?Sioniq QA POWERED BY © 2026 /, '').slice(0, 1500),
    };
  });
  console.log(`${label}: ${JSON.stringify(info)}`);
  return info;
}
async function options(page, ctl) {
  const host = page.locator(`sioniq-ng-select[controlname="${ctl}"] ng-select, ng-select[formcontrolname="${ctl}"], ng-select#${ctl}`).locator('visible=true').first();
  if (!(await host.count())) { console.log(`  OPTIONS ${ctl}: (absent)`); return []; }
  if (await page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(2_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
async function allOptions(page, info, skip = /^$/) {
  const seen = new Set();
  for (const s of info.selects) { const c = s.split(' ')[0]; if (c && c !== '?' && !skip.test(c) && !seen.has(c) && !/\(ro\)/.test(s)) { seen.add(c); await options(page, c); } }
}
function watchApi(page, label) {
  const seen = new Set();
  page.on('request', (q) => {
    const u = q.url();
    if (/\.(js|css|png|jpg|svg|woff2?|ico|json|map)(\?|$)/i.test(u) || /KeepAlive|Translation|GetMenu|Notification|google|gstatic|ViewTableSettings|ShortCutKey/i.test(u)) return;
    if (!['GET', 'POST', 'PUT'].includes(q.method())) return;
    const key = `${q.method()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    console.log(`  API[${label}] ${key}${q.method() !== 'GET' ? ` body=${(q.postData() || '').slice(0, 300)}` : ''}`);
  });
  page.on('response', async (r) => {
    const u = r.url();
    if (!/ADP|Closing|Closure/i.test(u) || /KeepAlive|Translation|\.js|html/i.test(u)) return;
    console.log(`  RESP[${label}] ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${(await r.text().catch(() => '')).slice(0, 500)}`);
  });
}
async function clickTab(page, base, name) {
  const b = page.locator('button, a, [role=tab]').filter({ hasText: new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).locator('visible=true').first();
  if (!(await b.isVisible({ timeout: 5_000 }).catch(() => false))) { console.log(`  tab "${name}" not found`); return false; }
  await b.click({ timeout: 60_000 });
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
  return true;
}

test('PROBE EMA enrollment with Customer Deposit Plan', async ({ loginPage, emaEnrollment: ema, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'enr');
  await ema.open();
  await ema.openTab('Enrollment');
  await ema.openAddForm(ema.select('customerID'));
  const empty = await dump(page, 'ENROLL form empty');
  await options(page, 'masterDataValueID_ADPPlanType');
  await ema.pick('masterDataValueID_ADPPlanType', 'Customer Deposit Plan', { exact: true });
  await ema.waitForIdle();
  await ema.settle(3_000);
  const after = await dump(page, 'ENROLL after Customer Deposit Plan');
  await allOptions(page, after, /ADPPlanType|customerID/);
  // the plan: pick the first (the only one) and dump the financial entry
  const planCtl = after.selects.map((s) => s.split(' ')[0]).find((c) => /plan/i.test(c) && !/PlanType/i.test(c));
  if (planCtl) {
    const opts = await options(page, planCtl);
    if (opts.length && !/No items/i.test(opts[0])) {
      await ema.pick(planCtl, opts[0], { exact: true });
      await ema.waitForIdle();
      await ema.settle(3_000);
      const withPlan = await dump(page, `ENROLL after plan ${opts[0]}`);
      await allOptions(page, withPlan, /ADPPlanType|customerID|planCtl/);
    }
  }
  await page.screenshot({ path: 'test-results/adhoc/probe-ema-cdp-form.png', fullPage: true });
});

test('PROBE Closing & Payments (ADP closing / payment)', async ({ loginPage, emaEnrollment: ema, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page, 'cp');
  await ema.goto('/ema/app-closing-payment-setup');
  await ema.waitForIdle();
  await ema.waitForSpinner().catch(() => {});
  await ema.settle(3_000);
  const landing = await dump(page, 'CLOSING landing');
  await page.screenshot({ path: 'test-results/adhoc/probe-closing-landing.png', fullPage: true });
  const tabs = [...new Set(landing.buttons.concat(landing.tabs || []))].filter((t) => /clos|payment|adp|ema/i.test(t) && !/Enrollment|Collection|Setup|Operations/i.test(t));
  console.log(`CLOSING tabs: ${JSON.stringify(tabs)}`);
  for (const t of tabs) {
    await ema.goto('/ema/app-closing-payment-setup');
    await ema.waitForIdle();
    await ema.settle(2_000);
    if (!(await clickTab(page, ema, t))) continue;
    const list = await dump(page, `CLOSING tab ${t} (list)`);
    await allOptions(page, list);
    await page.screenshot({ path: `test-results/adhoc/probe-closing-${t.replace(/\W+/g, '-')}-list.png`, fullPage: true });
    const add = page.locator('button:has(i.ri-add-fill)').locator('visible=true').first();
    if (await add.isVisible({ timeout: 5_000 }).catch(() => false)) {
      await add.click({ timeout: 60_000 });
      await ema.waitForIdle();
      await ema.settle(3_000);
      const form = await dump(page, `CLOSING tab ${t} + Add`);
      await allOptions(page, form);
      await page.screenshot({ path: `test-results/adhoc/probe-closing-${t.replace(/\W+/g, '-')}-form.png`, fullPage: true });
    } else console.log(`  tab "${t}": no Add button`);
  }
});
