const os = require('os');
const { StockInwardBasePage, escapeRe } = require('./StockInwardBasePage');
const { T } = require('../utils/timeouts');

/**
 * Admin > Utilities > Day End > Terminal (/adm/dayend-setup, "Terminal" tab).
 * Mapped 24-11-2026. One row per registered device (this laptop = os.hostname(),
 * "DESKTOP-BL57JT9"); each terminal carries ONE Cash Counter + Business Unit.
 * The POS cash pages (Advance Registration "+") ask
 * Common/GetCashCounterMappingStatus for the terminal at the login BU and
 * refuse to open the form when the device is mapped to another BU - so a
 * chain that collects cash at Cochin flips this laptop's mapping to the
 * Cochin counter first and back to Kakkanad at the end (user, 24-11-2026).
 *
 * Row tick -> "..." (button.dropdown-toggle.table-button) -> Edit -> offcanvas
 * "Edit Device Controller" (titled "Edit Terminal" until 24-11-2026): selects
 * cashCounterId (Counter kochi | Counter kakkanad |
 * Cash Counter1 | Hyderabad | Cash Counter 2 | Counter palakaad) and
 * refLocationId (Aluva | Kakkanad | Palakkad | Trivendrum | Cochin), the
 * Access Type radio kept on "Full Access" (user, 24-11-2026) -> Update.
 */
class TerminalPage extends StockInwardBasePage {
  constructor(page) {
    super(page, 'Terminal');
    this.submitApiPattern = /Terminal/i;
  }

  select(controlname) {
    return this.page
      .locator(`sioniq-ng-select[controlname="${controlname}"] ng-select, ng-select[formcontrolname="${controlname}"]`)
      .locator('visible=true').first();
  }

  async open() {
    await this.goto('/adm/dayend-setup');
    await this.waitForIdle();
    await this.settle(2_000);
    await this.page.locator('a.nav-link, button.nav-link').filter({ hasText: /^\s*Terminal\s*$/ }).locator('visible=true').first().click({ timeout: T(60_000) });
    await this.waitForIdle();
    await this.settle(2_000);
    // 22 terminals over 2 pages of 15 - show them all
    const per = this.page.locator('select').filter({ has: this.page.locator('option[value="50"]') }).locator('visible=true').first();
    if (await per.count()) { await per.selectOption('50').catch(() => {}); await this.settle(2_500); }
  }

  terminalRow(terminal) {
    return this.page.locator('tbody tr').filter({ hasText: terminal }).locator('visible=true').first();
  }

  /** "Counter kakkanad Kakkanad" style text of the terminal's row (cash counter + business unit columns). */
  async currentMapping(terminal) {
    const row = this.terminalRow(terminal);
    await row.waitFor({ state: 'visible', timeout: T(30_000) });
    return (await row.innerText()).replace(/\s+/g, ' ').trim();
  }

  /**
   * "Access Type" card of the Edit Device Controller panel (Blocked | Full
   * Access | Specific IPs): the retail terminal must stay on FULL ACCESS
   * ("works from anywhere"; user, 24-11-2026). Ticks the radio when another
   * one is selected; the grid's row shows the value as "Full Access".
   */
  async ensureAccessType(accessType) {
    // Each option is <input type="radio" name="terminalAccessType" id="access_<guid>">
    // followed by <label for="access_<guid>"><span>Full Access</span><span>Works from
    // anywhere.</span></label>. Scope to those labels: the grid behind the panel
    // shows the SAME words in its Access Type column (a page-wide getByText took
    // the grid cell first and its "nearest radio" was Blocked - 24-11-2026 23:20).
    const want = new RegExp(`^\\s*${escapeRe(accessType)}\\s*$`);
    const label = this.page.locator('label[for^="access_"]').filter({ has: this.page.locator('span').filter({ hasText: want }) }).locator('visible=true').first();
    if (!(await label.count())) { console.log(`terminal: no "${accessType}" access type option on the panel - left as is`); return; }
    const id = await label.getAttribute('for');
    const radio = this.page.locator(`input[type="radio"][id="${id}"]`).first();
    const selected = async () => {
      const checkedId = await this.page.locator('input[type="radio"][name="terminalAccessType"]').evaluateAll((els) => (els.find((e) => e.checked) || {}).id || '');
      if (!checkedId) return '';
      return ((await this.page.locator(`label[for="${checkedId}"] span`).first().textContent().catch(() => '')) || '').trim();
    };
    if (await radio.isChecked().catch(() => false)) { console.log(`terminal: Access Type already "${await selected()}"`); return; }
    // a transparent <label class="invisible-click" for=id> covers the card and
    // intercepts pointer events - that overlay IS the click target
    const overlay = this.page.locator(`label.invisible-click[for="${id}"]`).first();
    if (await overlay.count()) await overlay.click({ force: true, timeout: T(10_000) }).catch(() => {});
    else await label.click({ timeout: T(10_000) }).catch(() => {});
    await this.settle(500);
    if (!(await radio.isChecked().catch(() => false))) await radio.check({ force: true, timeout: T(10_000) });
    await this.settle(500);
    const now = await selected();
    if (!want.test(now)) throw new Error(`terminal: Access Type "${accessType}" never took the tick - selected "${now}"`);
    console.log(`terminal: Access Type set to "${now}"`);
  }

  /**
   * Map this device's terminal to `counter` at `businessUnit` with the
   * `accessType` (Full Access). Skips the edit when the row already shows the
   * counter, the business unit and the access type. Returns { changed, row }.
   */
  async mapCashCounter({ terminal = process.env.TERMINAL_NAME || os.hostname(), counter, businessUnit, accessType = 'Full Access' }) {
    await this.open();
    const before = await this.currentMapping(terminal);
    if (before.includes(counter) && before.includes(businessUnit) && before.includes(accessType)) {
      console.log(`terminal ${terminal}: already "${counter}" @ ${businessUnit}, ${accessType} - no edit`);
      return { changed: false, row: before };
    }
    console.log(`terminal ${terminal}: ${before.slice(0, 160)}`);

    // tick the row (BasePage.checkRow needs a rowMatcher this page does not define)
    const row = this.terminalRow(terminal);
    const box = row.getByRole('checkbox').first();
    for (let attempt = 1; attempt <= 3; attempt++) {
      if (await box.isChecked({ timeout: 1_000 }).catch(() => false)) break;
      await box.click({ force: true, timeout: T(10_000) }).catch(() => {});
      await this.settle(1_000);
    }
    if (!(await box.isChecked({ timeout: 1_000 }).catch(() => false))) throw new Error(`terminal row ${terminal}: the checkbox never took the tick`);
    await this.page.locator('button.dropdown-toggle.table-button').locator('visible=true').first().click({ timeout: T(15_000) });
    await this.settle(1_000);
    await this.page.locator('.dropdown-menu a, .dropdown-menu button, .dropdown-menu li').filter({ hasText: /^\s*Edit\s*$/ }).locator('visible=true').first().click({ timeout: T(15_000) });
    // the panel was "Edit Terminal" until 24-11-2026 evening; it is now the
    // "Edit Device Controller" offcanvas (same selects, same Update button)
    await this.page.getByText(/Edit Terminal|Edit Device Controller/).first().waitFor({ state: 'visible', timeout: T(30_000) });
    await this.settle(1_500);

    // Business Unit first, Cash Counter second - the counter list is not
    // filtered by BU today, but a BU-first order survives it becoming so.
    const bu = (await this.selectValue('refLocationId').catch(() => '')) || '';
    if (bu.trim() === businessUnit) console.log(`terminal: Business Unit already "${bu}"`);
    else await this.pick('refLocationId', businessUnit, { exact: true });
    await this.settle(800);
    const cc = (await this.selectValue('cashCounterId').catch(() => '')) || '';
    if (cc.trim() === counter) console.log(`terminal: Cash Counter already "${cc}"`);
    else await this.pick('cashCounterId', counter, { exact: true });
    await this.settle(800);
    await this.ensureAccessType(accessType);

    // the footer button reads "<save glyph> Update" - an anchored role name never matches it
    const update = this.page.locator('button').filter({ hasText: /Update/ }).locator('visible=true').last();
    await update.waitFor({ state: 'visible', timeout: T(15_000) });
    const saved = this.page.waitForResponse((r) => /Terminal/i.test(r.url()) && !/Get|KeepAlive/i.test(r.url()) && r.request().method() !== 'GET', { timeout: T(60_000) }).catch(() => null);
    await update.click({ timeout: T(15_000) });
    const res = await saved;
    const body = res ? await res.json().catch(() => null) : null;
    console.log(`terminal update: ${res ? `${res.status()} ${res.url().split('/').slice(-2).join('/')}` : 'no Terminal API response seen'} ${body ? JSON.stringify(body).slice(0, 200) : ''}`);
    if (res && res.status() >= 400) throw new Error(`Terminal update failed: ${res.status()} ${JSON.stringify(body).slice(0, 300)}`);
    await this.closeVisibleDialog(3_000).catch(() => {});
    await this.settle(2_000);

    // prove it from the grid, not the toast
    await this.open();
    const after = await this.currentMapping(terminal);
    if (!(after.includes(counter) && after.includes(businessUnit) && after.includes(accessType))) {
      throw new Error(`terminal ${terminal} still reads "${after.slice(0, 160)}" after Update - expected "${counter}" @ ${businessUnit}, ${accessType}`);
    }
    console.log(`terminal ${terminal}: now "${counter}" @ ${businessUnit}, ${accessType}`);
    return { changed: true, row: after };
  }
}

module.exports = { TerminalPage };
