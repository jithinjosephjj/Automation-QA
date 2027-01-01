/**
 * Delivery note status per step (user 30-12-2026). Reads the page every 700 ms
 * while a step runs and records what the "Order Delivery Note" / "Delivery
 * Note" / "Order Note" fields hold; stop(rowText) then scrolls every table of
 * the page sideways and down and reads the note COLUMN of the row holding
 * rowText (the job work list keeps it far right, off screen).
 *   [DELIVERY-NOTE] TC-ROE-02: SHOWN "Urgent" (Order Note)
 *   [DELIVERY-NOTE] TC-ROE-02: RESULT SHOWN ... | BLANK ... | NO FIELD
 */
const readNotes = (rowText) => {
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const vis = (el) => !!(el && el.getClientRects().length);
  const title = (el) => clean(el.textContent).replace(/ ?Sort Ascending.*$/, '').replace(/[:*\s]+$/, '');
  const isNote = (t) => /^(Order Delivery Note|Delivery Note|Order Note)$/i.test(t);
  const out = [];
  for (const l of document.querySelectorAll('label')) {
    if (!vis(l) || !isNote(title(l))) continue;
    const f = l.nextElementSibling;
    if (!f) { out.push({ label: title(l), value: '' }); continue; }
    const input = f.matches('input, textarea') ? f : f.querySelector('textarea, input:not([role="combobox"])');
    const picked = f.querySelector('.ng-value');
    const select = f.matches('ng-select') || f.querySelector('ng-select');
    out.push({ label: title(l), value: clean(input ? input.value : picked ? picked.textContent : select ? '' : f.textContent) });
  }
  for (const th of document.querySelectorAll('th')) {
    if (!vis(th) || !isNote(title(th))) continue;
    const col = [...th.parentElement.children].indexOf(th);
    const row = rowText && [...th.closest('table').querySelectorAll('tbody tr')].find((r) => [...r.children].some((c) => clean(c.textContent) === rowText));
    // without the step's own row the column says nothing about this order
    if (!row) { if (rowText) out.push({ label: `${title(th)} column, row ${rowText} not listed`, value: '' }); continue; }
    out.push({ label: `${title(th)} column, row ${rowText}`, value: clean(row.children[col] && row.children[col].textContent).replace(/^[-—]$/, '') });
  }
  return out;
};

function watchDeliveryNote(page, step) {
  const seen = new Map(); // label -> last filled value ('' while only seen blank)
  let stopped = false;
  let status = '';
  // the page is shared between steps: until this step navigates, the screen
  // still shows the PREVIOUS step's page (30-12-2026, step 3 read the advance)
  const startUrl = page.url();
  let moved = false;
  const sample = async (rowText) => {
    if (!moved && page.url() === startUrl) return;
    moved = true;
    for (const { label, value } of await page.evaluate(readNotes, rowText || '').catch(() => [])) {
      if (value && seen.get(label) !== value) console.log(`[DELIVERY-NOTE] ${step}: SHOWN "${value}" (${label})`);
      if (value || !seen.has(label)) seen.set(label, value);
    }
  };
  const loop = (async () => {
    while (!stopped && !page.isClosed()) { await sample(); await new Promise((r) => setTimeout(r, 700)); }
  })();
  /** Scroll every scrollable area through its width and height, sampling on the way, then put it back. */
  const sweep = async (rowText) => {
    const move = (fx, fy) => page.evaluate(([x, y]) => {
      for (const e of document.querySelectorAll('*')) {
        const s = getComputedStyle(e);
        if (/auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 20 && e.clientWidth > 300) e.scrollLeft = x * (e.scrollWidth - e.clientWidth);
        if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 20 && e.clientWidth > 300) e.scrollTop = y * (e.scrollHeight - e.clientHeight);
      }
    }, [fx, fy]).catch(() => {});
    await sample(rowText);
    for (const [x, y] of [[0.5, 0], [1, 0], [0, 0.5], [0, 1], [1, 1], [0, 0]]) { await move(x, y); await page.waitForTimeout(200); await sample(rowText); }
  };
  return {
    async stop(rowText) {
      if (stopped) return status;
      stopped = true;
      await loop;
      await sweep(rowText && String(rowText)).catch((e) => console.log(`[DELIVERY-NOTE] ${step}: scroll check skipped - ${String(e).slice(0, 100)}`));
      const list = [...seen].map(([l, v]) => (v ? `"${v}" (${l})` : `blank (${l})`)).join(', ');
      status = [...seen.values()].some(Boolean) ? `SHOWN ${list}` : seen.size ? `BLANK ${list}` : 'NO FIELD';
      console.log(`[DELIVERY-NOTE] ${step}: RESULT ${status}`);
      return status;
    },
  };
}

module.exports = { watchDeliveryNote };
