#!/usr/bin/env node
/**
 * smart-passthrough-validate.cjs — Phase-5 smart-passthrough + shortcut-hint validation.
 *
 * Loads the unpacked MV3 build in a real (headed) Chromium via Playwright and proves
 * the Phase-5 success criteria (MODE-04 smart passthrough + MODE-05 shortcut hint)
 * end-to-end against the REAL built extension. It MIRRORS anchor-mode-validate.cjs's
 * scaffolding verbatim where possible (Playwright resolution, persistent context per
 * scenario, toggle(sw), overlayFrame/toolbarFrame/pointerEventsOf/inkBox/drawRect,
 * <RESULT_JSON> + markdown matrix, hard watchdog + per-scenario withTimeout) — no new
 * pattern is invented and NO production source is modified (validation-only).
 *
 * SUB-STATE MODEL (05-01 engine):
 *   annotate effective pointerEvents = forceCapture || wantsCapture ? 'auto' : 'none'.
 *   - overlay-on / setMode('annotate')  -> forceCapture=true -> 'auto' (palette reachable)
 *   - first engagement (tool/selection) -> wantsCapture=true, forceCapture released
 *   - back to Selection + nothing        -> wantsCapture=false -> 'none' (idle-passthrough)
 *   - toolbar button / Alt+Shift+E from idle-passthrough -> forceCapture=true -> 'auto' (re-grab)
 *   browse is ALWAYS 'none' (D2).
 *
 * SCENARIOS (05-RESEARCH Validation Architecture table):
 *   idle-passthrough    (MODE-04) — draw -> deselect to Selection+empty -> assert overlay
 *                                    pointerEvents 'none' while ink stays painted, AND a
 *                                    host click + wheel-scroll + text-selection pass through.
 *   capture-on-tool     (MODE-04) — from idle-passthrough, re-grab (toolbar) then press 'r'
 *                                    -> assert 'auto'.
 *   capture-on-selection(MODE-04) — re-grab, click an existing drawn rect to select it ->
 *                                    assert 'auto' and that it stays 'auto' until deselect.
 *   no-flip-mid-drag    (MODE-04) — partial drag (mouse.down+move, NO up) -> sample mid-drag
 *                                    pointerEvents 'auto'; only after up+deselect can it reach 'none'.
 *   first-frame-grab    (MODE-04) — fresh overlay-on, immediately read pointerEvents (no draw)
 *                                    -> assert 'auto' (palette reachable despite default Selection).
 *   regrab-from-idle    (MODE-04) — reach idle-passthrough, click toolbar -> assert 'auto';
 *                                    then a canvas click selects an existing drawing (capture sustained).
 *   browse-unchanged    (MODE-04) — from an annotate sub-state toggle to browse -> assert 'none';
 *                                    toggle back -> assert it round-trips to annotate ('auto').
 *   shortcut-hint       (MODE-05) — read the toolbar button text + aria-keyshortcuts/aria-label
 *                                    -> assert the platform hint is present (⌥⇧E or Alt+Shift+E),
 *                                    aria-keyshortcuts === 'Alt+Shift+E', and the action+state aria-label.
 *
 * NOT Playwright-addressable -> human-verify (printed in the matrix as 'human-verify',
 * NOT FAIL; see smart-passthrough-UAT.md): the MV3 action popup non-misreport (O7), the
 * main-world history.pushState re-key intent re-derivation (Pitfall 5), the macOS-emulated
 * ⌥⇧E glyph (UA emulation is unreliable), and the subjective re-grab UX / indicator
 * legibility (A4 / O5).
 *
 * Usage:
 *   node smart-passthrough-validate.cjs /abs/path/to/.output/chrome-mv3 [scenario]
 *   scenarios: idle-passthrough | capture-on-tool | capture-on-selection | no-flip-mid-drag |
 *              first-frame-grab | regrab-from-idle | browse-unchanged | shortcut-hint | all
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

// ─── Override-friendly constants (mirror anchor-mode-validate.cjs) ───────────────
const EXT = process.argv[2] || process.cwd() + '/.output/chrome-mv3';
const SCENARIO = (process.argv[3] || 'all').toLowerCase();
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };       // background -> content: overlay on/off
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
// The SECOND, always-interactive toolbar iframe (03-04/03-05). Its pointerEvents is
// 'auto' in BOTH modes AND in idle-passthrough, which is what makes the re-grab/toggle
// reachable while the overlay iframe is 'none'. Its single <button> is the indicator +
// the click-to-toggle / click-to-grab control.
const TOOLBAR_SEL = 'iframe[src*="toolbar.html"]';
const MOUNT_SEL = '.excalidraw';
const TEST_URL = 'https://example.com';

// ─── RESULT plumbing (mirror anchor-mode-validate.cjs) ──────────────────────────
const results = { __meta: { ext: EXT, mode: 'headed', scenario: SCENARIO } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, 480000);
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
// content script flips: 'auto' = capturing / 'none' = idle-passthrough or browse).
const pointerEventsOf = (page) => page.evaluate((sel) => {
  const ifr = document.querySelector(sel);
  return ifr ? (ifr.style.pointerEvents || getComputedStyle(ifr).pointerEvents) : null;
}, OVERLAY_SEL);

// Poll pointerEventsOf until it equals `want` or attempts run out (the onChange ->
// CAPTURE_INTENT -> applyEffective flip is async across the iframe boundary).
async function waitPointerEvents(page, want, tries = 12, gap = 120) {
  for (let i = 0; i < tries; i++) {
    if ((await pointerEventsOf(page)) === want) return true;
    await page.waitForTimeout(gap);
  }
  return (await pointerEventsOf(page)) === want;
}

// Toggle the overlay on and wait for Excalidraw to mount (mirror anchor-mode-validate).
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
// Clicks to focus the canvas, picks the rectangle tool ('r' — handleKeyboardGlobally is
// false, so the canvas must be focused first), drags, then Escape to deselect (selection
// handles would otherwise pollute the ink bbox + keep capture sustained). Returns true if
// ink appeared. This first engagement releases forceCapture (05-01 latch).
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

// From a fresh annotate overlay, draw a rect then settle into idle-passthrough
// (Selection tool + nothing selected -> wantsCapture=false -> 'none'). Returns the
// drawn rect's viewport box (for later re-selection) and whether 'none' was reached.
async function reachIdlePassthrough(page, frame, box) {
  const drewInk = await drawRect(page, frame, box.x1, box.y1, box.x2, box.y2);
  // Belt-and-suspenders: ensure Selection tool + no selection so the engine reports idle.
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(120);
  const idle = await waitPointerEvents(page, 'none');
  return { drewInk, idle };
}

// Click the toolbar <button> (re-grab from idle-passthrough OR toggle). Returns whether
// the toolbar/button was reachable.
async function clickToolbar(page) {
  const tf = await toolbarFrame(page);
  if (!tf) return false;
  await tf.waitForSelector('button', { timeout: 10000 }).catch(() => {});
  await tf.locator('button').click({ timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(250);
  return true;
}

// ─── Scenarios ──────────────────────────────────────────────────────────────────

// idle-passthrough (MODE-04 / Pitfall 6): Selection+empty -> overlay 'none' while ink
// stays painted; a host click + wheel-scroll + text-selection pass through (reuse the
// proven browse-mode pass-through assertions from anchor-mode-validate's browseRow).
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
        drawingsStillVisible, inkAfter,
        clickPassedThrough, textSelectionPassedThrough, wheelPassedThrough,
        scrollBefore, scrollAfter, selectedSample: (selectedText || '').slice(0, 48),
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'idle-passthrough');
  } catch (e) { results['idle-passthrough'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// capture-on-tool (MODE-04): from idle-passthrough, re-grab via the toolbar then pick a
// drawing tool ('r') -> the engine sustains capture ('auto').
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
      // Pick a drawing tool into the now-focused canvas; capture must be sustained.
      await page.mouse.move(cx, cy);
      await page.keyboard.press('r').catch(() => {});
      await page.waitForTimeout(200);
      const peWithTool = await pointerEventsOf(page);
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

// capture-on-selection (MODE-04): re-grab, click an existing drawn rectangle to select it
// -> 'auto' (hasSelection), and it stays 'auto' until deselect (Escape -> back to idle).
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
      await clickToolbar(page);                        // re-grab -> 'auto'
      await waitPointerEvents(page, 'auto');
      // Click the existing rectangle's EDGE to select it (clicking the transparent
      // interior may not hit; the stroke edge is the reliable selection target).
      await page.mouse.click(box.x1 + 2, cy).catch(() => {});
      await page.waitForTimeout(250);
      const peSelected = await pointerEventsOf(page);
      // Deselect -> should return to idle-passthrough.
      await page.keyboard.press('Escape').catch(() => {});
      const backToIdle = await waitPointerEvents(page, 'none');
      const peAfterDeselect = await pointerEventsOf(page);
      results['capture-on-selection'] = {
        url: TEST_URL, reachedIdle: idle, pointerEventsInIdle: peIdle,
        pointerEventsSelected: peSelected, capturedOnSelection: peSelected === 'auto',
        backToIdleAfterDeselect: backToIdle, pointerEventsAfterDeselect: peAfterDeselect,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'capture-on-selection');
  } catch (e) { results['capture-on-selection'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// no-flip-mid-drag (MODE-04 / Pitfall 1): drive a partial drag (mouse.down + move, NO up)
// and sample pointerEvents mid-drag -> MUST stay 'auto'; only after mouse.up + deselect
// can it reach 'none'. This is the cardinal landmine (never flip click-through mid-stroke).
async function noFlipMidDragRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page, frame } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const peStart = await pointerEventsOf(page);    // fresh overlay 'auto' (forceCapture)
      // Focus the canvas + pick rectangle, then start a drag WITHOUT releasing.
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
        url: TEST_URL, pointerEventsStart: peStart, pointerEventsMidDrag: peMidDrag,
        heldCaptureMidDrag: peMidDrag === 'auto',
        pointerEventsAfterRelease: peAfterRelease, reachedNoneAfterRelease: reachedNoneAfter,
        drewInk, consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'no-flip-mid-drag');
  } catch (e) { results['no-flip-mid-drag'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// first-frame-grab (MODE-04 / Pitfall 2): fresh overlay-on, immediately read pointerEvents
// (no draw) -> 'auto' (the forceCapture latch makes the palette reachable despite the
// default Selection+nothing state that would otherwise be idle-passthrough).
async function firstFrameGrabRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      // Read immediately — no draw, no interaction.
      const peImmediate = await pointerEventsOf(page);
      results['first-frame-grab'] = {
        url: TEST_URL, pointerEventsAtOverlayOn: peImmediate,
        paletteReachable: peImmediate === 'auto',
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, 'first-frame-grab');
  } catch (e) { results['first-frame-grab'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// regrab-from-idle (MODE-04 / Pitfall 3): reach idle-passthrough, click the toolbar button
// -> 'auto'; then a canvas click selects an existing drawing (capture sustained — no
// dead-end for editing existing drawings).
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
      // After re-grab, a canvas click selects the existing drawing -> capture sustained.
      await page.mouse.click(box.x1 + 2, cy).catch(() => {});
      await page.waitForTimeout(250);
      const peAfterSelect = await pointerEventsOf(page);
      results['regrab-from-idle'] = {
        url: TEST_URL, reachedIdle: idle, pointerEventsInIdle: peIdle, reGrabbed,
        pointerEventsAfterRegrab: peAfterRegrab, pointerEventsAfterSelect: peAfterSelect,
        regrabbedToAuto: peAfterRegrab === 'auto', captureSustainedOnSelect: peAfterSelect === 'auto',
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 120000, 'regrab-from-idle');
  } catch (e) { results['regrab-from-idle'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// browse-unchanged (MODE-04 / D2): from an annotate sub-state, toggle to browse via the
// toolbar -> 'none'; toggle back -> round-trips to annotate ('auto'). Browse must remain
// the unchanged always-'none' state regardless of the new passthrough engine.
async function browseUnchangedRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = {};
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      const peAnnotate = await pointerEventsOf(page);  // fresh annotate 'auto'
      await clickToolbar(page);                        // annotate(capturing) -> browse
      const reachedBrowse = await waitPointerEvents(page, 'none');
      const peBrowse = await pointerEventsOf(page);
      await clickToolbar(page);                        // browse -> annotate
      const roundTripped = await waitPointerEvents(page, 'auto');
      const peBack = await pointerEventsOf(page);
      results['browse-unchanged'] = {
        url: TEST_URL, pointerEventsAnnotate: peAnnotate,
        reachedBrowse, pointerEventsBrowse: peBrowse, browseIsNone: peBrowse === 'none',
        roundTrippedToAnnotate: roundTripped, pointerEventsBack: peBack,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 110000, 'browse-unchanged');
  } catch (e) { results['browse-unchanged'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// shortcut-hint (MODE-05 / D4): read the toolbar button's text + aria-keyshortcuts +
// aria-label -> assert the platform hint is present (⌥⇧E on this platform OR Alt+Shift+E),
// aria-keyshortcuts === 'Alt+Shift+E' (canonical combo, glyph-independent), and the
// action+state aria-label is present. NOTE: which GLYPH renders on a non-host platform is
// a human-verify item (UA emulation is unreliable) — see smart-passthrough-UAT.md.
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
        return {
          text: btn ? (btn.innerText || btn.textContent || '').trim() : '',
          ariaKeyshortcuts: btn ? (btn.getAttribute('aria-keyshortcuts') || '') : '',
          ariaLabel: btn ? (btn.getAttribute('aria-label') || '') : '',
        };
      });
      const hintPresent = read.text.includes('⌥⇧E') || read.text.includes('Alt+Shift+E');
      const keyshortcutsCanonical = read.ariaKeyshortcuts === 'Alt+Shift+E';
      const ariaLabelMeaningful = /annotate|browse/i.test(read.ariaLabel) &&
        /(switch|grab)/i.test(read.ariaLabel);
      results['shortcut-hint'] = {
        url: TEST_URL, ...read,
        hintPresent, keyshortcutsCanonical, ariaLabelMeaningful,
        pass: hintPresent && keyshortcutsCanonical && ariaLabelMeaningful,
        consoleErrorCount: (sink.consoleErrors || []).length,
      };
    })(), 90000, 'shortcut-hint');
  } catch (e) { results['shortcut-hint'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

// ─── Matrix ─────────────────────────────────────────────────────────────────────
function pf(b) { return b === true ? 'PASS' : b === false ? 'FAIL' : '—'; }
function printMatrix() {
  const ip = results['idle-passthrough'] || {}, ct = results['capture-on-tool'] || {};
  const cs = results['capture-on-selection'] || {}, nf = results['no-flip-mid-drag'] || {};
  const ff = results['first-frame-grab'] || {}, rg = results['regrab-from-idle'] || {};
  const bu = results['browse-unchanged'] || {}, sh = results['shortcut-hint'] || {};
  const idlePass = ip.reachedIdle && ip.pointerEventsInIdle === 'none' && ip.drawingsStillVisible &&
    ip.clickPassedThrough && ip.wheelPassedThrough && ip.textSelectionPassedThrough;
  const rows = {
    'idle-passthrough (MODE-04 / Pitfall 6)': idlePass,
    'capture-on-tool (MODE-04)': ct.capturedOnTool,
    'capture-on-selection (MODE-04)': cs.capturedOnSelection,
    'no-flip-mid-drag (MODE-04 / Pitfall 1)': nf.heldCaptureMidDrag,
    'first-frame-grab (MODE-04 / Pitfall 2)': ff.paletteReachable,
    'regrab-from-idle (MODE-04 / Pitfall 3)': rg.regrabbedToAuto && rg.captureSustainedOnSelect,
    'browse-unchanged (MODE-04 / D2)': bu.browseIsNone && bu.roundTrippedToAnnotate,
    'shortcut-hint (MODE-05 / D4)': sh.pass,
  };
  console.log('\n### Phase-5 Smart-Passthrough / Shortcut-Hint Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const [k, v] of Object.entries(rows)) console.log(`| ${k} | ${pf(v === undefined ? undefined : !!v)} |`);
  // Human-verify rows (NOT Playwright-addressable — see smart-passthrough-UAT.md). These
  // are NOT failures: they are out of scope for headed automation by project constraint.
  console.log('\n#### Human-verify (NOT Playwright-addressable — see smart-passthrough-UAT.md)\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const k of [
    'MV3 popup non-misreport during idle-passthrough (O7)',
    'main-world history.pushState re-key intent re-derivation (Pitfall 5)',
    'macOS-emulated ⌥⇧E glyph rendering (D4)',
    'subjective re-grab UX / indicator legibility (A4 / O5)',
  ]) console.log(`| ${k} | human-verify |`);
  console.log('\n**Note:** idle-passthrough reuses the SAME `pointerEvents:none` that Phase-3 proved PASS for browse wheel/click/text pass-through on Gmail/Notion (Pitfall 6 / A3).');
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
    'idle-passthrough': () => idlePassthroughRow(),
    'capture-on-tool': () => captureOnToolRow(),
    'capture-on-selection': () => captureOnSelectionRow(),
    'no-flip-mid-drag': () => noFlipMidDragRow(),
    'first-frame-grab': () => firstFrameGrabRow(),
    'regrab-from-idle': () => regrabFromIdleRow(),
    'browse-unchanged': () => browseUnchangedRow(),
    'shortcut-hint': () => shortcutHintRow(),
  };
  if (SCENARIO === 'all') { for (const fn of Object.values(run)) await fn(); }
  else if (run[SCENARIO]) { await run[SCENARIO](); }
  else { results.__error = `unknown scenario '${SCENARIO}' (use: ${Object.keys(run).join(' | ')} | all)`; }
  clearTimeout(watchdog);
  emit();
  if (SCENARIO === 'all') printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
