const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (02-12-2026): the "Inhouse Remodel" tab on the Issue list
 * (/inv/app-issue-list) and, when it exists, on the Receipt list. Logs every
 * select with its options (Issue For, Inhouse Remodel Type, Employee, Stock
 * Source Type), then tries each Stock Source Type to see what the form
 * reveals (scan box / transaction type / grid). Nothing is saved.
 */

async function describeForm(page, label) {
  const info = await page.evaluate(() => {
    const vis = (n) => !!n.offsetParent;
    const selects = [...document.querySelectorAll('ng-select')].filter(vis).map((s) => {
      const wrap = s.closest('sioniq-ng-select') || s.parentElement;
      const lbl = wrap && wrap.querySelector('label') ? wrap.querySelector('label').textContent.replace(/\s+/g, ' ').trim() : '';
      const prev = s.closest('.form-group, .col, div');
      const lbl2 = prev && prev.querySelector('label') ? prev.querySelector('label').textContent.replace(/\s+/g, ' ').trim() : '';
      const val = s.querySelector('.ng-value') ? s.querySelector('.ng-value').textContent.replace(/\s+/g, ' ').trim() : '';
      return `${lbl || lbl2}|${s.getAttribute('formcontrolname') || (wrap && wrap.getAttribute('controlname')) || ''}|${val}|${s.classList.contains('ng-select-disabled') ? 'disabled' : ''}`;
    });
    const inputs = [...document.querySelectorAll('input:not([type=checkbox]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select'))
      .map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type}=${i.value}${i.disabled ? ' (disabled)' : ''}`);
    const buttons = [...document.querySelectorAll('button')].filter(vis).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const heads = [...document.querySelectorAll('thead th')].filter(vis).map((t) => t.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rows = [...document.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 140)).slice(0, 5);
    const sections = [...document.querySelectorAll('h4, h5, h6, .card-title, .section-title, legend')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return { selects, inputs, buttons, heads, rows, sections, url: location.pathname };
  });
  console.log(`FORM ${label}: ${JSON.stringify(info)}`);
  return info;
}

async function optionsOf(page, remodelWorkflow, index) {
  const sel = page.locator('ng-select').locator('visible=true').nth(index);
  await sel.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(1_500);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  return opts;
}

test('PROBE inhouse remodel issue + receipt forms', async ({ loginPage, remodelWorkflow, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });

  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')].map((a) => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') })).filter((l) => l.href && l.href.startsWith('/')));
  console.log('MENU HITS inhouse/bandini/remodel: ' + JSON.stringify([...new Set(links.filter((l) => /inhouse|bandini|remodel/i.test(l.text + l.href)).map((l) => l.text + ' ' + l.href))]));
  for (const route of ['/inv/app-issue-list', '/inv/app-receipt-list']) {
    await remodelWorkflow.goto(route);
    await remodelWorkflow.waitForIdle();
    await page.waitForTimeout(2_000);
    const tabs = await page.getByRole('tab').allInnerTexts().catch(() => []);
    console.log(`TABS ${route}: ${JSON.stringify(tabs.map((t) => t.trim()))}`);
    const tab = page.getByRole('tab', { name: /Inhouse Remodel|Bandini/i });
    if (!(await tab.count())) { console.log(`NO Inhouse Remodel tab on ${route}`); continue; }
    await tab.click({ timeout: 60_000 });
    await remodelWorkflow.waitForIdle();
    await page.waitForTimeout(2_000);
    const listHeads = await page.locator('thead th').locator('visible=true').allInnerTexts().catch(() => []);
    const listRows = await page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => []);
    console.log(`LIST ${route}: heads ${JSON.stringify(listHeads.map((t) => t.trim()))} rows ${JSON.stringify(listRows.slice(0, 4).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 160)))}`);
    await remodelWorkflow.clickVisibleAdd();
    await page.screenshot({ path: `test-results/screens/probe-inhouse-remodel-${route.includes('issue') ? 'issue' : 'receipt'}-blank.png`, fullPage: true });
    const form = await describeForm(page, `${route} blank`);
    for (let i = 0; i < form.selects.length; i++) {
      console.log(`OPTIONS[${i}] ${form.selects[i]}: ${JSON.stringify(await optionsOf(page, remodelWorkflow, i))}`);
    }

    if (route.includes('issue')) {
      // fill the header, then try every Stock Source Type
      const typeSel = page.locator('label:text-is("Inhouse Remodel Type")').last().locator('xpath=following::ng-select[1]');
      await typeSel.locator('.ng-select-container').click();
      await page.waitForTimeout(1_200);
      await page.locator('.ng-dropdown-panel .ng-option').first().click().catch(() => page.keyboard.press('Escape'));
      await page.waitForTimeout(1_500);
      const empSel = page.locator('label:text-is("Employee")').last().locator('xpath=following::ng-select[1]');
      await empSel.locator('.ng-select-container').click();
      await page.waitForTimeout(1_200);
      const emps = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
      console.log(`EMPLOYEES: ${JSON.stringify(emps)}`);
      const ubaid = page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /Ubaid/i }).first();
      if (await ubaid.isVisible().catch(() => false)) await ubaid.click(); else await page.locator('.ng-dropdown-panel .ng-option').first().click().catch(() => page.keyboard.press('Escape'));
      await page.waitForTimeout(1_500);
      await describeForm(page, 'issue after type + employee');

      const sst = page.locator('label:text-is("Stock Source Type")').last().locator('xpath=following::ng-select[1]');
      await sst.locator('.ng-select-container').click();
      await page.waitForTimeout(1_200);
      const sources = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
      await page.keyboard.press('Escape');
      console.log(`STOCK SOURCE TYPES: ${JSON.stringify(sources)}`);
      for (const src of sources) {
        await sst.locator('.ng-select-container').click();
        await page.waitForTimeout(1_000);
        await page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first().click();
        await remodelWorkflow.waitForIdle();
        await page.waitForTimeout(2_500);
        const f = await describeForm(page, `issue source=${src}`);
        for (let i = 0; i < f.selects.length; i++) {
          if (/Stock Source|Issue For|Remodel Type|Employee\|/.test(f.selects[i])) continue;
          console.log(`  OPTIONS[${i}] ${f.selects[i]}: ${JSON.stringify(await optionsOf(page, remodelWorkflow, i))}`);
        }
        await page.screenshot({ path: `test-results/screens/probe-inhouse-remodel-issue-${src.replace(/\W+/g, '_')}.png`, fullPage: true });
      }
    }
  }
});
