#!/usr/bin/env node
/**
 * capture-readme-shots.cjs — drive the built MV3 extension in a real (headed)
 * Chromium and capture the product screenshots used by README.md.
 *
 * This reuses the exact launch/toggle path of the chrome-extension-dev validation
 * harness (scripts/overlay-validate.cjs): load the unpacked extension into a
 * persistent context, reach the background service worker, and relay
 * { type: 'TOGGLE_OVERLAY' } to the active tab — i.e. it photographs the same
 * thing the validation matrix asserts.
 *
 * Usage: node scripts/capture-readme-shots.cjs /abs/path/to/.output/chrome-mv3 /abs/out/dir
 */
const path = require('path');
const os = require('os');
const fs = require('fs');

function loadChromium() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    path.join(process.cwd(), 'node_modules', 'playwright'),
    path.join(os.homedir(), '.claude', 'node_modules', 'playwright'),
    'playwright',
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      return require(c).chromium;
    } catch {}
  }
  throw new Error('Playwright not found. Set PLAYWRIGHT_PATH to a playwright package dir.');
}
const chromium = loadChromium();

const EXT = process.argv[2] || path.join(process.cwd(), '.output', 'chrome-mv3');
const OUT = process.argv[3] || path.join(process.cwd(), 'docs', 'screenshots');
fs.mkdirSync(OUT, { recursive: true });

const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const TOOLBAR_SEL = 'iframe[src*="toolbar.html"]';
const MOUNT_SEL = '.excalidraw';

const log = (...a) => console.log('[shots]', ...a);

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-shots-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: { width: 1280, height: 800 },
    args: [
      `--disable-extensions-except=${EXT}`,
      `--load-extension=${EXT}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-gpu',
    ],
    timeout: 30000,
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 12000 });
  const extId = new URL(sw.url()).host;
  return { ctx, sw, extId };
}

const toggle = (sw) =>
  sw.evaluate(async (msg) => {
    let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (!tabs[0]) tabs = await chrome.tabs.query({ active: true });
    await chrome.tabs.sendMessage(tabs[0].id, msg);
  }, TOGGLE_MSG);

// Draw a few freehand strokes + an arrow + a rectangle so the overlay looks like
// real annotation rather than an empty transparent canvas. Works against the
// content frame of the overlay iframe (Excalidraw lives there).
async function sketch(page) {
  const frameEl = await page.$(OVERLAY_SEL);
  const frame = await frameEl.contentFrame();
  await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 });
  // Focus the canvas.
  await frame.click(MOUNT_SEL, { position: { x: 640, y: 400 } });

  // Freedraw (pencil = 'p'): a looping squiggle near a heading.
  await page.keyboard.press('p');
  await page.mouse.move(360, 250);
  await page.mouse.down();
  for (const [dx, dy] of [[20, -10], [25, 20], [25, -25], [30, 15], [25, -10], [20, 18]]) {
    await page.mouse.move(360 + dx * 2, 250 + dy);
    await page.waitForTimeout(12);
  }
  await page.mouse.up();

  // Arrow ('a') pointing at the paragraph.
  await page.keyboard.press('a');
  await page.mouse.move(620, 300);
  await page.mouse.down();
  await page.mouse.move(470, 410, { steps: 8 });
  await page.mouse.up();

  // Rectangle ('r') circling a region.
  await page.keyboard.press('r');
  await page.mouse.move(340, 470);
  await page.mouse.down();
  await page.mouse.move(720, 560, { steps: 8 });
  await page.mouse.up();

  // Text ('t') — a hand-written note.
  await page.keyboard.press('t');
  await page.mouse.click(760, 250);
  await page.keyboard.type('read this!');
  await page.keyboard.press('Escape');

  // Back to selection, then deselect so no drag handles / properties panel show.
  await page.keyboard.press('1');
  await page.keyboard.press('Escape');
  await frame.click(MOUNT_SEL, { position: { x: 1050, y: 650 } });
  await page.waitForTimeout(400);
}

async function main() {
  const { ctx, sw, extId } = await launch();
  log('extension id', extId);
  try {
    // ---- 1) Annotate mode on a permissive page ----
    const page = await ctx.newPage();
    await page.goto('https://example.com', { waitUntil: 'domcontentloaded', timeout: 40000 });
    await page.bringToFront();
    await page.waitForTimeout(1000);
    await toggle(sw);
    await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
    await page.waitForSelector(TOOLBAR_SEL, { timeout: 15000 });
    await sketch(page);
    await page.screenshot({ path: path.join(OUT, '01-annotate-example.png') });
    log('saved 01-annotate-example.png');

    // ---- 2) Browse mode (click-through) — flip via the toolbar button ----
    const tbEl = await page.$(TOOLBAR_SEL);
    const tb = await tbEl.contentFrame();
    await tb.click('button');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(OUT, '02-browse-example.png') });
    log('saved 02-browse-example.png');

    await page.close();

    // ---- 3) Strict-CSP site (GitHub) — overlay still mounts ----
    const gh = await ctx.newPage();
    await gh.goto('https://github.com', { waitUntil: 'domcontentloaded', timeout: 45000 });
    await gh.bringToFront();
    await gh.waitForTimeout(1500);
    await toggle(sw);
    await gh.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
    await gh.waitForSelector(TOOLBAR_SEL, { timeout: 15000 });
    const ghFrame = await (await gh.$(OVERLAY_SEL)).contentFrame();
    await ghFrame.waitForSelector(MOUNT_SEL, { timeout: 15000 });
    await ghFrame.click(MOUNT_SEL, { position: { x: 640, y: 380 } });
    await gh.keyboard.press('p');
    await gh.mouse.move(420, 300);
    await gh.mouse.down();
    for (const [dx, dy] of [[30, -12], [30, 22], [30, -22], [30, 16]]) {
      await gh.mouse.move(420 + dx * 2, 300 + dy);
      await gh.waitForTimeout(12);
    }
    await gh.mouse.up();
    await gh.keyboard.press('1');
    await gh.waitForTimeout(400);
    await gh.screenshot({ path: path.join(OUT, '03-strict-csp-github.png') });
    log('saved 03-strict-csp-github.png');
    await gh.close();

    // NOTE: 04-popup.png and 05-validation-cli.png are produced separately:
    //   - popup-mock.html  → 04 (the real popup can't be screenshotted as a tab:
    //                         the SW rejects GET_TAB_STATE from a tab-origin sender)
    //   - term-shot.cjs    → 05 (renders the real validation-matrix CLI output)
    log('done (product shots 01-03; see popup-mock.html / term-shot.cjs for 04/05)');
  } finally {
    await ctx.close().catch(() => {});
  }
}

main().catch((e) => {
  console.error('[shots] FATAL', e);
  process.exit(1);
});
