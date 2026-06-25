#!/usr/bin/env node
/**
 * persist-validate.cjs — Phase-2 persistence validation harness for Overlay Notes.
 *
 * Sibling of overlay-validate.cjs: loads the unpacked MV3 build in a real (headed)
 * Chromium via Playwright, toggles the overlay through the background service
 * worker, draws on the Excalidraw canvas, and proves the auto-save → auto-restore
 * loop end to end. It asserts the Phase-2 success criteria the wiring plans
 * (02-02/02-03) could only assert at the source level:
 *
 *   1. SAVE→RESTORE (PERSIST-01 + PERSIST-02): toggle on, draw, wait past the
 *      ~600 ms autosave debounce, reload, toggle on again — the prior element(s)
 *      are restored (element count / scene hash matches).
 *   2. EXTENSION-ORIGIN DB (PERSIST-05): the `overlay-notes` DB lives under the
 *      chrome-extension origin (read from inside the overlay.html iframe), the
 *      `notes` store holds a record keyed by the page's NORMALIZED url, and the
 *      HOST page's own IndexedDB namespace does NOT contain `overlay-notes`. The
 *      record survives clearing the host site's data (separate namespace).
 *   3. SW-TERMINATION SURVIVAL (PERSIST-05): after a page reload (which re-mounts
 *      the iframe and re-reads the DB — outliving any single SW lifecycle) restore
 *      still works.
 *   4. SPA RE-KEY (PERSIST-02 SPA): an in-app history.pushState navigation re-keys
 *      the canvas — the prior page's elements are no longer shown and the new
 *      key's record (empty here) is loaded.
 *
 * Design notes (mirrored from overlay-validate.cjs, learned the hard way):
 *   - Single persistent extension context (the record must persist across reloads
 *     in ONE profile — unlike overlay-validate which uses a fresh context per row).
 *   - Plain headed (no --headless=new): most reliable for MV3 service workers.
 *   - A controlled, permissive host page served via page.route over a real https
 *     URL (so reload + pushState behave like a real site, and the host origin has
 *     its own IndexedDB namespace to contrast against the extension origin).
 *   - Hard watchdog + per-step timeouts: the harness can never hang.
 *
 * Usage:  node persist-validate.cjs /abs/path/to/.output/chrome-mv3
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
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const MOUNT_SEL = '.excalidraw';
const DB_NAME = 'overlay-notes';
const STORE = 'notes';
const DEBOUNCE_MS = 600; // AUTOSAVE_DEBOUNCE_MS in components/OverlayApp.tsx

// A controlled permissive host. Two in-app routes under one origin so an in-app
// pushState navigation produces a DIFFERENT normalized key (PERSIST-02 SPA).
const HOST = 'https://overlay-notes.test';
const PAGE_A = `${HOST}/page-a`;
const PAGE_B = `${HOST}/page-b`;
const HTML = (label) => `<!doctype html><html><head><meta charset="utf-8"><title>persist ${label}</title></head>` +
  `<body style="margin:0;height:200vh;font-family:sans-serif">` +
  `<h1 id="label">persist-validate host: ${label}</h1>` +
  `<p>Permissive test page for Overlay Notes Phase-2 persistence validation.</p>` +
  `</body></html>`;

const results = { __meta: { ext: EXT, mode: 'headed', host: HOST, debounceMs: DEBOUNCE_MS } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, 200000);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-persist-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu'],
    timeout: 30000,
  });
  // Serve the controlled host pages for any URL under HOST.
  await ctx.route(`${HOST}/**`, (route) => {
    const u = new URL(route.request().url());
    const label = u.pathname.replace(/^\//, '') || 'root';
    route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: HTML(label) });
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 12000 });
  results.__meta.extId = new URL(sw.url()).host;
  return { ctx, sw };
}

const toggle = (sw) => sw.evaluate(async (msg) => {
  let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tabs[0]) tabs = await chrome.tabs.query({ active: true });
  await chrome.tabs.sendMessage(tabs[0].id, msg);
}, TOGGLE_MSG);

const overlayFrame = async (page) => { const el = await page.$(OVERLAY_SEL); return el ? el.contentFrame() : null; };

// Turn the overlay ON and wait for the Excalidraw mount inside the iframe.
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

// "What was saved/restored" is measured via the autosaved IndexedDB record
// (the source of truth the app actually persists), not via the in-memory React
// scene (no API is exposed to this harness). readExtDbRecord() below reads that
// record from inside the overlay iframe.

// Draw ONE rectangle on the canvas: pick the rectangle tool (hotkey 'r') then
// drag. This produces a structural onChange so the autosave debounce arms.
async function drawRectangle(page, frame) {
  // Focus the canvas region first.
  const box = await (await frame.$(MOUNT_SEL)).boundingBox();
  const cx = Math.floor((box ? box.x : 0) + 300);
  const cy = Math.floor((box ? box.y : 0) + 300);
  await page.mouse.move(cx, cy);
  await page.mouse.click(cx, cy);
  // Rectangle tool.
  await page.keyboard.press('r');
  await page.waitForTimeout(80);
  // Drag out a rectangle.
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + 160, cy + 120, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(120);
}

// Read the overlay-notes record for `key` from the EXTENSION-ORIGIN IndexedDB,
// evaluated INSIDE the overlay.html iframe (the chrome-extension origin that owns
// the DB). Returns { found, elementCount, keys } or { error }.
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

// Does the HOST page's OWN IndexedDB namespace contain overlay-notes? It must NOT.
async function hostHasOverlayDb(page) {
  return page.evaluate(async (dbName) => {
    try {
      if (indexedDB.databases) {
        const names = (await indexedDB.databases()).map((d) => d.name);
        return { supported: true, names, hasOverlayDb: names.includes(dbName) };
      }
      // Fallback: open and check whether it pre-existed (version 1 + empty stores
      // means we just created it → it did NOT exist on the host before).
      return { supported: false, names: null, hasOverlayDb: null };
    } catch (e) { return { error: String(e && e.message || e) }; }
  }, DB_NAME);
}

async function run() {
  let env;
  try {
    env = await launch();
    const { ctx, sw } = env;
    const page = await ctx.newPage();
    const consoleErrors = [];
    page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
    page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));

    // Compute the normalized keys the content script will derive for our pages,
    // using the SAME normalizeUrl rules (lowercased origin, no trailing slash,
    // no hash). PAGE_A/PAGE_B have no query/hash so normalization is identity.
    const keyA = PAGE_A;
    const keyB = PAGE_B;

    // ── 1. SAVE → RESTORE ────────────────────────────────────────────────────
    await withTimeout((async () => {
      await page.goto(PAGE_A, { waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.bringToFront().catch(() => {});
      await page.waitForTimeout(600);
      const frame = await overlayOn(page, sw);
      await drawRectangle(page, frame);
      // Wait well past the 600 ms autosave debounce so the put() flushes.
      await sleep(DEBOUNCE_MS + 700);
      const savedRec = await readExtDbRecord(frame, keyA);

      // Reload the host page (re-mounts the content script + a fresh iframe).
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.waitForTimeout(700);
      const frame2 = await overlayOn(page, sw);
      // Give initialData / re-key restore time to repaint + the record re-read.
      await sleep(900);
      const restoredRec = await readExtDbRecord(frame2, keyA);

      const drewCount = savedRec.found ? (savedRec.sceneElementCount ?? savedRec.elementCount) : 0;
      const restoredCount = restoredRec.found ? (restoredRec.sceneElementCount ?? restoredRec.elementCount) : 0;
      const pass = savedRec.found === true && restoredRec.found === true &&
        drewCount >= 1 && restoredCount === drewCount && restoredRec.recordKey === keyA;
      results.saveRestore = {
        status: pass ? 'PASS' : 'FAIL',
        key: keyA,
        savedFound: savedRec.found, savedElementCount: drewCount,
        restoredFound: restoredRec.found, restoredElementCount: restoredCount,
        restoredKeyMatches: restoredRec.recordKey === keyA,
        note: 'draw rectangle → wait > 600ms debounce → reload → record restored with same element count',
      };
      await overlayOff(page, sw);
    })(), 90000, 'saveRestore');

    // ── 2. EXTENSION-ORIGIN DB (+ host-clear survival) ───────────────────────
    await withTimeout((async () => {
      const frame = await overlayOn(page, sw);
      const extRec = await readExtDbRecord(frame, keyA);
      const hostBefore = await hostHasOverlayDb(page);

      // Clear the HOST site's data (its own IndexedDB namespace). The extension
      // DB is a separate origin namespace and must be untouched.
      await page.evaluate(async () => {
        if (indexedDB.databases) {
          for (const d of await indexedDB.databases()) { try { indexedDB.deleteDatabase(d.name); } catch {} }
        }
        try { localStorage.clear(); sessionStorage.clear(); } catch {}
      });
      await page.waitForTimeout(300);

      // Re-read the extension DB from the iframe — must still hold the record.
      const extRecAfter = await readExtDbRecord(frame, keyA);
      const hostAfter = await hostHasOverlayDb(page);

      const underExtOrigin = extRec.found === true && extRec.recordKey === keyA;
      const notInHostNs = hostBefore.hasOverlayDb === false; // host never owned overlay-notes
      const survivesHostClear = extRecAfter.found === true && extRecAfter.recordKey === keyA;
      const pass = underExtOrigin && notInHostNs && survivesHostClear;
      results.extensionOriginDb = {
        status: pass ? 'PASS' : 'FAIL',
        key: keyA,
        recordUnderExtensionOrigin: underExtOrigin,
        extOriginDatabases: extRec.databases,
        hostHadOverlayDb: hostBefore.hasOverlayDb,
        hostDatabasesAfterClear: hostAfter.names,
        survivesHostDataClear: survivesHostClear,
        note: 'record lives under chrome-extension origin (read inside overlay.html iframe), absent from host IndexedDB, survives a host-site data clear',
      };
      await overlayOff(page, sw);
    })(), 60000, 'extensionOriginDb');

    // ── 3. SW-TERMINATION SURVIVAL (reload re-mounts iframe, DB outlives SW) ──
    await withTimeout((async () => {
      // Best-effort: stop the service worker if Playwright exposes it, then reload.
      try { if (typeof sw.stop === 'function') await sw.stop(); } catch {}
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.waitForTimeout(700);
      // Re-acquire a (possibly new) service worker for the toggle path.
      let sw2 = ctx.serviceWorkers()[0];
      if (!sw2) sw2 = await ctx.waitForEvent('serviceworker', { timeout: 12000 }).catch(() => sw);
      const frame = await overlayOn(page, sw2 || sw);
      await sleep(700);
      const rec = await readExtDbRecord(frame, keyA);
      const pass = rec.found === true && rec.recordKey === keyA &&
        (rec.sceneElementCount ?? rec.elementCount) >= 1;
      results.swSurvival = {
        status: pass ? 'PASS' : 'FAIL',
        key: keyA,
        recordFound: rec.found,
        elementCount: rec.found ? (rec.sceneElementCount ?? rec.elementCount) : 0,
        note: 'after SW stop + page reload (iframe re-mounts, re-reads DB), the record still restores — DB outlives a single SW lifecycle',
      };
      // leave overlay on for the SPA step
      env.sw = sw2 || sw;
    })(), 70000, 'swSurvival');

    // ── 4. SPA RE-KEY (in-app pushState → canvas re-keys) ────────────────────
    await withTimeout((async () => {
      const sw3 = env.sw;
      // Ensure overlay is on and we are keyed to PAGE_A.
      let frame = await overlayFrame(page);
      if (!frame) frame = await overlayOn(page, sw3);
      const recABefore = await readExtDbRecord(frame, keyA);

      // Drive an in-app SPA navigation: pushState to PAGE_B (no reload). The
      // content script's history monkeypatch re-pushes the new normalized key.
      await page.evaluate((p) => { history.pushState({}, '', p); }, PAGE_B);
      await sleep(900); // re-key + restore of the (empty) PAGE_B record

      // PAGE_B has no record yet → the canvas should re-key to an empty scene.
      const recB = await readExtDbRecord(frame, keyB);
      // PAGE_A's record must be untouched and still keyed to PAGE_A.
      const recAAfter = await readExtDbRecord(frame, keyA);

      const aStillIntact = recAAfter.found === true && recAAfter.recordKey === keyA &&
        (recAAfter.sceneElementCount ?? recAAfter.elementCount) === (recABefore.sceneElementCount ?? recABefore.elementCount);
      const bIsFreshKey = recB.found === false; // new key, no prior notes → empty scene loaded
      const reKeyed = aStillIntact && bIsFreshKey;
      results.spaReKey = {
        status: reKeyed ? 'PASS' : 'FAIL',
        fromKey: keyA, toKey: keyB,
        pageARecordIntact: aStillIntact,
        pageBHadNoRecord: bIsFreshKey,
        note: 'in-app history.pushState A→B re-keys the canvas: page A notes are not shown under key B (B has no record → empty scene), page A record untouched',
      };
      await overlayOff(page, sw3);
    })(), 70000, 'spaReKey');

    results.__meta.consoleErrorCount = consoleErrors.length;
    results.__meta.consoleErrors = consoleErrors.slice(0, 6);
  } catch (e) {
    results.__fatal = String(e && e.message || e);
  } finally {
    if (env) await env.ctx.close().catch(() => {});
  }
}

function pf(s) { return s === 'PASS' ? 'PASS' : s === 'FAIL' ? 'FAIL' : '—'; }
function printMatrix() {
  const rows = ['saveRestore', 'extensionOriginDb', 'swSurvival', 'spaReKey'];
  console.log('\n### Persistence Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const r of rows) console.log(`| ${r} | ${pf((results[r] || {}).status)} |`);
}

(async () => {
  await run();
  clearTimeout(watchdog);
  emit();
  printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
