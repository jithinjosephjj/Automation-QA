const { test } = require('../../fixtures/test-fixtures');

// 14-12-2026: Lot Generation became a 3-step wizard (Lot Configuration ->
// Product & Weight Details -> Review & Submit). Maps each step; never submits.
const INWARD = process.env.INWARD || '1299';

async function dump(page, label) {
  const info = await page.evaluate(() => {
    const vis = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
    const sel = [...document.querySelectorAll('ng-select')].map((el) => {
      const host = el.closest('sioniq-ng-select');
      const name = (host && host.getAttribute('controlname')) || el.getAttribute('formcontrolname') || '?';
      const val = (el.querySelector('.ng-value') || {}).innerText || '';
      return `${vis(el) ? 'V' : 'h'} ${name}${el.classList.contains('ng-select-disabled') ? ' [disabled]' : ''} = ${val.trim()}`;
    });
    const btns = [...document.querySelectorAll('button')].filter(vis).map((b) => b.innerText.trim()).filter(Boolean);
    const steps = [...document.querySelectorAll('[class*=step]')].filter(vis).map((s) => s.innerText.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 80);
    return { sel, btns, steps: [...new Set(steps)] };
  });
  console.log(`\n=== ${label} ===\nSELECTS:\n${info.sel.join('\n')}\nBUTTONS: ${info.btns.join(' | ')}\nSTEPS: ${info.steps.join(' | ')}`);
}

test('lot wizard probe', async ({ loginPage, page }) => {
  test.setTimeout(600_000);
  const { LotGenerationPage } = require('../../pages/LotGenerationPage');
  const lot = new LotGenerationPage(page);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await lot.open();
  await lot.waitForSpinner();
  await lot.addBtn.click({ timeout: 60_000 });
  await lot.select('masterDataValueID_JewelleryItemType').waitFor({ state: 'visible', timeout: 30_000 });
  await dump(page, 'after Add');
  await lot.pick('masterDataValueID_JewelleryItemType', 'Metal', { exact: true });
  await lot.pick('masterDataValueID_StockSourceType', 'Inward', { exact: true });
  await lot.pick('fromTransactionTypeID', 'Metal Inward', { exact: true });
  await lot.pick('vendorFilter', 'RAJA', { closePanel: true }).catch((e) => console.log('vendor skipped', String(e).slice(0, 100)));
  await lot.waitForIdle();
  await lot.settle(2_500);
  await dump(page, 'after filters');
  const row = lot.rowMatcher(INWARD).first();
  await row.waitFor({ state: 'visible', timeout: 30_000 });
  await row.getByRole('checkbox').first().check({ force: true });
  await lot.settle(3_000);
  await dump(page, 'after row tick');
  await page.screenshot({ path: 'test-results/lot-wizard-after-tick.png', fullPage: true });
  // walk back to step 1 if the wizard advanced by itself
  const step1 = page.getByText('Lot Configuration').first();
  if (await step1.isVisible().catch(() => false)) {
    await step1.click().catch(() => {});
    await lot.settle(2_000);
    await dump(page, 'after clicking Step 1 header');
    await page.screenshot({ path: 'test-results/lot-wizard-step1.png', fullPage: true });
  }
});
