#!/usr/bin/env node
/**
 * smart-passthrough-diagnose.cjs — Wave-0 OBSERVATIONAL flap diagnosis (Phase-6 Plan 01, Task 1).
 *
 * Runs against the UNMODIFIED Phase-5 build to capture the live SC1 pointerEvents flap
 * timeline BEFORE any demolition scrambles the source. It is a DIAGNOSTIC, not a gate:
 * it asserts NOTHING and ALWAYS exits 0. Its only job is to record what the overlay
 * iframe's `pointerEvents` actually does across the idle→interact→idle cycle so the
 * artifact `06-FLAP-DIAGNOSIS.md` can name which RESEARCH Pitfall-1 mechanism fired and
 * fix the Phase-6 SC1 regression reference.
 *
 * It MIRRORS smart-passthrough-validate.cjs's scaffolding verbatim (Playwright resolution
 * `loadChromium`, `launch`, `toggle(sw)`, `overlayFrame`, `pointerEventsOf`,
 * `waitPointerEvents`, `overlayOn`, `drawRect`, `reachIdlePassthrough`, `<RESULT_JSON>`
 * plumbing) and modifies NO production source (validation-only).
 *
 * INSTRUMENTATION (RESEARCH Pitfall 1 "Mandatory first step"):
 *   - HOST-page MutationObserver on the overlay iframe element (`iframe[src*="overlay.html"]`),
 *     `attributes` filtered to `style`. Every style mutation records
 *     `{ t: performance.now(), pointerEvents }` into a page-global array. This is the
 *     PRIMARY, always-observable evidence of the auto/none flap — it catches even the
 *     momentary pulses a fixed-cadence poll would miss (mechanism 1).
 *   - Best-effort CAPTURE_INTENT correlation via `page.on('console', ...)`: any content-world
 *     log line is captured. If the isolated-world intent posts are not observable from the
 *     page console (they usually are not — CAPTURE_INTENT crosses via postMessage, not
 *     console), that is recorded as a stated limitation, NOT a failure.
 *   - The idle→interact→idle sequence is exercised TWICE; each transition is polled on a
 *     fixed cadence to sample the settle behavior alongside the mutation record.
 *
 * MECHANISM READING (RESEARCH Pitfall 1, two surviving candidates):
 *   1. "by-design pulse" — `cursorButton==='down'` emits {true}→{false} across an async
 *      postMessage hop; transient 'auto' reads are expected and the state SETTLES back to
 *      'none' after interaction. Signature: oscillation that terminates in 'none'.
 *   2. "unrepairable change-gate desync" — a lost/reordered CAPTURE_INTENT leaves content
 *      stuck at wantsCapture=true forever; the iframe's `lastWantsCaptureRef` gate never
 *      re-posts. Signature: stuck 'auto' that NEVER reaches 'none' after interaction.
 *
 * Usage:
 *   node smart-passthrough-diagnose.cjs /abs/path/to/.output/chrome-mv3
 * Output: `<RESULT_JSON>…</RESULT_JSON>` on stdout AND writes 06-FLAP-DIAGNOSIS.md.
 *
 * No production source is modified — this is a diagnostic harness only.
 */
const path = require('path'); const os = require('os'); const fs = require('fs');

// Resolve Playwright portably: PLAYWRIGHT_PATH env > project node_modules > ~/.claude > global.
function loadChromium() {
  const candidates = [process.env.PLAYWRIGHT_PATH, path.join(process.cwd(), 'node_modules', 'playwright'), path.join(os.homedir(), '.claude', 'node_modules', 'playwright'), 'playwright'].filter(Boolean);
  for (const c of candidates) { try { return require(c).chromium; } catch {} }
  throw new Error('Playwright not found. Install it (bunx playwright install chromium) or set PLAYWRIGHT_PATH to a playwright package dir.');
}
const chromium = loadChromium();

// ─── Override-friendly constants (mirror smart-passthrough-validate.cjs) ──────────
const EXT = process.argv[2] || process.cwd() + '/.output/chrome-mv3';
const TOGGLE_MSG = { type: 'TOGGLE_OVERLAY' };       // background -> content: overlay on/off
const OVERLAY_SEL = 'iframe[src*="overlay.html"]';
const MOUNT_SEL = '.excalidraw';
const TEST_URL = 'https://example.com';
// The diagnosis artifact lives beside the phase plans. Resolved relative to this script
// (.claude/skills/chrome-extension-dev/scripts/ -> repo root) so it is CWD-independent.
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..', '..');
const ARTIFACT = path.join(REPO_ROOT, '.planning', 'phases', '06-seamless-always-on-annotate', '06-FLAP-DIAGNOSIS.md');

// ─── RESULT plumbing (mirror smart-passthrough-validate.cjs) ──────────────────────
const results = { __meta: { ext: EXT, mode: 'headed', kind: 'observational-diagnosis' } };
const emit = () => { console.log('<RESULT_JSON>'); console.log(JSON.stringify(results, null, 2)); console.log('</RESULT_JSON>'); };
const watchdog = setTimeout(() => { results.__watchdog = 'fired'; writeArtifact(); emit(); process.exit(0); }, 300000);
const withTimeout = (p, ms, label) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout:' + label)), ms))]);

async function launch() {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cext-diag-'));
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

// Read the OVERLAY iframe element's current pointerEvents (the click-through switch).
const pointerEventsOf = (page) => page.evaluate((sel) => {
  const ifr = document.querySelector(sel);
  return ifr ? (ifr.style.pointerEvents || getComputedStyle(ifr).pointerEvents) : null;
}, OVERLAY_SEL);

// Poll pointerEventsOf until it equals `want` or attempts run out.
async function waitPointerEvents(page, want, tries = 12, gap = 120) {
  for (let i = 0; i < tries; i++) {
    if ((await pointerEventsOf(page)) === want) return true;
    await page.waitForTimeout(gap);
  }
  return (await pointerEventsOf(page)) === want;
}

// Toggle the overlay on and wait for Excalidraw to mount (mirror validate).
async function overlayOn(ctx, sw, url, consoleSink) {
  const page = await ctx.newPage();
  if (consoleSink) {
    page.on('console', (m) => { try { consoleSink.logs.push({ t: Date.now(), type: m.type(), text: m.text().slice(0, 240) }); } catch {} });
    page.on('pageerror', (e) => { try { consoleSink.logs.push({ t: Date.now(), type: 'pageerror', text: e.message.slice(0, 200) }); } catch {} });
  }
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.bringToFront().catch(() => {});
  await page.waitForTimeout(1000);
  await toggle(sw);
  await page.waitForSelector(OVERLAY_SEL, { timeout: 15000 });
  const frame = await overlayFrame(page);
  if (frame) await frame.waitForSelector(MOUNT_SEL, { timeout: 15000 }).catch(() => {});
  return { page, frame };
}

// Install a host-page MutationObserver on the overlay iframe element's `style` attribute.
// Records every pointerEvents transition (including momentary pulses) into a page global.
async function installStyleObserver(page) {
  await page.evaluate((sel) => {
    const ifr = document.querySelector(sel);
    window.__peTimeline = [];
    const rec = () => {
      const pe = ifr ? (ifr.style.pointerEvents || '') : '';
      const last = window.__peTimeline[window.__peTimeline.length - 1];
      // Record on first sample and on every actual value change (dedupe identical repeats).
      if (!last || last.pointerEvents !== pe) {
        window.__peTimeline.push({ t: Math.round(performance.now()), pointerEvents: pe });
      }
    };
    if (!ifr) return;
    rec(); // initial sample
    const mo = new MutationObserver(() => rec());
    mo.observe(ifr, { attributes: true, attributeFilter: ['style'] });
    window.__peObserver = mo;
  }, OVERLAY_SEL);
}

const readTimeline = (page) => page.evaluate(() => (window.__peTimeline || []).slice());

// Draw a rectangle on the Excalidraw canvas (mirror validate.drawRect). This is the
// "interact" half of the idle→interact→idle cycle.
async function drawRect(page, x1, y1, x2, y2) {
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
}

// One idle→interact→idle round: draw, then poll the settle behaviour on a fixed cadence
// while the MutationObserver records the raw transitions underneath.
async function idleInteractIdleRound(page, box, label) {
  const poll = [];
  const sample = async (tag) => poll.push({ tag, t: Date.now(), pe: await pointerEventsOf(page) });
  await sample(`${label}:before-draw`);
  await drawRect(page, box.x1, box.y1, box.x2, box.y2);
  await sample(`${label}:after-draw`);
  // Belt-and-suspenders deselect, then poll the settle on a fixed cadence (~2s @ 120ms).
  await page.keyboard.press('Escape').catch(() => {});
  const reachedNone = await waitPointerEvents(page, 'none', 16, 120);
  for (let i = 0; i < 6; i++) { await sample(`${label}:settle-${i}`); await page.waitForTimeout(120); }
  return { reachedNone, poll };
}

// ─── Mechanism reading ────────────────────────────────────────────────────────────
function readMechanism(timeline, rounds) {
  const values = timeline.map((r) => r.pointerEvents);
  const sawAuto = values.includes('auto');
  const sawNone = values.includes('none');
  const lastRoundReachedNone = rounds.length ? rounds[rounds.length - 1].reachedNone : false;
  const anyRoundReachedNone = rounds.some((r) => r.reachedNone);
  // Oscillation = more than one auto<->none transition across the recorded timeline.
  let transitions = 0;
  for (let i = 1; i < timeline.length; i++) if (timeline[i].pointerEvents !== timeline[i - 1].pointerEvents) transitions++;

  let mechanism, rationale;
  if (sawAuto && sawNone && anyRoundReachedNone) {
    mechanism = 'mechanism 1 — by-design pulse (settles)';
    rationale = 'The timeline oscillated between \'auto\' and \'none\' but SETTLED to \'none\' after interaction (at least one round reached idle). Transient \'auto\' reads are the expected cursorButton===\'down\' {true}->{false} pulse; no permanent desync observed in this run.';
  } else if (sawAuto && !anyRoundReachedNone) {
    mechanism = 'mechanism 2 — unrepairable change-gate desync (stuck auto)';
    rationale = 'After interaction the overlay never settled to \'none\' in any round — the signature of a lost/reordered CAPTURE_INTENT leaving content stuck at wantsCapture=true, which the iframe\'s lastWantsCaptureRef gate never re-posts.';
  } else if (sawNone && !sawAuto) {
    mechanism = 'inconclusive — only \'none\' observed';
    rationale = 'The overlay was \'none\' throughout the recorded window; the flap window may not have been exercised in this run (observational, non-gating).';
  } else {
    mechanism = 'inconclusive';
    rationale = 'The recorded timeline did not match either canonical signature cleanly; treat as observational context only.';
  }
  return { mechanism, rationale, sawAuto, sawNone, lastRoundReachedNone, anyRoundReachedNone, transitions };
}

// ─── Artifact ──────────────────────────────────────────────────────────────────────
function writeArtifact() {
  const d = results.diagnosis || {};
  const timeline = d.styleTimeline || [];
  const rounds = d.rounds || [];
  const m = d.mechanism || {};
  const consoleLogs = d.consoleLogs || [];
  const captureIntentSeen = consoleLogs.some((l) => /CAPTURE_INTENT|wantsCapture/i.test(l.text || ''));

  const tlRows = timeline.length
    ? timeline.map((r, i) => `| ${i} | ${r.t} | \`${r.pointerEvents || '(empty)'}\` |`).join('\n')
    : '| — | — | (no style mutations recorded) |';

  const roundRows = rounds.length
    ? rounds.map((r, i) => `| ${i + 1} | ${r.reachedNone ? 'yes' : 'no'} | ${(r.poll || []).map((p) => p.pe).join(' → ')} |`).join('\n')
    : '| — | — | (no rounds) |';

  const md = `# 06 — SC1 pointerEvents Flap Diagnosis (Wave-0, observational)

> Generated by \`.claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs\`
> against the **unmodified Phase-5 build** (\`${EXT}\`), BEFORE any Phase-6 demolition.
> This run is **purely observational** — it asserts nothing and always exits 0. Its role
> is to capture the live SC1 flap timeline and name which RESEARCH Pitfall-1 mechanism it
> is consistent with, so the rebuild has a concrete regression reference. It does **not**
> gate the rebuild (the redesign fixes both candidate mechanisms regardless).

## Observed pointerEvents timeline (overlay iframe \`style\` mutations)

Captured via a host-page \`MutationObserver\` on \`${OVERLAY_SEL}\` (\`attributeFilter: ['style']\`).
This catches every transition, including the momentary pulses a fixed-cadence poll misses.

| # | t (ms, page perf clock) | pointerEvents |
|---|-------------------------|---------------|
${tlRows}

Distinct values seen: **auto=${m.sawAuto ? 'yes' : 'no'}**, **none=${m.sawNone ? 'yes' : 'no'}**; total style transitions: **${m.transitions ?? 0}**.

## Idle→interact→idle rounds (fixed-cadence settle poll)

Each round: draw a rectangle (click + \`r\` + drag + \`Escape\`), then poll the overlay's
\`pointerEvents\` for ~2s to observe whether it settles to \`'none'\`.

| Round | reached \`'none'\` after interaction | poll samples (before-draw → settle) |
|-------|--------------------------------------|-------------------------------------|
${roundRows}

## CAPTURE_INTENT correlation (best-effort)

CAPTURE_INTENT crosses the overlay-iframe → content boundary via \`postMessage\`, not the
page console, so it is generally **not** observable from \`page.on('console')\`. This run
captured **${consoleLogs.length}** console/pageerror line(s); a CAPTURE_INTENT/wantsCapture
trace was **${captureIntentSeen ? 'present' : 'NOT observable from the page console (stated limitation, not a failure)'}**.
The style-attribute MutationObserver above is the authoritative, always-observable evidence.

## Which RESEARCH Pitfall-1 mechanism is this consistent with?

**${m.mechanism || 'inconclusive'}**

${m.rationale || ''}

(The two candidates, per 06-RESEARCH.md Pitfall 1: **mechanism 1** = by-design \`cursorButton==='down'\`
pulses — transient \`'auto'\` that settles; **mechanism 2** = unrepairable one-shot change-gate
desync — \`lastWantsCaptureRef\` never re-posts a lost \`{false}\`, leaving \`'auto'\` stuck forever.)

## SC1 regression reference (expected Phase-6 behavior)

After the Phase-6 rebuild (\`capturing = wantsCapture || grabLatch\` + reassert-at-sync-points,
mount grace state deleted), the overlay iframe's \`pointerEvents\` **must settle to \`'none'\` and
stay there once the user is idle** (Selection tool active, nothing selected, no in-progress
draw) — with **no auto/none oscillation** persisting past the interaction that caused it. A
fresh overlay is \`'none'\` at mount (click-through is the resting state, D2). Any lost or
reordered CAPTURE_INTENT must self-heal within one user interaction via the deterministic
reassert points (inbound control message, re-key restore, OVERLAY_READY handshake, and
\`pointerup\`/\`keyup\`), never wedging at \`'auto'\`. This artifact's timeline is the before-state
the SC1 validation row must beat.
`;

  try { fs.mkdirSync(path.dirname(ARTIFACT), { recursive: true }); fs.writeFileSync(ARTIFACT, md); results.__artifactWritten = ARTIFACT; }
  catch (e) { results.__artifactError = e.message; }
}

// ─── Driver ─────────────────────────────────────────────────────────────────────
(async () => {
  let env;
  try {
    env = await launch();
    await withTimeout((async () => {
      const sink = { logs: [] };
      const { page } = await overlayOn(env.ctx, env.sw, TEST_URL, sink);
      await installStyleObserver(page);
      const peAtMount = await pointerEventsOf(page);
      const vw = page.viewportSize() || { width: 1280, height: 720 };
      const cx = Math.round(vw.width / 2), cy = Math.round(vw.height / 2);
      const box = { x1: cx - 70, y1: cy - 35, x2: cx + 70, y2: cy + 35 };

      const rounds = [];
      rounds.push(await idleInteractIdleRound(page, box, 'round1'));
      rounds.push(await idleInteractIdleRound(page, box, 'round2'));

      const styleTimeline = await readTimeline(page);
      const mechanism = readMechanism(styleTimeline, rounds);

      results.diagnosis = {
        url: TEST_URL,
        pointerEventsAtMount: peAtMount,
        styleTimeline,
        rounds,
        consoleLogs: sink.logs,
        mechanism,
      };
    })(), 180000, 'diagnosis');
  } catch (e) {
    results.diagnosis = { ...(results.diagnosis || {}), error: e.message };
  } finally {
    if (env) await env.ctx.close().catch(() => {});
  }
  writeArtifact();
  clearTimeout(watchdog);
  emit();
  // OBSERVATIONAL: always exit 0 — this is a diagnostic, not a gate.
  process.exit(0);
})().catch((e) => { results.__fatal = e.message; try { writeArtifact(); } catch {} clearTimeout(watchdog); emit(); process.exit(0); });
