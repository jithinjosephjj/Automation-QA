const { test } = require('../../fixtures/test-fixtures');
const { DEMO_FILES } = require('../../utils/demo-files');

/**
 * READ-ONLY probe (03-12-2026): can the Aadhar Card's Document No take
 * "6622 2350 9284"? The input read disabled for Aadhar this morning. Looks at
 * every input in the KYC dialog after the type pick (attributes, enabled,
 * masks), waits, re-picks through the option list, then tries to type the
 * number and stage the document. Nothing is saved (form abandoned).
 */
test('PROBE customer KYC aadhar number', async ({ loginPage, customerRegistration, page }) => {
  test.setTimeout(240_000);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  await customerRegistration.open();
  await customerRegistration.openAddForm();
  await page.waitForTimeout(1_500);
  await page.getByRole('button', { name: /Attach/ }).locator('visible=true').first().click();
  await customerRegistration.select('documentTypeID').waitFor({ state: 'visible', timeout: 15_000 });
  const dlg = page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').locator('visible=true').last();
  const dump = async (label) => {
    const info = await dlg.evaluate((d) => [...d.querySelectorAll('input, textarea')].filter((i) => i.type !== 'file').map((i) => ({
      id: i.id, name: i.getAttribute('formcontrolname'), type: i.type, ph: i.placeholder, disabled: i.disabled, readOnly: i.readOnly, max: i.getAttribute('maxlength'), pattern: i.getAttribute('pattern'), mask: i.getAttribute('mask') || i.getAttribute('data-mask') || '', value: i.value, visible: !!i.offsetParent, cls: i.className.slice(0, 80),
    })));
    console.log(`INPUTS ${label}: ${JSON.stringify(info)}`);
  };
  await dump('blank');
  await customerRegistration.pickDocType('Aadhar Card');
  await page.waitForTimeout(1_500);
  await dump('after Aadhar pick');
  const docNo = page.locator('xpath=//label[contains(normalize-space(.),"Document No")]/following::input[1]').first();
  for (let i = 0; i < 4 && !(await docNo.isEnabled().catch(() => false)); i++) await page.waitForTimeout(2_000);
  console.log(`Aadhar Document No enabled after waits: ${await docNo.isEnabled().catch(() => false)}`);
  if (!(await docNo.isEnabled().catch(() => false))) {
    await page.keyboard.press('Escape').catch(() => {});
    await customerRegistration.pickDocType('Aadhar Card', { viaList: true }).catch((e) => console.log(`viaList: ${String(e).split('\n')[0]}`));
    await page.waitForTimeout(2_000);
    await dump('after viaList re-pick');
    console.log(`Aadhar Document No enabled after viaList: ${await docNo.isEnabled().catch(() => false)}`);
  }
  if (!(await docNo.isEnabled().catch(() => false))) {
    // does the file upload unlock the number box?
    await page.locator('input[type="file"]').last().setInputFiles(DEMO_FILES.image1);
    await page.waitForTimeout(2_500);
    console.log(`Aadhar Document No enabled after the file upload: ${await docNo.isEnabled().catch(() => false)}`);
  }
  if (await docNo.isEnabled().catch(() => false)) {
    await docNo.fill('6622 2350 9284');
    await docNo.blur();
    await page.waitForTimeout(800);
    console.log(`typed -> value "${await docNo.inputValue()}"; invalid ${JSON.stringify(await customerRegistration.invalidControls())}`);
    await page.locator('input[type="file"]').last().setInputFiles(DEMO_FILES.image1);
    await page.waitForTimeout(1_000);
    await page.getByRole('button', { name: 'Add Document' }).click();
    await page.waitForTimeout(1_500);
    const rows = (await dlg.locator('tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
    const toasts = (await page.locator('.toast, .toast-message, [role="alert"], .invalid-feedback, .text-danger').locator('visible=true').allTextContents().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean);
    console.log(`after Add Document: rows ${JSON.stringify(rows)}; toasts ${JSON.stringify(toasts)}`);
  } else {
    // try the Pan Card then back to Aadhar: does the number box toggle per type?
    await customerRegistration.pickDocType('Pan Card', { viaList: true }).catch(() => {});
    await page.waitForTimeout(1_500);
    console.log(`Pan Card Document No enabled: ${await docNo.isEnabled().catch(() => false)}`);
    await customerRegistration.pickDocType('Aadhar Card', { viaList: true }).catch(() => {});
    await page.waitForTimeout(1_500);
    console.log(`Aadhar again Document No enabled: ${await docNo.isEnabled().catch(() => false)}`);
    await dump('after Pan then Aadhar');
  }
  await page.screenshot({ path: 'test-results/screens/probe-customer-kyc-aadhar.png', fullPage: true });
});
