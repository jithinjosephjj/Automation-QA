const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026, saves nothing): Accounts Payable advance for
 * RAJA -> Advance Amount -> "Make Payment" dialog: every mode button, the
 * cheque mode's fields and selects (with options), the dialog's buttons.
 * Closes the dialog and leaves without Submit.
 */
async function dumpDialog(page, label) {
  const info = await page.evaluate(() => {
    const d = [...document.querySelectorAll('.modal, [role=dialog], ngb-modal-window, .offcanvas, .modal-content')].filter((x) => x.offsetParent).pop() || document.body;
    const cap = (n) => { const b = n.closest('.form-group, .col, [class*="col-"], div'); const l = b && (b.querySelector('label') || b.previousElementSibling); return (l ? l.textContent : '').replace(/\s+/g, ' ').trim().slice(0, 40); };
    const vis = (n) => !!n.offsetParent;
    return {
      selects: [...d.querySelectorAll('sioniq-ng-select, ng-select')].filter(vis).filter((n) => !n.closest('sioniq-ng-select') || n.matches('sioniq-ng-select')).map((n) => { const ng = n.matches('ng-select') ? n : n.querySelector('ng-select'); return `${n.getAttribute('controlname') || n.getAttribute('formcontrolname') || ng?.getAttribute('formcontrolname') || ng?.id || '?'} [${cap(n)}]=${[...n.querySelectorAll('.ng-value')].map((v) => v.textContent.replace(/×/g, '').trim()).join('|') || '(empty)'}${ng?.classList.contains('ng-select-disabled') ? ' (ro)' : ''}${ng?.classList.contains('ng-invalid') ? ' (invalid)' : ''}`; }),
      inputs: [...d.querySelectorAll('input:not([type=checkbox]):not([type=radio]):not([role=combobox]), textarea')].filter(vis).filter((i) => !i.closest('ng-select')).map((i) => `${i.getAttribute('formcontrolname') || i.id || i.placeholder || i.type} [${cap(i)}]=${i.value}${i.disabled || i.readOnly ? ' (ro)' : ''}${i.classList.contains('ng-invalid') ? ' (invalid)' : ''}`).slice(0, 60),
      checks: [...d.querySelectorAll('input[type=checkbox], input[type=radio]')].filter(vis).map((c) => `${c.type}:${c.getAttribute('formcontrolname') || c.id || ''}:${(c.closest('label') || c.parentElement)?.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)}=${c.checked}`),
      buttons: [...d.querySelectorAll('button')].filter(vis).map((b) => (b.textContent.replace(/\s+/g, ' ').trim() || `[icon ${[...b.querySelectorAll('i')].map((i) => i.className).join(',')}]`) + (b.disabled ? '(disabled)' : '')).filter((t) => t && t.length < 60),
      headers: [...d.querySelectorAll('th')].filter(vis).map((h) => h.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean),
      rows: [...d.querySelectorAll('tbody tr')].filter(vis).map((r) => r.innerText.replace(/\s+/g, ' ').trim().slice(0, 300)).slice(0, 8),
      labels: [...d.querySelectorAll('label')].filter(vis).map((l) => l.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 80),
      text: d.innerText.replace(/\s+/g, ' ').trim().replace(/^.*?Sioniq QA POWERED BY © 2026 /, '').slice(0, 2500),
    };
  });
  console.log(`${label}: ${JSON.stringify(info)}`);
  return info;
}
async function options(page, ctl) {
  const host = page.locator(`sioniq-ng-select[controlname="${ctl}"] ng-select, ng-select[formcontrolname="${ctl}"], ng-select#${ctl}`).locator('visible=true').last();
  if (!(await host.count())) { console.log(`  OPTIONS ${ctl}: (absent)`); return []; }
  if (await page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) await page.keyboard.press('Escape');
  await host.locator('.ng-select-container').click({ timeout: 5_000 }).catch(() => {});
  await page.waitForTimeout(2_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents().catch(() => [])).map((t) => t.trim()).filter(Boolean);
  console.log(`  OPTIONS ${ctl}: ${opts.length} -> ${JSON.stringify(opts.slice(0, 30))}`);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}
function watchApi(page) {
  const seen = new Set();
  page.on('request', (q) => {
    const u = q.url();
    if (/\.(js|css|png|jpg|svg|woff2?|ico|json|map)(\?|$)/i.test(u) || /KeepAlive|Translation|GetMenu|Notification|google|gstatic|ViewTableSettings|ShortCutKey/i.test(u)) return;
    if (!['GET', 'POST', 'PUT'].includes(q.method())) return;
    const key = `${q.method()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]}`;
    if (seen.has(key)) return;
    seen.add(key);
    console.log(`  API ${key}${q.method() !== 'GET' ? ` body=${(q.postData() || '').slice(0, 400)}` : ''}`);
  });
  page.on('response', async (r) => {
    const u = r.url();
    if (!/Payable|PaymentMode|SubPaymentMode|Bank|Cheque/i.test(u) || /KeepAlive|Translation|\.js|html/i.test(u)) return;
    console.log(`  RESP ${r.status()} ${u.replace(/^https?:\/\/[^/]+/, '').split('?')[0]} ${(await r.text().catch(() => '')).slice(0, 900)}`);
  });
}

test('PROBE accounts payable Make Payment dialog (cheque mode, no save)', async ({ loginPage, logisticsSales, page }) => {
  test.setTimeout(600_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  watchApi(page);
  const base = logisticsSales;
  await base.goto('/fin/add-accounts-payable');
  await base.waitForIdle();
  await base.waitForSpinner().catch(() => {});
  await base.settle(3_000);
  await base.pick('masterDataValueID_PayeeType', 'Vendor', { exact: true });
  await base.settle(1_500);
  await base.pick('transactionSubTypeID', 'Advance Payment', { exact: true });
  await base.settle(1_500);
  await base.pick('vendorCategoryID', 'Account Payable', { exact: true });
  await base.settle(1_500);
  await base.pick('vendorID', 'RAJA', { search: true });
  await base.waitForIdle();
  await base.settle(2_500);
  const amt = page.locator('input[formcontrolname="paidAmountTran"]').locator('visible=true').first();
  await amt.fill('1000');
  await amt.blur();
  await base.settle(1_500);
  await dumpDialog(page, 'AP form with amount');
  const mp = page.locator('button').filter({ hasText: /Make Payment/ }).locator('visible=true').first();
  console.log(`  Make Payment disabled: ${await mp.isDisabled().catch(() => '?')}`);
  await mp.click({ timeout: 30_000 });
  await base.waitForIdle();
  await base.settle(3_000);
  const dlg = await dumpDialog(page, 'MAKE PAYMENT dialog');
  await page.screenshot({ path: 'test-results/adhoc/probe-ap-make-payment.png', fullPage: true });
  for (const s of dlg.selects) { const c = s.split(' ')[0]; if (c !== '?' && !/\(ro\)/.test(s)) await options(page, c); }
  // mode buttons: click the one that says Cheque
  const modeBtn = page.locator('.modal button, [role=dialog] button, ngb-modal-window button').filter({ hasText: /cheque/i }).locator('visible=true').first();
  if (await modeBtn.isVisible({ timeout: 3_000 }).catch(() => false)) {
    console.log(`  cheque mode button: "${(await modeBtn.textContent()).trim()}"`);
    await modeBtn.click();
    await base.waitForIdle();
    await base.settle(3_000);
    const after = await dumpDialog(page, 'MAKE PAYMENT after cheque mode');
    await page.screenshot({ path: 'test-results/adhoc/probe-ap-make-payment-cheque.png', fullPage: true });
    for (const s of after.selects) { const c = s.split(' ')[0]; if (c !== '?' && !/\(ro\)/.test(s)) await options(page, c); }
  } else {
    // maybe the mode is a select - find one with a Cheque option
    for (const s of dlg.selects) {
      const c = s.split(' ')[0];
      const opts = await options(page, c);
      const ch = opts.find((o) => /cheque/i.test(o));
      if (ch) {
        await base.pick(c, ch, { exact: true });
        await base.waitForIdle();
        await base.settle(3_000);
        const after = await dumpDialog(page, `MAKE PAYMENT after ${c}=${ch}`);
        await page.screenshot({ path: 'test-results/adhoc/probe-ap-make-payment-cheque.png', fullPage: true });
        for (const s2 of after.selects) { const c2 = s2.split(' ')[0]; if (c2 !== '?' && c2 !== c && !/\(ro\)/.test(s2)) await options(page, c2); }
        break;
      }
    }
  }
  await page.keyboard.press('Escape').catch(() => {});
});
