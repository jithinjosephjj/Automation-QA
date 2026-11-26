const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026): the "From - To" PrimeNG range picker of the
 * Bank Management lists at Cochin. Opens the panel, dumps every control in
 * it, clicks the "All" quick range (the most specific element), then any
 * Apply / OK button, logging the list query filters and the input value.
 */
test('PROBE bank management date bar quick ranges', async ({ loginPage, accountsPayableCheque: ap, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: 'Cochin' });
  page.on('request', (q) => { if (/GetAllChequePrepareWithPagination/i.test(q.url())) console.log(`  LIST QUERY ${(q.postData() || '').slice(0, 330)}`); });
  await ap.openBankManagementTab('Cheque Prepare');
  const bar = page.locator('.datefilter input.p-datepicker-input, sioniq-calendar input').locator('visible=true').first();
  console.log(`bar count ${await bar.count()} value "${await bar.inputValue().catch(() => '?')}"`);
  await bar.click();
  const panel = page.locator('.sioniq-calendar-panel').locator('visible=true').last();
  await panel.waitFor({ state: 'visible', timeout: 10_000 });
  const controls = await panel.evaluate((p) => [...p.querySelectorAll('button, li, a, [role=button], .quick-range, [class*=quick] *, [class*=preset] *, [class*=range] *')]
    .filter((e) => e.offsetParent && e.children.length <= 2)
    .map((e) => `${e.tagName}.${String(e.className).slice(0, 60)} "${e.textContent.replace(/\s+/g, ' ').trim().slice(0, 30)}"`).slice(0, 60));
  console.log(`PANEL CONTROLS: ${JSON.stringify(controls)}`);
  const html = await panel.evaluate((p) => p.innerHTML.replace(/\s+/g, ' ').slice(0, 2500));
  console.log(`PANEL HTML: ${html}`);
  await page.screenshot({ path: 'test-results/adhoc/probe-datebar-panel.png' });

  const all = panel.locator('button, li, a, span, div').filter({ hasText: /^\s*All\s*$/ }).last();
  console.log(`"All" candidates: ${await panel.locator('button, li, a, span, div').filter({ hasText: /^\s*All\s*$/ }).count()}; last = ${await all.evaluate((e) => `${e.tagName}.${e.className}`).catch(() => '?')}`);
  await all.click({ timeout: 5_000 }).catch((e) => console.log(`click All: ${String(e).split('\n')[0]}`));
  await page.waitForTimeout(2_500);
  console.log(`after All: value "${await bar.inputValue().catch(() => '?')}", panel open ${await panel.isVisible().catch(() => false)}, panel head "${((await panel.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 120)}"`);
  const apply = panel.locator('button').filter({ hasText: /Apply|OK|Done|Search|Go/i }).last();
  if (await apply.isVisible({ timeout: 1_000 }).catch(() => false)) {
    console.log(`apply button "${(await apply.textContent()).trim()}"`);
    await apply.click();
    await page.waitForTimeout(3_000);
    console.log(`after Apply: value "${await bar.inputValue().catch(() => '?')}"`);
  }
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(2_000);
  console.log(`after Escape: value "${await bar.inputValue().catch(() => '?')}", rows ${JSON.stringify((await page.locator('tbody tr').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim().slice(0, 100)).slice(0, 8))}`);
  // the green "more" button next to the bar?
  const more = page.locator('.datefilter__more-btn').locator('visible=true').first();
  if (await more.count()) {
    await more.click().catch(() => {});
    await page.waitForTimeout(2_000);
    console.log(`after more-btn: popup ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('.modal, .dropdown-menu.show, .p-overlaypanel, [role=dialog]')].filter((d) => d.offsetParent).map((d) => d.innerText.replace(/\s+/g, ' ').slice(0, 300))))}`);
    await page.screenshot({ path: 'test-results/adhoc/probe-datebar-more.png' });
    await page.keyboard.press('Escape').catch(() => {});
  }
});
