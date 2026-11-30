const { test } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

/**
 * EVIDENCE capture (read-only, 30-11-2026) for the bug "Fund Outstanding not
 * reduced after the ADP payout". The business date rolled past the payout
 * day, so every page's date bar (the PrimeNG range picker with quick ranges)
 * is reset before the screenshot: the EMA Report to the payout day itself
 * (PAYOUT_DAY of the shown month, picked twice in the calendar = a one-day
 * range; "Yesterday" is disabled there), the lists to the quick range "All".
 * Files land in test-results/evidence/ema-payout/.
 */
const TAG = process.env.EVIDENCE_TAG ? `${process.env.EVIDENCE_TAG}-` : '';
const DIR = `test-results/evidence/ema-payout/${TAG}`.replace(/\/$/, '');
const QUICK = process.env.QUICK_RANGE || 'All';
const DAY = process.env.PAYOUT_DAY === undefined ? '7' : process.env.PAYOUT_DAY; // '' = no day pick, quick range only

async function setDateRange(page, base, { quick, day } = {}) {
  const bar = page.locator('.datefilter input.p-datepicker-input, sioniq-calendar input, input.p-datepicker-input').locator('visible=true').first();
  if (!(await bar.count())) { console.log('no date bar'); return ''; }
  await bar.click({ timeout: 10_000 });
  const panel = page.locator('.sioniq-calendar-panel').locator('visible=true').last();
  await panel.waitFor({ state: 'visible', timeout: 10_000 });
  let picked = '';
  if (day) {
    const cell = panel.locator('.p-datepicker-calendar td span').filter({ hasText: new RegExp(`^\\s*${day}\\s*$`) }).locator('visible=true').first();
    if (await cell.count()) {
      await cell.click({ timeout: 5_000 }).catch(() => {});
      await base.settle(600);
      await cell.click({ timeout: 5_000 }).catch(() => {});
      await base.settle(600);
      picked = `day ${day}`;
    }
  }
  if (!picked) {
    const q = panel.getByText(new RegExp(`^\\s*${quick}\\s*$`)).first();
    if (await q.isEnabled().catch(() => false)) { await q.click({ timeout: 10_000 }); picked = quick; }
    else { await panel.getByText(/^\s*All\s*$/).first().click({ timeout: 10_000 }); picked = 'All'; }
    await base.settle(800);
  }
  const apply = panel.locator('button').filter({ hasText: /^\s*Apply\s*$/i }).last();
  if (await apply.isVisible({ timeout: 2_000 }).catch(() => false)) await apply.click({ timeout: 10_000 });
  await page.keyboard.press('Escape').catch(() => {});
  await base.waitForIdle();
  await base.settle(2_500);
  const v = await bar.inputValue().catch(() => '');
  console.log(`date bar -> ${picked} = "${v}"`);
  return v;
}

async function waitNoBuildOverlay(page) {
  await page.getByText(/Building Your Business Intelligence/i).first().waitFor({ state: 'hidden', timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1_500);
}

test('EVIDENCE EMA report after payout', async ({ loginPage, emaReport, emaEnrollment, page }) => {
  test.setTimeout(500_000);
  const st = makeState('e2e-ema-deposit-closing-state.json').readState();
  console.log(`state: member ${st.memberNo}, closing ${st.closingId}, payment ${st.paymentNo}, deposit ${st.deposit}`);
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });

  await emaReport.open();
  const range = await setDateRange(page, emaReport, { quick: QUICK, day: DAY });
  const kpi = await emaReport.run();
  await waitNoBuildOverlay(page);
  console.log(`report (${kpi.dateRange || range}): ${JSON.stringify({ members: kpi.membersInScope, newCount: kpi.newEnrollmentsCount, newAmount: kpi.newEnrollmentsAmount, collection: kpi.installmentCollectionAmount, adjustment: kpi.maturityAdjustmentAmount, outstanding: kpi.fundOutstanding, tiles: kpi.tiles })}`);
  await page.screenshot({ path: `${DIR}01-ema-report-payout-day.png`, fullPage: false });

  await emaEnrollment.openClosingTab('Payment');
  await setDateRange(page, emaEnrollment, { quick: QUICK });
  const payRow = page.getByRole('row').filter({ hasText: new RegExp(`\\b${st.closingId}\\b`) }).filter({ hasText: st.memberNo }).first();
  if (await payRow.isVisible({ timeout: 20_000 }).catch(() => false)) { await payRow.scrollIntoViewIfNeeded(); console.log(`payment row: ${((await payRow.innerText()) || '').replace(/\s+/g, ' ').trim()}`); } else console.log('payment row not visible');
  await page.screenshot({ path: `${DIR}02-adp-payments-list.png`, fullPage: false });

  await emaEnrollment.openClosingTab('Closing');
  await setDateRange(page, emaEnrollment, { quick: QUICK });
  const closeRow = page.getByRole('row').filter({ hasText: new RegExp(`^\\s*\\d+\\s+${st.closingId}\\s`) }).first();
  if (await closeRow.isVisible({ timeout: 20_000 }).catch(() => false)) { await closeRow.scrollIntoViewIfNeeded(); console.log(`closing row: ${((await closeRow.innerText()) || '').replace(/\s+/g, ' ').trim()}`); } else console.log('closing row not visible');
  await page.screenshot({ path: `${DIR}03-adp-closing-list.png`, fullPage: false });

  await emaEnrollment.open();
  await emaEnrollment.openTab('Enrollment');
  await setDateRange(page, emaEnrollment, { quick: QUICK });
  const enrRow = emaEnrollment.gridRows.filter({ hasText: st.memberNo }).first();
  if (await enrRow.isVisible({ timeout: 20_000 }).catch(() => false)) { await enrRow.scrollIntoViewIfNeeded(); console.log(`enrollment row: ${((await enrRow.innerText()) || '').replace(/\s+/g, ' ').trim()}`); } else console.log('enrollment row not visible');
  await page.screenshot({ path: `${DIR}04-ema-enrollment-list.png`, fullPage: false });
});
