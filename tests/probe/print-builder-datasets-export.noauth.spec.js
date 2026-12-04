const fs = require('fs');
const path = require('path');
const { test } = require('../../fixtures/test-fixtures');
const { PrintBuilderPage } = require('../../pages/PrintBuilderPage');

/**
 * READ-ONLY export (04-12-2026): every transaction type's print datasets and
 * the dataset the chain's rule picks (PrintBuilderPage.chooseDataset), for the
 * user to check. Opens New Template once; the designer loads
 * PrintDataSetConfiguration/GetAllPrintDataSetConfigurationsTransactionTypeByDataType
 * (all datasets of all types) - that body is the source. Nothing is saved.
 * Writes print-builder-datasets.md and .csv in the project root.
 * Run: npx playwright test tests/probe/print-builder-datasets-export.noauth.spec.js --project=no-auth --headed --reporter=line
 */
test('EXPORT print datasets per transaction type', async ({ loginPage, printBuilder, page }) => {
  test.setTimeout(300_000);
  const types = require(path.join(__dirname, '..', '..', 'fixtures', 'print-builder-transaction-types.json'));
  const allResp = page.waitForResponse((r) => /GetAllPrintDataSetConfigurationsTransactionTypeByDataType/i.test(r.url()), { timeout: 120_000 });
  await loginPage.ensureLoggedIn({ bu: process.env.SIONIQ_BU || 'Kakkanad' });
  await printBuilder.openFromMenu();
  await printBuilder.newTemplate();
  const rows = await (await allResp).json();
  console.log(`datasets returned: ${rows.length}`);
  const byType = {};
  for (const r of rows) {
    if (r.active === false) continue;
    (byType[r.transactionTypeName] = byType[r.transactionTypeName] || []).push(r.name);
  }
  const out = types.map((t, i) => {
    const ds = (byType[t] || []).slice().sort((a, b) => a.localeCompare(b));
    return { n: i + 1, type: t, pick: PrintBuilderPage.chooseDataset(ds), datasets: ds };
  });
  const flag = (o) => {
    if (!o.datasets.length) return 'no datasets';
    if (/custom/i.test(o.pick || '')) return 'only Custom sets';
    if (!/(header|item\s*details?|invoice\s*details?|metal\s*details?|stone\s*details?|brand\s*details?)/i.test(o.pick || '')) return 'no preferred name - first one taken';
    return '';
  };
  const md = [
    '# Print Builder datasets per transaction type',
    '',
    `Read from qa ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC. "Pick" is what the template script will use: a Header dataset, else Item Details, Invoice Details, Metal Details, Stone Details, Brand Details (shortest name in a tier, Custom sets never); else the first remaining name.`,
    '',
    '| # | Transaction type | Pick | Note | All datasets |',
    '|---|---|---|---|---|',
    ...out.map((o) => `| ${o.n} | ${o.type} | ${o.pick || '-'} | ${flag(o)} | ${o.datasets.join('; ')} |`),
    '',
  ].join('\n');
  const root = path.join(__dirname, '..', '..');
  fs.writeFileSync(path.join(root, 'print-builder-datasets.md'), md);
  const esc = (s) => `"${String(s).replace(/"/g, '""')}"`;
  fs.writeFileSync(path.join(root, 'print-builder-datasets.csv'), ['No,Transaction type,Pick,Note,All datasets', ...out.map((o) => [o.n, o.type, o.pick || '', flag(o), o.datasets.join('; ')].map(esc).join(','))].join('\r\n'));
  const flagged = out.filter((o) => flag(o));
  console.log(`types ${out.length}; flagged ${flagged.length}: ${JSON.stringify(flagged.map((o) => `${o.type} -> ${o.pick || '-'} (${flag(o)})`))}`);
  const missing = types.filter((t) => !byType[t]);
  console.log(`types with no dataset rows: ${JSON.stringify(missing)}`);
  // leave the unsaved designer the in-app way
  await printBuilder.backToList().catch(() => {});
});
