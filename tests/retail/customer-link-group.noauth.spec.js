const { test, expect } = require('../../fixtures/test-fixtures');
const { registerNewCustomer } = require('../../utils/register-customer');

/**
 * CRM > Customer Registration > Add > "Link to Existing" (requested 31-12-2026
 * "create a new customer with same group"): a new Individual customer joins the
 * group GROUP_CODE, then the group lookup must list the new member.
 * GROUP_RELATION (default Brother) = Relationship to Primary, NEW_MOBILE pins the mobile.
 */
const GROUP_CODE = process.env.GROUP_CODE;
const RELATION = process.env.GROUP_RELATION || 'Brother';
const BU = process.env.CHAIN_BU || 'Kakkanad';

test(`TC-CGL-01 ${BU}: register a customer linked to an existing group`, async ({ loginPage, customerRegistration }) => {
  test.setTimeout(300_000);
  test.skip(!GROUP_CODE, 'set GROUP_CODE to the group the customer joins');
  await loginPage.ensureLoggedIn({ bu: BU });
  const { customerName } = await registerNewCustomer(customerRegistration, {
    ...(process.env.NEW_MOBILE ? { mobile: process.env.NEW_MOBILE } : {}),
    group: { code: GROUP_CODE, relationship: RELATION },
  });

  await customerRegistration.open();
  await customerRegistration.openAddForm();
  const group = await customerRegistration.lookupGroup(GROUP_CODE);
  console.log(`group ${group.groupCode} members: ${JSON.stringify(group.members)}`);
  expect(JSON.stringify(group.members), `${customerName} listed in group ${GROUP_CODE}`).toContain(customerName);
  await expect(customerRegistration.page.getByText(new RegExp(`${customerName}\\s*[—-]\\s*${RELATION}`)).first(), 'Existing Members box').toBeVisible({ timeout: 15_000 });
});
