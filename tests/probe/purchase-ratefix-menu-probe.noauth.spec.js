const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (17-11-2026): every sidebar link at the Kakkanad login,
 * grouped by route prefix - looking for the Purchase / Procurement screens
 * behind "Vendor Rate Fix", "Bullion Rate Fix", "B2B Vendor Rate Fix" and
 * "Unregistered Purchase" before any page object is written (never guess
 * routes).
 */
test('PROBE purchase / rate-fix menu links', async ({ loginPage, page }) => {
  test.setTimeout(180_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await page.waitForTimeout(3_000);
  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')]
    .map((a) => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') }))
    .filter((l) => l.href && l.href.startsWith('/') && l.text));
  const byPrefix = {};
  for (const l of links) { const p = l.href.split('/')[1]; (byPrefix[p] = byPrefix[p] || []).push(`${l.text} ${l.href}`); }
  for (const [p, list] of Object.entries(byPrefix)) console.log(`PREFIX /${p}: ${JSON.stringify(list)}`);
  const hits = links.filter((l) => /rate|fix|unregist|purchase|bullion/i.test(l.text + l.href));
  console.log(`RATE/PURCHASE HITS: ${JSON.stringify(hits)}`);
  // menu group captions (collapsed groups hide their links from a[href] -
  // dump every menu label too)
  const labels = await page.evaluate(() => [...document.querySelectorAll('aside *, app-sidebar *, .sidebar *, nav *')]
    .filter((n) => n.children.length === 0)
    .map((n) => n.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40));
  console.log(`MENU LABELS: ${JSON.stringify([...new Set(labels)])}`);
});
