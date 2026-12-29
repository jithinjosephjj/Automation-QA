/**
 * Vendor / article / cost center of the tests/inward suite. Defaults: RAJA,
 * Tendulkar (Gold / Ring), Cochin. The article does not apply to Stone / Alloy.
 *   SIONIQ_BU=Hyderabad INWARD_VENDOR="SS Rajaa Jewelry HYD" INWARD_ARTICLE=hyd COST_CENTER=Hyderabad npx playwright test tests/inward
 */
const ARTICLE = process.env.INWARD_ARTICLE || 'Tendulkar';
module.exports = {
  VENDOR: process.env.INWARD_VENDOR || 'RAJA',
  COST_CENTER: process.env.COST_CENTER || 'Cochin',
  ARTICLE,
  ARTICLE_RE: new RegExp(ARTICLE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), // the dropdown match ignores case too
  GROUP: process.env.INWARD_GROUP || 'Gold',
  CATEGORY: process.env.INWARD_CATEGORY || 'Ring',
};
