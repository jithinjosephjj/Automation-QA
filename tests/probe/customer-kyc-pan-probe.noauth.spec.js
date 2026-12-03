const { test } = require('../../fixtures/test-fixtures');
const { DEMO_FILES } = require('../../utils/demo-files');

/**
 * READ-ONLY probe (03-12-2026): the customer form's KYC "Attach" dialog -
 * the Document Type options (is there a PAN card?), whether Document No is
 * enabled for it, and whether a second document can be staged after the
 * first (two rows in the document grid). Also any PAN-named field on the
 * form itself. Nothing is saved (the form is abandoned).
 */
test('PROBE customer KYC PAN card', async ({ loginPage, customerRegistration, page }) => {
  test.setTimeout(240_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await customerRegistration.open();
  await customerRegistration.openAddForm();
  await page.waitForTimeout(2_000);

  const panFields = await page.evaluate(() => [...document.querySelectorAll('label, th, h5, h6, span')].filter((n) => n.offsetParent && /\bPAN\b/i.test(n.textContent)).map((n) => n.textContent.replace(/\s+/g, ' ').trim()).slice(0, 10));
  console.log(`FORM PAN-named texts: ${JSON.stringify(panFields)}`);

  await page.getByRole('button', { name: /Attach/ }).locator('visible=true').first().click();
  await customerRegistration.select('documentTypeID').waitFor({ state: 'visible', timeout: 15_000 });
  await page.waitForTimeout(1_000);
  const dlg = page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').locator('visible=true').last();
  console.log(`KYC DIALOG text: ${((await dlg.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim().slice(0, 500)}`);
  await customerRegistration.select('documentTypeID').locator('.ng-select-container').click();
  await page.waitForTimeout(1_200);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allInnerTexts().catch(() => [])).map((t) => t.trim());
  console.log(`DOCUMENT TYPES: ${JSON.stringify(opts)}`);
  const pan = page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /PAN/i }).first();
  if (!(await pan.isVisible().catch(() => false))) { await page.keyboard.press('Escape'); console.log('NO PAN option'); return; }
  const panLabel = ((await pan.textContent()) || '').trim();
  await pan.click();
  await page.waitForTimeout(2_000);
  const docNo = page.locator('xpath=//label[contains(normalize-space(.),"Document No")]/following::input[1]').first();
  console.log(`PAN "${panLabel}": Document No visible=${await docNo.isVisible().catch(() => false)} enabled=${await docNo.isEnabled().catch(() => false)} placeholder=${await docNo.getAttribute('placeholder').catch(() => '')} maxlength=${await docNo.getAttribute('maxlength').catch(() => '')}`);
  if (await docNo.isEnabled().catch(() => false)) { await docNo.fill('ABCFS1234F'); await docNo.blur(); await page.waitForTimeout(800); }
  const invalid = await customerRegistration.invalidControls();
  console.log(`after PAN number: invalid ${JSON.stringify(invalid)}; value=${await docNo.inputValue().catch(() => '')}`);
  await page.locator('input[type="file"]').last().setInputFiles(DEMO_FILES.image2);
  await page.waitForTimeout(1_000);
  await page.getByRole('button', { name: 'Add Document' }).click();
  await page.waitForTimeout(1_500);
  const rows1 = (await dlg.locator('tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
  const toasts1 = (await page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  console.log(`after Add Document (PAN): rows ${JSON.stringify(rows1)}; toasts ${JSON.stringify(toasts1)}; type now "${await customerRegistration.selectValue('documentTypeID').catch(() => '')}"`);

  // second document: Aadhar after the PAN
  await customerRegistration.pickDocType('Aadhar Card').catch((e) => console.log(`aadhar pick: ${String(e).split('\n')[0]}`));
  await page.waitForTimeout(1_000);
  console.log(`Aadhar: Document No enabled=${await docNo.isEnabled().catch(() => false)}`);
  await page.locator('input[type="file"]').last().setInputFiles(DEMO_FILES.image1);
  await page.waitForTimeout(1_000);
  await page.getByRole('button', { name: 'Add Document' }).click();
  await page.waitForTimeout(1_500);
  const rows2 = (await dlg.locator('tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
  const toasts2 = (await page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
  console.log(`after Add Document (Aadhar): rows ${JSON.stringify(rows2)}; toasts ${JSON.stringify(toasts2)}`);
  await page.screenshot({ path: 'test-results/screens/probe-customer-kyc-pan.png', fullPage: true });
});
