const { BasePage } = require('./BasePage');
const { T } = require('../utils/timeouts');

/**
 * EMA Report - Intelligence Insights > Reports > Standard > "EMA Report"
 * (View), route /app-reports-home/ema-scheme-report-standard (probed
 * 30-11-2026). The page opens on "Select filters to view the report" with the
 * defaults already set (Organization Group Sioniq QA, Business Unit = all
 * accessible units, From - To = the business date, Paid Type Both, Report View
 * Summary, Group By Date); the toolbar beside the date bar holds Filter
 * (drawer), View (green, title "View" - runs the report), Refresh, Close.
 *
 * Running it posts EMASchemeReport/GetEMASchemeKpiCards (the six tiles:
 * Members in Scope, Opening Fund, New Enrollments, Installment Collection,
 * Maturity Adjustment, Fund Outstanding) and GetEMASchemeSummaryWithPagination
 * (the Summary grid: Opening / New Enrollment / Collection / Adjustment /
 * Closing per date). The KPI body is the source of truth here; the tile texts
 * are read too so the UI is checked as well.
 */
const ROUTE = '/app-reports-home/ema-scheme-report-standard';

class EmaReportPage extends BasePage {
  async open() {
    await this.goto(ROUTE);
    await this.waitForIdle();
    await this.page.locator('button[title="View"], button[aria-label="View"]').locator('visible=true').first().waitFor({ state: 'visible', timeout: T(60_000) });
    await this.settle(2_500);
  }

  /** The From - To date bar as shown ("07-07-2026 - 07-07-2026"). */
  async dateRange() {
    return this.page.locator('input').locator('visible=true').evaluateAll((els) => (els.map((e) => e.value).find((v) => /\d{2}-\d{2}-\d{4} - \d{2}-\d{2}-\d{4}/.test(v)) || '')).catch(() => '');
  }

  /**
   * Press View, wait for the KPI call and return its numbers plus the tile
   * texts: { membersInScope, openingFund, newEnrollmentsAmount,
   * newEnrollmentsCount, installmentCollectionAmount, installmentCollectionCount,
   * maturityAdjustmentAmount, maturityAdjustmentCount, fundOutstanding,
   * tiles: { newEnrollments, fundOutstanding, ... }, dateRange }.
   */
  async run() {
    const kpi = this.page.waitForResponse((r) => /GetEMASchemeKpiCards/i.test(r.url()), { timeout: T(90_000) }).catch(() => null);
    const summary = this.page.waitForResponse((r) => /GetEMASchemeSummaryWithPagination/i.test(r.url()), { timeout: T(90_000) }).catch(() => null);
    await this.page.locator('button[title="View"], button[aria-label="View"]').locator('visible=true').first().click({ timeout: T(15_000) });
    const kr = await kpi;
    const body = kr ? await kr.json().catch(() => null) : null;
    if (!body) throw new Error(`EMA report: View sent no GetEMASchemeKpiCards response${kr ? ` (${kr.status()})` : ''}`);
    const sr = await summary;
    const sum = sr ? await sr.json().catch(() => null) : null;
    await this.waitForIdle();
    await this.settle(2_500);
    const tiles = await this.page.evaluate(() => {
      const t = document.body.innerText.replace(/\s+/g, ' ');
      // the tile captions render UPPERCASE since 03-12-2026 ("NEW ENROLLMENTS ₹ 520000.00 7 enrollments") - match case-insensitively
      const grab = (label, next) => (t.match(new RegExp(`${label}[^₹\\d]*(.*?)(?=\\s${next})`, 'i')) || ['', ''])[1].trim();
      return {
        membersInScope: grab('Members in Scope', 'Opening Fund'),
        openingFund: grab('Opening Fund', 'New Enrollments'),
        newEnrollments: grab('New Enrollments', 'Installment Collection'),
        installmentCollection: grab('Installment Collection', 'Maturity Adjustment'),
        maturityAdjustment: grab('Maturity Adjustment', 'Fund Outstanding'),
        fundOutstanding: grab('Fund Outstanding', 'Summary'),
      };
    }).catch(() => ({}));
    const dateRange = await this.dateRange();
    const num = (v) => Number(v) || 0;
    const result = {
      membersInScope: num(body.membersInScope),
      activeCount: num(body.activeCount),
      openingFund: num(body.openingFund),
      newEnrollmentsAmount: num(body.newEnrollmentsAmount),
      newEnrollmentsCount: num(body.newEnrollmentsCount),
      installmentCollectionAmount: num(body.installmentCollectionAmount),
      installmentCollectionCount: num(body.installmentCollectionCount),
      maturityAdjustmentAmount: num(body.maturityAdjustmentAmount),
      maturityAdjustmentCount: num(body.maturityAdjustmentCount),
      fundOutstanding: num(body.fundOutstanding),
      summary: sum && sum.summary ? sum.summary : null,
      tiles,
      dateRange,
    };
    console.log(`EMA report (${dateRange}): members ${result.membersInScope}, opening ${result.openingFund}, new ${result.newEnrollmentsCount} / ${result.newEnrollmentsAmount}, collection ${result.installmentCollectionCount} / ${result.installmentCollectionAmount}, adjustment ${result.maturityAdjustmentCount} / ${result.maturityAdjustmentAmount}, outstanding ${result.fundOutstanding}; tiles ${JSON.stringify(tiles)}`);
    return result;
  }

  /** open + run in one go. */
  async read() {
    await this.open();
    return this.run();
  }
}

module.exports = { EmaReportPage };
