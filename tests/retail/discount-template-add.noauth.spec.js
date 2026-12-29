const { test, expect } = require('../../fixtures/test-fixtures');

/**
 * TC-DTP-01..03 — Retail Operations > Setup > Discounts > Discount Template:
 * one Promotional Offer template per offer type (Diamond Value, Discount %,
 * Cashback) at Kakkanad. Requested 29-12-2026.
 *
 * Form facts (mapped 29-12-2026):
 * - Step 1: Offer Category stays empty until Item Type and Barcode Type are
 *   picked; Promotional Offer adds a mandatory Priority (Sales Discount has none).
 * - Step 2: Offer Type, then at least one offer line (Add Row: Discount
 *   Component / Discount Value / Value Type). Cashback adds Cashback Mode.
 *   Components: Diamond Value [Diamond Amount | Stone Setup Wise]; Discount %
 *   (mode Invoice) and Cashback [Taxable Value].
 * - Step 3: safety rules and conditions, both optional -> Submit.
 *
 * A template whose name is already listed is skipped. The templates are NOT
 * mapped (Discount Template Mapping tab). MUST run headed.
 *   DISCOUNT_VALUE=5 DISCOUNT_BU=Kakkanad npx playwright test tests/retail/discount-template-add.noauth.spec.js --project=no-auth
 */
const BU = process.env.DISCOUNT_BU || 'Kakkanad';
const VALUE = process.env.DISCOUNT_VALUE || '5';
const TEMPLATES = [
  { id: 'TC-DTP-01', name: `Diamond Value ${VALUE} Percent`, offerType: 'Diamond Value', component: 'Diamond Amount' },
  { id: 'TC-DTP-02', name: `Discount ${VALUE} Percent`, offerType: 'Discount %', component: 'Taxable Value' },
  { id: 'TC-DTP-03', name: `Cashback ${VALUE} Percent`, offerType: 'Cashback', component: 'Taxable Value', cashbackMode: 'Cash' },
];
const LIST_API = /GetAllPromoDiscountTemplateWithPagination/;

/** Open the list with every template on one page and return its records. */
async function openList(p, page) {
  await p.goto('/pos/app-discountsetup');
  await p.addBtn.waitFor({ state: 'visible', timeout: 60_000 });
  await p.waitForIdle();
  await p.settle(2_000);
  const size = page.locator('select:visible').last();
  const biggest = await size.locator('option').last().getAttribute('value');
  const [r] = await Promise.all([
    page.waitForResponse((x) => LIST_API.test(x.url()) && x.status() === 200, { timeout: 60_000 }),
    size.selectOption(biggest),
  ]);
  const body = await r.json();
  expect(body.data.length, 'every template is on the page').toBe(body.totalRecords);
  return body.data;
}

test.describe('Discount Template - Promotional Offer at ' + BU, () => {
  for (const t of TEMPLATES) {
    test(`${t.id} create "${t.name}" (${t.offerType})`, async ({ loginPage, metalInward: p, page }) => {
      test.setTimeout(300_000);
      await loginPage.ensureLoggedIn({ bu: BU });
      const rows = await openList(p, page);
      if (rows.some((x) => x.templateName === t.name)) { console.log(`"${t.name}" already exists - nothing to create`); return; }
      const priority = Math.max(0, ...rows.map((x) => Number(x.priority) || 0)) + 1;

      await p.addBtn.click();
      await p.inputByLabel('Template Name').waitFor({ state: 'visible', timeout: 30_000 });
      await p.fillByLabel('Template Name', t.name);
      await p.pickByLabel('Transaction Group', 'Invoice Group', { exact: true });
      await p.settle(1_500);
      await p.pickByLabel('Business Type', 'Retail', { exact: true });
      await p.pickByLabel('Item Type', 'Metal', { exact: true });
      await p.settle(1_000);
      await p.pickByLabel('Barcode Type', 'Normal', { exact: true });
      await p.settle(1_500);
      await p.pickByLabel('Offer Category', 'Promotional Offer', { exact: true });
      await p.fillByLabel('Priority', String(priority));
      await p.nextBtn.click();

      await page.getByText('Offer Type', { exact: true }).last().waitFor({ state: 'visible', timeout: 30_000 });
      await p.pickByLabel('Offer Type', t.offerType, { exact: true });
      await p.settle(1_000);
      if (t.cashbackMode) await p.pickByLabel('Cashback Mode', t.cashbackMode, { exact: true });
      await page.getByRole('button', { name: 'Add Row' }).click();
      await p.select('discountComponentID').waitFor({ state: 'visible', timeout: 15_000 });
      await p.pick('discountComponentID', t.component, { exact: true });
      const value = page.locator('[controlname="discountValue"] input').first();
      await value.fill(VALUE);
      await value.blur();
      await p.pick('masterDataValueID_CalculationType', 'Percentage', { exact: true });
      await p.nextBtn.click();

      await expect(p.submitBtn).toBeVisible({ timeout: 30_000 });
      const saving = page.waitForResponse((r) => /PromoDiscountTemplate\/(Create|Save|Add|Insert|Publish|Submit|Update)/i.test(r.url()) && r.request().method() !== 'GET', { timeout: 60_000 });
      await p.submitBtn.click();
      const r = await saving;
      const body = await r.text();
      console.log(`save: ${r.url().split('/').pop()} ${r.status()} ${body.slice(0, 300)}`);
      expect(r.status()).toBeLessThan(400);
      expect(body).toMatch(/success/i);

      const row = (await openList(p, page)).find((x) => x.templateName === t.name);
      expect(row, `"${t.name}" is in the list`).toBeTruthy();
      expect(row.offerCategory).toBe('Promotional Offer');
      expect(row.offerType).toBe(t.offerType);
      console.log(`Discount template: ${row.templateName} | ${row.offerCategory} | ${row.offerType} | priority ${row.priority} | ${row.versionStatus} | ${String(row.approvalStatus).trim()}`);
    });
  }
});
