#!/usr/bin/env node
/**
 * smart-passthrough-validate.cjs — Phase-6 single-mode + canvas-lock validation.
 *
 * Loads the unpacked MV3 build in a real (headed) Chromium via Playwright and proves
 * the Phase-6 success criteria (MODE-06 single always-on annotate + ANCH-03 canvas
 * viewport lock) end-to-end against the REAL built extension. It MIRRORS the prior
 * harness scaffolding verbatim where possible (Playwright resolution, persistent
 * context per scenario, toggle(sw), overlayFrame/toolbarFrame/pointerEventsOf/inkBox/
 * drawRect, <RESULT_JSON> + markdown matrix, hard watchdog + per-scenario withTimeout)
 * — no new pattern is invented and NO production source is modified (validation-only).
 *
 * SINGLE-MODE MODEL (06-02/06-03 engine — browse DELETED):
 *   effective overlay pointerEvents = wantsCapture || grabLatch ? 'auto' : 'none'.
 *   - fresh overlay-on             -> both inputs false -> 'none' (click-through IMMEDIATELY, D2)
 *   - grab (toolbar pill / Alt+Shift+E / dblclick-on-drawing) -> grabLatch=true -> 'auto'
 *   - first real engagement (tool armed / element selected / editing text) -> wantsCapture=true,
 *     the one-shot grabLatch is SPENT on the first CAPTURE_INTENT{true}
 *   - back to Selection tool + nothing selected -> wantsCapture=false -> 'none' (idle-passthrough)
 *   There is NO browse state and NO dead-end: a click-through drawing is always re-grabbable
 *   (pill / hotkey / double-click), which is the SC3 structural fix.
 *
 * CANVAS LOCK (ANCH-03 / D1 / D1b — 06-03 iframe half + 06-02 host half):
 *   - the overlay iframe intercepts wheel in the CAPTURE phase (preventDefault +
 *     stopPropagation) so Excalidraw never pans/zooms; plain wheel deltas are forwarded
 *     to the host (WHEEL_FORWARD -> window.scrollBy), so wheel-over-overlay scrolls the
 *     PAGE and drawings stay pinned via SCROLL_SYNC.
 *   - mid-stroke (pointer down) wheel is FROZEN (swallowed, not forwarded).
 *   - Ctrl/Cmd+wheel and keyboard zoom are neutralized; canvas zoom stays locked at 1.
 *
 * SCENARIOS (06-RESEARCH "Harness Impact" table):
 *   fresh-clickthrough  (D2)        — fresh overlay-on, read pointerEvents immediately ->
 *                                     assert 'none' (INVERTS the old 'auto' first-frame grab).
 *   idle-passthrough    (SC1)       — grab -> draw -> Escape -> assert it SETTLES to 'none'
 *                                     (no oscillation) AND host click + wheel-scroll +
 *                                     text-selection all pass through while ink stays painted.
 *   capture-on-tool     (SC2)       — from idle, grab via toolbar, arm a drawing tool ('r')
 *                                     -> assert 'auto' is sustained.
 *   capture-on-selection(SC2/SC3)   — grab -> draw -> release to idle -> DOUBLE-CLICK the ink
 *                                     bbox center -> assert 'auto' (dblclick-grab) AND that a
 *                                     subsequent Escape returns to 'none' (element was selected).
 *   no-flip-mid-drag    (Pitfall 1) — grab first, then partial drag (down+move, NO up) ->
 *                                     assert mid-drag 'auto'; only after up+Escape can it idle.
 *   regrab-from-idle    (SC3)       — reach idle -> toolbar click -> 'auto'; a canvas click
 *                                     selects an existing drawing; toolbar click again ->
 *                                     release to 'none' (NO browse branch — dead-end is gone).
 *   shortcut-hint       (MODE-05)   — assert pill copy Annotate/Click-through (NO 'Browse'),
 *                                     aria-keyshortcuts === 'Alt+Shift+E', platform hint present,
 *                                     AND a NEGATIVE assertion that the retired browse-grey slate
 *                                     fill (rgb 71,85,105 / #94a3b8 = 148,163,184) never appears.
 *   wheel-forward       (ANCH-03/D1b) — grab + arm a tool; wheel over the overlay -> assert host
 *                                     scrollY increased AND the ink bbox y tracked the scroll
 *                                     (drawing stays pinned) AND the canvas did not pan alone.
 *   midstroke-freeze    (D1b)       — pen down mid-drag (down+move, NO up) -> wheel -> assert host
 *                                     scrollY UNCHANGED; pointer up -> wheel -> assert it scrolls.
 *   canvas-lock         (ANCH-03)   — while capturing: Ctrl+wheel -> assert zoom stays 1 (ink bbox
 *                                     size unchanged); keyboard zoom shortcut -> assert reverted.
 *   scroll-fidelity     (06-UAT gap)— on a `html{scroll-behavior:smooth}` page, wheel a KNOWN total
 *                                     D over a capturing overlay -> assert host scrollY moved >=90% of
 *                                     D (the two-arg scrollBy honored CSS smooth-scroll and crawled;
 *                                     the fix is the {behavior:'instant'} options form).
 *   hotkey-from-idle  (fix-cycle 2 I1)— overlay ON + idle: a tool hotkey pressed on the HOST page
 *                                     engages capture (idle hotkeys were dead pre-fix); the same key
 *                                     into a focused host <input> is ignored (no capture; key typed).
 *   dblclick-text     (fix-cycle 2 I2)— dblclick an EMPTY non-interactive host area -> Excalidraw text
 *                                     editor opens + committed text adds a scene element; a dblclick on
 *                                     a host <a> link passes through untouched (no grab; navigates).
 *   hotkey-after-release-cycle (fc3)— grab -> draw -> release via the toolbar PILL (which traps keyboard
 *                                     focus in the toolbar iframe) -> a tool hotkey pressed WITHOUT
 *                                     re-focusing the host must still engage capture AND the armed tool
 *                                     must receive a subsequent drag (new element). RED pre-fix.
 *   hotkey-while-capturing    (fc4) — pill-GRAB from click-through (grabLatch -> capturing 'auto', focus
 *                                     returned to host) -> tool hotkey pressed WHILE capturing WITHOUT a
 *                                     canvas click -> the armed tool must draw ink on a subsequent drag.
 *                                     Pre-fix the !capturing() forwarder gate dropped the key (dead zone);
 *                                     RED pre-fix (Selection rubber-band, no ink), GREEN post-fix.
 *
 * NOT Playwright-addressable -> human-verify (printed in the matrix as 'human-verify',
 * NOT FAIL; see 06-UAT.md): the MV3 action popup contents (Mode-row removal), the
 * main-world history.pushState re-key intent re-derivation on a real SPA, and the
 * subjective seamless-loop feel (draw -> use page -> draw -> re-grab, zero mode management).
 *
 * Usage:
 *   node smart-passthrough-validate.cjs /abs/path/to/.output/chrome-mv3 [scenario]
 *   scenarios: fresh-clickthrough | idle-passthrough | capture-on-tool | capture-on-selection |
 *              no-flip-mid-drag | regrab-from-idle | shortcut-hint | wheel-forward |
 *              midstroke-freeze | canvas-lock | scroll-fidelity | hotkey-from-idle |
 *              dblclick-text | all
 *   (default: all)
 * Output: <RESULT_JSON>…</RESULT_JSON> then a markdown PASS/FAIL matrix on stdout.
 *
 * No production source is modified — this is a validation harness only.
 */
const path = require('path'); const os = require('os'); const fs = require('fs');

// Resolve Playwright portably: PLAYWRIGHT_PATH env > project node_modules > ~/.claude > global.
function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_PATH, path.join(process.cwd(), 'node_modules', 'playwright'), path.join(os.homedir(), '.claude', 'node_modules', 'playwright'), 'playwright'].filter(Boolean);
  for (const c of candidates) { try { return require(c).chromium; } catch {} }
  throw new Error('Playwright not found. Install it (bunx playwright install chromium) or set PLAYWRIGHT_PATH to a playwright package dir.');
}
const chromium = loadChromium();

// ─── Override-friendly constants (mirror the prior harness) ──────────────────────
const EXT = process.argv[2] || process.cwd() + '/.output/chrome-mv3';
const SCENARIO = (process.argv[3] || 'all').toLowerCase();
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };       // background -> content: overlay on/off
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
// The SECOND, always-interactive toolbar iframe (03-04/03-05). Its pointerEvents is
// permanently 'auto' (never touched by applyCapture), which is what makes the re-grab
// pill reachable in EVERY capture state while the overlay iframe is 'none'. Its single
// <button> is the capture indicator + the click-to-grab / click-to-release control.
const TOOLBAR_SEL = 'iframe[src*="toolbar.html"]';
const MOUNT_SEL = '.excalidraw';
const TEST_URL = 'https://example.com';

// ─── RESULT plumbing (mirror the prior harness) ─────────────────────────────────
const results = { __meta: { ext: EXT, mode: 'headed', scenario: SCENARIO } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, 600000);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-sp-'));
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
const toggle = (sw) => sw.evaluate(async (msg) => {
  let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tabs[0]) tabs = await chrome.tabs.query({ active: true });
  await chrome.tabs.sendMessage(tabs[0].id, msg);
}, TOGGLE_MSG);
const overlayFrame = async (page) => { const el = await page.$(OVERLAY_SEL); return el ? el.contentFrame() : null; };
const toolbarFrame = async (page) => { const el = await page.$(TOOLBAR_SEL); return el ? el.contentFrame() : null; };

function instrument(page) {
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));
  return { consoleErrors };
}

// Read the OVERLAY iframe element's current pointerEvents (the click-through switch the
// content script flips: 'auto' = capturing / 'none' = idle click-through).
const pointerEventsOf = (page) => page.evaluate((sel) => {
  const ifr = document.querySelector(sel);
  return ifr ? (ifr.style.pointerEvents || getComputedStyle(ifr).pointerEvents) : null;
}, OVERLAY_SEL);

// Poll pointerEventsOf until it equals `want` or attempts run out (the onChange ->
// CAPTURE_INTENT -> applyCapture flip is async across the iframe boundary).
async function waitPointerEvents(page, want, tries = 12, gap = 120) {
  for (let i = 0; i < tries; i++) {
    if ((await pointerEventsOf(page)) === want) return true;
    await page.waitForTimeout(gap);
  }
  return (await pointerEventsOf(page)) === want;
}

// Toggle the overlay on and wait for Excalidraw to mount.
async function overlayOn(ctx, sw, url, consoleSink) {
  const page = await ctx.newPage();
  if (consoleSink) Object.assign(consoleSink, instrument(page));
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.bringToFront().catch(() => {});
  await page.waitForTimeout(1000);
  await toggle(sw);
  await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
  const frame = await overlayFrame(page);
  if (frame) await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 }).catch(() => {});
  return { page, frame };
}

// Measure the bounding box (viewport CSS px) of all non-transparent canvas pixels in
// the overlay iframe. Excalidraw's canvas is transparent, so ink == drawings.
async function inkBox(frame) {
  if (!frame) return null;
  return frame.evaluate(() => {
    const canvases = [...document.querySelectorAll('canvas')];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
    for (const c of canvases) {
      const w = c.width, h = c.height;
      if (!w || !h) continue;
      const rect = c.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const sx = rect.width / w, sy = rect.height / h; // backing-store px -> CSS px
      let ctx; try { ctx = c.getContext('2d', { willReadFrequently: true }); } catch { continue; }
      if (!ctx) continue;
      let img; try { img = ctx.getImageData(0, 0, w, h); } catch { continue; }
      const d = img.data; const step = 2;
      for (let y = 0; y < h; y += step) {
        for (let x = 0; x < w; x += step) {
          if (d[(y * w + x) * 4 + 3] > 40) {
            const vx = rect.left + x * sx, vy = rect.top + y * sy;
            if (vx < minX) minX = vx; if (vy < minY) minY = vy;
            if (vx > maxX) maxX = vx; if (vy > maxY) maxY = vy; count++;
          }
        }
      }
    }
    if (count === 0) return null;
    return { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY), w: Math.round(maxX - minX), h: Math.round(maxY - minY), cx: Math.round((minX + maxX) / 2), cy: Math.round((minY + maxY) / 2), count };
  });
}

// Click the toolbar <button> — the ONLY grab/release control. From click-through this
// GRABS (grabLatch=true -> 'auto'); from capturing it RELEASES (-> 'none'). Returns
// whether the toolbar/button was reachable. This is now the harness's PRIMARY setup
// primitive: a fresh overlay is 'none' (D2), so every draw must GRAB FIRST (Pitfall 4).
async function clickToolbar(page) {
  const tf = await toolbarFrame(page);
  if (!tf) return false;
  // Target the GRAB/RELEASE pill specifically via its canonical aria-keyshortcuts. The toolbar
  // now has TWO <button>s (the pill + the move-toolbar ⇅ control, quick 260705-sna), so a bare
  // `locator('button')` matches both and click() fails Playwright strict-mode — silently swallowed
  // by the .catch, leaving the overlay never grabbed. Selecting the pill by aria-keyshortcuts is
  // unambiguous and is exactly the control every caller means by "click the toolbar".
  const pill = tf.locator('button[aria-keyshortcuts="Alt+Shift+E"]');
  await pill.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
  await pill.click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(250);
  return true;
}
// Grab the canvas from click-through so the palette + pointer capture become reachable.
async function grabViaToolbar(page) {
  const ok = await clickToolbar(page);
  await waitPointerEvents(page, 'auto');
  return ok;
}

// Draw a rectangle on the Excalidraw canvas at a known viewport box. ASSUMES the overlay
// is already capturing ('auto' via a prior grab) — a fresh overlay is 'none' and clicks
// would land on the page (Pitfall 4). Focuses the canvas, picks the rectangle tool ('r'
// — handleKeyboardGlobally is false, so the canvas must be focused first), drags, then
// Escape to deselect. Returns true if ink appeared.
async function drawRect(page, frame, x1, y1, x2, y2) {
  await page.mouse.click(Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)).catch(() => {});
  await page.waitForTimeout(120);
  await page.keyboard.press('r').catch(() => {});
  await page.waitForTimeout(80);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 6 });
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(120);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(150);
  return !!(await inkBox(frame));
}

// Grab-first draw (Pitfall 4): a fresh overlay is 'none', so grab via the toolbar pill
// BEFORE the tool-pick + drag. This is the single harness-level setup change the
// single-mode flip requires — treated as a helper, not a per-scenario patch.
async function grabThenDraw(page, frame, x1, y1, x2, y2) {
  await grabViaToolbar(page);
  return drawRect(page, frame, x1, y1, x2, y2);
}

// From a fresh (click-through) overlay: grab, draw a rect, then settle into idle-passthrough
// (Selection tool + nothing selected -> wantsCapture=false, grabLatch spent -> 'none').
// Returns the drawn rect's viewport box (for later re-selection) and whether 'none' was reached.
//
// IMPORTANT: after drawing, Excalidraw leaves the NEW element SELECTED, which correctly holds
// capture ('auto') under D2 ("capture engages while an element is selected"). Reaching idle
// therefore requires an actual DESELECT. The reliable, product-faithful deselect is an
// empty-canvas click while capturing (D3 "cleared by the first empty-canvas click") — a
// focus-less keyboard Escape does not reliably reach the canvas from Playwright. We click an
// empty region far from the ink, then fall back to Escape, retrying a few times because the
// CAPTURE_INTENT{false} settle is async across the iframe boundary.
// Deterministic deselect-to-idle: while capturing, click an EMPTY canvas region far from
// the ink (the product's D3 "first empty-canvas click" idle path), Escape as a fallback.
// A focus-less keyboard Escape alone does NOT reliably reach the Excalidraw canvas from
// Playwright, so the empty-canvas click is the primary lever. Retries because the settle
// (CAPTURE_INTENT{false}) is async across the iframe boundary. Returns whether 'none' held.
async function deselectToIdle(page, box) {
  const emptyX = Math.max(8, box.x1 - 130), emptyY = Math.max(8, box.y1 - 90);
  for (let attempt = 0; attempt < 3; attempt++) {
    if ((await pointerEventsOf(page)) === 'none') break;
    await page.mouse.click(emptyX, emptyY).catch(() => {}); // capturing -> lands on canvas empty -> deselect
    await page.waitForTimeout(150);
    await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(120);
    if (await waitPointerEvents(page, 'none', 6, 120)) break;
  }
  return (await pointerEventsOf(page)) === 'none';
}

async function reachIdlePassthrough(page, frame, box) {
  const drewInk = await grabThenDraw(page, frame, box.x1, box.y1, box.x2, box.y2);
  // After drawing, Excalidraw leaves the NEW element SELECTED, which correctly holds capture
  // ('auto') under D2. Reaching idle requires an actual deselect (see deselectToIdle).
  const idle = await deselectToIdle(page, box);
  return { drewInk, idle };
}

// Grab, arm a tool, and draw a rect WITHOUT the final Escape so the new element stays
// SELECTED — this keeps the derived signal capturing ('auto') for the wheel/lock scenarios
// that must run while the overlay is grabbing input. Returns the resulting inkBox.
async function drawAndStayCapturing(page, frame, x1, y1, x2, y2) {
  await grabViaToolbar(page);
  await page.mouse.click(Math.round((x1 + x2) / 2), Math.round((y1 + y2) / 2)).catch(() => {});
  await page.waitForTimeout(120);
  await page.keyboard.press('r').catch(() => {});
  await page.waitForTimeout(80);
  await page.mouse.move(x1, y1);
  await page.mouse.down();
  await page.mouse.move((x1 + x2) / 2, (y1 + y2) / 2, { steps: 6 });
  await page.mouse.move(x2, y2, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(150);
  // New element is selected -> hasSelection -> capturing sustained. If somehow dropped,
  // re-grab so the wheel lands in the iframe.
  if ((await pointerEventsOf(page)) !== 'auto') await grabViaToolbar(page);
  return inkBox(frame);
}

// Give the HOST document deterministic keyboard focus (a focusable sink div), so a
// subsequent page.keyboard.press lands on the host — where the capture-phase tool-hotkey
// forwarder lives — not on a subframe. Used by the hotkey-from-idle scenario.
async function focusHost(page) {
  await page.evaluate(() => {
    let s = document.getElementById('__sp_sink');
    if (!s) {
      s = document.createElement('div');
      s.id = '__sp_sink';
      s.tabIndex = 0;
      s.style.cssText = 'position:fixed;top:4px;left:4px;width:8px;height:8px;z-index:1;';
      document.body.appendChild(s);
    }
    s.focus();
  });
}

// Inject a tall host spacer so window.scrollBy has room (wheel-forward / midstroke).
async function injectTallSpacer(page) {
  await page.evaluate(() => {
    if (document.getElementById('__sp_spacer')) return;
    const spacer = document.createElement('div');
    spacer.id = '__sp_spacer';
    spacer.style.cssText = 'height:6000px;width:1px;position:absolute;top:0;left:0;';
    document.body.appendChild(spacer);
  });
}

// ─── Scenarios ──────────────────────────────────────────────────────────────────

// fresh-clickthrough (D2 — INVERTS the old first-frame-grab): a freshly-summoned overlay
// is click-through IMMEDIATELY ('none'); the old 'auto'-at-mount grace state is deleted.
async function freshClickthroughRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      // Allow the mount handshake (onMount sets 'none' + applyCapture) to settle, then read.
      const reachedNone = await waitPointerEvents(page, 'none', 10, 100);
      const peImmediate = await pointerEventsOf(page);
      results['fresh-clickthrough'] = {
        url: TEST_URL, pointerEventsAtOverlayOn: peImmediate,
        freshOverlayIsClickThrough: peImmediate === 'none' && reachedNone,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, 'fresh-clickthrough');
  } catch (e) { results['fresh-clickthrough'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// idle-passthrough (SC1 / Pitfall 6): grab -> draw -> Escape -> SETTLES to 'none' (no
// oscillation) while ink stays painted; host click + wheel-scroll + text-selection all
// pass through (reuse the proven pass-through assertions).
async function idlePassthroughRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };
      const { drewInk, idle } = await reachIdlePassthrough(page, frame, box);
      const peIdle = await pointerEventsOf(page);
      // Settle stability probe (SC1 no-oscillation): re-sample a few times; all must be 'none'.
      const samples = [];
      for (let i = 0; i < 5; i++) { samples.push(await pointerEventsOf(page)); await page.waitForTimeout(80); }
      const settledStable = samples.every((s) => s === 'none');
      const inkAfter = await inkBox(frame);            // drawing must stay painted
      const drawingsStillVisible = !!inkAfter;

      // Inject host sentinels UNDER the overlay (tall page for wheel; a fixed click
      // target + selectable text near the overlay center).
      await page.evaluate((c) => {
        const spacer = document.createElement('div');
        spacer.style.cssText = 'height:6000px;width:1px;position:absolute;top:0;left:0;';
        document.body.appendChild(spacer);
        window.__spClicked = false;
        const btn = document.createElement('button');
        btn.id = '__sp_btn'; btn.textContent = 'host-target';
        btn.style.cssText = `position:fixed;left:${c.cx - 60}px;top:${c.cy + 90}px;width:120px;height:36px;z-index:1;`;
        btn.addEventListener('click', () => { window.__spClicked = true; });
        document.body.appendChild(btn);
        const p = document.createElement('p');
        p.id = '__sp_text';
        p.textContent = 'SELECT_THIS_HOST_TEXT_PASSTHROUGH_SENTINEL';
        p.style.cssText = `position:fixed;left:${c.cx - 160}px;top:${c.cy - 110}px;width:320px;font-size:18px;z-index:1;`;
        document.body.appendChild(p);
        window.getSelection().removeAllRanges();
      }, { cx, cy });

      // (a) CLICK pass-through: click over the overlay region onto the host button.
      await page.mouse.click(cx, cy + 108).catch(() => {});
      await page.waitForTimeout(120);
      const clickPassedThrough = await page.evaluate(() => window.__spClicked === true);

      // (b) TEXT-SELECTION pass-through: drag-select host text under the overlay.
      const tBox = await page.evaluate(() => { const el = document.getElementById('__sp_text'); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, x2: r.right }; });
      await page.mouse.move(tBox.x + 2, tBox.y);
      await page.mouse.down();
      await page.mouse.move(tBox.x2 - 2, tBox.y, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const selectedText = await page.evaluate(() => (window.getSelection ? window.getSelection().toString() : ''));
      const textSelectionPassedThrough = !!selectedText && selectedText.replace(/\s/g, '').length >= 5 && selectedText.includes('SELECT_THIS_HOST_TEXT');

      // (c) WHEEL pass-through (THE landmine) — LAST, because it scrolls the host.
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await page.mouse.move(cx, cy);
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(30); }
      await page.waitForTimeout(250);
      const scrollAfter = await page.evaluate(() => window.scrollY);
      const wheelPassedThrough = scrollAfter > scrollBefore;

      results['idle-passthrough'] = {
        url: TEST_URL, drewInk, reachedIdle: idle, pointerEventsInIdle: peIdle,
        settledStable, settleSamples: samples, drawingsStillVisible, inkAfter,
        clickPassedThrough, textSelectionPassedThrough, wheelPassedThrough,
        scrollBefore, scrollAfter, selectedSample: (selectedText || '').slice(0, 48),
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'idle-passthrough');
  } catch (e) { results['idle-passthrough'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// capture-on-tool (SC2): from idle-passthrough, re-grab via the toolbar then arm a drawing
// tool ('r') -> the engine sustains capture ('auto').
async function captureOnToolRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };
      const { idle } = await reachIdlePassthrough(page, frame, box);
      const peIdle = await pointerEventsOf(page);
      const reGrabbed = await clickToolbar(page);     // re-grab -> 'auto'
      const peAfterRegrab = await waitPointerEvents(page, 'auto') ? 'auto' : await pointerEventsOf(page);
      // Focus the canvas (spends the one-shot latch), then arm a tool; capture must be
      // sustained by the ARMED TOOL (wantsCapture), not just the latch.
      await page.mouse.click(cx - 140, cy - 90).catch(() => {}); // empty-canvas focus click
      await page.waitForTimeout(150);
      await page.keyboard.press('r').catch(() => {});
      await page.waitForTimeout(200);
      const peWithTool = await waitPointerEvents(page, 'auto') ? 'auto' : await pointerEventsOf(page);
      results['capture-on-tool'] = {
        url: TEST_URL, reachedIdle: idle, pointerEventsInIdle: peIdle, reGrabbed,
        pointerEventsAfterRegrab: peAfterRegrab, pointerEventsWithTool: peWithTool,
        capturedOnTool: peWithTool === 'auto',
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'capture-on-tool');
  } catch (e) { results['capture-on-tool'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// capture-on-selection (SC2/SC3 + dblclick-grab + WR-04 no-flicker): grab -> draw ->
// release to idle -> DOUBLE-CLICK the ink bbox center -> assert 'auto' (the content-script
// dblclick hit-test grabs + SELECT_ELEMENTs the drawing) AND a subsequent Escape returns to
// 'none' (proving the element was actually selected). This doubles as the dblclick-grab
// test. Fix-cycle 5 also folds in the WR-04 regression guard: with the element selected,
// pressing a selection hotkey (`1`/`v`) must NOT transiently flip the overlay to 'none'
// (MutationObserver on the iframe style attr records every pointerEvents write).
async function captureOnSelectionRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };
      const { idle } = await reachIdlePassthrough(page, frame, box);
      const peIdle = await pointerEventsOf(page);
      const ink = await inkBox(frame) || { cx, cy };
      // Double-click the ink bbox center while click-through: the host-document dblclick
      // hit-test finds the cached element bounds -> grab + select.
      await page.mouse.dblclick(ink.cx, ink.cy).catch(() => {});
      await page.waitForTimeout(300);
      const peSelected = await waitPointerEvents(page, 'auto') ? 'auto' : await pointerEventsOf(page);
      // WR-04 regression guard (fix-cycle 5). With an element SELECTED via the dblclick
      // path (host keeps keyboard focus; capture is DERIVED from hasSelection, NOT the
      // grabLatch — so nothing masks a wrong intent), press a selection-mapped hotkey
      // (`1`/`v`). The content script forwards TOOL_HOTKEY{selection}. Pre-fix the
      // enactor force-set lastWantsCaptureRef = (tool !== 'selection') === false and
      // posted a WRONG CAPTURE_INTENT{false}, flipping the overlay to
      // pointerEvents:'none' for the same tick (self-correcting auto->none->auto
      // flicker the verifier traced, or sticky 'none' when no corrective onChange
      // fires). Post-fix the intent is DERIVED from live appState (still hasSelection)
      // so it stays true — NO 'none' write at all. A MutationObserver on the overlay
      // iframe's `style` attribute records EVERY pointerEvents write (each assignment is
      // its own MutationRecord delivered synchronously in a microtask), so a transient
      // 'none' cannot slip between polls — this is deterministic, not timing-raced.
      await page.evaluate((sel) => {
        const ifr = document.querySelector(sel);
        window.__wr04 = { ok: !!ifr, seen: [] };
        if (!ifr) return;
        window.__wr04mo = new MutationObserver((records) => {
          for (const r of records) {
            if (r.attributeName === 'style')
              window.__wr04.seen.push(ifr.style.pointerEvents || '');
          }
        });
        window.__wr04mo.observe(ifr, { attributes: true, attributeFilter: ['style'] });
      }, OVERLAY_SEL);
      await page.keyboard.press('1'); // selection hotkey — the WR-04 trigger
      await page.waitForTimeout(400);
      const wr04 = await page.evaluate(() => {
        if (window.__wr04mo) window.__wr04mo.disconnect();
        return window.__wr04 || { ok: false, seen: [] };
      });
      const wr04TransientNone = (wr04.seen || []).includes('none');
      const peAfterSelHotkey = await pointerEventsOf(page);
      const wr04NoFlicker = !wr04TransientNone && peAfterSelHotkey === 'auto';
      // Deselect via the deterministic empty-canvas-click path -> should return to
      // idle-passthrough, which PROVES the dblclick actually SELECTED the element (had it
      // only set the grab latch with nothing selected, an empty click would idle it too —
      // but combined with capturedOnSelection this confirms the select-element enactor ran).
      const backToIdle = await deselectToIdle(page, box);
      const peAfterDeselect = await pointerEventsOf(page);
      results['capture-on-selection'] = {
        url: TEST_URL, reachedIdle: idle, pointerEventsInIdle: peIdle,
        dblclickAt: { x: ink.cx, y: ink.cy },
        pointerEventsSelected: peSelected, capturedOnSelection: peSelected === 'auto',
        // WR-04 guard evidence: the pointerEvents values the MutationObserver saw while
        // the selection hotkey was pressed, whether a transient 'none' appeared, and the
        // resting value after. wr04NoFlicker gates the row (see printMatrix).
        wr04Seen: wr04.seen, wr04TransientNone, pointerEventsAfterSelHotkey: peAfterSelHotkey,
        wr04NoFlicker,
        backToIdleAfterDeselect: backToIdle, pointerEventsAfterDeselect: peAfterDeselect,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'capture-on-selection');
  } catch (e) { results['capture-on-selection'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// no-flip-mid-drag (Pitfall 1): grab first, then drive a partial drag (mouse.down + move,
// NO up) and sample pointerEvents mid-drag -> MUST stay 'auto'; only after mouse.up +
// Escape can it reach 'none'. The cardinal landmine (never flip click-through mid-stroke).
async function noFlipMidDragRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const peFresh = await pointerEventsOf(page);    // fresh overlay 'none' (D2)
      await grabViaToolbar(page);                     // grab -> 'auto' (Pitfall 4)
      const peGrabbed = await pointerEventsOf(page);
      // Focus the canvas + arm rectangle, then start a drag WITHOUT releasing.
      await page.mouse.click(cx, cy).catch(() => {});
      await page.waitForTimeout(120);
      await page.keyboard.press('r').catch(() => {});
      await page.waitForTimeout(80);
      await page.mouse.move(cx - 80, cy - 40);
      await page.mouse.down();
      await page.mouse.move(cx, cy, { steps: 6 });
      await page.mouse.move(cx + 80, cy + 40, { steps: 6 });
      await page.waitForTimeout(120);
      const peMidDrag = await pointerEventsOf(page);   // MUST be 'auto' (mid-interaction)
      // Release + deselect -> the engine may now settle to idle-passthrough.
      await page.mouse.up();
      await page.waitForTimeout(120);
      await page.keyboard.press('Escape').catch(() => {});
      const reachedNoneAfter = await waitPointerEvents(page, 'none');
      const peAfterRelease = await pointerEventsOf(page);
      const drewInk = !!(await inkBox(frame));
      results['no-flip-mid-drag'] = {
        url: TEST_URL, pointerEventsFresh: peFresh, pointerEventsGrabbed: peGrabbed,
        pointerEventsMidDrag: peMidDrag, heldCaptureMidDrag: peMidDrag === 'auto',
        pointerEventsAfterRelease: peAfterRelease, reachedNoneAfterRelease: reachedNoneAfter,
        drewInk, consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'no-flip-mid-drag');
  } catch (e) { results['no-flip-mid-drag'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// regrab-from-idle (SC3): reach idle-passthrough, click the toolbar button -> 'auto';
// a canvas click selects an existing drawing (capture sustained); click the toolbar AGAIN
// -> release to 'none'. There is NO browse branch to fall into — the dead-end is
// structurally gone (a click-through drawing is always re-grabbable AND releasable).
async function regrabFromIdleRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };
      const { idle } = await reachIdlePassthrough(page, frame, box);
      const peIdle = await pointerEventsOf(page);
      const reGrabbed = await clickToolbar(page);
      const peAfterRegrab = await waitPointerEvents(page, 'auto') ? 'auto' : await pointerEventsOf(page);
      // After re-grab, a canvas click on the existing rect edge selects it -> capture sustained.
      await page.mouse.click(box.x1 + 2, cy).catch(() => {});
      await page.waitForTimeout(250);
      const peAfterSelect = await pointerEventsOf(page);
      // Toolbar click AGAIN -> release. FORCE_IDLE drops the derived signal -> 'none'.
      await clickToolbar(page);
      const releasedToNone = await waitPointerEvents(page, 'none');
      const peAfterRelease = await pointerEventsOf(page);
      results['regrab-from-idle'] = {
        url: TEST_URL, reachedIdle: idle, pointerEventsInIdle: peIdle, reGrabbed,
        pointerEventsAfterRegrab: peAfterRegrab, pointerEventsAfterSelect: peAfterSelect,
        regrabbedToAuto: peAfterRegrab === 'auto', captureSustainedOnSelect: peAfterSelect === 'auto',
        releasedToNone, pointerEventsAfterRelease: peAfterRelease,
        noDeadEnd: peAfterRegrab === 'auto' && releasedToNone,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'regrab-from-idle');
  } catch (e) { results['regrab-from-idle'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// shortcut-hint (MODE-05 / UI-SPEC copy): assert the pill copy is single-mode — label is
// Annotate or Click-through (NEVER 'Browse'), the platform hint (⌥⇧E / Alt+Shift+E) is
// present, aria-keyshortcuts === 'Alt+Shift+E', the action+state aria-label is meaningful,
// AND a NEGATIVE assertion that the retired browse-grey slate fill NEVER appears in the
// toolbar DOM/computed styles (rgb 71,85,105 solid / #94a3b8 = rgb 148,163,184 border).
async function shortcutHintRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const tf = await toolbarFrame(page);
      if (!tf) { results['shortcut-hint'] = { url: TEST_URL, error: 'toolbar iframe not found' }; return; }
      await tf.waitForSelector('button', { timeout: 10000 }).catch(() => {});
      const read = await tf.evaluate(() => {
        const btn = document.querySelector('button');
        // Scan EVERY element's computed + inline styles for the retired browse-grey.
        const GREY_NEEDLES = ['71, 85, 105', '71,85,105', '148, 163, 184', '148,163,184', '#94a3b8', '#476'];
        let greyFound = null;
        const all = [...document.querySelectorAll('*')];
        for (const el of all) {
          const cs = getComputedStyle(el);
          const hay = [cs.backgroundColor, cs.borderColor, cs.borderTopColor, cs.color, el.getAttribute('style') || ''].join(' ').toLowerCase();
          for (const n of GREY_NEEDLES) { if (hay.includes(n.toLowerCase())) { greyFound = { needle: n, tag: el.tagName }; break; } }
          if (greyFound) break;
        }
        return {
          text: btn ? (btn.innerText || btn.textContent || '').trim() : '',
          ariaKeyshortcuts: btn ? (btn.getAttribute('aria-keyshortcuts') || '') : '',
          ariaLabel: btn ? (btn.getAttribute('aria-label') || '') : '',
          html: document.body ? document.body.innerHTML.slice(0, 4000) : '',
          greyFound,
        };
      });
      const hintPresent = read.text.includes('⌥⇧E') || read.text.includes('Alt+Shift+E');
      const keyshortcutsCanonical = read.ariaKeyshortcuts === 'Alt+Shift+E';
      // Single-mode copy: label is Annotate or Click-through; 'Browse' must NOT appear.
      const singleModeCopy = (/Annotate/.test(read.text) || /Click-through/.test(read.text)) && !/Browse/i.test(read.text);
      // aria-label states an action (grab/release) on the canvas in BOTH states.
      const ariaLabelMeaningful = /canvas/i.test(read.ariaLabel) && /(grab|release)/i.test(read.ariaLabel) && !/browse/i.test(read.ariaLabel);
      const browseGreyAbsent = !read.greyFound && !/Browse/i.test(read.html);
      results['shortcut-hint'] = {
        url: TEST_URL, text: read.text, ariaKeyshortcuts: read.ariaKeyshortcuts, ariaLabel: read.ariaLabel,
        greyFound: read.greyFound,
        hintPresent, keyshortcutsCanonical, singleModeCopy, ariaLabelMeaningful, browseGreyAbsent,
        pass: hintPresent && keyshortcutsCanonical && singleModeCopy && ariaLabelMeaningful && browseGreyAbsent,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, 'shortcut-hint');
  } catch (e) { results['shortcut-hint'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// wheel-forward (ANCH-03 / D1b): grab + arm a tool (capturing); wheel over the overlay ->
// host scrollY increases AND the ink bbox y tracks the scroll (drawing stays pinned to its
// document position, i.e. inkBox cy shifts by ≈ -scrollDelta) AND the canvas did NOT pan
// independently (which is exactly what the pinned-tracking relationship proves).
async function wheelForwardRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      await injectTallSpacer(page);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      // Draw LOW in the viewport and scroll only a modest amount so the ink stays ON-SCREEN
      // after the page scrolls up (else inkBox is null and the pin-tracking check can't run).
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height * 0.7);
      const box = { x1: cx - 70, y1: cy - 30, x2: cx + 70, y2: cy + 30 };
      const inkBefore = await drawAndStayCapturing(page, frame, box.x1, box.y1, box.x2, box.y2);
      const peCapturing = await pointerEventsOf(page);
      const scrollBefore = await page.evaluate(() => window.scrollY);
      // Wheel over the overlay center (capturing -> lands in iframe -> WHEEL_FORWARD -> host).
      // 3 ticks * 120 = ~360px, well within the ink's headroom above the viewport top.
      await page.mouse.move(cx, cy);
      for (let i = 0; i < 3; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(50); }
      await page.waitForTimeout(400);
      const scrollAfter = await page.evaluate(() => window.scrollY);
      const inkAfter = await inkBox(frame);
      const scrollDelta = scrollAfter - scrollBefore;
      const inkYShift = inkBefore && inkAfter ? (inkBefore.cy - inkAfter.cy) : null; // positive = moved up
      const hostScrolled = scrollDelta > 0;
      // Drawing stays pinned: it tracks the scroll 1:1 (canvas did not pan on its own).
      const pinTrackingError = (inkYShift !== null) ? Math.abs(inkYShift - scrollDelta) : null;
      const inkTrackedScroll = pinTrackingError !== null && pinTrackingError <= 30;
      results['wheel-forward'] = {
        url: TEST_URL, pointerEventsCapturing: peCapturing, inkBefore, inkAfter,
        scrollBefore, scrollAfter, scrollDelta, inkYShift, pinTrackingError,
        hostScrolled, inkTrackedScroll, pass: hostScrolled && inkTrackedScroll,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'wheel-forward');
  } catch (e) { results['wheel-forward'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// midstroke-freeze (D1b): pen down mid-drag (down+move, NO up) -> wheel -> host scrollY
// UNCHANGED (mid-stroke wheel is frozen/swallowed in the iframe); pointer up -> wheel ->
// it now scrolls.
async function midstrokeFreezeRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      await injectTallSpacer(page);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 3);
      await grabViaToolbar(page);
      await page.mouse.click(cx, cy).catch(() => {});
      await page.waitForTimeout(120);
      await page.keyboard.press('r').catch(() => {});
      await page.waitForTimeout(80);
      // Start a stroke and HOLD (pointer down, no up) — the iframe freezes wheel now.
      await page.mouse.move(cx - 70, cy - 30);
      await page.mouse.down();
      await page.mouse.move(cx, cy, { steps: 6 });
      await page.waitForTimeout(120);
      const peMidStroke = await pointerEventsOf(page);
      const scrollBeforeFrozen = await page.evaluate(() => window.scrollY);
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(40); }
      await page.waitForTimeout(300);
      const scrollAfterFrozen = await page.evaluate(() => window.scrollY);
      const frozenDuringStroke = scrollAfterFrozen === scrollBeforeFrozen;
      // Release the stroke; wheel should now forward and scroll the host.
      await page.mouse.up();
      await page.waitForTimeout(150);
      const scrollBeforeThaw = await page.evaluate(() => window.scrollY);
      await page.mouse.move(cx, cy + 120);
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(40); }
      await page.waitForTimeout(400);
      const scrollAfterThaw = await page.evaluate(() => window.scrollY);
      const scrollsAfterRelease = scrollAfterThaw > scrollBeforeThaw;
      results['midstroke-freeze'] = {
        url: TEST_URL, pointerEventsMidStroke: peMidStroke,
        scrollBeforeFrozen, scrollAfterFrozen, frozenDuringStroke,
        scrollBeforeThaw, scrollAfterThaw, scrollsAfterRelease,
        pass: frozenDuringStroke && scrollsAfterRelease,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'midstroke-freeze');
  } catch (e) { results['midstroke-freeze'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// canvas-lock (ANCH-03): while capturing, Ctrl+wheel -> zoom stays 1 (the capture-phase
// wheel interceptor swallows ctrl/meta+wheel; no zoom). We probe zoom==1 indirectly by
// asserting the ink bbox SIZE (w/h) is unchanged (a zoom change would scale it). A
// keyboard zoom shortcut -> the onChange reassert guard reverts zoom -> bbox unchanged.
async function canvasLockRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 80, y1: cy - 40, x2: cx + 80, y2: cy + 40 };
      const inkBefore = await drawAndStayCapturing(page, frame, box.x1, box.y1, box.x2, box.y2);
      const peCapturing = await pointerEventsOf(page);
      // (a) Ctrl+wheel over the canvas -> must NOT zoom (bbox size unchanged).
      await page.mouse.move(cx, cy);
      await page.keyboard.down('Control');
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(40); }
      await page.keyboard.up('Control');
      await page.waitForTimeout(300);
      const inkAfterCtrlWheel = await inkBox(frame);
      // (b) Keyboard zoom-in shortcut (Ctrl+=) -> the reassert guard reverts zoom to 1.
      await page.keyboard.press('Control+Equal').catch(() => {});
      await page.waitForTimeout(120);
      await page.keyboard.press('Control+Equal').catch(() => {});
      await page.waitForTimeout(400);
      const inkAfterKbdZoom = await inkBox(frame);
      const sizeOf = (b) => (b ? { w: b.w, h: b.h } : null);
      const dW1 = inkBefore && inkAfterCtrlWheel ? Math.abs(inkBefore.w - inkAfterCtrlWheel.w) : null;
      const dH1 = inkBefore && inkAfterCtrlWheel ? Math.abs(inkBefore.h - inkAfterCtrlWheel.h) : null;
      const dW2 = inkBefore && inkAfterKbdZoom ? Math.abs(inkBefore.w - inkAfterKbdZoom.w) : null;
      const dH2 = inkBefore && inkAfterKbdZoom ? Math.abs(inkBefore.h - inkAfterKbdZoom.h) : null;
      const TOL = 6; // px slop (anti-alias / handle rounding)
      const ctrlWheelHeldZoom = dW1 !== null && dH1 !== null && dW1 <= TOL && dH1 <= TOL;
      const kbdZoomReverted = dW2 !== null && dH2 !== null && dW2 <= TOL && dH2 <= TOL;
      results['canvas-lock'] = {
        url: TEST_URL, pointerEventsCapturing: peCapturing,
        inkBefore: sizeOf(inkBefore), inkAfterCtrlWheel: sizeOf(inkAfterCtrlWheel), inkAfterKbdZoom: sizeOf(inkAfterKbdZoom),
        ctrlWheelDelta: { dW: dW1, dH: dH1 }, kbdZoomDelta: { dW: dW2, dH: dH2 },
        ctrlWheelHeldZoom, kbdZoomReverted, pass: ctrlWheelHeldZoom && kbdZoomReverted,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'canvas-lock');
  } catch (e) { results['canvas-lock'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// scroll-fidelity (06-UAT gap — forwarded scroll must NOT attenuate on scroll-behavior:smooth
// pages): on a host page whose CSS sets `html { scroll-behavior: smooth; }` (MDN, arXiv, and many
// article sites do), a burst of forwarded wheel deltas with a KNOWN total D must move the host
// window by ~D. The two-arg `window.scrollBy(x, y)` RESPECTS the host's CSS scroll-behavior:smooth,
// so each rAF's scrollBy starts a fresh smooth ANIMATION that the very next rAF interrupts before it
// finishes — only a fraction of each frame's delta ever lands, so the page crawls at a fraction of
// the physical input speed (the UAT-reported "scroll becomes a lot slower than it actually is"). The
// options form `window.scrollBy({ left, top, behavior: 'instant' })` bypasses the CSS and applies the
// full delta every frame. This scenario is the permanent regression guard: measured host scroll must
// be >= 90% of the dispatched total D. (The existing wheel-forward row runs on plain example.com with
// no smooth-scroll CSS, so it could not catch this — hence a dedicated smooth-scroll row.)
async function scrollFidelityRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      // Force the host into smooth-scroll mode + give scrollBy headroom — the exact condition
      // `html { scroll-behavior: smooth }` article sites create. Reset to the top so D is unclamped.
      await page.evaluate(() => {
        const style = document.createElement('style');
        style.id = '__sp_smooth';
        style.textContent = 'html{scroll-behavior:smooth !important;}';
        document.documentElement.appendChild(style);
        if (!document.getElementById('__sp_spacer')) {
          const spacer = document.createElement('div');
          spacer.id = '__sp_spacer';
          spacer.style.cssText = 'height:12000px;width:1px;position:absolute;top:0;left:0;';
          document.body.appendChild(spacer);
        }
        window.scrollTo(0, 0);
      });
      const cssBehavior = await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      // Grab + arm a drawing tool so the overlay is CAPTURING (pointerEvents:'auto'): only then
      // does the iframe intercept the wheel and forward it (WHEEL_FORWARD -> host scrollBy). We arm
      // 'r' but never drag, so no ink is drawn — we only need the capturing state.
      await grabViaToolbar(page);
      await page.mouse.click(cx, cy).catch(() => {});
      await page.waitForTimeout(120);
      await page.keyboard.press('r').catch(() => {});
      await page.waitForTimeout(150);
      if ((await pointerEventsOf(page)) !== 'auto') await grabViaToolbar(page);
      const peCapturing = await pointerEventsOf(page);
      // Dispatch a burst of wheel with a KNOWN total deltaY D over the overlay center, then wait
      // WELL past any smooth-scroll animation so the resting scrollY is final.
      const TICKS = 12, DELTA = 120, D = TICKS * DELTA;
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await page.mouse.move(cx, cy);
      for (let i = 0; i < TICKS; i++) { await page.mouse.wheel(0, DELTA); await page.waitForTimeout(40); }
      await page.waitForTimeout(1200);
      const scrollAfter = await page.evaluate(() => window.scrollY);
      const scrolled = scrollAfter - scrollBefore;
      const fidelity = D > 0 ? scrolled / D : 0;      // 1.0 = full input applied; <<1 = attenuated crawl
      results['scroll-fidelity'] = {
        url: TEST_URL, cssScrollBehavior: cssBehavior, pointerEventsCapturing: peCapturing,
        dispatchedTotal: D, scrollBefore, scrollAfter, scrolled,
        fidelity: Math.round(fidelity * 1000) / 1000, pass: fidelity >= 0.9,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'scroll-fidelity');
  } catch (e) { results['scroll-fidelity'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// hotkey-from-idle (fix-cycle 2, Item 1 — "idle hotkeys dead" bug): with the overlay ON and
// IDLE (click-through 'none'), a single-key Excalidraw tool hotkey pressed on the HOST page
// must engage capture (the content-script forwarder posts TOOL_HOTKEY -> setActiveTool -> the
// derived wantsCapture flips -> pointerEvents 'auto'). NEGATIVE half: the same key pressed
// while a host <input> is focused must NOT engage capture (the forwarder skips editable
// targets) and must type into the input instead.
async function hotkeyFromIdleRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const idleBefore = await waitPointerEvents(page, 'none', 10, 120);
      // (a) POSITIVE: tool hotkey on the host engages capture.
      await focusHost(page);
      const peBeforeHotkey = await pointerEventsOf(page);
      await page.keyboard.press('r');                 // rectangle — a non-selection tool
      const engaged = await waitPointerEvents(page, 'auto');
      const peAfterHotkey = await pointerEventsOf(page);
      // Release back to idle for the negative half (FORCE_IDLE resets to Selection -> 'none').
      await clickToolbar(page);
      await waitPointerEvents(page, 'none', 10, 120);
      // (b) NEGATIVE: the same class of key into a focused host <input> must NOT capture.
      await page.evaluate(() => {
        let i = document.getElementById('__sp_inp');
        if (!i) {
          i = document.createElement('input');
          i.id = '__sp_inp';
          i.style.cssText = 'position:fixed;top:20px;left:20px;z-index:1;';
          document.body.appendChild(i);
        }
        i.value = '';
        i.focus();
      });
      const peBeforeInput = await pointerEventsOf(page);
      await page.keyboard.press('o');                 // ellipse hotkey — must be ignored here
      await page.waitForTimeout(500);
      const peAfterInput = await pointerEventsOf(page);
      const inputValue = await page.evaluate(() => document.getElementById('__sp_inp').value);
      const hotkeyEngagedCapture = engaged && peAfterHotkey === 'auto';
      const inputKeyIgnored = peAfterInput === 'none' && inputValue === 'o';
      results['hotkey-from-idle'] = {
        url: TEST_URL, idleBefore, peBeforeHotkey, peAfterHotkey, engaged,
        peBeforeInput, peAfterInput, inputValue,
        hotkeyEngagedCapture, inputKeyIgnored,
        pass: idleBefore && hotkeyEngagedCapture && inputKeyIgnored,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'hotkey-from-idle');
  } catch (e) { results['hotkey-from-idle'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// dblclick-text (fix-cycle 2, Item 2 — double-click empty area -> text): a dblclick on an
// EMPTY, non-interactive host area while click-through must grab and open Excalidraw's native
// text editor at that point (content posts CREATE_TEXT -> iframe dispatches a synthetic
// dblclick -> handleCanvasDoubleClick opens the editor); typing then committing adds a text
// element to the scene (ink appears). NEGATIVE half: a dblclick on a host <a> link must pass
// through untouched (no grab; the link navigates).
async function dblclickTextRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const idleBefore = await waitPointerEvents(page, 'none', 10, 120);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const ex = Math.round(vw.width / 2), ey = Math.round(vw.height * 0.55);
      // (a) POSITIVE: dblclick empty -> text editor opens, capture engages.
      const peBeforeDbl = await pointerEventsOf(page);
      await page.mouse.dblclick(ex, ey).catch(() => {});
      await page.waitForTimeout(400);
      const peAfterDbl = await waitPointerEvents(page, 'auto') ? 'auto' : await pointerEventsOf(page);
      const editorOpened = frame ? await frame.evaluate(() =>
        !!document.querySelector('.excalidraw-wysiwyg') ||
        !!document.querySelector('.excalidraw-textEditorContainer')) : false;
      // Type + commit; the committed text renders to the canvas (scene gains a text element).
      await page.keyboard.type('HELLO');
      await page.waitForTimeout(200);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      const inkAfterText = await inkBox(frame);
      const textElementAdded = !!inkAfterText;
      // Release back to idle for the negative half.
      await clickToolbar(page);
      await waitPointerEvents(page, 'none', 10, 120);
      // (b) NEGATIVE: a dblclick on a host link passes through (no grab) and navigates.
      const linkHref = '#sp_nav_' + Date.now();
      await page.evaluate((href) => {
        let a = document.getElementById('__sp_lnk');
        if (!a) {
          a = document.createElement('a');
          a.id = '__sp_lnk';
          a.textContent = 'HOST-LINK';
          // Position the link in a chrome-FREE zone (left-center): NOT bottom-left, which sits under
          // Excalidraw's zoom/undo-redo footer chrome. Moving the pointer over that chrome fires the
          // (correct, pre-existing) UI-chrome hover flip (quick 260705-sna: onHostPointerMove ->
          // hoverUI -> applyCapture -> 'auto'), which is benign (it reverts on pointer-leave and is NOT
          // a grab) but would make peAfterLink read 'auto' and muddy the "did a GRAB happen" assertion.
          // left:140px,top:300px is clear of the top toolbar, the bottom-left zoom chrome, the top-right
          // pill, and the centered HELLO text, so the only thing measured is the link pass-through.
          a.style.cssText = 'position:fixed;top:300px;left:140px;z-index:1;font-size:22px;';
          document.body.appendChild(a);
        }
        a.setAttribute('href', href);
        if (location.hash) history.replaceState(null, '', location.pathname);
      }, linkHref);
      const lb = await page.evaluate(() => {
        const r = document.getElementById('__sp_lnk').getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
      });
      const peBeforeLink = await pointerEventsOf(page);
      await page.mouse.dblclick(lb.x, lb.y).catch(() => {});
      await page.waitForTimeout(400);
      const peAfterLink = await pointerEventsOf(page);
      const navigated = await page.evaluate((h) => location.hash === h, linkHref);
      const textCreated = peAfterDbl === 'auto' && editorOpened && textElementAdded;
      const linkPassedThrough = peBeforeLink === 'none' && peAfterLink === 'none' && navigated;
      results['dblclick-text'] = {
        url: TEST_URL, idleBefore, peBeforeDbl, peAfterDbl, editorOpened, inkAfterText,
        peBeforeLink, peAfterLink, navigated,
        textCreated, linkPassedThrough,
        pass: idleBefore && textCreated && linkPassedThrough,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'dblclick-text');
  } catch (e) { results['dblclick-text'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// hotkey-after-release-cycle (fix-cycle 3 — "after I click, the hotkey doesn't work"):
// the ORIGINAL hotkey-from-idle row tested a FRESH overlay that never went through a
// capture→release→toolbar-interaction cycle, so it passed vacuously. The real bug appears
// AFTER the user has grabbed + drawn + released via the toolbar PILL: a pill click gives the
// toolbar <button> DOM focus, so `document.activeElement` becomes the TOOLBAR iframe — a third
// keyboard-focus context neither the host-document tool-hotkey forwarder nor Excalidraw covers,
// so the next tool hotkey is silently dropped. This row walks the FULL sequence and asserts (a)
// the reproducing precondition (focus is on the toolbar iframe after the pill release), (b) a
// tool hotkey pressed WITHOUT re-focusing the host still engages capture ('auto'), and (c) the
// armed tool actually receives a subsequent drag (a new scene element / ink appears). Pre-fix it
// FAILS at (b)/(c) (the key lands in the toolbar iframe and dies); post-fix the content script
// blurs the toolbar so the key reaches the host forwarder. NOTE: deliberately NO focusHost()
// before the hotkey — that would move focus to the host and mask the bug.
async function hotkeyAfterReleaseCycleRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };
      // ARM + INTERACT: grab via the pill, arm a tool, draw a rect and STAY capturing (no final
      // Escape) so the new element is left SELECTED — the state a real user is in right before
      // they release. (drawRect's trailing Escape would deselect to idle first, so a following
      // pill click would GRAB, not release — masking the bug.)
      const inkBefore = await drawAndStayCapturing(page, frame, box.x1, box.y1, box.x2, box.y2);
      // RELEASE via the toolbar PILL (the reproducing path — this is what traps focus on the
      // toolbar). A tool/selection is still armed, so the content posts FORCE_IDLE → 'none'.
      await clickToolbar(page);
      const reachedIdle = await waitPointerEvents(page, 'none', 12, 120);
      const peIdle = await pointerEventsOf(page);
      // DIAGNOSTIC (not a pass gate): whether keyboard focus is on the TOOLBAR iframe right
      // after the pill release. PRE-FIX this is `true` (the focus trap that kills the hotkey);
      // POST-FIX the content script blurs the toolbar so it is `false`. It is recorded as
      // evidence but NOT gated on — the behavioral outcome (engaged + drew) is the regression
      // guard, so the row stays green regardless of the exact post-fix resting focus.
      const activeIsToolbar = await page.evaluate(() => {
        const a = document.activeElement;
        return !!(a && a.tagName === 'IFRAME' && a.getAttribute('src') && a.getAttribute('src').includes('toolbar.html'));
      });
      // HOTKEY: press a tool hotkey WITHOUT touching the host first (focus is on the toolbar).
      await page.keyboard.press('r');
      const engaged = await waitPointerEvents(page, 'auto', 15, 120);
      const peAfterHotkey = await pointerEventsOf(page);
      // DRAW: the armed tool must actually receive a subsequent drag → a NEW element appears.
      const drawBox = { x1: cx - 160, y1: cy + 60, x2: cx - 40, y2: cy + 150 };
      await page.mouse.move(drawBox.x1, drawBox.y1);
      await page.mouse.down();
      await page.mouse.move((drawBox.x1 + drawBox.x2) / 2, (drawBox.y1 + drawBox.y2) / 2, { steps: 6 });
      await page.mouse.move(drawBox.x2, drawBox.y2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(200);
      const inkAfter = await inkBox(frame);
      // A new rect drawn below-left of the first grows the union bbox (maxY down and/or minX left)
      // AND adds ink pixels; require BOTH the bbox to expand and the pixel count to grow so a mere
      // re-render can't spoof it.
      const bboxGrew = !!(inkBefore && inkAfter) &&
        (inkAfter.maxY > inkBefore.maxY + 20 || inkAfter.minX < inkBefore.minX - 20);
      const inkGrew = !!(inkBefore && inkAfter) && inkAfter.count > inkBefore.count + 20;
      const drewNewElement = bboxGrew && inkGrew;
      results['hotkey-after-release-cycle'] = {
        url: TEST_URL, reachedIdle, pointerEventsInIdle: peIdle, activeIsToolbar,
        engaged, peAfterHotkey, inkBefore, inkAfter, bboxGrew, inkGrew, drewNewElement,
        hotkeyEngagedCapture: engaged && peAfterHotkey === 'auto',
        pass: reachedIdle && engaged && peAfterHotkey === 'auto' && drewNewElement,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'hotkey-after-release-cycle');
  } catch (e) { results['hotkey-after-release-cycle'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// hotkey-while-capturing (fix-cycle 4 — "even when I click annotate, the hotkeys doesn't work"):
// the fix-cycle-3 row above tested the RELEASE path (grab→draw→pill-release→'none'→hotkey), where
// capturing() is FALSE so the forwarder was never blocked. The REPORTED bug is the GRAB path: clicking
// the toolbar pill from click-through GRABS (grabLatch=true → capturing 'auto'), and the fix-cycle-3
// blur returns keyboard focus to the HOST document (NOT the overlay iframe). Pre-fix the tool-hotkey
// forwarder was gated on !capturing(), so a tool hotkey pressed in THIS exact state (capturing + host
// focus, canvas NOT yet focused) was skipped by the forwarder AND never reached Excalidraw (the overlay
// iframe has pointerEvents 'auto' but NOT keyboard focus) → DEAD ZONE. Post-fix the forwarder forwards
// regardless of capture (the focus invariant: if the host document sees the keydown, the overlay iframe
// does NOT have keyboard focus, so forwarding is always correct and can never double-handle), arming the
// tool + handing focus to the canvas. This row does the pill-grab, then presses 'r' WITHOUT clicking the
// canvas (a canvas click would focus the iframe and mask the bug), then drags: post-fix the armed
// rectangle draws ink; pre-fix the tool is still Selection so the drag is a rubber-band select that
// leaves NO ink. RED pre-fix (drewWithHotkeyTool=false), GREEN post-fix.
async function hotkeyWhileCapturingRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const idleBefore = await waitPointerEvents(page, 'none', 10, 120);
      // GRAB from click-through via the toolbar pill (the "click annotate" path). This sets
      // grabLatch → capturing 'auto' and (fix-cycle 3) blurs the toolbar so focus returns to the HOST
      // document. Deliberately DO NOT click the canvas afterwards — that would focus the overlay iframe
      // and mask the bug (once the iframe has focus Excalidraw handles keys natively). TOGGLE-SAFE
      // retry: the pill TOGGLES (click while 'none' grabs, click while 'auto' releases), so a naive
      // retry that re-clicks after a missed detection would release the grab. Only click while the
      // state is 'none', so every click can only grab — never accidentally release a grab that took.
      let capturing = (await pointerEventsOf(page)) === 'auto';
      for (let attempt = 0; attempt < 6 && !capturing; attempt++) {
        if ((await pointerEventsOf(page)) === 'none') await clickToolbar(page);
        capturing = await waitPointerEvents(page, 'auto', 8, 120);
      }
      const peAfterGrab = await pointerEventsOf(page);
      // Precondition evidence: WHERE is keyboard focus after the pill grab + blur? Read BOTH the host
      // activeElement AND the overlay iframe's INNER activeElement. The reproducing dead zone is when
      // the key can reach NEITHER the host tool-hotkey forwarder (host not focused) NOR Excalidraw's
      // scoped `.excalidraw` container handler (the iframe's inner focus is not on that container).
      const focusState = await page.evaluate(() => {
        const a = document.activeElement;
        const tag = a ? a.tagName : null;
        const src = a && a.getAttribute ? (a.getAttribute('src') || '') : '';
        return {
          hostTag: tag,
          isOverlay: tag === 'IFRAME' && src.includes('overlay.html'),
          isToolbar: tag === 'IFRAME' && src.includes('toolbar.html'),
        };
      });
      const innerFocus = frame ? await frame.evaluate(() => {
        const a = document.activeElement;
        if (!a) return null;
        return {
          tag: a.tagName,
          cls: (a.className || '').toString().slice(0, 60),
          onExcalidraw: !!a.closest && !!a.closest('.excalidraw'),
          isExcalidrawContainer: a.classList ? a.classList.contains('excalidraw') : false,
        };
      }).catch(() => null) : null;
      const focusNotOnOverlay = !focusState.isOverlay;
      const inkBefore = await inkBox(frame);            // fresh overlay → no ink yet (expected null)
      // HOTKEY while capturing, WITHOUT focusing the canvas first: arm the rectangle tool.
      await page.keyboard.press('r');
      await page.waitForTimeout(250);
      // DRAW: drag on the canvas. Post-fix the armed rectangle draws a rect (ink appears); pre-fix the
      // tool is still Selection (the 'r' died in the dead zone) so the drag is a rubber-band select that
      // leaves no persistent ink.
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const d = { x1: cx - 80, y1: cy - 40, x2: cx + 80, y2: cy + 40 };
      await page.mouse.move(d.x1, d.y1);
      await page.mouse.down();
      await page.mouse.move((d.x1 + d.x2) / 2, (d.y1 + d.y2) / 2, { steps: 6 });
      await page.mouse.move(d.x2, d.y2, { steps: 6 });
      await page.mouse.up();
      await page.waitForTimeout(250);
      const inkAfter = await inkBox(frame);
      const stillCapturing = (await pointerEventsOf(page)) === 'auto';
      // Post-fix: a rectangle was drawn where there was none. Require a solid pixel count so a transient
      // selection outline can't spoof it (a rubber-band drag over EMPTY canvas leaves nothing selected,
      // so it produces no persistent ink at all).
      const drewWithHotkeyTool = !inkBefore && !!inkAfter && inkAfter.count > 40;
      // Focus (host activeElement / overlay inner activeElement / focusNotOnOverlay) is recorded as
      // EVIDENCE of the dead-zone precondition but is NOT a pass gate: the behavioral outcome
      // (drewWithHotkeyTool) is the regression guard, so the row stays green regardless of the exact
      // resting focus the fix produces (mirrors hotkey-after-release-cycle's activeIsToolbar).
      results['hotkey-while-capturing'] = {
        url: TEST_URL, idleBefore, capturing, peAfterGrab, focusState, innerFocus, focusNotOnOverlay,
        inkBefore, inkAfter, stillCapturing, drewWithHotkeyTool,
        pass: idleBefore && capturing && drewWithHotkeyTool && stillCapturing,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 130000, 'hotkey-while-capturing');
  } catch (e) { results['hotkey-while-capturing'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// ─── Matrix ─────────────────────────────────────────────────────────────────────
function pf(b) { return b === true ? 'PASS' : b === false ? 'FAIL' : '—'; }
function printMatrix() {
  const fc = results['fresh-clickthrough'] || {}, ip = results['idle-passthrough'] || {};
  const ct = results['capture-on-tool'] || {}, cs = results['capture-on-selection'] || {};
  const nf = results['no-flip-mid-drag'] || {}, rg = results['regrab-from-idle'] || {};
  const sh = results['shortcut-hint'] || {}, wf = results['wheel-forward'] || {};
  const mf = results['midstroke-freeze'] || {}, cl = results['canvas-lock'] || {};
  const sf = results['scroll-fidelity'] || {};
  const hk = results['hotkey-from-idle'] || {}, dt = results['dblclick-text'] || {};
  const hrc = results['hotkey-after-release-cycle'] || {};
  const hwc = results['hotkey-while-capturing'] || {};
  const idlePass = ip.reachedIdle && ip.pointerEventsInIdle === 'none' && ip.settledStable && ip.drawingsStillVisible &&
    ip.clickPassedThrough && ip.wheelPassedThrough && ip.textSelectionPassedThrough;
  const rows = {
    'fresh-clickthrough (D2)': fc.freshOverlayIsClickThrough,
    'idle-passthrough (SC1)': idlePass,
    'capture-on-tool (SC2)': ct.capturedOnTool,
    // WR-04 (fix-cycle 5) no-flicker guard folded in: `!== false` keeps legacy aggregate
    // JSON (without the field) from FAILing while a real flicker (wr04NoFlicker===false) fails the row.
    'capture-on-selection (SC2/SC3 dblclick-grab + WR-04 no-flicker on selection hotkey)':
      cs.capturedOnSelection && cs.backToIdleAfterDeselect && cs.wr04NoFlicker !== false,
    'no-flip-mid-drag (Pitfall 1)': nf.heldCaptureMidDrag,
    'regrab-from-idle (SC3, no dead-end)': rg.regrabbedToAuto && rg.captureSustainedOnSelect && rg.releasedToNone,
    'shortcut-hint (MODE-05 copy + no browse-grey)': sh.pass,
    'wheel-forward (ANCH-03 / D1b)': wf.pass,
    'midstroke-freeze (D1b)': mf.pass,
    'canvas-lock (ANCH-03)': cl.pass,
    'scroll-fidelity (06-UAT: smooth-scroll no attenuation)': sf.pass,
    'hotkey-from-idle (fix-cycle 2 Item 1: idle tool hotkeys engage capture, editable ignored)': hk.pass,
    'dblclick-text (fix-cycle 2 Item 2: empty dblclick creates text, host link passes through)': dt.pass,
    'hotkey-after-release-cycle (fix-cycle 3: hotkey works after grab→draw→pill-release focus trap)': hrc.pass,
    'hotkey-while-capturing (fix-cycle 4: hotkey works after pill-grab while capturing + host focus)': hwc.pass,
  };
  console.log('\n### Phase-6 Single-Mode / Canvas-Lock Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const [k, v] of Object.entries(rows)) console.log(`| ${k} | ${pf(v === undefined ? undefined : !!v)} |`);
  // Human-verify rows (NOT Playwright-addressable — see 06-UAT.md). These are NOT
  // failures: they are out of scope for headed automation by project constraint.
  console.log('\n#### Human-verify (NOT Playwright-addressable — see 06-UAT.md)\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const k of [
    'MV3 action popup: two controls only, no Mode row, no Browse',
    'real-SPA pushState re-key: note reappears on original view, no leak',
    'subjective seamless-loop feel: draw -> use page -> draw -> re-grab, zero mode management',
  ]) console.log(`| ${k} | human-verify |`);
  console.log('\n**Note:** idle-passthrough reuses the SAME `pointerEvents:none` that Phase-3 proved PASS for wheel/click/text pass-through on Gmail/Notion; browse is DELETED (D2), so no browse scenario remains.');
}

// ─── Driver ─────────────────────────────────────────────────────────────────────
(async () => {
  if (process.argv[2] === '--report') {
    const dir = process.argv[3];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      try { Object.assign(results, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch {}
    }
    clearTimeout(watchdog); emit(); printMatrix(); process.exit(0);
  }
  const run = {
    'fresh-clickthrough': () => freshClickthroughRow(),
    'idle-passthrough': () => idlePassthroughRow(),
    'capture-on-tool': () => captureOnToolRow(),
    'capture-on-selection': () => captureOnSelectionRow(),
    'no-flip-mid-drag': () => noFlipMidDragRow(),
    'regrab-from-idle': () => regrabFromIdleRow(),
    'shortcut-hint': () => shortcutHintRow(),
    'wheel-forward': () => wheelForwardRow(),
    'midstroke-freeze': () => midstrokeFreezeRow(),
    'canvas-lock': () => canvasLockRow(),
    'scroll-fidelity': () => scrollFidelityRow(),
    'hotkey-from-idle': () => hotkeyFromIdleRow(),
    'dblclick-text': () => dblclickTextRow(),
    'hotkey-after-release-cycle': () => hotkeyAfterReleaseCycleRow(),
    'hotkey-while-capturing': () => hotkeyWhileCapturingRow(),
  };
  if (SCENARIO === 'all') { for (const fn of Object.values(run)) await fn(); }
  else if (run[SCENARIO]) { await run[SCENARIO](); }
  else { results.__error = `unknown scenario '${SCENARIO}' (use: ${Object.keys(run).join(' | ')} | all)`; }
  clearTimeout(watchdog);
  emit();
  if (SCENARIO === 'all') printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
