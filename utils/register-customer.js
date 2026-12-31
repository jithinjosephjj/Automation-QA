const { businessDate } = require('./unique');
const { nextCustomerName, uniqueMobileNumber } = require('./customer-name');
const { DEMO_FILES } = require('./demo-files');

/**
 * The retail chains' "register a new Individual customer" step as one call
 * (03-12-2026, for the EMA chains: "ema workflows create with new customers").
 * CRM > Customer Registration > Add: SioniqCustomer<n> (customer-counter.json),
 * a unique mobile number, Mr. / Male / dob, Aadhar + the default PAN card KYC
 * documents, zip-code-first address -> Submit. Returns what the later steps
 * key the customer by.
 */
const DEFAULT_CUSTOMER = {
  kind: 'Individual',
  title: 'Mr.', // options carry the dot
  gender: 'Male',
  dob: '01/12/1996',
  document: { type: 'Aadhar Card', file: DEMO_FILES.image1 }, // one demo image; the Aadhar number is the page-object default 6622 2350 9284
  address: {}, // zip code first (it cascades the rest); remaining fields fall back to the first option
};

async function registerNewCustomer(customerRegistration, overrides = {}) {
  await customerRegistration.open();
  await customerRegistration.openAddForm();
  const customerName = nextCustomerName();
  const customerMobile = overrides.mobile || uniqueMobileNumber();
  const data = { ...DEFAULT_CUSTOMER, ...overrides };
  await customerRegistration.fillCustomer({
    ...data,
    name: customerName,
    contactNumber: customerMobile,
    // New Group (Primary): the group mobile defaults to the customer's own number
    group: data.group ? { mobile: customerMobile, ...data.group } : null,
    anniversary: businessDate(0).replace(/-/g, '/'),
    email: `qa${Date.now()}@example.com`,
    document: data.document, // Aadhar number = the fixed CustomerRegistrationPage default
  });
  const saved = await customerRegistration.submitCustomer();
  if (!saved || !/success/i.test(JSON.stringify(saved))) throw new Error(`customer save failed: ${JSON.stringify(saved).slice(0, 300)}`);
  const customerCode = (saved.data && (saved.data.customerCode || saved.data.receiptNo || saved.data.customerID)) || '';
  console.log(`Customer registered: ${customerName} (mobile ${customerMobile}, code ${customerCode || '-'})`);
  return { customerName, customerMobile, customerCode, saved };
}

module.exports = { registerNewCustomer, DEFAULT_CUSTOMER };
