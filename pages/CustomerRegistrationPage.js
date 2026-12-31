const { StockInwardBasePage } = require('./StockInwardBasePage');
const { DEMO_FILES } = require('../utils/demo-files');

/** The Aadhar number every customer's Aadhar Card carries: a dummy UIDAI publishes for developer testing (uidai.gov.in, Testing Data and License Keys), not a real person's. Since 31-12-2026 qa checks the check digit, so the old 6622 2350 9284 is refused. */
const AADHAR_NUMBER = process.env.CUSTOMER_AADHAR || '9999 4105 7058';
/** The PAN card every customer carries since 03-12-2026 (user): demo number + the second demo-folder image. */
const PAN_CARD = { type: 'Pan Card', number: process.env.CUSTOMER_PAN || 'ABCFS1234F', file: DEMO_FILES.image2 };

/**
 * Customer Registration — CRM > Operations > Customer Registration.
 * Route: /crm/customer-list (probed live 05-09-2026).
 *
 * A multi-section wizard: an Individual / New Group (Primary) / Link to
 * Existing kind selector, an identity block (name + contactNumber with a
 * dialCode select, Title/Gender/Marital Status/Occupation/Classification,
 * dob/anniversary), an address block (zipCode/area/city/district/state/
 * country), plus optional Document / Nominee / Bank sections. The primary
 * footer button is "Next" (not Submit) - the final step has Submit.
 *
 * Identity inputs carry formcontrolnames (name, contactNumber, email, ...)
 * but no ids; reach them by [formcontrolname=...].
 */
class CustomerRegistrationPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Customer Registration');
    this.submitApiPattern = /Customer|Create|Save/i;
  }

  async open() {
    await this.goto('/crm/customer-list');
    await this.addBtn.waitFor({ state: 'visible', timeout: 30_000 });
  }

  async openAddForm() {
    await this.waitForSpinner();
    await this.addBtn.click({ timeout: 60_000 });
    await this.select('masterDataValueID_CustomerType').waitFor({ state: 'visible', timeout: 30_000 });
  }

  input(controlname) {
    return this.page.locator(`[formcontrolname="${controlname}"]`).first();
  }

  /** The primary Mobile Number box (no formcontrolname since 26-09-2026); falls back to the old contactNumber control. */
  mobileInput() {
    return this.page
      .locator('xpath=//label[normalize-space(.)="Mobile Number"]/following::input[@placeholder="Mobile number"][1]')
      .or(this.page.locator('[formcontrolname="contactNumber"]'))
      .first();
  }

  async fillDate(id, value) {
    const el = this.page.locator(`#${id}`);
    await el.fill(value);
    await el.blur();
    await this.page.keyboard.press('Escape'); // close the date-picker popup
  }

  /**
   * Group Info > "New Group (Primary)" (31-12-2026): the customer becomes the
   * primary of a new group. Group Code is generated on save; Group Type, Group
   * Mobile and Share Loyalty Points are filled here. Throws when a value did not
   * take, so a run never falls back to a plain Individual unnoticed.
   */
  async fillNewGroup({ type, mobile, shareLoyalty = true }) {
    await this.page.locator('button, label, a').filter({ hasText: /New Group \(Primary\)/ }).locator('visible=true').first().click({ timeout: 15_000 });
    const typeSelect = this.page.locator('xpath=//label[normalize-space(.)="Group Type"]/following::ng-select[1]').locator('visible=true').first();
    await typeSelect.waitFor({ state: 'visible', timeout: 15_000 });
    await this.settle(1_000);
    const typeShown = async () => ((await typeSelect.locator('.ng-value').first().innerText({ timeout: 1_000 }).catch(() => '')) || '').replace(/[×✕]/g, '').trim();
    if ((await typeShown()) !== type) {
      await typeSelect.locator('.ng-select-container').click({ timeout: 15_000 });
      await this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: new RegExp(`^\\s*${type}\\s*$`) }).first().click({ timeout: 15_000 });
      await this.settle(500);
    }
    const mobileBox = this.page.locator('xpath=//label[normalize-space(.)="Group Mobile"]/following::input[@placeholder="Mobile number" or @type="tel" or @type="text"][not(@role="combobox")][1]').first();
    await mobileBox.fill(String(mobile));
    await mobileBox.blur();
    const share = this.page.locator('xpath=//*[normalize-space(text())="Share Loyalty Points"]/following::input[@type="checkbox"][1]').first();
    if ((await share.isChecked()) !== shareLoyalty) await share.click({ force: true });
    const shown = { type: await typeShown(), mobile: (await mobileBox.inputValue()).replace(/\D/g, ''), shareLoyalty: await share.isChecked() };
    console.log(`customer: New Group (Primary) ${JSON.stringify(shown)}`);
    if (shown.type !== type || !shown.mobile.endsWith(String(mobile)) || shown.shareLoyalty !== shareLoyalty) throw new Error(`Customer group info did not take: ${JSON.stringify(shown)}`);
  }

  /**
   * Group Info > "Link to Existing" (31-12-2026): the customer joins the group
   * `code`. The search button fetches the group (type, mobile, loyalty flag and
   * the Existing Members box); Relationship to Primary is picked here. Returns
   * the group as GetCustomerGroupByCode answered it.
   */
  async lookupGroup(code) {
    await this.page.locator('button, label, a').filter({ hasText: /Link to Existing/ }).locator('visible=true').first().click({ timeout: 15_000 });
    const codeBox = this.page.locator('[formcontrolname="groupCode"], [controlname="groupCode"] input').locator('visible=true').first();
    await codeBox.fill(code);
    const fetched = this.page.waitForResponse((r) => /GetCustomerGroupByCode/i.test(r.url()), { timeout: 30_000 });
    await this.page.locator('xpath=//label[normalize-space(.)="Group Type"]/preceding::button[1]').click({ timeout: 15_000 });
    const res = await fetched;
    const group = await res.json().catch(() => null);
    if (!group || !group.customerGroupID) throw new Error(`Customer group ${code} not found: ${res.status()} ${JSON.stringify(group).slice(0, 200)}`);
    await this.settle(1_500);
    return group;
  }

  async fillLinkedGroup({ code, relationship }) {
    const group = await this.lookupGroup(code);
    await this.pick('masterDataValueID_GroupRelationship', relationship, { exact: true });
    console.log(`customer: linked to group ${group.groupCode} (${group.customerGroupType}, primary ${group.primaryCustomerName}, ${group.members.length} member(s)) as ${relationship}`);
  }

  async fillCustomer(d) {
    // kind selector (Individual is the default; click to be sure). Customer
    // Type is NOT touched in the recording - it defaults, so leave it unless
    // a value is explicitly provided.
    if (d.group && d.group.code) await this.fillLinkedGroup(d.group);
    else if (d.group) await this.fillNewGroup(d.group);
    else if (d.kind) {
      await this.page.getByRole('button', { name: d.kind, exact: true }).click({ timeout: 3_000 }).catch(() => {});
      await this.settle(1_000);
    }
    if (d.customerType) await this.pick('masterDataValueID_CustomerType', d.customerType, { exact: true }).catch(() => {});

    // Title carries the dot ("Mr."); pick then identity fields by controlname
    if (d.title) await this.pick('masterDataValueID_NameTitle', d.title).catch(() => {});
    // 26-09-2026 redesign: Mobile Number comes first (a +91 dial code + a
    // text box WITHOUT a formcontrolname, placeholder "Mobile number" - shared
    // with Alternate / WhatsApp / Nominee mobile, so anchor on the label).
    // Typing it drives the "Name (Existing match)" lookup (New Customer).
    if (d.contactNumber) {
      await this.mobileInput().fill(String(d.contactNumber));
      await this.mobileInput().blur();
      await this.waitForIdle();
      await this.settle(1_500);
    }
    await this.input('name').fill(d.name);
    if (d.gender) await this.pick('masterDataValueID_Gender', d.gender, { exact: true }).catch(() => {});
    if (d.maritalStatus) await this.pick('masterDataValueID_MaritalStatus', d.maritalStatus).catch(() => {});
    if (d.occupation) await this.pick('masterDataValueID_Profession', d.occupation).catch(() => {});
    if (d.classification) await this.pick('customerClassificationID', d.classification).catch(() => {});
    if (d.source) await this.pick('masterDataValueID_CustomerSource', d.source).catch(() => {});
    if (d.email) await this.input('email').fill(d.email).catch(() => {});
    if (d.dob) await this.fillDate('dob', d.dob);
    if (d.anniversary) await this.fillDate('anniversary', d.anniversary);

    // KYC Documents: each document = Type + Document No (when the type enables
    // it) + one demo image via the hidden file input -> Add Document (a row in
    // the dialog's grid); the type select clears when a doc is staged, so the
    // last type is RE-SELECTED (documentTypeID is a mandatory field on the
    // Identity step). d.document (one) or d.documents (several).
    // 03-12-2026 (user): EVERY customer also carries a PAN card - demo number
    // ABCFS1234F + a demo-folder image - unless d.pan === false; d.pan = {
    // number, file } overrides. Probed 03-12: option "Pan Card", its Document
    // No is enabled (Aadhar's stays disabled), two documents stack in the grid
    // ("1 Pan Card ABCFS1234F Attachment", "2 Aadhar Card - Attachment").
    const kycDocs = [...(d.documents || (d.document ? [d.document] : []))];
    if (d.pan !== false && !kycDocs.some((x) => /pan/i.test(x.type))) kycDocs.push({ ...PAN_CARD, ...(d.pan || {}) });
    if (kycDocs.length) {
      // 26-09-2026 redesign: the document fields live in a dialog behind the
      // KYC Documents "Attach" button (Document Type / Document No / Upload
      // File -> Add Document -> Done)
      if (!(await this.select('documentTypeID').isVisible({ timeout: 1_000 }).catch(() => false))) {
        await this.page.getByRole('button', { name: /Attach/ }).locator('visible=true').first().click();
        await this.select('documentTypeID').waitFor({ state: 'visible', timeout: 15_000 });
      }
      for (const doc of kycDocs) await this.attachKycDocument(doc);
      // re-select the type if Add Document cleared it (mandatory validation)
      const dtVal = await this.selectValue('documentTypeID').catch(() => '');
      if (!dtVal) await this.pickDocType(kycDocs[kycDocs.length - 1].type).catch(() => {});
      const staged = (await this.page.locator('.modal, [role="dialog"], ngb-modal-window, .offcanvas').locator('visible=true').last().locator('tbody tr').allInnerTexts().catch(() => [])).map((t) => t.replace(/\s+/g, ' ').trim());
      console.log(`customer: KYC documents staged ${JSON.stringify(staged)}`);
      // close the KYC dialog
      const done = this.page.getByRole('button', { name: /^\s*Done\s*$/ }).locator('visible=true').last();
      if (await done.isVisible({ timeout: 2_000 }).catch(() => false)) {
        await done.click();
        await this.settle(1_500);
      }
    }

    // Address block (Communication Address) - ZIP CODE FIRST (QA lead): the
    // zipCode select CASCADES, auto-filling area/city/district/state/country.
    // Fill any field the cascade leaves empty as a fallback.
    const addr = d.address || {};
    // "Door No / Street / Full Address" - a plain text input/textarea with
    // no controlname (the required "?" input in the diagnostics)
    const line = addr.line || '12 MG Road'; // Address Line 1 takes 12 characters at most (30-12-2026)
    const addrLine = this.page
      .locator('textarea, input[type="text"]')
      .filter({ hasNot: this.page.locator('[formcontrolname]') })
      .locator('visible=true');
    // 23-12-2026: the address is now three boxes, Address Line 1 (mandatory) / 2 / 3;
    // the loose "Address" match takes the last one (Line 3), so Line 1 goes first
    const line1 = this.page.locator('xpath=//label[starts-with(normalize-space(.),"Address Line 1")]/following::input[1]').locator('visible=true').first();
    if (await line1.isVisible({ timeout: 1_500 }).catch(() => false)) {
      await line1.fill(line);
      await line1.blur();
    } else {
      await this.fillByLabelLoose(['Door No', 'Full Address', 'Address', 'Street'], line)
        .catch(async () => { await addrLine.first().fill(line).catch(() => {}); });
    }
    await this.pickAddress('zipCode', addr.zipCode, { firstIfMissing: true });
    await this.waitForIdle();
    await this.settle(2_000); // let the cascade populate
    for (const [cn, val] of [
      ['country', addr.country], ['state', addr.state], ['district', addr.district],
      ['city', addr.city], ['area', addr.area],
    ]) {
      if (!(await this.selectValue(cn).catch(() => ''))) {
        await this.pickAddress(cn, val, { firstIfMissing: true });
      }
    }
    await this.waitForIdle();
  }

  /** Fill an input/textarea by any of several label substrings. */
  async fillByLabelLoose(labels, value) {
    for (const lbl of labels) {
      const field = this.page
        .locator('div.grid, div.form-group, .mb-3, .form-group')
        .filter({ has: this.page.locator('label', { hasText: lbl }) })
        .last()
        .locator('input:not([type=checkbox]):not([disabled]), textarea')
        .first();
      if (await field.isVisible({ timeout: 1_500 }).catch(() => false)) {
        await field.fill(String(value));
        await field.blur();
        return;
      }
    }
    throw new Error(`no address-line field matched ${JSON.stringify(labels)}`);
  }

  /** Cancel a "Profile Preview" (profile-photo crop) dialog a stray upload opened. */
  async closeProfilePreviewIfOpen() {
    const preview = this.page.locator('.modal, [role="dialog"], ngb-modal-window').filter({ has: this.page.getByRole('heading', { name: 'Profile Preview' }) }).locator('visible=true');
    if (await preview.count().catch(() => 0)) {
      await preview.last().getByRole('button', { name: 'Cancel' }).click().catch(() => {});
      await this.settle(800);
      console.log('customer: a Profile Preview dialog opened over the KYC dialog - cancelled');
    }
  }

  /** One KYC document inside the open "KYC Documents" dialog: type, number when the input is enabled, file, Add Document. */
  async attachKycDocument(doc) {
    if (/aadha?r/i.test(doc.type) && !doc.number) doc = { ...doc, number: AADHAR_NUMBER };
    let numberEntered = false;
    await this.pickDocType(doc.type);
    const docNo = this.page.locator('xpath=//label[contains(normalize-space(.),"Document No")]/following::input[1]').first();
    if (doc.number && (await docNo.isVisible({ timeout: 1_000 }).catch(() => false))) {
      // Document No stays DISABLED for Aadhar Card on qa since Nov 2026
      // (17-11-2026: type selected, input disabled after 15 s, three option-list
      // re-picks changed nothing, and Add Document / CreateCustomer accept the
      // document without a number); it IS enabled for Pan Card (03-12-2026).
      // One re-pick through the option list in case the type pick only echoed
      // the label, then the number goes in only when the input is enabled
      if (!(await docNo.isEnabled().catch(() => false))) {
        await this.page.waitForTimeout(1_500);
        if (!(await docNo.isEnabled().catch(() => false))) {
          await this.page.keyboard.press('Escape').catch(() => {});
          await this.pickDocType(doc.type, { viaList: true }).catch((e) => console.log(`customer: document type re-pick failed (${String(e).split('\n')[0].slice(0, 100)})`));
        }
      }
      // 12-12-2026: the box is now ENABLED for Aadhar with a 12-character limit
      // ("Document No must not exceed 12 characters") - "6622 2350 9284" is 14
      // with its spaces and Add Document silently refused it, so Aadhar goes in
      // as digits only
      const number = /aadha?r/i.test(doc.type) ? String(doc.number).replace(/\s+/g, '') : String(doc.number);
      if (await docNo.isEnabled().catch(() => false)) { await docNo.fill(number); await docNo.blur().catch(() => {}); numberEntered = true; }
      else console.log(`customer: Document No is disabled for ${doc.type} on qa (03-12-2026: still disabled after the pick, a re-pick and the file upload; Pan Card's is enabled) - ${doc.number} could not be entered, the document goes in without a number`);
    }
    // no Browse click - the native picker would hang; set the hidden file
    // input directly, then Add Document. 12-12-2026: the KYC dialog's own input
    // (.media-drop-area input.hiddeninput) - input[type=file].last() can be the
    // customer's profile-photo input (accept image/*), whose upload opens a
    // "Profile Preview" dialog over the KYC dialog and blocks Add Document
    const kycInput = this.page.locator('.media-drop-area input[type="file"]').last();
    const fileInput = (await kycInput.count().catch(() => 0)) ? kycInput : this.page.locator('input[type="file"]:not([accept="image/*"])').last();
    await fileInput.setInputFiles(doc.file);
    await this.settle(1_000);
    await this.closeProfilePreviewIfOpen();
    const rows = this.page.locator('.modal, [role="dialog"], ngb-modal-window').filter({ hasText: 'KYC Documents' }).locator('tbody tr').filter({ hasText: new RegExp(doc.type.replace(/\s+/g, '\\s*'), 'i') });
    const before = await rows.count().catch(() => 0);
    await this.page.getByRole('button', { name: 'Add Document' }).click();
    await this.settle(1_500);
    if ((await rows.count().catch(() => 0)) <= before) {
      const msgs = (await this.page.locator('.invalid-feedback').locator('visible=true').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter(Boolean);
      throw new Error(`KYC document ${doc.type} was not added to the grid after Add Document${msgs.length ? ` - ${msgs.join('; ')}` : ''}`);
    }
    console.log(`customer: document ${doc.type}${doc.number ? ` ${doc.number}${numberEntered ? '' : ' (number NOT entered - box disabled)'}` : ''} attached (${String(doc.file).split(/[\\/]/).pop()})`);
  }

  async pickDocType(type, { viaList = false } = {}) {
    // viaList: open the select's own container and click the option (no typed
    // search) - the path that makes the select's model take the value
    const clickOption = async () => {
      const host = this.page.locator('#kyc-doctype-select .ng-select-container').or(this.select('documentTypeID').locator('.ng-select-container')).first();
      await host.click();
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasText: type }).first();
      await opt.waitFor({ state: 'visible', timeout: 10_000 });
      await opt.click();
      await this.settle(800);
    };
    if (viaList) return clickOption();
    await this.pick('documentTypeID', type).catch(clickOption);
  }

  /** Pick an address select by value; fall back to its first real option. */
  async pickAddress(controlname, value, { firstIfMissing = false } = {}) {
    if (value) {
      const ok = await this.pick(controlname, value, { exact: true, search: true })
        .then(() => true).catch(() => false);
      if (ok) return;
    }
    if (value || firstIfMissing) await this.pickFirstOption(controlname).catch(() => {});
  }

  async pickFirstOption(controlname) {
    for (let attempt = 1; attempt <= 4; attempt++) {
      if (await this.page.locator('.ng-dropdown-panel').first().isVisible().catch(() => false)) {
        await this.page.keyboard.press('Escape');
        await this.page.waitForTimeout(300);
      }
      await this.select(controlname).locator('.ng-select-container').click();
      const opt = this.page.locator('.ng-dropdown-panel .ng-option').filter({ hasNotText: /No items found/i }).first();
      const ok = await opt.waitFor({ state: 'visible', timeout: attempt * 4_000 }).then(() => true).catch(() => false);
      if (ok) { await opt.click(); await this.page.waitForTimeout(800); return; }
      await this.page.keyboard.press('Escape');
    }
    throw new Error(`address select "${controlname}" offered no option`);
  }

  /**
   * Walk Next -> ... -> Submit, capturing the save response. Throws with the
   * ng-invalid diagnostics if a step is silently blocked (checklist rule 6).
   */
  async submitCustomer() {
    // 4-step wizard (Identity -> Contact -> Financial -> Review); the final
    // action on the Review step is "Register" (not Submit). Walk Next until
    // the Register button appears.
    // the Review-step button is "Register" (green ✓ icon glyph in its
    // accessible name breaks an anchored regex) - match by text, not role name
    const commitBtn = () => this.page.locator('button')
      .filter({ hasText: /Register|Submit/ })
      .filter({ hasNotText: /Add|Document|UPI/ })
      .locator('visible=true').last();
    for (let step = 0; step < 6; step++) {
      if (await commitBtn().isVisible({ timeout: 2_000 }).catch(() => false)) break;
      const next = this.page.getByRole('button', { name: 'Next' }).locator('visible=true').last();
      if (!(await next.isVisible({ timeout: 2_000 }).catch(() => false))) break;
      await next.click();
      await this.waitForIdle();
      await this.settle(2_000);
    }
    if (!(await commitBtn().isVisible({ timeout: 3_000 }).catch(() => false))) {
      throw new Error(`Customer wizard never reached Register; ${JSON.stringify(await this.invalidDiag())}`);
    }

    const resp = this.page.waitForResponse(
      (r) => ['POST', 'PUT'].includes(r.request().method()) && /customer|create|save|register/i.test(r.url()) &&
        !/GetAll|Pagination|KeepAlive|GetMasterData|GetLocation|Translation|Search/i.test(r.url()),
      { timeout: 30_000 },
    ).catch(() => null);
    await commitBtn().click();
    const r = await resp;
    if (!r) {
      throw new Error(`Customer Register fired no save request - form silently blocked; ${JSON.stringify(await this.invalidDiag())}`);
    }
    const body = await r.json().catch(() => null);
    const sent = r.request().postData() || '';
    console.log('customer save sent group fields:', JSON.stringify((sent.match(/"[^"]*(?:group|loyalty)[^"]*":(?:"[^"]*"|[^,{}\[\]]*)/gi) || []).slice(0, 15)));
    console.log('customer save:', r.status(), r.url().split('/').pop(), JSON.stringify(body).slice(0, 200));
    if (r.status() >= 400 || (body && body.errorCode)) {
      throw new Error(`Customer save rejected (HTTP ${r.status()}): ${body ? body.error || '' : ''}`);
    }
    await this.previewAndClose().catch(() => {});
    return body;
  }

  /** Active wizard step label (Identity / Contact / Financial / Review). */
  async currentStep() {
    return this.page.evaluate(() => {
      const vis = (el) => !!(el && el.offsetParent);
      const active = [...document.querySelectorAll('.active, [class*=active]')]
        .filter((e) => vis(e) && /^(Identity|Contact|Financial|Review)$/i.test(e.textContent.trim()));
      if (active.length) return active[0].textContent.trim();
      // fallback: the section heading currently shown
      const h = [...document.querySelectorAll('h4,h5')].filter(vis)[0];
      return h ? h.textContent.trim() : '';
    }).catch(() => '');
  }

  async invalidDiag() {
    return this.page.evaluate(() => {
      const vis = (el) => !!(el && el.offsetParent);
      const invalidNg = [...document.querySelectorAll('sioniq-ng-select')]
        .filter((n) => n.querySelector('ng-select')?.classList.contains('ng-invalid') && vis(n))
        .map((n) => n.getAttribute('controlname'));
      const invalidInputs = [...document.querySelectorAll('input.ng-invalid, textarea.ng-invalid')]
        .filter(vis).map((n) => n.getAttribute('formcontrolname') || n.id || '?');
      const toast = (document.querySelector('.toast-message, .toast, [role=alert]') || {}).textContent || '';
      return { invalidNg, invalidInputs, toast: toast.trim() };
    });
  }

  async previewAndClose() {
    this.printPreviewError = null;
    const dialogVisible = await this.printDialog.waitFor({ state: 'visible', timeout: 8_000 })
      .then(() => true).catch(() => false);
    await this.closeVisibleDialog();
    await this.settle(1_000);
  }
}

module.exports = { CustomerRegistrationPage };
