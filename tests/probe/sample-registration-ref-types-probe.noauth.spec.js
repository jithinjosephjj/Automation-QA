const { test } = require('../../fixtures/test-fixtures');

// PROBE (read-only, never submits): Sample Registration (/sls/app-sample-setup)
// - which selects the form shows and what each offers, per Sample Ref Type /
// Item Type. Looking for the "stock sample" path (sample taken from a tag).
async function dumpSelects(page, tag) {
  const out = await page.evaluate(() => {
    const res = [];
    for (const ng of document.querySelectorAll('ng-select')) {
      if (!ng.offsetParent) continue;
      const host = ng.closest('sioniq-ng-select');
      const name = (host && host.getAttribute('controlname')) || ng.getAttribute('formcontrolname') || ng.id || '?';
      let lbl = '';
      const box = ng.closest('div[class*=col], div.form-group, div.grid') || ng.parentElement;
      const l = box && box.querySelector('label');
      if (l) lbl = l.textContent.replace(/\s+/g, ' ').trim();
      const v = ng.querySelector('.ng-value');
      res.push({ name, lbl, value: v ? v.textContent.trim() : '' });
    }
    const inputs = [...document.querySelectorAll('input')].filter((i) => i.offsetParent && i.type !== 'hidden')
      .map((i) => `${i.getAttribute('formcontrolname') || i.id || i.name || i.placeholder || i.type}${i.type === 'checkbox' ? ':' + i.checked : ''}`);
    const buttons = [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const labels = [...document.querySelectorAll('label')].filter((b) => b.offsetParent).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return { res, inputs, buttons: [...new Set(buttons)].slice(0, 40), labels: [...new Set(labels)] };
  });
  console.log(`\n=== ${tag} ===`);
  console.log('SELECTS ' + JSON.stringify(out.res));
  console.log('INPUTS ' + JSON.stringify(out.inputs));
  console.log('LABELS ' + JSON.stringify(out.labels));
  console.log('BUTTONS ' + JSON.stringify(out.buttons));
  return out.res;
}

async function options(page, sw, name) {
  const host = sw.select(name);
  await host.locator('.ng-select-container').click();
  await page.waitForTimeout(3_000);
  const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.replace(/\s+/g, ' ').trim());
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  console.log(`OPTIONS ${name} (${opts.length}): ${JSON.stringify(opts.slice(0, 25))}`);
  return opts;
}

test('PROBE sample registration Add Sample panel - Sample Type', async ({ loginPage, sampleWorkflow, page }) => {
  test.setTimeout(400_000);
  const orderNo = process.env.PROBE_ORDER || 'B404';
  await loginPage.ensureLoggedIn({ bu: 'Cochin' });
  const sw = sampleWorkflow;
  await sw.openTab('/sls/app-sample-setup', 'Sample Registration');
  await sw.clickVisibleAdd();
  await sw.pickByLabel('Sample Ref Type', 'B2B Order', { exact: true });
  await sw.pick('itemType', 'Metal', { exact: true });
  const rc = sw.select('receiptNo');
  for (let a = 1; a <= 4; a++) {
    await rc.locator('.ng-select-container').click();
    await rc.locator('input[role="combobox"]').fill(orderNo);
    await sw.settle(2_000 + a * 2_000);
    const opt = page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: orderNo }).first();
    if (await opt.isVisible().catch(() => false)) { await opt.click(); break; }
    await page.keyboard.press('Escape');
  }
  await sw.waitForIdle();
  await sw.settle(2_500);
  await dumpSelects(page, 'after RC No');
  console.log('GRID ' + JSON.stringify((await page.locator('table tbody tr').allInnerTexts()).map((t) => t.replace(/\s+/g, ' ')).slice(0, 5)));
  await sw.checkRow(orderNo);
  await sw.settle(2_500);
  const sels = await dumpSelects(page, 'Add Sample panel');
  for (const s of sels) await options(page, sw, s.name).catch(() => {});
  const st = sels.find((s) => /sampleType/i.test(s.name));
  if (st) {
    for (const o of await options(page, sw, st.name)) {
      await sw.pick(st.name, o, { exact: true });
      await sw.settle(2_000);
      const s2 = await dumpSelects(page, `Sample Type = ${o}`);
      for (const s of s2) if (!sels.find((x) => x.name === s.name)) await options(page, sw, s.name).catch(() => {});
    }
  }
});

// read-only: does the Stock Sample tag lookup find PROBE_TAG under PROBE_BU?
test('PROBE stock sample tag lookup', async ({ loginPage, sampleWorkflow, page }) => {
  test.setTimeout(400_000);
  const bu = process.env.PROBE_BU || 'Kakkanad';
  const tag = process.env.PROBE_TAG || '2026-07-1400087';
  await loginPage.ensureLoggedIn({ bu });
  const sw = sampleWorkflow;
  await sw.openTab('/sls/app-sample-setup', 'Sample Registration');
  await sw.clickVisibleAdd();
  await sw.pickByLabel('Sample Ref Type', 'B2B Order', { exact: true });
  await sw.pick('itemType', 'Metal', { exact: true });
  const rc = sw.select('receiptNo');
  let picked = '';
  for (let a = 1; a <= 4 && !picked; a++) {
    await rc.locator('.ng-select-container').click();
    await rc.locator('input[role="combobox"]').fill('B');
    await sw.settle(2_000 + a * 2_000);
    const opts = (await page.locator('.ng-dropdown-panel .ng-option').allTextContents()).map((t) => t.trim());
    console.log(`RC No options at ${bu}: ${JSON.stringify(opts.slice(0, 10))}`);
    const first = page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: /^\s*B\d+/ }).first();
    if (await first.isVisible().catch(() => false)) { picked = (await first.innerText()).trim(); await first.click(); }
    else await page.keyboard.press('Escape');
  }
  if (!picked) throw new Error(`no B2B order offered at ${bu}`);
  await sw.waitForIdle();
  await sw.settle(2_500);
  await sw.checkRow(picked.split(/\s+/)[0]);
  await sw.settle(2_500);
  const tags = tag.split(',');
  for (const t of tags.slice(0, -1)) {
    await sw.fillStockSampleTag(t);
    await page.locator('.toast-close-button, .toast').locator('visible=true').first().click({ timeout: 1_000 }).catch(() => {});
  }
  await sw.fillStockSampleTag(tags[tags.length - 1]).catch((e) => console.log(`REFUSED: ${e.message}`));
  if (process.env.PROBE_SHOT) {
    await page.waitForTimeout(300);
    await page.screenshot({ path: process.env.PROBE_SHOT });
    console.log(`screenshot: ${process.env.PROBE_SHOT}`);
  }
  const fields = await page.evaluate(() => [...document.querySelectorAll('input')].filter((i) => i.offsetParent && i.value)
    .map((i) => `${i.getAttribute('formcontrolname') || i.id || i.name}=${i.value}`));
  console.log(`FIELDS after tag at ${bu}: ${JSON.stringify(fields)}`);
  console.log(`order used: ${picked}; nothing submitted`);
});

test.skip('PROBE sample registration ref types', async ({ loginPage, sampleWorkflow, page }) => {
  test.setTimeout(400_000);
  await loginPage.ensureLoggedIn({ bu: 'Cochin' });
  const sw = sampleWorkflow;
  await sw.openTab('/sls/app-sample-setup', 'Sample Registration');
  await sw.clickVisibleAdd();
  await sw.settle(2_500);
  const sels = await dumpSelects(page, 'blank form');
  for (const s of sels) await options(page, sw, s.name).catch((e) => console.log(`options ${s.name} failed ${e.message}`));

  const refName = sels[0] && sels[0].name;
  const refTypes = await options(page, sw, refName);
  for (const rt of refTypes) {
    await sw.pick(refName, rt, { exact: true });
    await sw.settle(2_500);
    const s2 = await dumpSelects(page, `Sample Ref Type = ${rt}`);
    for (const s of s2) if (s.name !== refName) await options(page, sw, s.name).catch(() => {});
  }
});
