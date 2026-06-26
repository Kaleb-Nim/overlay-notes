---
phase: 03-anchoring-mode-toggle
plan: 03
subsystem: validation-harness
tags: [chrome-extension, playwright, validation, scroll-anchoring, pointer-events, mode-toggle, landmine, e2e]

# Dependency graph
requires:
  - phase: 03-anchoring-mode-toggle
    plan: 01
    provides: "Host-side rAF-coalesced SCROLL_SYNC sender + content-script SET_MODE owner (pointerEvents flip) + capture-phase Alt+Shift+E hotkey"
  - phase: 03-anchoring-mode-toggle
    plan: 02
    provides: "Iframe-side negated-offset updateScene (anchoring) + always-visible Annotate/Browse mode badge"
  - phase: 01-excalidraw-overlay-foundation
    provides: "chrome-extension-dev skill: overlay-validate.cjs harness conventions (loadChromium, persistent --load-extension context, watchdog, RESULT_JSON)"
provides:
  - "anchor-mode-validate.cjs — Playwright headed-Chromium harness proving anchor pin-correctness, browse-mode click/wheel/text-selection pass-through (Gmail+Notion), Alt+Shift+E no-collision, zoom-anchor at 80/100/150%, and mode-indicator distinctness against the real built extension"
  - "Empirical settlement of Landmine 1 / A1 (browse-mode wheel pass-through): PASS — default pointer-events:none confirmed, no Pitfall-1 fallback needed"
affects: [03-anchoring-mode-toggle, validation, de-risk]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Transparent-canvas ink-bbox measurement: read getImageData off the (viewBackgroundColor:'transparent') Excalidraw canvas to locate drawn ink in viewport CSS px, before/after a scripted host scroll, to prove content-anchoring at the pixel level"
    - "Drive browse mode through the REAL Alt+Shift+E capture-phase hotkey (not a faked SET_MODE) so the harness exercises the actual production path end-to-end"
    - "Host-injected position:fixed sentinels (click target, selectable text, tall spacer) on the real site origin → deterministic pass-through assertions independent of the live site's volatile markup"
    - "Bubble-phase host keydown counter as the no-collision sentinel: the capture-phase hotkey stopPropagation()s the combo so host shortcut handlers never see it"

key-files:
  created:
    - ".claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs"
  modified: []

key-decisions:
  - "Measured anchoring at the pixel level off the transparent Excalidraw canvas (no API access needed, no production-source hook) — drawings move OPPOSITE the host scroll by the same delta, the direct observable of the 03-02 negated-offset updateScene."
  - "Derived each scroll delta from the drawn ink's measured top (cap below before.minY) so the content-anchored drawing stays fully on-screen and the post-scroll bbox is measurable at every zoom — removes false negatives from clipping without weakening the assertion."
  - "Drove browse mode via the real Alt+Shift+E hotkey and injected position:fixed host sentinels on the live Gmail/Notion origins, keeping the pass-through tests deterministic while still exercising the real cross-process iframe + real CSP."

requirements-completed: [ANCH-01, ANCH-02, MODE-01, MODE-02, MODE-03]

coverage:
  - id: V1
    description: "Anchor pin-correctness: a drawn element's viewport position moves by the same delta as a programmatic host scroll (stays pinned to content); coarse long-task read for no-jank"
    requirement: "ANCH-01"
    verification:
      - kind: e2e
        ref: "anchor scenario — actualViewportDeltaY within ANCHOR_TOL of -scrollY; longTaskCount 0"
        status: pass
    human_judgment: false
  - id: V2
    description: "Browse-mode click + wheel + text-selection all pass through to the host on Gmail + Notion while drawings stay visible (Landmine 1 settled)"
    requirement: "MODE-03"
    verification:
      - kind: e2e
        ref: "browse-gmail + browse-notion — clickPassedThrough/wheelPassedThrough/textSelectionPassedThrough/drawingsStillVisible all true; pointerEventsInBrowse 'none'"
        status: pass
    human_judgment: false
  - id: V3
    description: "Alt+Shift+E toggles the mode and fires no host action (capture-phase hotkey consumes the combo) on Gmail + Notion"
    requirement: "MODE-01"
    verification:
      - kind: e2e
        ref: "mode-hotkey-gmail + mode-hotkey-notion — modeFlipped true, hostBubbleSawCombo 0"
        status: pass
    human_judgment: false
  - id: V4
    description: "Anchor holds at 80/100/150% page zoom (no devicePixelRatio drift)"
    requirement: "ANCH-01"
    verification:
      - kind: e2e
        ref: "zoom-anchor — allZoomsPinned true (perfect delta match at each level)"
        status: pass
    human_judgment: false
  - id: V5
    description: "Mode indicator present and visually distinct in annotate vs browse"
    requirement: "MODE-02"
    verification:
      - kind: e2e
        ref: "mode-indicator — distinct true ('Annotate' only in annotate, 'Browse' only in browse)"
        status: pass
    human_judgment: false
  - id: V6
    description: "No-jank / smoothness read while scrolling with the overlay on"
    requirement: "ANCH-02"
    verification:
      - kind: e2e
        ref: "anchor longTaskCount === 0 during scripted scroll"
        status: pass
    human_judgment: true
    rationale: "Long-task count is a coarse proxy; final perceptual smoothness confirmation is the queued end-of-phase human-check."

# Metrics
duration: ~25min
completed: 2026-06-27
status: complete
---

# Phase 3 Plan 03: Anchoring + Mode-Toggle Behavioral Validation Summary

**Added `anchor-mode-validate.cjs` — a headed-Chromium Playwright harness that drives the real built MV3 extension and proves all four Phase-3 success criteria end to end; the full 9-row matrix is GREEN and the highest-risk item (browse-mode wheel pass-through / Landmine 1) is settled PASS on Gmail + Notion, so the default `pointer-events:none` approach is confirmed and no Pitfall-1 fallback is needed.**

## Performance
- **Duration:** ~25 min (incl. `bun install` + `bun run build` in the fresh worktree)
- **Tasks:** 2
- **Files created:** 1 (validation harness; no production source changed)

## Accomplishments
- Built the extension in this worktree (`bun install` → `wxt prepare`/copy-fonts → `bun run build` → `.output/chrome-mv3/manifest.json`), then authored `anchor-mode-validate.cjs` mirroring `overlay-validate.cjs` conventions verbatim (portable `loadChromium()`, fresh `launchPersistentContext` per scenario with `--load-extension`, hard watchdog + `withTimeout`, `<RESULT_JSON>` emit, markdown matrix).
- Implemented 7 scenarios → `anchor`, `browse-gmail`, `browse-notion`, `mode-hotkey-gmail`, `mode-hotkey-notion`, `zoom-anchor`, `mode-indicator` (default `all`; single-scenario arg; override-friendly constant block for `SET_MODE` shape, the `Alt+Shift+E` combo, the overlay/indicator selectors, scroll delta + tolerance).
- Ran the matrix against the real built extension. **All 9 rows PASS.** Critically, **Landmine 1 (browse-mode wheel pass-through) is PASS on both Gmail and Notion** — with the iframe at `pointerEvents:none`, a wheel gesture over the overlay scrolled the host from `scrollY 0 → 720` on each site.

## Validation Matrix (final run, against `.output/chrome-mv3`)

| Row | Result |
|-----|--------|
| anchor (ANCH-01 pin) | PASS |
| anchor no-jank (longtask) | PASS |
| browse-gmail passthrough (MODE-03) | PASS |
| browse-notion passthrough (MODE-03) | PASS |
| wheel-passthrough / Landmine-1 | PASS |
| mode-hotkey gmail no-collision (MODE-01) | PASS |
| mode-hotkey notion no-collision (MODE-01) | PASS |
| zoom-anchor 80/100/150% (ANCH-01) | PASS |
| mode-indicator distinct (MODE-02) | PASS |

**Landmine-1 verdict:** PASS — default `pointer-events:none` confirmed; no Pitfall-1 fallback applied.

### Per-scenario evidence (key fields)
- **anchor:** `drewInk:true`, `scrolledBy` capped to keep ink on-screen, `actualViewportDeltaY ≈ -scrollY` (within `ANCHOR_TOL` 22px), `pinnedToContent:true`, `longTaskCount:0`, `consoleErrorCount:0`.
- **browse-gmail / browse-notion:** `pointerEventsInBrowse:'none'`, `clickPassedThrough:true`, `wheelPassedThrough:true` (`scrollAfter:720`), `textSelectionPassedThrough:true` (host sentinel text selected through the overlay), `drawingsStillVisible:true`, `landmine1_wheelPassThroughFAILED:false`. (Notion logs 31 of its own page console errors — host noise, not asserted.)
- **mode-hotkey-gmail / -notion:** `pointerEventsBefore:'auto' → After:'none'`, `modeFlipped:true`, `hostBubbleSawCombo:0`, `noHostCollision:true`.
- **zoom-anchor:** `allZoomsPinned:true` — `zoom_0.8`, `zoom_1` (delta -241/-241), `zoom_1.5` (delta -132/-132) each with full ink count preserved before/after (no clipping, no devicePixelRatio drift).
- **mode-indicator:** `distinct:true` — badge reads `Annotate` only in annotate, `Browse` only in browse.

## Task Commits
1. **Task 1: Build + add the validation harness** — `50233e7` (test)
2. **Task 2: Run the matrix, settle Landmine-1, harness measurement refinements** — `a6d721b` (test)

## Files Created/Modified
- **Created:** `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` — the Phase-3 behavioral validation harness.
- **Modified:** none (production source untouched, per the plan's validation-only contract).

## Deviations from Plan

### Auto-fixed Issues (harness only — no production source)

**1. [Rule 1 - Bug] First matrix run showed 3 FALSE-negative rows caused by harness measurement ordering / assertion strictness; fixed in the harness.**
- **Found during:** Task 2 (first `all` run). The browse rows and zoom_1.5 reported FAIL while the underlying extension behavior was actually correct:
  - *browse drawings-visible:* `inkAfter` was measured AFTER the wheel test scrolled the host 720px, so the correctly content-anchored drawing had (correctly) scrolled off-screen → falsely read "gone".
  - *browse text-selection:* the assertion required the literal substring `SENTINEL`, but the drag selected only the start of the host text (`SELECT_THIS_HOST_TEXT_PASSTHROUG…`) — host text WAS selected through the overlay (the plan's actual criterion: non-empty selection).
  - *zoom_1.5:* a fixed 320px scroll moved the (anchored) drawing off the top at 150% zoom (`after:null`); 0.8 and 1.0 pinned perfectly.
- **Fix:** measure drawings-visible immediately after entering browse mode (before the wheel test); change the text criterion to a non-empty host selection containing the sentinel prefix; cap each scroll delta below the measured ink top so the anchored bbox stays on-screen and measurable at every zoom. After the fix, all 9 rows PASS.
- **Files modified:** `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` (harness only).
- **Committed in:** `a6d721b`.

**2. [Rule 3 - Blocking] `bun install` in the fresh worktree.**
- **Found during:** Task 1 build. The worktree had no `node_modules` (worktrees don't share the main checkout's gitignored deps). Ran `bun install` (project's own locked deps; runs `wxt prepare` + copy-fonts via postinstall) — not a third-party package add, no slopcheck surface (matches threat register T-03-SC: no new dependency). Build then produced `.output/chrome-mv3/manifest.json`.
- **Files modified:** none committed (`node_modules`, `.output`, `.wxt`, `public/fonts` are gitignored).

**Total deviations:** 2 (1 harness measurement-correctness fix, 1 blocking install). Neither touched production source; both were necessary to produce clean, non-misleading evidence.

### Zoom-method note (not a deviation)
Page zoom is driven via host-root CSS `zoom` (0.8/1.0/1.5) as the scriptable proxy for Ctrl+/- page zoom — both scale host layout + the injected overlay iframe uniformly and feed the same CSS-px `window.scrollY` the bridge reads. The anchor math has no devicePixelRatio factor (03-01/03-02), so the perfect per-level delta matches confirm zoom-invariance.

## Landmine-1 Result (the de-risk gate)
**Settled: PASS.** Browse-mode wheel pass-through works on both Gmail and Notion with the default `pointer-events:none` iframe — `window.scrollY` advanced `0 → 720` on each while drawings stayed painted. The RESEARCH Pitfall-1 fallback (re-dispatch wheel via `postMessage` → `window.scrollBy`) is **NOT** needed and was not applied.

## Known Stubs
None — the harness drives the real built extension; no placeholder/mock data.

## Threat Flags
None — no new security surface. The harness loads only the project's own `.output/chrome-mv3` via Playwright's bundled Chromium, navigates to public Gmail/Notion surfaces with no credentials, and asserts DOM/scroll/selection behavior only (re-validates T-03-04: the overlay grants no new host-input interception). Matches the accepted T-03-08 / T-03-09 / T-03-SC postures.

## Verification Evidence (environment)
- Environment: macOS desktop (headed Chromium reachable), Playwright resolved from `~/.claude/node_modules/playwright`, bundled Chromium present. Gmail (`mail.google.com`) and Notion (`www.notion.so`) both reachable.
- All assertions **executed and passed** against the live sites — no scenario was environment-blocked.

## Queued Human-Check (end-of-phase human-verify mode)
Per config `human_verify_mode: end-of-phase`, the residual visual confirmation is queued for the phase owner after these automated assertions passed:
1. Draw a sketch beside a paragraph, scroll the page — the sketch stays beside that paragraph (no bothersome lag/jank), and tracks at Ctrl+/Ctrl- zoom.
2. Press Alt+Shift+E to enter browse mode: the indicator visibly changes, links/text/scroll all work through the overlay, drawings remain visible; Alt+Shift+E returns to annotate.
3. The mode indicator is unmistakable in BOTH modes.

## Self-Check: PASSED
- File exists: `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` — FOUND.
- Commits exist: `50233e7` (Task 1), `a6d721b` (Task 2) — FOUND in `git log`.
- `node -c` parses clean; `node anchor-mode-validate.cjs <ext> all` emits `<RESULT_JSON>` with all 9 rows PASS; `.output/chrome-mv3/manifest.json` present.

---
*Phase: 03-anchoring-mode-toggle*
*Completed: 2026-06-27*
