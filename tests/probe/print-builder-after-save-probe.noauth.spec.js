const { test } = require('../../fixtures/test-fixtures');

/**
 * Probe (04-12-2026): what blocks the back arrow right after Save Template?
 * Reopens NAME (default "ADP Closing1203"), presses Save Template (an
 * UPDATE of that template, nothing new), then every 500 ms for 20 s logs the
 * element at the back arrow's centre and at Save Template's centre, the
 * overlays / toasts / modals on screen, and the button texts; then tries the
 * back-arrow click with a short timeout and logs the full Playwright error.
 * Run: NAME="ADP Closing1203" npx playwright test tests/probe/print-builder-after-save-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('PROBE after save: what covers the back arrow', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  const name = process.env.NAME || 'ADP Closing1203';
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.openFromMenu();
  await printBuilder.openExisting(name);
  const back = page.locator('button:has(i.ri-arrow-go-back-fill)').locator('visible=true').first();
  const save = page.locator('button').filter({ hasText: /Save Template|Saving/ }).locator('visible=true').first();
  const bb = await back.boundingBox();
  const sb = await save.boundingBox();
  const snap = (label) => page.evaluate(({ bb, sb, label }) => {
    const at = (b) => { if (!b) return 'n/a'; const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e ? `${e.tagName}.${e.className.toString().slice(0, 60)}${e.closest('button') ? ' (in button: ' + (e.closest('button').textContent || '').trim().slice(0, 20) + ')' : ''}` : 'none'; };
    const vis = (n) => !!n.offsetParent || getComputedStyle(n).position === 'fixed';
    const overlays = [...document.querySelectorAll('.ngx-spinner-overlay, .modal.show, .modal-backdrop, .offcanvas.show, .offcanvas-backdrop, ngb-modal-window, .swal2-container, [class*="toast"], .cdk-overlay-backdrop, [class*="backdrop"], [class*="loader"]')]
      .filter(vis).map((n) => { const r = n.getBoundingClientRect(); return `${n.tagName}.${n.className.toString().slice(0, 50)} ${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} op=${getComputedStyle(n).opacity} "${(n.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50)}"`; });
    return `${label}: back@ ${at(bb)} | save@ ${at(sb)} | overlays ${JSON.stringify(overlays)}`;
  }, { bb, sb, label });
  console.log(await snap('before save'));
  const t0 = Date.now();
  const resp = page.waitForResponse((r) => /PrintTemplate\/(Create|Update)PrintTemplate/i.test(r.url()), { timeout: 120_000 }).then((r) => { console.log(`SAVE RESPONSE +${Date.now() - t0} ms ${r.status()}`); return r; }).catch(() => null);
  await save.click();
  for (let i = 0; i < 40; i++) {
    console.log(await snap(`+${Date.now() - t0} ms`));
    await page.waitForTimeout(500);
  }
  await resp;
  await page.screenshot({ path: 'test-results/screens/probe-prb-after-save.png' });
  try {
    await back.click({ timeout: 5_000 });
    await page.waitForURL((u) => /template-list|invoice-dashboard/.test(u.pathname), { timeout: 10_000 });
    console.log(`back click OK -> ${page.url()}`);
  } catch (e) {
    console.log(`BACK CLICK ERROR (full):\n${String(e).slice(0, 2500)}`);
  }
});
