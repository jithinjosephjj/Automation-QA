const { test, expect } = require('../../fixtures/test-fixtures');
const { makeState } = require('../../utils/e2e-state');

/** READ-ONLY (02-12-2026): the saved inhouse remodel receipt's exact list row (no new save). */
test('PROBE inhouse remodel receipt list row', async ({ loginPage, inhouseRemodel }) => {
  test.setTimeout(240_000);
  const { receiptNo } = makeState('e2e-inhouse-remodel-state.json').readState();
  expect(receiptNo, 'receipt number in the chain state').toBeTruthy();
  await loginPage.ensureLoggedIn({ bu: 'Kakkanad' });
  expect(await inhouseRemodel.verifyReceiptInList(receiptNo)).toBeTruthy();
});
