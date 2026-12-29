const { test, expect } = require('../../fixtures/test-fixtures');

/**
 * TC-DTM-01..03 — Retail Operations > Setup > Discounts > Discount Template
 * Mapping: map the three templates of discount-template-add to every branch
 * (user 29-12-2026: Global, Item Wise, no dates, no clubbing).
 *
 * The selects cascade: Transaction Group -> Business / Item / Barcode Type ->
 * Category -> Template. A template that is already mapped is skipped. The save
 * is only sent when the form shows exactly the wanted values. MUST run headed.
 *   MAPPING_SCOPE=Global DISCOUNT_VALUE=5 npx playwright test tests/retail/discount-template-mapping-add.noauth.spec.js --project=no-auth
 */
const BU = process.env.DISCOUNT_BU || 'Kakkanad'; // login unit
const VALUE = process.env.DISCOUNT_VALUE || '5';
const SCOPE = process.env.MAPPING_SCOPE || 'Global';
const NAMES = [`Diamond Value ${VALUE} Percent`, `Discount ${VALUE} Percent`, `Cashback ${VALUE} Percent`];
const LIST_API = /GetAllPromoDiscountTemplateMappingWithPagination/;

/** Open the mapping tab with every mapping on one page and return its records. */
async function openMappings(p, page) {
  await p.goto('/pos/app-discountsetup');
  await p.addBtn.waitFor({ state: 'visible', timeout: 60_000 });
  await p.waitForIdle();
  const first = page.waitForResponse((r) => LIST_API.test(r.url()) && r.status() === 200, { timeout: 60_000 });
  await page.getByRole('tab', { name: 'Discount Template Mapping' }).click({ timeout: 60_000 });
  let body = await (await first).json();
  await p.waitForIdle();
  await p.settle(1_500);
  if (body.data.length < body.totalRecords) {
    const size = page.locator('select:visible').last();
    const all = page.waitForResponse((r) => LIST_API.test(r.url()) && r.status() === 200, { timeout: 60_000 });
    await size.selectOption(await size.locator('option').last().getAttribute('value'));
    body = await (await all).json();
  }
  expect(body.data.length, 'every mapping is on the page').toBe(body.totalRecords);
  return body.data;
}

test.describe(`Discount Template Mapping - ${SCOPE}`, () => {
  for (const [i, name] of NAMES.entries()) {
    test(`TC-DTM-0${i + 1} map "${name}" (${SCOPE}, Item Wise)`, async ({ loginPage, metalInward: p, page }) => {
      test.setTimeout(240_000);
      await loginPage.ensureLoggedIn({ bu: BU });
      const existing = (await openMappings(p, page)).find((x) => x.promoDiscountTemplateName === name);
      if (existing) { console.log(`"${name}" is already mapped (${existing.discountScope}, ${existing.businessUnit}) - nothing to create`); return; }

      await page.locator('button:has(i.ri-add-fill):visible').first().click();
      await p.select('transactionGroupID').waitFor({ state: 'visible', timeout: 30_000 });
      const want = [
        ['transactionGroupID', 'Invoice Group'],
        ['masterDataValueID_BusinessType', 'Retail'],
        ['masterDataValueID_ItemType', 'Metal'],
        ['masterDataValueID_BarcodeType', 'Normal'],
        ['masterDataValueID_OfferCategory', 'Promotional Offer'],
        ['masterDataValueID_DiscountScope', SCOPE],
        ['promoDiscountTemplateID', name],
        ['masterDataValueID_DiscountApplicableSetup', 'Item Wise'],
        ['masterDataValueID_DiscountItemScope', process.env.ITEM_SCOPE || 'All Items'], // Item Wise needs an Item Scope (the save answers "Item Scope Row is Required.")
      ];
      for (const [ctl, value] of want) {
        if ((await p.selectValue(ctl)).replace(/×/g, '').trim() === value) continue; // auto-filled by the cascade
        await p.pick(ctl, value, { exact: true });
        await p.settle(1_200);
      }
      // Allow Clubbing is ON by default (29-12-2026) - switch it off
      const clubBox = page.locator('[controlname="isClubbingAllowed"] input[type="checkbox"], input[type="checkbox"][formcontrolname="isClubbingAllowed"], input#isClubbingAllowed').first();
      if (await clubBox.isChecked()) await clubBox.click({ force: true });
      await p.settle(800);
      // the form as it will be saved
      for (const [ctl, value] of want) expect((await p.selectValue(ctl)).replace(/×/g, '').trim(), ctl).toBe(value);
      const boxes = await page.locator('input[type="checkbox"]').evaluateAll((els) => els.map((e) => {
        const w = e.closest('[controlname]');
        const near = (e.closest('div') || e.parentElement).parentElement;
        return { ctl: (w && w.getAttribute('controlname')) || e.getAttribute('formcontrolname') || e.id, checked: e.checked, near: (near ? near.innerText : '').replace(/\s+/g, ' ').slice(0, 60) };
      }));
      console.log('checkboxes:', JSON.stringify(boxes));
      const club = boxes.filter((b) => /club/i.test(b.ctl + b.near));
      expect(club.length, 'the clubbing checkbox was found').toBeGreaterThan(0);
      expect(club.every((b) => !b.checked), 'Allow Clubbing is off').toBe(true);

      const saving = page.waitForResponse((r) => /PromoDiscountTemplateMapping\/(Create|Save|Add|Insert)/i.test(r.url()), { timeout: 60_000 });
      await p.submitBtn.click();
      const r = await saving;
      console.log('sent isClubbingAllowed:', (r.request().postData() || '').match(/"isClubbingAllowed":\w+/)?.[0]);
      const body = await r.text();
      console.log(`save: ${r.url().split('/').pop()} ${r.status()} ${body.slice(0, 250)}`);
      expect(r.status()).toBeLessThan(400);
      expect(body).toMatch(/success/i);

      const row = (await openMappings(p, page)).find((x) => x.promoDiscountTemplateName === name);
      expect(row, `"${name}" is in the mapping list`).toBeTruthy();
      expect(row.discountScope).toBe(SCOPE);
      expect(row.discountApplicableSetup).toBe('Item Wise');
      console.log(`Mapping: ${name} | ${row.discountScope} | ${row.businessUnit || 'All Branches'} | ${row.discountApplicableSetup} | dates ${row.startDate}..${row.endDate} | active ${row.active} | ${String(row.approvalStatus).trim()}`);
    });
  }
});
