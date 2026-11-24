const os = require('os');
const { StockInwardBasePage } = require('./StockInwardBasePage');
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
 * "Edit Terminal": selects cashCounterId (Counter kochi | Counter kakkanad |
 * Cash Counter1 | Hyderabad | Cash Counter 2 | Counter palakaad) and
 * refLocationId (Aluva | Kakkanad | Palakkad | Trivendrum | Cochin) -> Update.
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
   * Map this device's terminal to `counter` at `businessUnit`. Skips the edit
   * when the row already shows both. Returns { changed, row }.
   */
  async mapCashCounter({ terminal = process.env.TERMINAL_NAME || os.hostname(), counter, businessUnit }) {
    await this.open();
    const before = await this.currentMapping(terminal);
    if (before.includes(counter) && before.includes(businessUnit)) {
      console.log(`terminal ${terminal}: already "${counter}" @ ${businessUnit} - no edit`);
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
    await this.page.getByText(/Edit Terminal/).first().waitFor({ state: 'visible', timeout: T(30_000) });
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
    if (!(after.includes(counter) && after.includes(businessUnit))) {
      throw new Error(`terminal ${terminal} still reads "${after.slice(0, 160)}" after Update - expected "${counter}" @ ${businessUnit}`);
    }
    console.log(`terminal ${terminal}: now "${counter}" @ ${businessUnit}`);
    return { changed: true, row: after };
  }
}

module.exports = { TerminalPage };
