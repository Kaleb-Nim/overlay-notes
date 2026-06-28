#!/usr/bin/env node
/**
 * loop-validate.cjs — Phase-4 v1-loop-closure validation harness for Overlay Notes.
 *
 * Sibling of persist-validate.cjs (whose skeleton this copies verbatim). It loads
 * the unpacked MV3 build in a real (headed) Chromium via Playwright and proves the
 * FULL v1 loop end to end on FIVE real study sites — annotate -> save -> close ->
 * reopen -> restore — PLUS the Phase-4 badge appear/disappear assertions, the popup
 * render/toggle/clear assertions, and the clear-all autosave-race assertion. These
 * are the criterion-4 / PERSIST-03 / PERSIST-04 proofs the wiring plans (04-01/02)
 * could only assert at the source level.
 *
 * What it proves (per reachable site: arXiv, MDN, Wikipedia, Notion, GitHub):
 *   1. LOOP (PERSIST-01/02 + criterion 4): toggle overlay on, draw, wait past the
 *      ~600 ms autosave debounce, read the extension-origin record (elements >= 1)
 *      AND read the per-tab badge (chrome.action.getBadgeText) == the dot. Then
 *      reload, re-summon the overlay, and assert the record restores with the SAME
 *      element count AND the badge still shows the dot.
 *   2. BADGE (PERSIST-03, A1): the badge is read via chrome.action.getBadgeText({
 *      tabId }) in sw.evaluate — the only way to OBSERVE the per-tab badge. It shows
 *      the dot after a save and the empty string after a clear / on a fresh page.
 *   3. POPUP (PERSIST-04 / criterion 3): popup.html opened as a page; the toggle
 *      control, the read-only mode indicator, the Clear button disabled-when-no-notes
 *      state, and the two-step Confirm/Cancel are asserted in the rendered DOM.
 *   4. CLEAR-RACE (Pitfall 3 / T-04-05): with the overlay ON, clear, wait
 *      > DEBOUNCE_MS + 700, and assert the record stays DELETED and the badge stays
 *      empty — the autosave never re-creates the row.
 *
 * Design notes (mirrored from persist-validate.cjs):
 *   - Single persistent extension context; plain headed (no --headless=new) is the
 *     most reliable mode for MV3 service workers.
 *   - UNLIKE persist-validate (one stubbed permissive HOST), this drives REAL sites
 *     (network required). Unreachable sites are marked SKIPPED (never FAIL) with the
 *     captured network error so a transient outage cannot mask a real regression.
 *   - All assertions target EXTENSION-OWNED, stable surfaces (the overlay.html
 *     iframe + the .excalidraw mount + the overlay-notes DB record + the badge text)
 *     — NEVER host-page DOM, which changes/rate-limits.
 *   - Phase-3 gap-closure: when the overlay is ON the content script mounts TWO
 *     in-page iframes — the overlay iframe (`iframe[src*="overlay.html"]`, owns the
 *     Excalidraw scene + Dexie DB) AND a separate always-interactive toolbar iframe
 *     (`iframe[src*="toolbar.html"]`). OVERLAY_SEL stays pinned to overlay.html so
 *     the loop / DB / badge assertions always target the DB-owning iframe, never the
 *     toolbar. The mode indicator is asserted on the POPUP surface (popup.html), NOT
 *     the in-page toolbar.html button.
 *   - Hard watchdog + per-step timeouts: a hung real site can never block the process.
 *
 * Usage:  node loop-validate.cjs /abs/path/to/.output/chrome-mv3 [<site>|all]
 *         <site> = arxiv | mdn | wikipedia | notion | github | all   (default: all)
 * Output: <RESULT_JSON>…</RESULT_JSON> then a markdown matrix on stdout.
 */
const path = require('path'); const os = require('os'); const fs = require('fs');
// Resolve Playwright portably: PLAYWRIGHT_PATH env > project node_modules > ~/.claude > global.
function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_PATH, path.join(process.cwd(), 'node_modules', 'playwright'), path.join(os.homedir(), '.claude', 'node_modules', 'playwright'), 'playwright'].filter(Boolean);
  for (const c of candidates) { try { return require(c).chromium; } catch {} }
  throw new Error('Playwright not found. Install it (bunx playwright install chromium) or set PLAYWRIGHT_PATH to a playwright package dir.');
}
const chromium = loadChromium();

const EXT = process.argv[2] || process.cwd() + '/.output/chrome-mv3';
const SITE_ARG = (process.argv[3] || 'all').toLowerCase();
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };
const CLEAR_MSG = { type: 'CLEAR_PAGE' };
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const MOUNT_SEL = '.excalidraw';
const DB_NAME = 'overlay-notes';
const STORE = 'notes';
const DEBOUNCE_MS = 600;     // AUTOSAVE_DEBOUNCE_MS in components/OverlayApp.tsx
const BADGE_DOT = '●';  // '●' — OD-1 badge glyph (entrypoints/background.ts)

// The 5 real study sites (criterion 4). Each is a concrete starting URL. They are
// NOT ctx.route-stubbed — these are real navigations. The expected normalized key
// is computed from the page's ACTUAL location.href after navigation (robust to
// redirects), using the SAME rules as lib/normalizeUrl.ts.
const SITES = {
  arxiv: { url: 'https://arxiv.org/abs/1706.03762' },                                  // a paper abstract page
  mdn: { url: 'https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API' },          // a docs article
  wikipedia: { url: 'https://en.wikipedia.org/wiki/Active_recall' },                   // an article (+ section anchor)
  notion: { url: 'https://www.notion.so/help' },                                       // a public page (+ SPA re-key)
  github: { url: 'https://github.com/wxt-dev/wxt' },                                    // a repo page (strict CSP)
};

// Port of lib/normalizeUrl.ts — the SINGLE SOURCE OF TRUTH for the per-page key.
// Must match exactly so DB reads find the content script's record.
const TRACKING_PARAMS = new Set(['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'gclid', 'fbclid', 'ref', 'ref_src']);
function normalizeKey(href) {
  const u = new URL(href);
  u.protocol = u.protocol.toLowerCase();
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'https:' && u.port === '443') || (u.protocol === 'http:' && u.port === '80')) u.port = '';
  u.pathname = u.pathname.replace(/\/+$/, '') || '/';
  const keep = [...u.searchParams.entries()].filter(([k]) => !TRACKING_PARAMS.has(k)).sort(([a], [b]) => a.localeCompare(b));
  u.search = new URLSearchParams(keep).toString();
  u.hash = '';
  return u.toString();
}

const results = { __meta: { ext: EXT, mode: 'headed', site: SITE_ARG, debounceMs: DEBOUNCE_MS, badgeDot: BADGE_DOT } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
// `all` across 5 real sites with reloads is long; single-site is short. Size the watchdog accordingly.
const WATCHDOG_MS = SITE_ARG === 'all' ? 600000 : 200000;
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, WATCHDOG_MS);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-loop-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu'],
    timeout: 30000,
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 12000 });
  results.__meta.extId = new URL(sw.url()).host;
  return { ctx, sw };
}

// ── SW-driven primitives (copied from persist-validate) ──────────────────────
const toggle = (sw) => sw.evaluate(async (msg) => {
  let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tabs[0]) tabs = await chrome.tabs.query({ active: true });
  await chrome.tabs.sendMessage(tabs[0].id, msg);
}, TOGGLE_MSG);

// Resolve the active tab's id from the SW context (stable handle for readBadge).
const activeTabId = (sw) => sw.evaluate(async () => {
  let t = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!t[0]) t = await chrome.tabs.query({ active: true });
  return t[0] ? t[0].id : null;
});

// NEW (PERSIST-03): observe the per-tab badge. chrome.action.getBadgeText({ tabId })
// in sw.evaluate is the ONLY way the harness can read the rendered badge text.
const readBadge = (sw, tabId) => sw.evaluate(async (tid) => {
  let id = tid;
  if (id == null) {
    let t = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!t[0]) t = await chrome.tabs.query({ active: true });
    id = t[0] ? t[0].id : null;
  }
  if (id == null) return null;
  return await chrome.action.getBadgeText({ tabId: id });
}, tabId);

// NEW (PERSIST-04): trigger the clear path through the SW. CLEAR_PAGE is popup-origin
// gated (`!sender.tab`); a message sent from sw.evaluate carries NO sender.tab, so it
// passes the gate and the SW routes it to the ACTIVE tab (iframe-owned race-safe clear
// when the overlay is ON — exactly the Pitfall-3 path this harness must exercise).
const clearViaSw = (sw) => sw.evaluate(async (msg) => {
  await chrome.runtime.sendMessage(msg);
}, CLEAR_MSG);

// NEW: open popup.html as a page so Playwright can read the rendered popup DOM and
// click its controls. popup.html is an extension page (directly navigable; it does
// NOT need to be a web_accessible_resource).
async function openPopup(ctx, extId) {
  const popup = await ctx.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await popup.waitForSelector('#root button', { timeout: 8000 }).catch(() => {});
  return popup;
}

const overlayFrame = async (page) => { const el = await page.$(OVERLAY_SEL); return el ? el.contentFrame() : null; };

// Turn the overlay ON and wait for the Excalidraw mount inside the OVERLAY iframe.
async function overlayOn(page, sw) {
  await toggle(sw);
  await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
  const frame = await overlayFrame(page);
  if (!frame) throw new Error('overlay iframe not found after toggle');
  await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 });
  return frame;
}
async function overlayOff(page, sw) {
  await toggle(sw);
  await page.waitForTimeout(400);
}

// Draw ONE rectangle on the canvas (hotkey 'r' + drag) so a structural onChange
// arms the autosave debounce. Copied from persist-validate.cjs.
async function drawRectangle(page, frame) {
  const box = await (await frame.$(MOUNT_SEL)).boundingBox();
  const cx = Math.floor((box ? box.x : 0) + 300);
  const cy = Math.floor((box ? box.y : 0) + 300);
  await page.mouse.move(cx, cy);
  await page.mouse.click(cx, cy);
  await page.keyboard.press('r');
  await page.waitForTimeout(80);
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy + 120, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

// Read the overlay-notes record for `key` from the EXTENSION-ORIGIN IndexedDB,
// evaluated INSIDE the overlay.html iframe. Copied from persist-validate.cjs.
async function readExtDbRecord(frame, key) {
  return frame.evaluate(async ({ dbName, store, key }) => {
    function openDb() {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open(dbName);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error || new Error('open failed'));
        req.onblocked = () => reject(new Error('blocked'));
      });
    }
    try {
      const dbs = (indexedDB.databases ? await indexedDB.databases() : []).map((d) => d.name);
      const db = await openDb();
      if (!db.objectStoreNames.contains(store)) {
        db.close();
        return { found: false, reason: 'no-store', databases: dbs };
      }
      const tx = db.transaction(store, 'readonly');
      const os = tx.objectStore(store);
      const allKeys = await new Promise((res, rej) => { const r = os.getAllKeys(); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      const rec = await new Promise((res, rej) => { const r = os.get(key); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      db.close();
      let sceneElementCount = null;
      if (rec && typeof rec.scene === 'string') {
        try { sceneElementCount = (JSON.parse(rec.scene).elements || []).filter((e) => !e.isDeleted).length; } catch {}
      }
      return {
        found: !!rec,
        databases: dbs,
        keys: allKeys,
        recordKey: rec ? rec.normalizedUrl : null,
        elementCount: rec ? rec.elementCount : null,
        sceneElementCount,
        schemaVersion: rec ? rec.schemaVersion : null,
      };
    } catch (e) {
      return { error: String(e && e.message || e) };
    }
  }, { dbName: DB_NAME, store: STORE, key });
}

// ── run() is implemented in Task 2 (per-site loop + badge + popup + clear-race) ──
async function run() {
  let env;
  try {
    env = await launch();
    // Task-2 placeholder: the assertion suite is wired in the next task.
    results.__meta.note = 'skeleton: launch OK; assertions implemented in Task 2';
  } catch (e) {
    results.__fatal = String(e && e.message || e);
  } finally {
    if (env) await env.ctx.close().catch(() => {});
  }
}

function pf(s) { return s === 'PASS' ? 'PASS' : s === 'FAIL' ? 'FAIL' : s === 'SKIPPED' ? 'SKIPPED' : '—'; }
function printMatrix() {
  const siteRows = Object.keys(SITES);
  console.log('\n### Loop + Badge Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const r of siteRows) console.log(`| ${r} | ${pf((results[r] || {}).status)} |`);
  console.log(`| popup | ${pf((results.popup || {}).status)} |`);
  console.log(`| clearRace | ${pf((results.clearRace || {}).status)} |`);
}

(async () => {
  await run();
  clearTimeout(watchdog);
  emit();
  printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
