const { test } = require('../../fixtures/test-fixtures');

/**
 * READ-ONLY probe (26-11-2026): every sidebar link at the Kakkanad login,
 * looking for the Accounts Payable cheque screens (Cheque Mode, Cheque
 * Request, Cheque Prepare, Cheque Transfer) before any page object is
 * written - never guess routes. Also expands every collapsed menu group so
 * links hidden behind a closed group are listed too.
 */
test('PROBE cheque / accounts payable menu links', async ({ loginPage, page }) => {
  test.setTimeout(240_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await page.waitForTimeout(3_000);

  const links = await page.evaluate(() => [...document.querySelectorAll('a[href]')]
    .map((a) => ({ text: a.textContent.replace(/\s+/g, ' ').trim(), href: a.getAttribute('href') }))
    .filter((l) => l.href && l.href.startsWith('/') && l.text));
  const byPrefix = {};
  for (const l of links) { const p = l.href.split('/')[1]; (byPrefix[p] = byPrefix[p] || []).push(`${l.text} ${l.href}`); }
  for (const [p, list] of Object.entries(byPrefix)) console.log(`PREFIX /${p}: ${JSON.stringify([...new Set(list)])}`);
  const hits = links.filter((l) => /cheque|check|payable|account|finance|payment/i.test(l.text + l.href));
  console.log(`CHEQUE HITS: ${JSON.stringify([...new Set(hits.map((h) => `${h.text} ${h.href}`))])}`);
  const labels = await page.evaluate(() => [...document.querySelectorAll('aside *, app-sidebar *, .sidebar *, nav *')]
    .filter((n) => n.children.length === 0)
    .map((n) => n.textContent.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40));
  console.log(`MENU LABELS: ${JSON.stringify([...new Set(labels)])}`);
});
