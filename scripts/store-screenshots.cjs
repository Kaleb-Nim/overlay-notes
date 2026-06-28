#!/usr/bin/env node
/**
 * store-screenshots.cjs — capture Chrome Web Store listing screenshots for
 * Overlay Notes by driving the REAL unpacked extension over REAL web pages.
 *
 * Adapted from .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs:
 * same headed-Chromium + --load-extension launch, same TOGGLE_OVERLAY service-
 * worker relay, same overlay.html iframe / .excalidraw mount discovery. Differences:
 *   - navigates to real URLs (no page.route stub) so the notes sit on real content,
 *   - draws a coherent "study note" set (circle + arrow + margin text + underline)
 *     with Excalidraw hotkeys, then captures the 1280x800 viewport as a PNG.
 *
 * Store spec: screenshots must be 1280x800 (or 640x400). We use a 1280x800 viewport
 * and capture the viewport (clip), so the PNGs are exactly 1280x800.
 *
 * Usage:
 *   PLAYWRIGHT_PATH=~/.claude/node_modules/playwright \
 *     node scripts/store-screenshots.cjs [/abs/path/to/.output/chrome-mv3] [outDir]
 */
const path = require('path'); const os = require('os'); const fs = require('fs');

function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_PATH, path.join(process.cwd(), 'node_modules', 'playwright'), path.join(os.homedir(), '.claude', 'node_modules', 'playwright'), 'playwright'].filter(Boolean);
  for (const c of candidates) { try { return require(c).chromium; } catch {} }
  throw new Error('Playwright not found. Set PLAYWRIGHT_PATH to a playwright package dir.');
}
const chromium = loadChromium();

const EXT = process.argv[2] || path.join(process.cwd(), '.output', 'chrome-mv3');
const OUT = process.argv[3] || path.join(process.cwd(), 'store', 'screenshots');
const VIEW = { width: 1280, height: 800 };
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const MOUNT_SEL = '.excalidraw';
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });

// Target pages: clean, banner-light, long-form. (per plan: MDN docs + a dev blog)
const TARGETS = [
  {
    name: '01-mdn-array-map',
    url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map',
    note: 'key method',
    scroll: 0,
  },
  {
    name: '02-blog-useeffect',
    url: 'https://overreacted.io/a-complete-guide-to-useeffect/',
    note: 'main idea',
    scroll: 0,
  },
  {
    name: '03-mdn-functions-guide',
    url: 'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Functions',
    note: 'remember',
    preScroll: 360, // scroll INTO the article first, then draw so notes stay in view
  },
];

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-shot-'));
  const ctx = await chromium.launchPersistentContext(userDataDir, {
    headless: false,
    viewport: VIEW,
    deviceScaleFactor: 1,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', `--window-size=${VIEW.width},${VIEW.height + 140}`],
    timeout: 30000,
  });
  let sw = ctx.serviceWorkers()[0];
  if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 12000 });
  return { ctx, sw, extId: new URL(sw.url()).host };
}

const toggle = (sw) => sw.evaluate(async (msg) => {
  let tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tabs[0]) tabs = await chrome.tabs.query({ active: true });
  await chrome.tabs.sendMessage(tabs[0].id, msg);
}, TOGGLE_MSG);

const overlayFrame = async (page) => { const el = await page.$(OVERLAY_SEL); return el ? el.contentFrame() : null; };

async function overlayOn(page, sw) {
  await toggle(sw);
  await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
  const frame = await overlayFrame(page);
  if (!frame) throw new Error('overlay iframe not found after toggle');
  await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 });
  await sleep(500);
  return frame;
}

// Best-effort cookie/consent dismissal (most targets have none).
async function dismissBanners(page) {
  const labels = [/^accept all/i, /^accept/i, /agree/i, /got it/i, /allow all/i, /i understand/i];
  for (const re of labels) {
    try { const b = page.getByRole('button', { name: re }); if (await b.first().isVisible({ timeout: 600 }).catch(() => false)) { await b.first().click({ timeout: 800 }).catch(() => {}); await sleep(200); } } catch {}
  }
}

// Draw a coherent study-note set on the canvas with Excalidraw hotkeys.
// Coordinates target the central reading column of a 1280x800 doc page.
async function drawStudyNotes(page, frame, noteText) {
  // Focus the canvas (iframe) so the tool hotkeys land in Excalidraw.
  await page.mouse.click(640, 400);
  await sleep(120);

  // 1) Ellipse circling a heading/term near the top of the column.
  await page.keyboard.press('o');
  await sleep(80);
  await page.mouse.move(360, 235); await page.mouse.down();
  await page.mouse.move(700, 300, { steps: 10 }); await page.mouse.up();
  await page.keyboard.press('Escape'); await sleep(100);

  // 2) Margin text note out to the right.
  await page.keyboard.press('t');
  await sleep(80);
  await page.mouse.click(900, 250);
  await sleep(120);
  await page.keyboard.type(noteText, { delay: 18 });
  await page.keyboard.press('Escape'); await sleep(150);

  // 3) Arrow from the margin note to the circled term.
  await page.keyboard.press('a');
  await sleep(80);
  await page.mouse.move(890, 270); await page.mouse.down();
  await page.mouse.move(800, 285, { steps: 4 });
  await page.mouse.move(705, 285, { steps: 6 }); await page.mouse.up();
  await page.keyboard.press('Escape'); await sleep(100);

  // 4) Freehand underline/highlight beneath a sentence lower down.
  await page.keyboard.press('p');
  await sleep(80);
  await page.mouse.move(360, 440); await page.mouse.down();
  for (const [dx, dy] of [[90, 4], [180, -3], [270, 5], [360, -2], [430, 3]]) {
    await page.mouse.move(360 + dx, 440 + dy, { steps: 3 });
  }
  await page.mouse.up();
  await page.keyboard.press('Escape'); await sleep(150);

  // Deselect everything so the capture is clean (no selection boxes).
  await page.mouse.move(640, 700); await page.keyboard.press('Escape');
  await sleep(250);
}

async function run() {
  const { ctx, sw, extId } = await launch();
  const made = [];
  try {
    for (const t of TARGETS) {
      const page = await ctx.newPage();
      await page.setViewportSize(VIEW);
      try {
        await page.goto(t.url, { waitUntil: 'load', timeout: 45000 });
      } catch (e) {
        await page.goto(t.url, { waitUntil: 'domcontentloaded', timeout: 45000 }).catch(() => {});
      }
      await page.bringToFront().catch(() => {});
      await sleep(1200);
      await dismissBanners(page);
      await sleep(400);
      if (t.preScroll) { await page.evaluate((y) => window.scrollBy(0, y), t.preScroll); await sleep(700); }

      const frame = await overlayOn(page, sw);
      await drawStudyNotes(page, frame, t.note);

      if (t.scroll) { await page.mouse.move(640, 400); await page.evaluate((y) => window.scrollBy(0, y), t.scroll); await sleep(700); }

      const file = path.join(OUT, t.name + '.png');
      await page.screenshot({ path: file, clip: { x: 0, y: 0, ...VIEW } });
      const dims = await page.evaluate(() => ({ dpr: window.devicePixelRatio }));
      made.push({ file, url: t.url, dpr: dims.dpr });
      console.log('captured', file, '(dpr', dims.dpr + ')');
      await page.close();
    }
  } catch (e) {
    console.error('FATAL', e && e.message || e);
  } finally {
    await ctx.close().catch(() => {});
  }
  console.log('\nextId:', extId);
  console.log('screenshots:', made.length);
  for (const m of made) console.log(' -', path.basename(m.file));
}

run().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
