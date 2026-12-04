const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (04-12-2026): does the Print Builder dashboard keep an
 * .ngx-spinner-overlay up after it boots? Boots the dashboard three times in
 * a row (route, sidebar, route after a search) and polls the overlay(s) for
 * 20 s each: count, bounding box, computed opacity / background, the owning
 * ngx-spinner name, and whether the New Template button is clickable.
 * Run: npx playwright test tests/probe/print-builder-overlay-probe.noauth.spec.js --project=no-auth --headed --reporter=line
 */
const overlayState = (page) => page.evaluate(() => [...document.querySelectorAll('.ngx-spinner-overlay')].map((o) => {
  const cs = getComputedStyle(o);
  const r = o.getBoundingClientRect();
  const sp = o.closest('ngx-spinner');
  return `name=${sp ? sp.getAttribute('name') || sp.getAttribute('ng-reflect-name') || '' : '-'} box=${Math.round(r.width)}x${Math.round(r.height)} display=${cs.display} opacity=${cs.opacity} bg=${cs.backgroundColor} z=${cs.zIndex} offsetParent=${!!o.offsetParent} text="${(o.innerText || '').trim().slice(0, 30)}"`;
}));

test('PROBE print builder spinner overlay', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  const poll = async (label) => {
    const t0 = Date.now();
    let last = '';
    while (Date.now() - t0 < 20_000) {
      const s = JSON.stringify(await overlayState(page));
      if (s !== last) { console.log(`${label} +${((Date.now() - t0) / 1000).toFixed(1)}s overlays: ${s}`); last = s; }
      await page.waitForTimeout(500);
    }
    const btn = page.locator('button').filter({ hasText: /New Template/ }).locator('visible=true').first();
    console.log(`${label}: New Template visible=${await btn.isVisible().catch(() => false)}`);
  };
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await poll('BOOT1 route');
  const ie = page.locator('a.side-nav-link').filter({ hasText: /^\s*Intelligence Engine\s*$/ }).locator('visible=true').first();
  console.log(`sidebar IE visible on the dashboard: ${await ie.isVisible().catch(() => false)}`);
  if (await ie.isVisible().catch(() => false)) {
    await ie.click({ force: true });
    await page.locator('a[href="/invoice-dashboard"]').locator('visible=true').first().click({ force: true, timeout: 10_000 }).catch((e) => console.log(`PB link: ${String(e).split('\n')[0]}`));
    await poll('BOOT2 sidebar');
  }
  await page.locator('.search-box input').first().fill('PRB', { force: true }).catch((e) => console.log(`search fill: ${String(e).split('\n')[0]}`));
  await page.waitForTimeout(3_000);
  await page.goto('/invoice-dashboard', { waitUntil: 'commit' });
  await poll('BOOT3 route after search');
  const ie2 = page.locator('a.side-nav-link').filter({ hasText: /^\s*Intelligence Engine\s*$/ }).locator('visible=true').first();
  if (await ie2.isVisible().catch(() => false)) {
    await ie2.click({ force: true });
    await page.locator('a[href="/invoice-dashboard"]').locator('visible=true').first().click({ force: true, timeout: 10_000 }).catch((e) => console.log(`PB link 2: ${String(e).split('\n')[0]}`));
    await poll('BOOT4 sidebar again');
  }
});
