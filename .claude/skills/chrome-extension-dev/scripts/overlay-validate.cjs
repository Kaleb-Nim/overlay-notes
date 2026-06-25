#!/usr/bin/env node
/**
 * overlay-validate.cjs — Chrome MV3 overlay-extension validation harness.
 *
 * Loads an unpacked MV3 build in a real (headed) Chromium via Playwright, toggles
 * the page overlay through the background service worker, and asserts a validation
 * matrix across a permissive site + a strict-CSP site, online and offline, plus
 * z-index/topmost and keyboard-shortcut scoping.
 *
 * Design notes (learned the hard way):
 *   - Fresh extension context PER scenario: a crash/close in one row never aborts others.
 *   - Plain headed (no --headless=new): most reliable for MV3 service-worker loading.
 *   - Hard watchdog + per-scenario timeouts: the harness can never hang.
 *   - Offline is tested by going offline WITHOUT reload (a reload breaks the host page
 *     and the content script can't inject on a Chrome error page).
 *
 * Usage:  node overlay-validate.cjs /abs/path/to/.output/chrome-mv3
 * Output: <RESULT_JSON>…</RESULT_JSON> then a markdown matrix on stderr-free stdout.
 *
 * Assumptions about the extension under test (Overlay Notes, phase 01):
 *   - Background SW relays { type: 'TOGGLE_OVERLAY' } to the active tab on icon/command.
 *   - Content script injects iframe[src*="overlay.html"] (a web_accessible_resource).
 *   - The overlay iframe mounts Excalidraw (.excalidraw / <canvas>) with self-hosted fonts.
 * Override the toggle message / overlay selector below for other extensions.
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
const SCENARIO = (process.argv[3] || 'all').toLowerCase(); // permissive | github | offline | shortcut | all
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const MOUNT_SEL = '.excalidraw';
const FONT_FAMILIES = ['Excalifont', 'Virgil', 'Assistant'];
const CDN_RE = /(unpkg|jsdelivr|esm\.run|esm\.sh|cdnjs|googleapis|gstatic|fonts\.google)/i;

const results = { __meta: { ext: EXT, mode: 'headed' } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; emit(); printMatrix(); process.exit(0); }, 220000);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-'));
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
function instrument(page) {
  const consoleErrors = [], reqs = [];
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 240)); });
  page.on('pageerror', (e) => consoleErrors.push('pageerror: ' + e.message.slice(0, 200)));
  page.on('requestfinished', async (r) => { try { const resp = await r.response(); reqs.push({ url: r.url(), status: resp ? resp.status() : null }); } catch { reqs.push({ url: r.url(), status: null }); } });
  page.on('requestfailed', (r) => reqs.push({ url: r.url(), status: 'FAILED', failure: (r.failure() || {}).errorText }));
  return { consoleErrors, reqs };
}
async function inspect(page) {
  const frame = await overlayFrame(page);
  let mounted = false, canvas = false, fontLoaded = null;
  if (frame) {
    await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 }).catch(() => {});
    mounted = !!(await frame.$(MOUNT_SEL));
    canvas = !!(await frame.$('canvas'));
    fontLoaded = await frame.evaluate(async (fams) => { for (const f of fams) { try { await document.fonts.load(`20px "${f}"`); if (document.fonts.check(`20px "${f}"`)) return f; } catch {} } return null; }, FONT_FAMILIES).catch(() => null);
  }
  return { frame, mounted, canvas, fontLoaded };
}

async function siteRow(key, url, isGithub) {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const { ctx, sw } = env;
      const page = await ctx.newPage();
      const { consoleErrors, reqs } = instrument(page);
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.bringToFront().catch(() => {});
      await page.evaluate(() => { window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push({ blockedURI: e.blockedURI, directive: e.violatedDirective })); }).catch(() => {});
      await page.waitForTimeout(1200);
      const defaultOff = !(await page.$(OVERLAY_SEL));
      await toggle(sw);
      await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
      const ins = await inspect(page);
      const z = await page.evaluate((sel) => { const ifr = document.querySelector(sel); const el = document.elementFromPoint(Math.floor(innerWidth / 2), Math.floor(innerHeight / 2)); return { z: ifr ? getComputedStyle(ifr).zIndex : null, topIsOverlay: !!(el && (el.tagName === 'IFRAME' || (ifr && ifr.contains(el)))), topTag: el ? el.tagName : null }; }, OVERLAY_SEL).catch(() => ({}));
      const csp = await page.evaluate(() => window.__csp || []).catch(() => []);
      const ourWoff2 = reqs.filter((r) => /\.woff2?(\?|$)/i.test(r.url) && r.url.startsWith('chrome-extension://'));
      const cdnHitsOverlay = reqs.filter((r) => CDN_RE.test(r.url) && !r.url.startsWith('chrome-extension://') && !new RegExp(new URL(url).host.replace(/\./g, '\\.')).test(r.url));
      await toggle(sw); await page.waitForTimeout(700);
      const togglesOff = !(await page.$(OVERLAY_SEL));
      results[key] = { url, defaultOff, overlayAppeared: !!ins.frame, excalidrawMounted: ins.mounted, canvasPresent: ins.canvas, fontLoaded: ins.fontLoaded, togglesOff, zIndex: z.z, topmostIsOverlay: z.topIsOverlay, topTag: z.topTag, consoleErrorCount: consoleErrors.length, consoleErrors: consoleErrors.slice(0, 5), cspViolationCount: csp.length, cspViolations: csp.slice(0, 5), overlayWoff2FromChromeExt: ourWoff2.length, overlayWoff2Sample: ourWoff2.slice(0, 2).map((r) => `${r.status} ${r.url.slice(0, 80)}`), overlayCdnHits: cdnHitsOverlay.map((r) => r.url).slice(0, 5), isGithub };
    })(), 80000, key);
  } catch (e) { results[key] = { error: e.message, url, isGithub }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

async function offlineRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const { ctx, sw } = env;
      const page = await ctx.newPage();
      const { reqs } = instrument(page);
      await page.goto('https://example.com', { waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.bringToFront().catch(() => {});
      await page.waitForTimeout(800);
      await ctx.setOffline(true);
      const mark = reqs.length;
      await toggle(sw);
      await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 }).catch(() => {});
      const ins = await inspect(page);
      const after = reqs.slice(mark);
      const woff2 = after.filter((r) => /\.woff2?(\?|$)/i.test(r.url));
      const failedExternal = after.filter((r) => r.status === 'FAILED' && !r.url.startsWith('chrome-extension://') && !/example\.com/.test(r.url));
      const chromeExt = after.filter((r) => r.url.startsWith('chrome-extension://'));
      await ctx.setOffline(false).catch(() => {});
      results.offline = { overlayAppeared: !!ins.frame, excalidrawMounted: ins.mounted, fontLoaded: ins.fontLoaded, woff2Count: woff2.length, woff2AllChromeExt: woff2.length === 0 ? 'none-fired' : woff2.every((r) => r.url.startsWith('chrome-extension://')), woff2Sample: woff2.slice(0, 2).map((r) => `${r.status} ${r.url.slice(0, 80)}`), chromeExtAssetsLoadedOffline: chromeExt.length, failedExternalCount: failedExternal.length, failedExternal: failedExternal.slice(0, 4).map((r) => `${r.failure || ''} ${r.url.slice(0, 80)}`) };
    })(), 80000, 'offline');
  } catch (e) { results.offline = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

async function shortcutRow() {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const { ctx, sw } = env;
      const page = await ctx.newPage();
      await page.goto('https://example.com', { waitUntil: 'domcontentloaded', timeout: 40000 });
      await page.bringToFront().catch(() => {});
      await page.evaluate(() => { window.__hostKeys = []; window.addEventListener('keydown', (e) => window.__hostKeys.push(e.key), true); const s = document.createElement('div'); s.id = '__sentinel'; s.tabIndex = 0; document.body.appendChild(s); });
      await page.waitForTimeout(800);
      await toggle(sw);
      await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
      const frame = await overlayFrame(page);
      await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 });
      await frame.evaluate(() => { window.__ifrKeys = []; window.addEventListener('keydown', (e) => window.__ifrKeys.push(e.key), true); });
      await frame.click(MOUNT_SEL, { position: { x: 250, y: 250 }, timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(200);
      for (const k of ['r', 'o', 'd', 'a', 't', 'Delete', 'Control+z']) { await page.keyboard.press(k); await page.waitForTimeout(60); }
      await page.waitForTimeout(300);
      const hostKeys = await page.evaluate(() => window.__hostKeys || []);
      const ifrKeys = await frame.evaluate(() => window.__ifrKeys || []);
      const sentinel = await page.evaluate(() => !!document.getElementById('__sentinel'));
      const tool = ['r', 'o', 'd', 'a', 't', 'Delete'];
      results['shortcut-scoping'] = { hostReceivedKeys: hostKeys, hostKeyLeak: tool.some((k) => hostKeys.includes(k)), iframeReceivedToolKeys: tool.some((k) => ifrKeys.includes(k)), iframeReceivedKeys: ifrKeys, hostSentinelIntact: sentinel };
    })(), 80000, 'shortcut');
  } catch (e) { results['shortcut-scoping'] = { error: e.message }; }
  finally { if (env) await env.ctx.close().catch(() => {}); }
}

function pf(b) { return b === true ? 'PASS' : b === false ? 'FAIL' : '—'; }
function printMatrix() {
  const p = results['permissive-online'] || {}, g = results['github-online'] || {}, o = results.offline || {}, s = results['shortcut-scoping'] || {};
  const rowPF = {
    'permissive-online': p.overlayAppeared && p.excalidrawMounted && p.defaultOff && p.togglesOff && p.consoleErrorCount === 0 && p.cspViolationCount === 0 && p.overlayCdnHits && p.overlayCdnHits.length === 0,
    'github-online (A3)': g.overlayAppeared && g.excalidrawMounted && g.cspViolationCount === 0 && g.consoleErrorCount === 0,
    'offline': o.overlayAppeared && o.excalidrawMounted && o.woff2AllChromeExt === true && o.failedExternalCount === 0,
    'z-index/sticky': (p.topmostIsOverlay && p.zIndex === '2147483647') && (g.topmostIsOverlay && g.zIndex === '2147483647'),
    'shortcut-scoping': s.hostKeyLeak === false && s.hostSentinelIntact === true && s.iframeReceivedToolKeys === true,
  };
  console.log('\n### Validation Matrix\n');
  console.log('| Row | Result |');
  console.log('|-----|--------|');
  for (const [k, v] of Object.entries(rowPF)) console.log(`| ${k} | ${pf(!!v)} |`);
}

(async () => {
  // Aggregation mode: `overlay-validate.cjs --report <dir-of-json>` merges per-scenario
  // result files and prints the combined matrix. Used by run-matrix.sh.
  if (process.argv[2] === '--report') {
    const dir = process.argv[3];
    for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.json'))) {
      try { Object.assign(results, JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))); } catch {}
    }
    clearTimeout(watchdog); emit(); printMatrix(); process.exit(0);
  }
  const run = {
    permissive: () => siteRow('permissive-online', 'https://example.com', false),
    github: () => siteRow('github-online', 'https://github.com', true),
    offline: () => offlineRow(),
    shortcut: () => shortcutRow(),
  };
  if (SCENARIO === 'all') { for (const fn of Object.values(run)) await fn(); }
  else if (run[SCENARIO]) { await run[SCENARIO](); }
  else { results.__error = `unknown scenario '${SCENARIO}' (use: permissive|github|offline|shortcut|all)`; }
  clearTimeout(watchdog);
  emit();
  if (SCENARIO === 'all') printMatrix();
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; clearTimeout(watchdog); emit(); process.exit(1); });
