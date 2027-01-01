/**
 * TAG CONCURRENCY RACE (17-12-2026, user: "each page scan a tag not saving and
 * in another page complete save so tag state change then save the idle page -
 * check the tag saving or not, or proper validation rather than something went
 * wrong").
 *
 * Page A and page B work on the SAME tag. Page A runs its screen flow up to and
 * including Submit, but its final save request is HELD at the network layer
 * (page.route) - to the server, page A is a screen that scanned the tag and is
 * sitting idle. Page B then runs its whole flow and saves (the tag changes
 * state: issued / transferred / sold). Page A's held save is then released -
 * the stale page saves after the tag moved on. Whatever the server answers to
 * that late save is the finding:
 *
 *   VALIDATED             refused with a message that says why (tag / stock /
 *                         already issued / not available ...)        -> PASS
 *   DUPLICATE_SAVED       the late save succeeded - the tag is now in two
 *                         documents                                   -> BUG
 *   NO_PROPER_VALIDATION  5xx, an empty body, or a generic "something went
 *                         wrong" style message                        -> BUG
 *   REFUSED_UNCLEAR       refused, but the message does not say why    -> BUG
 *   NOT_RACED             page A never reached its save, or page B did not
 *                         save - the race did not happen (script / data)
 *
 * The client-side checks page A ran at Submit time (pre-save calls) happened
 * BEFORE page B saved, exactly like a stale idle page; only the server can
 * catch the conflict, which is what this measures.
 */

const GENERIC = /something went wrong|internal server|unexpected error|error occurred|exception|object reference|null reference|try again later|^\s*error\s*$/i;
const MEANINGFUL = /tag|stock|already|not\s+(available|eligible|found|in\b|valid)|issued|sold|transferr|invoiced|status|closed|consumed|in use|duplicate|exists|allocated|moved|remodel|reserved|counter/i;
const NOT_A_SAVE = /Get[A-Z]|List|Pagination|Paginated|Scan|Search|Validate|Generate|Calculat|Tax|Upload|Attachment|Image|KeepAlive|Translation|MasterData|Dropdown|Lookup|Print|Preview|Log\b/i;

function messageOf(body, text) {
  if (body && typeof body === 'object') {
    const parts = [body.error, body.message, body.errorMessage, body.title, body.detail,
      body.errors && JSON.stringify(body.errors), body.data && typeof body.data === 'string' ? body.data : null]
      .filter((x) => x && String(x).trim());
    if (parts.length) return parts.map(String).join(' | ');
  }
  return String(text || '').slice(0, 400);
}

function isSuccess(status, body) {
  if (status >= 400) return false;
  if (!body || typeof body !== 'object') return status < 300;
  if (body.errorCode || body.isSuccess === false || body.success === false) return false;
  return true;
}

function verdictFor(resp) {
  if (!resp) return { verdict: 'NOT_RACED', why: 'page A fired no save request' };
  const msg = messageOf(resp.body, resp.text);
  if (isSuccess(resp.status, resp.body)) {
    return { verdict: 'DUPLICATE_SAVED', why: `late save accepted (HTTP ${resp.status}): ${msg.slice(0, 200)}` };
  }
  if (resp.status >= 500 || !msg.trim() || GENERIC.test(msg)) {
    return { verdict: 'NO_PROPER_VALIDATION', why: `HTTP ${resp.status}: ${msg.slice(0, 200) || '(empty body)'}` };
  }
  if (MEANINGFUL.test(msg)) return { verdict: 'VALIDATED', why: `HTTP ${resp.status}: ${msg.slice(0, 200)}` };
  return { verdict: 'REFUSED_UNCLEAR', why: `HTTP ${resp.status}: ${msg.slice(0, 200)}` };
}

async function visibleAlerts(page) {
  return (await page.locator('.toast, .toast-message, .toast-body, [role="alert"], .swal2-popup, .swal2-html-container, .invalid-feedback, .text-danger')
    .locator('visible=true').allTextContents().catch(() => []))
    .map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 8);
}

/** The same overlay wait the fixtures give the main page (see fixtures/test-fixtures.js). */
async function installOverlayHandler(page) {
  const overlayWait = Number(process.env.OVERLAY_WAIT_MS || 60_000);
  await page.addLocatorHandler(page.locator('.ngx-spinner-overlay').first(), async (overlay) => {
    await overlay.waitFor({ state: 'hidden', timeout: overlayWait }).catch(() => {});
  }, { noWaitAfter: true });
}

/**
 * Hold page A's save requests (POST/PUT whose URL matches savePattern and is
 * not a lookup) until release() is called. Every held request is then sent
 * for real; its answer is recorded and handed to the page unchanged.
 */
async function holdSaves(page, savePattern, { onHeld, onAnswered } = {}) {
  const held = [];
  let release;
  const released = new Promise((r) => { release = r; });
  let firstHeld;
  const firstHeldP = new Promise((r) => { firstHeld = r; });
  const handler = async (route) => {
    const req = route.request();
    const url = req.url();
    const last = url.split('?')[0].split('/').pop() || '';
    if (!['POST', 'PUT'].includes(req.method()) || !savePattern.test(url) || NOT_A_SAVE.test(last)) return route.fallback();
    const entry = { url: last, heldAt: Date.now(), postData: (req.postData() || '').slice(0, 600) };
    held.push(entry);
    console.log(`race: page A save HELD -> ${last}`);
    if (onHeld && held.length === 1) await onHeld(entry).catch(() => {});
    firstHeld(entry);
    await released;
    try {
      const resp = await route.fetch({ timeout: 180_000 });
      const text = await resp.text().catch(() => '');
      let body = null;
      try { body = JSON.parse(text); } catch (e) { body = null; }
      Object.assign(entry, { status: resp.status(), text: text.slice(0, 1500), body });
      console.log(`race: page A late save answered ${resp.status()} ${last}: ${text.slice(0, 300)}`);
      await route.fulfill({ response: resp, body: text }).catch(() => {});
      if (onAnswered && held.length === 1) onAnswered(entry).catch(() => {});
    } catch (e) {
      Object.assign(entry, { status: 0, text: `network error: ${String(e).split('\n')[0]}`, body: null });
      await route.abort().catch(() => {});
    }
  };
  await page.route('**/*', handler);
  return {
    held,
    firstHeld: firstHeldP,
    release: () => release(),
    stop: () => page.unroute('**/*', handler).catch(() => {}),
  };
}

/** Page B's save, not held: a screenshot just before it is sent and one after the answer. */
async function watchSaves(page, savePattern, { before, after } = {}) {
  let seen = 0;
  const handler = async (route) => {
    const req = route.request();
    const last = req.url().split('?')[0].split('/').pop() || '';
    if (!['POST', 'PUT'].includes(req.method()) || !savePattern.test(req.url()) || NOT_A_SAVE.test(last)) return route.fallback();
    seen += 1;
    if (seen === 1 && before) await before().catch(() => {});
    const resp = await route.fetch({ timeout: 180_000 }).catch(() => null);
    if (!resp) return route.abort().catch(() => {});
    await route.fulfill({ response: resp }).catch(() => {});
    if (seen === 1 && after) after().catch(() => {});
  };
  await page.route('**/*', handler);
  return { stop: () => page.unroute('**/*', handler).catch(() => {}) };
}

async function shot(page, file) {
  if (!file) return null;
  await page.screenshot({ path: file, fullPage: false }).catch(() => {});
  return file;
}

/**
 * Run one race. a / b: { page, label, run: () => Promise<any>, savePattern }.
 * Returns a result object (verdict, messages, document numbers) - never throws
 * for the race itself; the caller asserts on result.verdict.
 */
async function runRace({ scenario, tagNo, a, b, docOf = (x) => x, settleMs = 4_000, shotDir, afterRace }) {
  const started = Date.now();
  const result = { scenario, tagNo, a: { label: a.label }, b: { label: b.label }, shots: {} };
  const fileFor = (name) => (shotDir ? require('path').join(shotDir, `${scenario}-${name}.png`) : null);
  const hold = await holdSaves(a.page, a.savePattern, {
    onHeld: async () => { await a.page.waitForTimeout(500); result.shots.aScanned = await shot(a.page, fileFor('1-pageA-tag-scanned-save-pending')); },
    onAnswered: async () => { await a.page.waitForTimeout(1_200); result.shots.aLate = await shot(a.page, fileFor('4-pageA-late-save-answer')); },
  });
  const watchB = await watchSaves(b.page, b.savePattern || a.savePattern, {
    before: async () => { result.shots.bScanned = await shot(b.page, fileFor('2-pageB-same-tag-scanned')); },
    after: async () => { await b.page.waitForTimeout(1_200); result.shots.bSaved = await shot(b.page, fileFor('3-pageB-saved')); },
  });

  // 1. page A: scan the tag and Submit - the save is held (the idle stale page)
  let aSettled = false;
  const aRun = a.run().then((v) => { aSettled = true; return { ok: true, value: v }; }, (e) => { aSettled = true; return { ok: false, error: String(e && e.message || e).split('\n')[0] }; });
  const first = await Promise.race([hold.firstHeld.then(() => 'held'), aRun.then(() => 'a-ended')]);
  if (first !== 'held') {
    const ar = await aRun;
    await hold.stop();
    await watchB.stop();
    result.a.error = ar.error || null;
    result.a.alerts = await visibleAlerts(a.page);
    Object.assign(result, { verdict: 'NOT_RACED', why: `page A never reached its save: ${ar.error || 'flow ended without a save request'}` });
    result.seconds = Math.round((Date.now() - started) / 1000);
    return result;
  }
  console.log(`race [${scenario}]: page A (${a.label}) holds its save for tag ${tagNo} - page B (${b.label}) saves now`);

  // 2. page B: the whole flow on the same tag, saved for real
  const br = await b.run().then((v) => ({ ok: true, value: v }), (e) => ({ ok: false, error: String(e && e.message || e).split('\n')[0] }));
  result.b.ok = br.ok;
  result.b.doc = br.ok ? (docOf(br.value) || '') : '';
  result.b.error = br.error || null;
  result.b.alerts = await visibleAlerts(b.page);
  await watchB.stop();
  console.log(`race [${scenario}]: page B ${br.ok ? `SAVED ${result.b.doc}` : `FAILED ${br.error}`}`);

  // 3. release page A's stale save and see what the server says
  hold.release();
  const deadline = Date.now() + 200_000;
  while (Date.now() < deadline && hold.held.some((h) => h.status === undefined)) await a.page.waitForTimeout(500);
  await Promise.race([aRun, a.page.waitForTimeout(30_000)]);
  await a.page.waitForTimeout(settleMs);
  result.a.alerts = await visibleAlerts(a.page);
  const ar = aSettled ? await aRun : { ok: false, error: 'page-object still waiting' };
  result.a.pageObject = ar.ok ? 'returned' : `threw: ${ar.error}`;
  result.a.doc = ar.ok ? (docOf(ar.value) || '') : '';
  result.a.saves = hold.held.map((h) => ({ url: h.url, status: h.status, message: messageOf(h.body, h.text).slice(0, 300) }));
  await hold.stop();

  if (!br.ok) {
    Object.assign(result, { verdict: 'NOT_RACED', why: `page B did not save: ${br.error}` });
  } else {
    Object.assign(result, verdictFor(hold.held[0]));
    if (hold.held.length > 1) result.why += ` (page A sent ${hold.held.length} save requests: ${result.a.saves.map((s) => s.status).join(', ')})`;
    // a second accepted save among several also counts as a duplicate
    if (result.verdict !== 'DUPLICATE_SAVED' && hold.held.slice(1).some((h) => isSuccess(h.status, h.body))) {
      result.verdict = 'DUPLICATE_SAVED';
      result.why = `a later repeat of page A's save was accepted: ${JSON.stringify(result.a.saves)}`;
    }
  }
  if (afterRace && result.verdict !== 'NOT_RACED') {
    result.shots.evidence = await afterRace(result, fileFor('5-evidence')).catch((e) => { console.log(`race [${scenario}]: evidence step failed - ${String(e).split('\n')[0]}`); return null; });
  }
  result.seconds = Math.round((Date.now() - started) / 1000);
  console.log(`race [${scenario}]: ${result.verdict} - ${result.why}`);
  return result;
}

module.exports = { runRace, holdSaves, watchSaves, shot, verdictFor, installOverlayHandler, visibleAlerts };
