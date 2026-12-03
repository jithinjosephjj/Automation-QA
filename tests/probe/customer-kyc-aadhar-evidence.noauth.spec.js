const fs = require('fs');
const { test } = require('../../fixtures/test-fixtures');

/**
 * EVIDENCE (03-12-2026, bug report): the customer KYC Documents dialog with
 * Document Type "Aadhar Card" (Document No disabled) and "Pan Card" (enabled).
 * Screenshots go to screenshots/customer-kyc-aadhar/ (outside test-results,
 * which every run wipes). Nothing is saved (the form is abandoned).
 */
test('EVIDENCE customer KYC aadhar document no disabled', async ({ loginPage, customerRegistration, page }) => {
  test.setTimeout(240_000);
  const dir = 'screenshots/customer-kyc-aadhar';
  fs.mkdirSync(dir, { recursive: true });
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await customerRegistration.open();
  await customerRegistration.openAddForm();
  await page.waitForTimeout(1_500);
  await page.getByRole('button', { name: /Attach/ }).locator('visible=true').first().click();
  await customerRegistration.select('documentTypeID').waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(1_000);
  const docNo = page.locator('xpath=//label[contains(normalize-space(.),"Document No")]/following::input[1]').first();

  await customerRegistration.pickDocType('Aadhar Card');
  await page.waitForTimeout(2_000);
  await docNo.click({ timeout: 2_000, force: true }).catch(() => {});
  console.log(`Aadhar Card: Document No enabled = ${await docNo.isEnabled().catch(() => false)}`);
  await page.screenshot({ path: `${dir}/1-aadhar-card-document-no-disabled.png` });

  await customerRegistration.pickDocType('Pan Card', { viaList: true });
  await page.waitForTimeout(2_000);
  console.log(`Pan Card: Document No enabled = ${await docNo.isEnabled().catch(() => false)}`);
  if (await docNo.isEnabled().catch(() => false)) { await docNo.fill('ABCFS1234F'); await docNo.blur(); await page.waitForTimeout(500); }
  await page.screenshot({ path: `${dir}/2-pan-card-document-no-enabled.png` });
  console.log(`saved ${fs.readdirSync(dir).join(', ')}`);
});
