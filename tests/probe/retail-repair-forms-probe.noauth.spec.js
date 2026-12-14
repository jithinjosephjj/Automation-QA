const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only, nothing saved): maps the RETAIL repair screens at Kakkanad
// (10-12-2026) - Retail Operations > Operations > Estimations "Repair
// Estimation" tab, the Registrations page (repair registration tab), the
// Repair page (issue / receipt / delivery tabs). Dumps the URL, tabs, the
// form's selects (controlname, label, value, options of the key ones), inputs
// and buttons after "+". Run:
//   npx playwright test tests/probe/retail-repair-screens-probe.noauth.spec.js --project=no-auth --reporter=line
test('PROBE retail repair forms at Kakkanad', async ({ loginPage, orderEstimation: est, page }) => {
  test.setTimeout(900_000);
  await loginPage.ensureLoggedIn();

  const dump = async (label) => {
    const info = await page.evaluate(() => {
      const vis = (n) => !!(n.offsetParent || n.getClientRects().length);
      const labelOf = (n) => {
        let p = n;
        for (let i = 0; i < 4 && p; i++) {
          p = p.parentElement;
          const l = p && p.querySelector('label');
          if (l && l.textContent.trim()) return l.textContent.trim();
        }
        return '';
      };
      return {
        url: location.pathname,
        tabs: [...document.querySelectorAll('[role="tab"], .nav-link')].filter(vis).map((t) => t.textContent.trim()).filter(Boolean),
        selects: [...document.querySelectorAll('sioniq-ng-select')].filter(vis).map((n) => {
          const ng = n.querySelector('ng-select');
          const val = [...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|');
          return `${n.getAttribute('controlname') || (ng && ng.getAttribute('formcontrolname')) || '?'} [${labelOf(n)}] = ${val || '-'}${ng && ng.className.includes('ng-select-disabled') ? ' (disabled)' : ''}`;
        }),
        inputs: [...document.querySelectorAll('input, textarea')].filter(vis).filter((n) => n.type !== 'hidden').map((n) =>
          `${n.id || n.getAttribute('formcontrolname') || n.name || n.type} [${labelOf(n)}] = "${n.value}"${n.disabled || n.readOnly ? ' (ro)' : ''}`),
        buttons: [...document.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.trim() || b.getAttribute('title') || (b.querySelector('i') && b.querySelector('i').className) || '?')).filter(Boolean),
        headers: [...document.querySelectorAll('th')].filter(vis).map((t) => t.textContent.trim()).filter(Boolean),
        rows: [...document.querySelectorAll('tbody tr')].filter(vis).slice(0, 3).map((r) => r.innerText.replace(/\s+/g, ' ').slice(0, 200)),
      };
    });
    console.log(`\n=== ${label} ===\n${JSON.stringify(info, null, 1)}`);
  };
  const optionsOf = async (controlname) => {
    const host = est.select(controlname);
    if (!(await host.isVisible().catch(() => false))) { console.log(`  options ${controlname}: not visible`); return []; }
    await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
    await page.waitForTimeout(2_000);
    const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
    console.log(`  options ${controlname}: ${JSON.stringify(opts.slice(0, 30))}`);
    await page.keyboard.press('Escape').catch(() => {});
    return opts;
  };
  page.on('response', async (r) => {
    if (r.request().method() !== 'GET' && /Repair/i.test(r.url())) console.log(`API ${r.request().method()} ${r.status()} ${r.url().replace(/^https?:[/][/][^/]+/, '')}`);
  });


  const openForm = async (route, tab, label) => {
    await est.goto(route);
    await est.waitForSpinner();
    await est.settle(2_000);
    await dump(label + ' page');
    if (tab) { await page.getByRole('tab', { name: tab }).first().click({ timeout: 60_000 }); await est.waitForSpinner(); await est.settle(3_000); await dump(label + ' tab ' + tab); }
    await page.locator('button:has(i.ri-add-fill)').locator('visible=true').first().click({ timeout: 60_000 });
    await est.settle(4_000);
    await dump(label + ' form');
    const s2 = await page.evaluate(() => [...document.querySelectorAll('sioniq-ng-select')].filter((n) => n.offsetParent).map((n) => n.getAttribute('controlname')).filter(Boolean));
    for (const c of s2.slice(0, 14)) await optionsOf(c);
  };
  await openForm('/pos/app-retail-repair-setup', /Repair Delivery/, 'DELIVERY');
  await openForm('/pos/app-retail-repair-setup', /Repair Registration/, 'REGISTRATION');
  await est.pick('masterDataValueID_RepairEntryMode', 'Estimation', { exact: true }).catch((e) => console.log('entry ' + e)); await est.settle(3_000); await dump('REGISTRATION Estimation mode');
  const s4 = await page.evaluate(() => [...document.querySelectorAll('sioniq-ng-select')].filter((n) => n.offsetParent).map((n) => n.getAttribute('controlname')).filter(Boolean)); for (const c of s4.slice(0, 4)) await optionsOf(c);
  await openForm('/pos/app-order-estimation-setup', /Repair Estimation/, 'ESTIMATION');
  await est.pick('masterDataValueID_RepairEstimationType', 'Delivery', { exact: true }).catch((e) => console.log('type ' + e)); await est.settle(3_000); await dump('ESTIMATION Delivery type');
  const s5 = await page.evaluate(() => [...document.querySelectorAll('sioniq-ng-select')].filter((n) => n.offsetParent).map((n) => n.getAttribute('controlname')).filter(Boolean)); for (const c of s5) await optionsOf(c);
});
