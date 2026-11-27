const { test } = require('../../fixtures/test-fixtures');

/**
 * SETUP HELPER (writes! user request 27-11-2026 "just go to currency page and
 * click on update"): Finance > Setup > Currency (/fin/currency-setup) shows
 * Indian Rupee for every business unit, but the stored location rows keep
 * getting reduced to one (CreateChequeRequest then answers 501 "No currency
 * is set for this business unit"). Clicking Update re-saves the form; the
 * spec logs the request body, the response and the rows the lookup holds
 * afterwards, named per unit.
 */
const NAMES = {
  '64f3d715-2416-4a0a-8eac-0af435456626': 'Kakkanad',
  '594cdc3a-7c9b-4ce8-8828-e3289d4abba5': 'Cochin',
  '69b15248-c6ca-4403-b074-08640840c2bd': 'Aluva',
  'da637540-7138-4fa1-b97d-1e36e14798ee': 'Palakkad',
  'b6dbc69a-036a-4b54-8e4a-2e4d635c8d84': 'Trivendrum',
};
const rowsOf = (body) => (Array.isArray(body) ? body : [body]).flatMap((c) => (c.currencyClientLocationRefDTL || []).map((r) => `${NAMES[r.refLocationID] || r.refLocationID} (${(r.locationCurrencyID || '').slice(0, 8)}, parent ${(r.currencyClientRefID || '').slice(0, 8)}, active ${r.active})`));

test('SETUP currency setup - click Update and read the stored rows', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  const base = logisticsSales;
  page.on('request', (q) => { if (/CurrencyClient/i.test(q.url()) && q.method() !== 'GET') console.log(`  REQ ${q.method()} ${q.url().split('/sioniq/')[1]} ${(q.postData() || '').slice(0, 1500)}`); });
  page.on('response', async (r) => {
    if (!/CurrencyClient/i.test(r.url()) || /\.js/.test(r.url())) return;
    const text = await r.text().catch(() => '');
    let rows = '';
    try { rows = rowsOf(JSON.parse(text)).join(' | '); } catch { /* not a currency body */ }
    console.log(`  RESP ${r.status()} ${r.url().split('/sioniq/')[1]?.split('?')[0]} ${rows ? `rows: ${rows}` : text.slice(0, 300)}`);
  });
  await base.goto('/fin/currency-setup');
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
  const before = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').replace(/^.*?CURRENCY SETUP/, 'CURRENCY SETUP').slice(0, 600));
  console.log(`PAGE BEFORE: ${before}`);
  await page.screenshot({ path: 'test-results/adhoc/currency-setup-before.png', fullPage: true });

  const update = page.locator('button').filter({ hasText: /^\s*Update\s*$/ }).locator('visible=true').last();
  await update.waitFor({ state: 'visible', timeout: 30_000 });
  const saved = page.waitForResponse((r) => /CurrencyClient/i.test(r.url()) && r.request().method() !== 'GET', { timeout: 60_000 }).catch(() => null);
  await update.click({ timeout: 30_000 });
  const resp = await saved;
  console.log(`UPDATE -> ${resp ? `${resp.status()} ${resp.url().split('/sioniq/')[1]}` : 'no save request within 60 s'}`);
  await base.waitForIdle();
  await base.settle(3_000);
  const toasts = (await page.locator('.toast, .toast-message, [role="alert"], .swal2-container').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  console.log(`TOASTS: ${JSON.stringify(toasts)}`);
  // confirm dialog?
  const dlg = page.locator('.modal, [role="dialog"], ngb-modal-window, .swal2-container').locator('visible=true').last();
  if (await dlg.isVisible().catch(() => false)) {
    console.log(`DIALOG: ${((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').slice(0, 300)}`);
    const yes = dlg.locator('button').filter({ hasText: /Yes|OK|Confirm|Update|Save/i }).locator('visible=true').last();
    if (await yes.isVisible().catch(() => false)) { await yes.click(); await base.settle(3_000); }
  }
  await page.screenshot({ path: 'test-results/adhoc/currency-setup-after.png', fullPage: true });
  // re-read the stored rows
  await base.goto('/fin/currency-setup');
  await base.waitForIdle();
  await base.settle(4_000);
});
