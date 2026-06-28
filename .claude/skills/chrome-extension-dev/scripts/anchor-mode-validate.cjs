#!/usr/bin/env node
/**
 * anchor-mode-validate.cjs — Phase-3 anchoring + mode-toggle behavioral validation.
 *
 * Loads the unpacked MV3 build in a real (headed) Chromium via Playwright and proves
 * the four Phase-3 success criteria end-to-end against the REAL built extension:
 *
 *   anchor        (ANCH-01/02) — draw an element, programmatically scroll the host,
 *                                 assert the drawing's VIEWPORT position moved by the
 *                                 same delta (it stayed pinned to its content), and
 *                                 read a coarse long-task / no-jank smoothness signal.
 *   browse-gmail  (MODE-03 / Landmine 1) — on Gmail's real origin, enter browse mode
 *   browse-notion  and assert pointer-events:none lets a click, a wheel-scroll, AND a
 *                                 text-selection pass THROUGH to the host while the
 *                                 drawings stay painted. This settles the single
 *                                 highest-risk item in the phase (the wheel landmine):
 *                                 a wheel-pass-through FAIL is recorded distinctly as
 *                                 the Pitfall-1 trigger.
 *   mode-hotkey-* (MODE-01) — dispatch the Alt+Shift+E combo and assert the overlay
 *                                 mode flips while NO host bubble handler sees the combo
 *                                 (the capture-phase hotkey consumes it — no collision
 *                                 with Gmail/Notion shortcuts). This scenario legitimately
 *                                 focuses a host <input> (the no-host-collision proof).
 *   keyboard-after-draw (MODE-01 / CR-01) — the REAL post-drawing path the old harness
 *                                 masked: draw a stroke so the Excalidraw canvas/iframe
 *                                 takes focus, assert the host activeElement IS the overlay
 *                                 iframe, then press Alt+Shift+E via the real focused path
 *                                 (NOT a host <input> focus, NOT a synthetic host
 *                                 document.dispatchEvent) and assert annotate->browse flips
 *                                 (the overlay iframe forwards REQUEST_MODE_TOGGLE — CR-01).
 *   toolbar-toggle (MODE-01 bidirectional) — click the REAL <button> inside the toolbar
 *                                 iframe (toolbar.html) and assert the overlay mode flips
 *                                 in BOTH directions (annotate->browse AND browse->annotate),
 *                                 proving the toolbar is reachable in browse mode (its iframe
 *                                 pointerEvents is always 'auto').
 *   zoom-anchor   (ANCH-01 zoom / Pitfall 3) — repeat the anchor pin-check at 80 / 100 /
 *                                 150% page zoom; assert no devicePixelRatio drift.
 *   mode-indicator(MODE-02) — assert the indicator on the TOOLBAR iframe button (the
 *                                 in-overlay badge was removed in 03-05) is present and
 *                                 visually distinct (text/glyph) between annotate and browse.
 *
 * HOW IT DRIVES THE EXTENSION (mirrors overlay-validate.cjs verbatim where possible):
 *   - Fresh persistent extension context PER scenario (a crash in one row never aborts
 *     others); plain headed Chromium (most reliable for MV3 service workers).
 *   - Reaches the background service worker to toggle the overlay on:
 *     chrome.tabs.sendMessage(activeTabId, { type: 'TOGGLE_OVERLAY' }).
 *   - The annotate/browse MODE is owned by the content script and toggled by the
 *     capture-phase Alt+Shift+E hotkey (03-01); the harness drives browse mode by
 *     dispatching that exact combo into the host document, NOT by faking SET_MODE.
 *     SET_MODE_MSG below documents the iframe-facing message shape for reference /
 *     override; the content script is the only sender (targetOrigin '*', WR-01).
 *   - Asserts against iframe[src*="overlay.html"] and the .excalidraw mount inside its
 *     content frame; reads drawn ink straight off the (transparent) Excalidraw canvas.
 *   - Hard watchdog + per-scenario withTimeout: the harness can never hang.
 *
 * Anchor measurement: OverlayApp mounts Excalidraw with viewBackgroundColor
 * 'transparent', so every non-transparent canvas pixel is INK. We measure the ink
 * bounding box (in viewport CSS px) before and after a scripted host scroll. Anchored
 * drawings move OPPOSITE the scroll (scroll down by D -> drawing's viewport-Y drops by
 * D), which is exactly the negated-offset updateScene the iframe applies (03-02).
 *
 * Usage:
 *   node anchor-mode-validate.cjs /abs/path/to/.output/chrome-mv3 [scenario]
 *   scenarios: anchor | browse-gmail | browse-notion | mode-hotkey-gmail |
 *              mode-hotkey-notion | keyboard-after-draw | toolbar-toggle |
 *              zoom-anchor | mode-indicator | all   (default: all)
 * Output: <RESULT_JSON>…</RESULT_JSON> then a markdown matrix on stdout.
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

// ─── Override-friendly constants (mirror overlay-validate.cjs) ───────────────────
const EXT = process.argv[2] || process.cwd() + '/.output/chrome-mv3';
const SCENARIO = (process.argv[3] || 'all').toLowerCase();
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };       // background -> content: overlay on/off
const SET_MODE_MSG = { type: 'SET_MODE', mode: 'browse' }; // content -> iframe shape (reference)
const MODE_COMBO = { altKey: true, shiftKey: true, code: 'KeyE' }; // 03-01 capture-phase hotkey
const MODE_COMBO_PRESS = 'Alt+Shift+E';
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
// The SECOND, always-interactive toolbar iframe (03-04/03-05). It hosts the single
// <button> that is BOTH the mode indicator AND the click-to-toggle control. Its
// pointerEvents is 'auto' in BOTH modes (the overlay iframe goes 'none' in browse),
// which is what makes the toggle reachable while browsing.
const TOOLBAR_SEL = 'iframe[src*="toolbar.html"]';
const MOUNT_SEL = '.excalidraw';
// The toolbar button (03-05) renders the literal label 'Annotate' / 'Browse' (the
// in-overlay badge was removed in 03-05, so the indicator now lives on the toolbar).
const INDICATOR_LABELS = { annotate: 'Annotate', browse: 'Browse' };
const SCROLL_DELTA = 320;          // host scroll delta for the anchor pin-check (CSS px)
const ANCHOR_TOL = 22;             // px tolerance on the pin-check (stroke width / AA / rounding)
const GMAIL_URL = 'https://mail.google.com';
const NOTION_URL = 'https://www.notion.so';

// ─── RESULT plumbing (mirror overlay-validate.cjs) ───────────────────────────────
const results = { __meta: { ext: EXT, mode: 'headed', scenario: SCENARIO } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, 480000);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-am-'));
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
// Reach the toolbar iframe's content frame (mirrors overlayFrame). The toolbar lives
// in its own toolbar.html iframe; clicking its <button> posts REQUEST_MODE_TOGGLE to
// the content script, and reading its text/aria-label is the MODE-02 indicator read.
const toolbarFrame = async (page) => { const el = await page.$(TOOLBAR_SEL); return el ? el.contentFrame() : null; };

function instrument(page) {
  const consoleErrors = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 160)));
  return { consoleErrors };
}

// Read the iframe element's current pointerEvents (the click-through switch the
// content script flips: 'auto' = annotate / 'none' = browse).
const pointerEventsOf = (page) => page.evaluate((sel) => {
  const ifr = document.querySelector(sel);
  return ifr ? (ifr.style.pointerEvents || getComputedStyle(ifr).pointerEvents) : null;
}, OVERLAY_SEL);

// Drive the annotate/browse mode by dispatching the REAL Alt+Shift+E combo (03-01's
// capture-phase hotkey owns the transition). We dispatch the combo into the host
// document; the content-script capture listener flips pointerEvents + posts SET_MODE.
// Tries a trusted keyboard press first, falls back to a synthetic keydown, and
// retries until the iframe reaches the requested pointerEvents (max 3 attempts).
async function ensureMode(page, want /* 'annotate' | 'browse' */) {
  const target = want === 'browse' ? 'none' : 'auto';
  for (let i = 0; i < 3; i++) {
    if ((await pointerEventsOf(page)) === target) return true;
    await page.bringToFront().catch(() => {});
    await page.keyboard.press(MODE_COMBO_PRESS).catch(() => {});
    await page.waitForTimeout(150);
    if ((await pointerEventsOf(page)) === target) return true;
    // Fallback: synthetic capture-phase keydown on the host document.
    await page.evaluate((c) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { altKey: c.altKey, shiftKey: c.shiftKey, code: c.code, key: 'E', bubbles: true, cancelable: true }));
    }, MODE_COMBO).catch(() => {});
    await page.waitForTimeout(150);
  }
  return (await pointerEventsOf(page)) === target;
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
    return { minX: Math.round(minX), minY: Math.round(minY), maxX: Math.round(maxX), maxY: Math.round(maxY), cx: Math.round((minX + maxX) / 2), cy: Math.round((minY + maxY) / 2), count };
  });
}

// Draw a rectangle on the Excalidraw canvas at a known viewport box (annotate mode).
// Returns true if ink appeared. Clicks to focus the canvas, picks the rectangle tool
// ('r' — handleKeyboardGlobally is false, so the canvas must be focused first), drags,
// then Escape to deselect (selection handles would otherwise pollute the ink bbox).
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

// Make the host page tall + record a long-task counter for the no-jank read.
async function makeTallAndInstrumentJank(page) {
  await page.evaluate(() => {
    const spacer = document.createElement('div');
    spacer.id = '__am_spacer';
    spacer.style.cssText = 'height:6000px;width:1px;position:absolute;top:0;left:0;pointer-events:none;';
    document.body.appendChild(spacer);
    window.__longTasks = 0;
    try {
      const po = new PerformanceObserver((list) => { window.__longTasks += list.getEntries().length; });
      po.observe({ entryTypes: ['longtask'] });
      window.__longTaskObs = po;
    } catch { window.__longTasks = 'unsupported'; }
  });
}

// ─── Scenarios ───────────────────────────────────────────────────────────────────

// anchor (ANCH-01/02): draw -> scroll host by SCROLL_DELTA -> assert the drawing's
// viewport bbox moved UP by the same delta (pinned to content) + read long-task count.
async function anchorRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, 'https://example.com', sink);
      await makeTallAndInstrumentJank(page);
      await ensureMode(page, 'annotate');
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const drew = await drawRect(page, frame, cx - 80, cy - 40, cx + 80, cy + 40);
      const before = await inkBox(frame);
      // Cap the scroll so the (content-anchored) drawing stays fully ON-SCREEN after it
      // moves up by ~delta — a clipped bbox would skew the measured centroid.
      const delta = before ? Math.max(60, Math.min(SCROLL_DELTA, before.minY - 60)) : SCROLL_DELTA;
      // Scripted scroll: drive the real host scroll bridge (passive listener -> rAF ->
      // SCROLL_SYNC -> iframe negated-offset updateScene). Several wheel steps first to
      // also exercise the per-frame coalescer for the long-task read, then settle exactly.
      for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, delta / 8); await page.waitForTimeout(30); }
      await page.evaluate((d) => window.scrollTo(0, d), delta);
      await page.waitForTimeout(400);
      const scrollY = await page.evaluate(() => window.scrollY);
      const after = await inkBox(frame);
      const longTasks = await page.evaluate(() => window.__longTasks);
      let movedBy = null, pinned = null;
      if (before && after) { movedBy = after.cy - before.cy; pinned = Math.abs(movedBy - (-scrollY)) <= ANCHOR_TOL; }
      results.anchor = {
        url: 'https://example.com', drewInk: drew, scrolledBy: scrollY,
        inkBefore: before, inkAfter: after,
        expectedViewportDeltaY: -scrollY, actualViewportDeltaY: movedBy,
        pinnedToContent: pinned, anchorTolerancePx: ANCHOR_TOL,
        longTaskCount: longTasks, consoleErrorCount: (sink.consoleErrors || []).length,
        consoleErrors: (sink.consoleErrors || []).slice(0, 5),
      };
    })(), 110000, 'anchor');
  } catch (e) { results.anchor = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// browse-* (MODE-03 / Landmine 1): on a real shortcut-heavy origin, draw, enter browse
// mode, then assert click + wheel + text-selection all pass THROUGH the overlay to the
// host while the drawing stays painted. Host sentinels are injected into the host doc so
// the test is deterministic regardless of the live site's markup, while still running on
// the real origin (real CSP / real cross-process iframe).
async function browseRow(key, url) {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, url, sink);
      await ensureMode(page, 'annotate');
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const drewInk = await drawRect(page, frame, cx - 70, cy - 35, cx + 70, cy + 35);

      // Inject host sentinels UNDER the overlay (tall page for wheel; a click target and
      // selectable text near the overlay center).
      await page.evaluate((c) => {
        const spacer = document.createElement('div');
        spacer.style.cssText = 'height:6000px;width:1px;position:absolute;top:0;left:0;';
        document.body.appendChild(spacer);
        window.__amClicked = false;
        const btn = document.createElement('button');
        btn.id = '__am_btn'; btn.textContent = 'host-target';
        btn.style.cssText = `position:fixed;left:${c.cx - 60}px;top:${c.cy + 70}px;width:120px;height:36px;z-index:1;`;
        btn.addEventListener('click', () => { window.__amClicked = true; });
        document.body.appendChild(btn);
        const p = document.createElement('p');
        p.id = '__am_text';
        p.textContent = 'SELECT_THIS_HOST_TEXT_PASSTHROUGH_SENTINEL';
        p.style.cssText = `position:fixed;left:${c.cx - 160}px;top:${c.cy - 90}px;width:320px;font-size:18px;z-index:1;`;
        document.body.appendChild(p);
        window.getSelection().removeAllRanges();
      }, { cx, cy });

      // Enter BROWSE mode via the real hotkey.
      const enteredBrowse = await ensureMode(page, 'browse');
      const peBrowse = await pointerEventsOf(page);

      // (d) drawings still visible — measured FIRST, immediately after entering browse,
      // BEFORE the wheel test scrolls the page (the drawing is anchored to content, so a
      // wheel-scroll correctly carries it off-screen; measuring after the scroll would
      // falsely read "gone"). The button/text sentinels are position:fixed, so they stay
      // put regardless of scroll and can be exercised in any order.
      const inkAfter = await inkBox(frame);
      const drawingsStillVisible = !!inkAfter;

      // (a) CLICK pass-through: click over the overlay region onto the host button.
      await page.mouse.click(cx, cy + 88).catch(() => {});
      await page.waitForTimeout(120);
      const clickPassedThrough = await page.evaluate(() => window.__amClicked === true);

      // (c) TEXT-SELECTION pass-through: drag-select host text under the overlay. The
      // criterion (per plan) is a NON-EMPTY host selection through the overlay — the drag
      // need not span the whole node.
      const tBox = await page.evaluate(() => { const el = document.getElementById('__am_text'); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top + r.height / 2, x2: r.right }; });
      await page.mouse.move(tBox.x + 2, tBox.y);
      await page.mouse.down();
      await page.mouse.move(tBox.x2 - 2, tBox.y, { steps: 12 });
      await page.mouse.up();
      await page.waitForTimeout(150);
      const selectedText = await page.evaluate(() => (window.getSelection ? window.getSelection().toString() : ''));
      const textSelectionPassedThrough = !!selectedText && selectedText.replace(/\s/g, '').length >= 5 && selectedText.includes('SELECT_THIS_HOST_TEXT');

      // (b) WHEEL pass-through (THE landmine) — LAST, because it scrolls the host: wheel
      // with the cursor over the overlay; pointer-events:none must let the host scroll.
      const scrollBefore = await page.evaluate(() => window.scrollY);
      await page.mouse.move(cx, cy);
      for (let i = 0; i < 6; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(30); }
      await page.waitForTimeout(250);
      const scrollAfter = await page.evaluate(() => window.scrollY);
      const wheelPassedThrough = scrollAfter > scrollBefore;

      results[key] = {
        url, drewInk, enteredBrowse, pointerEventsInBrowse: peBrowse,
        clickPassedThrough, wheelPassedThrough, scrollBefore, scrollAfter,
        textSelectionPassedThrough, selectedSample: (selectedText || '').slice(0, 48),
        drawingsStillVisible, inkAfter,
        // Landmine-1 trigger flag: true ONLY when wheel pass-through fails in browse mode.
        landmine1_wheelPassThroughFAILED: enteredBrowse && peBrowse === 'none' && !wheelPassedThrough,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, key);
  } catch (e) { results[key] = { error: e.message, url }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// mode-hotkey-* (MODE-01): assert Alt+Shift+E flips the mode AND no host bubble handler
// sees the combo (the capture-phase hotkey stopPropagation()s it -> no collision with
// the host's own shortcuts). Host sentinel = a bubble-phase keydown counter on window.
async function hotkeyRow(key, url) {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, url, sink);
      await ensureMode(page, 'annotate');
      await page.evaluate(() => {
        window.__hostCombo = 0;     // bubble-phase: where host app shortcuts typically bind
        window.__hostAnyKeys = [];
        const h = (e) => { window.__hostAnyKeys.push(e.code); if (e.altKey && e.shiftKey && e.code === 'KeyE') window.__hostCombo++; };
        window.addEventListener('keydown', h, false);
        // Focusable host sentinel (a real input) so the combo flows host-capture ->
        // our document-capture (which stops it) -> never reaches input/bubble.
        const inp = document.createElement('input');
        inp.id = '__am_input'; inp.style.cssText = 'position:fixed;left:8px;top:8px;z-index:1;';
        document.body.appendChild(inp); inp.focus();
      });
      const peBefore = await pointerEventsOf(page);
      await page.bringToFront().catch(() => {});
      await page.keyboard.press(MODE_COMBO_PRESS).catch(() => {});
      await page.waitForTimeout(200);
      const peAfter = await pointerEventsOf(page);
      const hostCombo = await page.evaluate(() => window.__hostCombo);
      const modeFlipped = peBefore !== peAfter && (peAfter === 'none' || peAfter === 'auto');
      results[key] = {
        url, pointerEventsBefore: peBefore, pointerEventsAfter: peAfter,
        modeFlipped, hostBubbleSawCombo: hostCombo, noHostCollision: hostCombo === 0,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, key);
  } catch (e) { results[key] = { error: e.message, url }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// keyboard-after-draw (MODE-01 / CR-01): drive the REAL post-drawing canvas-focused
// path the old harness masked. Draw a stroke (drawRect clicks into the canvas, so focus
// lands inside the overlay iframe), assert the host activeElement IS the overlay iframe,
// then press Alt+Shift+E via the real focused path — `page.keyboard.press` delivers the
// keydown to the focused iframe document, where OverlayApp's capture-phase forwarder
// posts REQUEST_MODE_TOGGLE to the content script (CR-01 fix). Assert pointerEvents flips
// 'auto' -> 'none'. CRITICAL: this scenario must NOT focus a host <input> and must NOT
// call host document.dispatchEvent — those bypass canvas focus and are exactly how the
// old harness masked CR-01. A regression of CR-01 makes this FAIL (mode stays annotate).
async function postDrawKeyboardToggleRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, 'https://example.com', sink);
      // Overlay-on starts in annotate (pointerEvents:'auto'); confirm without any
      // synthetic dispatch (do NOT use the ensureMode host-dispatch fallback here).
      const peStart = await pointerEventsOf(page);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      // Draw a stroke — drawRect clicks into the canvas first, so the Excalidraw
      // canvas (inside the overlay iframe) takes focus, exactly like a real user.
      const drewInk = await drawRect(page, frame, cx - 80, cy - 40, cx + 80, cy + 40);
      // Assert focus actually landed in the overlay iframe (the precondition CR-01
      // is about: a keydown now originates INSIDE the iframe document).
      const active = await page.evaluate(() => {
        const el = document.activeElement;
        return el ? { tag: el.tagName, src: el.getAttribute ? (el.getAttribute('src') || '') : '' } : { tag: null, src: '' };
      });
      const activeElementWasOverlayIframe = active.tag === 'IFRAME' && active.src.includes('overlay.html');
      const pointerEventsBefore = await pointerEventsOf(page);
      // REAL focused path: CDP delivers this to the focused iframe — NO host <input>
      // focus, NO host document.dispatchEvent (the masked path is deliberately absent).
      await page.bringToFront().catch(() => {});
      await page.keyboard.press(MODE_COMBO_PRESS).catch(() => {});
      await page.waitForTimeout(250);
      const pointerEventsAfter = await pointerEventsOf(page);
      results['keyboard-after-draw'] = {
        url: 'https://example.com', drewInk, pointerEventsAtOverlayOn: peStart,
        activeElement: active, activeElementWasOverlayIframe,
        pointerEventsBefore, pointerEventsAfter,
        // The gap-closure verdict: the mode flipped annotate->browse AFTER the canvas
        // took focus, driven by the real focused-canvas keyboard path (CR-01 closed).
        toggledAfterCanvasFocus: pointerEventsBefore === 'auto' && pointerEventsAfter === 'none',
        consoleErrorCount: (sink.consoleErrors || []).length,
        consoleErrors: (sink.consoleErrors || []).slice(0, 5),
      };
    })(), 110000, 'keyboard-after-draw');
  } catch (e) { results['keyboard-after-draw'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// toolbar-toggle (MODE-01 bidirectional): click the REAL <button> inside the toolbar
// iframe and assert the OVERLAY iframe's mode flips in BOTH directions. The toolbar
// iframe's pointerEvents is 'auto' in both modes, so the SECOND click (while the overlay
// is pointerEvents:'none' in browse) must still reach the button — proving the toggle is
// reachable in browse mode. A regression (toolbar unreachable / not wired) FAILS this.
async function toolbarClickToggleRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, 'https://example.com', sink);
      const tf = await toolbarFrame(page);
      const reachedToolbar = !!tf;
      let pe0 = null, peAfterClick1 = null, peAfterClick2 = null;
      if (tf) {
        await tf.waitForSelector('button', { timeout: 10000 }).catch(() => {});
        pe0 = await pointerEventsOf(page);
        // Click 1: annotate -> browse (real DOM click posts REQUEST_MODE_TOGGLE).
        await tf.locator('button').click({ timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(250);
        peAfterClick1 = await pointerEventsOf(page);
        // Click 2: browse -> annotate. The overlay is now pointerEvents:'none', but the
        // toolbar iframe stays 'auto', so this click still lands — the bidirectional proof.
        await tf.locator('button').click({ timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(250);
        peAfterClick2 = await pointerEventsOf(page);
      }
      const annotateToBrowse = pe0 === 'auto' && peAfterClick1 === 'none';
      const browseToAnnotate = peAfterClick1 === 'none' && peAfterClick2 === 'auto';
      results['toolbar-toggle'] = {
        url: 'https://example.com', reachedToolbar,
        pe0, peAfterClick1, peAfterClick2,
        annotateToBrowse, browseToAnnotate,
        bidirectional: annotateToBrowse && browseToAnnotate,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 110000, 'toolbar-toggle');
  } catch (e) { results['toolbar-toggle'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// zoom-anchor (ANCH-01 zoom / Pitfall 3): repeat the pin-check at 80/100/150% page zoom.
// CSS `zoom` on the host root is the scriptable proxy for Ctrl+/- page zoom (both scale
// layout in CSS px and feed the same CSS-px window.scrollY the bridge reads — there is
// no devicePixelRatio factor in the anchor math, so a correct anchor is zoom-invariant).
async function zoomAnchorRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, 'https://example.com', sink);
      await page.evaluate(() => { const s = document.createElement('div'); s.style.cssText = 'height:6000px;width:1px;position:absolute;top:0;left:0;'; document.body.appendChild(s); });
      await ensureMode(page, 'annotate');
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const perZoom = {};
      for (const z of [0.8, 1.0, 1.5]) {
        await page.evaluate((zz) => { window.scrollTo(0, 0); document.documentElement.style.zoom = String(zz); }, z);
        await page.waitForTimeout(250);
        // Redraw fresh for this zoom level (Ctrl+z clears so each level is independent).
        await page.keyboard.press('Control+a').catch(() => {});
        await page.keyboard.press('Delete').catch(() => {});
        await page.waitForTimeout(120);
        await drawRect(page, frame, cx - 70, cy - 35, cx + 70, cy + 35);
        const before = await inkBox(frame);
        // Choose a scroll delta that keeps the (content-anchored) drawing ON-SCREEN after
        // the scroll: it moves UP by ~delta, so cap delta below the drawing's top so the
        // post-scroll bbox stays measurable at every zoom (the host zoom maps the click to
        // a different on-canvas position, so derive the delta from the measured position).
        const wantDelta = before ? Math.max(60, Math.min(SCROLL_DELTA, before.minY - 60)) : SCROLL_DELTA;
        await page.evaluate((d) => window.scrollTo(0, d), wantDelta);
        await page.waitForTimeout(350);
        const scrollY = await page.evaluate(() => window.scrollY);
        const after = await inkBox(frame);
        let movedBy = null, pinned = null;
        if (before && after) { movedBy = after.cy - before.cy; pinned = Math.abs(movedBy - (-scrollY)) <= ANCHOR_TOL * Math.max(1, z); }
        perZoom[`zoom_${z}`] = { scrolledBy: scrollY, expectedDeltaY: -scrollY, actualDeltaY: movedBy, pinned, before, after };
      }
      await page.evaluate(() => { document.documentElement.style.zoom = '1'; });
      const allPinned = Object.values(perZoom).every((r) => r.pinned === true);
      results['zoom-anchor'] = { url: 'https://example.com', allZoomsPinned: allPinned, perZoom, consoleErrorCount: (sink.consoleErrors || []).length };
    })(), 140000, 'zoom-anchor');
  } catch (e) { results['zoom-anchor'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// mode-indicator (MODE-02): assert the TOOLBAR iframe button shows 'Annotate' in annotate
// mode and 'Browse' in browse mode (present + visually distinct in BOTH modes). The badge
// inside the overlay iframe was removed in 03-05, so the indicator now lives on the toolbar
// button (its visible text + aria-label). The mode is switched via the REAL toolbar click
// (not the masked host dispatch), so this row also re-exercises the live SET_MODE sync.
async function indicatorRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, 'https://example.com', sink);
      const tf = await toolbarFrame(page);
      if (!tf) { results['mode-indicator'] = { url: 'https://example.com', error: 'toolbar iframe not found', distinct: false }; return; }
      await tf.waitForSelector('button', { timeout: 10000 }).catch(() => {});
      // Read the indicator off the toolbar button: its visible text AND its action+state
      // aria-label both encode the current mode.
      const readBadge = async () => tf.evaluate((labels) => {
        const btn = document.querySelector('button');
        const txt = btn ? (btn.innerText || btn.textContent || '') : '';
        const aria = btn ? (btn.getAttribute('aria-label') || '') : '';
        return {
          hasAnnotate: txt.includes(labels.annotate),
          hasBrowse: txt.includes(labels.browse),
          ariaLabel: aria, text: txt.trim(),
        };
      }, INDICATOR_LABELS);
      await page.waitForTimeout(150);
      const annotate = await readBadge();
      // Flip to browse via the real toolbar click (REQUEST_MODE_TOGGLE -> SET_MODE sync).
      await tf.locator('button').click({ timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(250);
      const browse = await readBadge();
      results['mode-indicator'] = {
        url: 'https://example.com', source: 'toolbar.html button',
        annotateBadge: annotate, browseBadge: browse,
        presentInAnnotate: annotate.hasAnnotate && !annotate.hasBrowse,
        presentInBrowse: browse.hasBrowse && !browse.hasAnnotate,
        distinct: (annotate.hasAnnotate && !annotate.hasBrowse) && (browse.hasBrowse && !browse.hasAnnotate),
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, 'mode-indicator');
  } catch (e) { results['mode-indicator'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// ─── Matrix ──────────────────────────────────────────────────────────────────────
function pf(b) { return b === true ? 'PASS' : b === false ? 'FAIL' : '—'; }
function printMatrix() {
  const a = results.anchor || {}, bg = results['browse-gmail'] || {}, bn = results['browse-notion'] || {};
  const hg = results['mode-hotkey-gmail'] || {}, hn = results['mode-hotkey-notion'] || {};
  const kad = results['keyboard-after-draw'] || {}, tt = results['toolbar-toggle'] || {};
  const z = results['zoom-anchor'] || {}, mi = results['mode-indicator'] || {};
  const browsePF = (b) => b.enteredBrowse && b.clickPassedThrough && b.wheelPassedThrough && b.textSelectionPassedThrough && b.drawingsStillVisible;
  const rows = {
    'anchor (ANCH-01 pin)': a.pinnedToContent,
    'anchor no-jank (longtask)': typeof a.longTaskCount === 'number' ? a.longTaskCount <= 3 : undefined,
    'browse-gmail passthrough (MODE-03)': browsePF(bg),
    'browse-notion passthrough (MODE-03)': browsePF(bn),
    'wheel-passthrough / Landmine-1': (bg.wheelPassedThrough && bn.wheelPassedThrough),
    'mode-hotkey gmail no-collision (MODE-01)': hg.modeFlipped && hg.noHostCollision,
    'mode-hotkey notion no-collision (MODE-01)': hn.modeFlipped && hn.noHostCollision,
    'keyboard-after-draw (CR-01 / MODE-01)': kad.toggledAfterCanvasFocus,
    'toolbar-toggle bidirectional (MODE-01)': tt.bidirectional,
    'zoom-anchor 80/100/150% (ANCH-01)': z.allZoomsPinned,
    'mode-indicator distinct (MODE-02, toolbar)': mi.distinct,
  };
  console.log('\n### Phase-3 Anchor / Mode Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const [k, v] of Object.entries(rows)) console.log(`| ${k} | ${pf(v === undefined ? undefined : !!v)} |`);
  // Landmine-1 verdict callout.
  const wheelOk = bg.wheelPassedThrough && bn.wheelPassedThrough;
  console.log(`\n**Landmine-1 (wheel pass-through):** ${wheelOk === true ? 'PASS — default pointer-events:none confirmed; no Pitfall-1 fallback needed.' : 'NOT-CONFIRMED — inspect browse-* rows (env-blocked or FAIL → apply RESEARCH Pitfall-1 fallback).'}`);
}

// ─── Driver ──────────────────────────────────────────────────────────────────────
(async () => {
  if (process.argv[2] === '--report') {
    const dir = process.argv[3];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      try { Object.assign(results, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch {}
    }
    clearTimeout(watchdog); emit(); printMatrix(); process.exit(0);
  }
  const run = {
    anchor: () => anchorRow(),
    'browse-gmail': () => browseRow('browse-gmail', GMAIL_URL),
    'browse-notion': () => browseRow('browse-notion', NOTION_URL),
    'mode-hotkey-gmail': () => hotkeyRow('mode-hotkey-gmail', GMAIL_URL),
    'mode-hotkey-notion': () => hotkeyRow('mode-hotkey-notion', NOTION_URL),
    'keyboard-after-draw': () => postDrawKeyboardToggleRow(),
    'toolbar-toggle': () => toolbarClickToggleRow(),
    'zoom-anchor': () => zoomAnchorRow(),
    'mode-indicator': () => indicatorRow(),
  };
  if (SCENARIO === 'all') { for (const fn of Object.values(run)) await fn(); }
  else if (run[SCENARIO]) { await run[SCENARIO](); }
  else { results.__error = `unknown scenario '${SCENARIO}' (use: ${Object.keys(run).join(' | ')} | all)`; }
  clearTimeout(watchdog);
  emit();
  if (SCENARIO === 'all') printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
