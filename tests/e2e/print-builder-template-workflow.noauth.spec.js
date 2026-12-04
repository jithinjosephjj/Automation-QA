const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

const state = makeState('e2e-print-builder-state.json');

/**
 * E2E WORKFLOW — PRINT BUILDER: a new print template from the menu to the list, at Kakkanad.
 * Requested 04-12-2026 ("create print builder flow . go to print builder .
 * intelligence engine>print builder"). The screen is Intelligence Engine >
 * Print Builder (/invoice-dashboard); its "+ New Template" opens the canvas
 * designer (/custom-print-template-builder/<guid>).
 *
 *   TC-PRB-01  Sidebar Intelligence Engine > Print Builder: the dashboard
 *              renders (category counts, Recent list, New Template button)
 *   TC-PRB-02  New Template -> designer: Rename (more menu) to a unique name,
 *              Transaction type "Metal Inward", Insert > Text > Heading and
 *              Text Box on the page (Layers 2), Save Template ->
 *              CreatePrintTemplate "Saved successfully!"
 *   TC-PRB-03  Dashboard: Search lists the new template with Path = the
 *              transaction type (list response + UI row)
 *   TC-PRB-04  Edit on the row reopens the designer with the saved name,
 *              transaction type and layers
 *
 * Numbers chain through e2e-print-builder-state.json.
 * MUST run headed - see README (Device Radar gate + Local Network Access).
 */

const HEAD_OFFICE = 'Kakkanad';

const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}${p(d.getMonth() + 1)}-${p(d.getHours())}${p(d.getMinutes())}`;
};

const DATA = {
  namePrefix: process.env.PRINT_TEMPLATE_PREFIX || 'PRB Auto',
  transactionType: process.env.PRINT_TRANSACTION_TYPE || 'Metal Inward',
  elements: [['Text', 'Heading'], ['Text', 'Text Box']],
};

test.describe('Print Builder - New Template - Workflow', () => {
  test('TC-PRB-01 Kakkanad: Intelligence Engine > Print Builder opens the dashboard', async ({ loginPage, printBuilder, page }) => {
    test.setTimeout(300_000);
    state.reset();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });

    const list = await printBuilder.openFromMenu();
    expect(new URL(page.url()).pathname, 'Print Builder route').toBe('/invoice-dashboard');
    await expect(printBuilder.newTemplateBtn.first()).toBeVisible();
    const counts = await printBuilder.categoryCounts();
    console.log(`Print Builder dashboard: ${JSON.stringify(counts)}; list totalRecords ${list ? list.totalRecords : 'n/a'}`);
    expect(counts.templates, 'Templates category count').toBeGreaterThan(0);
    expect(list && list.totalRecords, 'Recent list response').toBeGreaterThan(0);
    state.writeState({ templatesBefore: counts.templates, listTotalBefore: list.totalRecords });
  });

  test('TC-PRB-02 Kakkanad: New Template - rename, transaction type, text elements, Save Template', async ({ loginPage, printBuilder }) => {
    test.setTimeout(600_000);
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await printBuilder.openFromMenu();

    const draftId = await printBuilder.newTemplate();
    console.log(`Designer opened: ${draftId}`);
    expect(await printBuilder.templateTitle(), 'fresh designer title').toMatch(/Untitled Template/i);

    const templateName = `${DATA.namePrefix} ${stamp()}`;
    await printBuilder.rename(templateName);
    expect(await printBuilder.templateTitle(), 'renamed title').toBe(templateName);

    await printBuilder.pickTransactionType(DATA.transactionType);
    expect(await printBuilder.transactionTypeValue(), 'Transaction type').toBe(DATA.transactionType);

    for (const [group, entry] of DATA.elements) await printBuilder.insertElement(group, entry);
    const layers = await printBuilder.layerCount();
    console.log(`Layers after inserts: ${layers}`);
    expect(layers, 'LAYERS (n) after the inserts').toBe(DATA.elements.length);

    const saved = await printBuilder.saveTemplate();
    expect(saved, 'CreatePrintTemplate response').toBeTruthy();
    expect(saved.message, 'save message').toMatch(/saved successfully/i);
    expect(saved.data && saved.data.receiptNo, 'saved template name').toBe(templateName);
    const printBuilderId = saved.data && saved.data.transactionRefernceID;
    state.writeState({ templateName, printBuilderId, transactionType: DATA.transactionType, layers });
    console.log(`Print template saved: "${templateName}" (${printBuilderId}) for ${DATA.transactionType}`);
  });

  test('TC-PRB-03 Kakkanad: the dashboard lists the new template with its transaction type', async ({ loginPage, printBuilder }) => {
    test.setTimeout(300_000);
    const { templateName, transactionType } = state.readState();
    expect(templateName, 'run TC-PRB-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await printBuilder.openFromMenu();

    const { rows, row, total } = await printBuilder.searchTemplate(templateName);
    console.log(`Search "${templateName}": ${total} record(s) ${JSON.stringify(rows.map((r) => `${r.name} -> ${r.path}`))}`);
    const hit = rows.find((r) => String(r.name).trim().toLowerCase() === templateName.toLowerCase());
    expect(hit, `"${templateName}" in the list response`).toBeTruthy();
    expect(hit.path, 'Path (transaction type) in the list response').toBe(transactionType);
    await expect(row.first(), `row "${templateName}" on the dashboard`).toBeVisible();
    expect(await printBuilder.rowPath(templateName), 'Path cell').toBe(transactionType);
    state.writeState({ listedId: hit.printBuilderID || null });
  });

  test('TC-PRB-04 Kakkanad: Edit reopens the saved template in the designer', async ({ loginPage, printBuilder }) => {
    test.setTimeout(300_000);
    const { templateName, transactionType, layers } = state.readState();
    expect(templateName, 'run TC-PRB-02 first').toBeTruthy();
    await loginPage.ensureLoggedIn({ bu: HEAD_OFFICE });
    await printBuilder.openFromMenu();
    await printBuilder.searchTemplate(templateName);

    const id = await printBuilder.openTemplateFromDashboard(templateName);
    console.log(`Designer reopened: ${id}`);
    expect(await printBuilder.templateTitle(), 'designer title').toBe(templateName);
    expect(await printBuilder.transactionTypeValue(), 'Transaction type').toBe(transactionType);
    const reopened = await printBuilder.layerCount();
    console.log(`Layers on reopen: ${reopened} (saved with ${layers})`);
    expect(reopened, 'layers restored from the saved template').toBe(layers);
    state.writeState({ reopenedId: id, reopenedLayers: reopened });
  });
});
