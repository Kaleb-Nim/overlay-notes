---
phase: 06-seamless-always-on-annotate
plan: 05
subsystem: validation-harness
tags: [chrome-extension, mv3, playwright, e2e, single-mode, canvas-lock, uat, validation-only]

# Dependency graph
requires:
  - phase: 06
    plan: 02
    provides: "content.ts single-mode derived-capture machine + wheel-forward + dblclick-grab host half"
  - phase: 06
    plan: 03
    provides: "OverlayApp.tsx viewport lock (capture-phase wheel intercept + onChange reassert) + bounds/select/idle enactors"
  - phase: 06
    plan: 04
    provides: "ToolbarApp two-state capture pill + slimmed popup + mode-free SW snapshot"
provides:
  - ".claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs: single-mode + canvas-lock validation matrix (10 scenarios, all PASS headed)"
  - ".planning/phases/06-seamless-always-on-annotate/06-UAT.md: end-of-phase human-verify checklist (MV3 popup, real-SPA re-key, seamless-loop feel)"
affects: []

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Grab-first harness setup (Pitfall 4): a fresh single-mode overlay is 'none', so every draw grabs via the toolbar pill before the tool-pick + drag"
    - "Deterministic deselect-to-idle: an empty-canvas click (the product's D3 idle path) instead of a focus-less keyboard Escape, which does not reliably reach the Excalidraw canvas from Playwright"
    - "Zoom-lock probed indirectly via ink bbox size invariance (no external appState access to the iframe)"
    - "Pin-tracking assertion: ink bbox y-shift must equal host scrollDelta (wheel-forward proves the drawing tracks the page 1:1, not an independent canvas pan)"

key-files:
  created:
    - .planning/phases/06-seamless-always-on-annotate/06-UAT.md
  modified:
    - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs

key-decisions:
  - "Deselect via empty-canvas click, not keyboard Escape: Playwright's focus-less Escape did not reliably reach the canvas, leaving the drawn element selected (correctly capturing under D2) and mis-reading idle scenarios as flapping"
  - "wheel-forward draws LOW in the viewport and scrolls a modest 360px so the ink stays on-screen for the pin-tracking measurement (a 720px scroll pushed it off-screen -> inkBox null)"
  - "canvas-lock proves zoom==1 via ink bbox SIZE invariance (Ctrl+wheel + keyboard zoom) since the iframe's Excalidraw appState is not reachable from the host page context"
  - "browse-unchanged scenario deleted outright (browse no longer exists); the old first-frame-grab 'auto' expectation inverted to fresh-clickthrough 'none' (D2)"

patterns-established:
  - "Single-mode validation matrix: 10 scenarios (fresh-clickthrough, idle-passthrough SC1, capture-on-tool SC2, capture-on-selection SC2/SC3, no-flip-mid-drag, regrab-from-idle SC3, shortcut-hint, wheel-forward, midstroke-freeze, canvas-lock) replacing the mode/browse-era matrix"

requirements-completed: [MODE-06, ANCH-03]

# Metrics
duration: 16min
completed: 2026-07-05
status: complete
---

# Phase 6 Plan 05: Single-Mode + Canvas-Lock Validation Harness Summary

**Rewrote `smart-passthrough-validate.cjs` from the Phase-5 mode/browse matrix into a 10-scenario single-mode + canvas-lock validation matrix — deleting the browse scenario, inverting the fresh-overlay expectation to click-through (`'none'`), rewriting the SC1/SC2/SC3 gap-closure scenarios, and adding wheel-forward / midstroke-freeze / canvas-lock — and confirmed all 10 scenarios PASS in a real headed Chromium against the freshly-built Plans 02/03/04 extension; created the `06-UAT.md` human-verify checklist for the three non-Playwright-addressable rows.**

## Performance
- **Duration:** ~16 min
- **Started:** 2026-07-05T08:27:09Z
- **Completed:** 2026-07-05T08:43Z
- **Tasks:** 1 automatable (committed) + 1 human-verify checkpoint (awaiting approval)
- **Files:** 1 created (`06-UAT.md`), 1 modified (harness)

## Accomplishments (Task 1 — harness rewrite)
- **Integration gate green.** `bunx wxt prepare && bun run compile` exits 0 (whole-project typecheck across Plans 01–04 — the first time all four waves are compiled together) and `bun run build` produces `.output/chrome-mv3`.
- **Deleted browse, inverted fresh-overlay.** Removed the `browse-unchanged` scenario, its result plumbing, and its matrix row (`grep -c browse-unchanged` = 0). Inverted the old `first-frame-grab` `'auto'` expectation into `fresh-clickthrough` asserting a freshly-summoned overlay reads `'none'` (D2).
- **Grab-first setup (Pitfall 4).** Added `grabViaToolbar` / `grabThenDraw`: a fresh single-mode overlay is `'none'`, so every draw grabs via the toolbar pill before the tool-pick + drag. Treated as a harness-level change, not a per-scenario patch.
- **Rewrote the gap-closure scenarios.** `idle-passthrough` (SC1) grabs → draws → deselects and asserts it settles to `'none'` with a 5-sample no-oscillation stability probe, then host click + wheel + text-selection all pass through while ink stays painted. `capture-on-tool` (SC2) re-grabs from idle and arms a tool → `'auto'` sustained. `capture-on-selection` (SC2/SC3) double-clicks the ink bbox → grab + select (the dblclick-grab test). `regrab-from-idle` (SC3) re-grabs → selects → releases back to `'none'`, proving no dead-end.
- **Added the canvas-lock scenarios.** `wheel-forward` (ANCH-03/D1b): wheel over the capturing overlay scrolls the host AND the ink bbox tracks the scroll 1:1 (measured pin error **0px**), proving the canvas did not pan independently. `midstroke-freeze` (D1b): mid-stroke wheel is frozen (host `scrollY` unchanged), resuming after pointer up. `canvas-lock` (ANCH-03): Ctrl+wheel and keyboard zoom keep the ink bbox size unchanged, proving zoom stays locked at 1.
- **Updated shortcut-hint copy asserts.** Pill label is `Annotate`/`Click-through` (never `Browse`), `aria-keyshortcuts === 'Alt+Shift+E'`, the platform hint (`⌥⇧E`/`Alt+Shift+E`) is present, the aria-label states a grab/release action on the canvas, PLUS a negative assertion scanning every toolbar element's computed + inline styles for the retired browse-grey (`rgb 71,85,105` / `#94a3b8` = `rgb 148,163,184`) — absent.

## Validation Matrix (headed Playwright, `.output/chrome-mv3`) — 10/10 PASS
| Scenario | Requirement | Result |
|----------|-------------|--------|
| fresh-clickthrough | D2 | PASS |
| idle-passthrough | SC1 | PASS |
| capture-on-tool | SC2 | PASS |
| capture-on-selection | SC2/SC3 | PASS |
| no-flip-mid-drag | Pitfall 1 | PASS |
| regrab-from-idle | SC3 | PASS |
| shortcut-hint | MODE-05 | PASS |
| wheel-forward | ANCH-03/D1b | PASS |
| midstroke-freeze | D1b | PASS |
| canvas-lock | ANCH-03 | PASS |

`<RESULT_JSON>` present; no `browse-unchanged` anywhere in output or source.

## Task Commits
1. **Task 1: Rewrite the harness for single-mode + canvas lock** — `f675cd5` (test)

_Plan metadata (SUMMARY + 06-UAT.md) committed separately after this file._

## Files Created/Modified
- `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` — rewritten: single-mode header/doc block, grab-first draw helpers, `deselectToIdle`, 10 scenarios (browse deleted), new matrix rows.
- `.planning/phases/06-seamless-always-on-annotate/06-UAT.md` — created: the automated-matrix record + the three human-verify checks (PENDING).

## Deviations from Plan

### Auto-fixed Issues (Rule 1 — harness setup bugs surfaced by the first headed run; validation-only, no production change)

**1. [Rule 1 - Bug] Idle scenarios never reached idle because a focus-less Escape did not deselect**
- **Found during:** Task 1 first full headed run (idle-passthrough / capture-on-tool / regrab-from-idle FAIL, all reading a stuck `'auto'`).
- **Diagnosis:** After drawing, Excalidraw leaves the new element SELECTED, which correctly holds capture (`'auto'`) under D2 ("capture engages while an element is selected"). The scenarios relied on a keyboard `Escape` to deselect, but Playwright's focus-less Escape did not reliably reach the Excalidraw canvas, so the element stayed selected and the harness mis-read correct behavior as an SC1 flap. (Passthrough sub-checks all passed, confirming the overlay does reach `'none'` once actually deselected.)
- **Fix:** Added a shared `deselectToIdle` helper that clicks an empty canvas region (the product's D3 "first empty-canvas click" idle path) with an Escape fallback and retries; used in `reachIdlePassthrough` and `capture-on-selection`.
- **Files modified:** harness only.
- **Commit:** `f675cd5`.

**2. [Rule 1 - Bug] wheel-forward measured `inkAfter=null` because the drawing scrolled off-screen**
- **Found during:** Task 1 first headed run (wheel-forward FAIL — `inkAfter` null after a 720px scroll).
- **Diagnosis:** The drawing was placed in the upper third; a 6-tick (~720px) scroll pushed it above the viewport top, so `inkBox` returned null and the pin-tracking check could not run — ironically because the ink tracked the scroll correctly.
- **Fix:** Draw low in the viewport (0.7·height) and scroll a modest 3 ticks (~360px) so the ink stays on-screen; the pin-tracking assertion then measured a 360px ink shift against a 360px host scroll (error 0px).
- **Files modified:** harness only.
- **Commit:** `f675cd5`.

## Threat Model
- **T-06-12 (harness accidentally edits production source, mitigate):** upheld — `git diff --name-only HEAD -- components entrypoints` is empty; the only tracked change is the harness file (and the two `.planning` docs). Validation-only by contract.
- **T-06-SC (package installs, accept):** no packages installed; `bun install` in the fresh worktree restored the already-audited lockfile; the harness runs under the established `PLAYWRIGHT_PATH` exception.

## Known Stubs
None. The harness drives the real built extension end-to-end; no mock/placeholder data paths.

## Human-Verify Checkpoint (Task 2 — NOT self-approved)
Task 2 is a `checkpoint:human-verify`. The three non-Playwright-addressable rows are recorded as PENDING in `06-UAT.md` and require developer confirmation on a loaded unpacked build:
1. MV3 action popup shows exactly two controls (no Mode row, no "Browse").
2. Real-SPA `pushState` re-key: note reappears on the original view, no leak.
3. Seamless-loop feel: draw → use page → scroll (page scrolls, note pinned) → draw → double-click re-grab → release, with zero mode management and no visible-but-uneditable state.

On approval, the folded todo `.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md` (its SC1/SC2/SC3 items closed by this phase) is deleted. The executor does not delete it or self-approve.

## Fix Cycle (post-UAT — forwarded-scroll attenuation)

A UAT gap surfaced during the step-3 (seamless-loop) human-verify: with a drawing tool armed,
wheel-scrolling scrolled the page **far slower than the physical input** on `scroll-behavior:smooth`
article sites. Root cause: the wheel-forward consumer used the two-arg `window.scrollBy(x, y)`, which
inherits the host's CSS `scroll-behavior` — each per-frame scroll started a smooth animation the next
frame interrupted, so only a fraction of each delta landed. Fixed by switching to the options form
`window.scrollBy({ left, top, behavior: 'instant' })` (rAF accumulator + DoS bound unchanged).

- **Reproduced headed** on a forced `scroll-behavior:smooth` page: 1440px dispatched → 400.5px landed
  (fidelity **0.278**) before; 1440px (fidelity **1.0**) after.
- **Regression guard:** new permanent `scroll-fidelity` scenario in `smart-passthrough-validate.cjs`
  (>=90% of dispatched D must land). Full headed matrix is now **11/11 PASS**.
- **Commits:** `7027379` (fix, `entrypoints/content.ts`) · `2cef494` (test, harness scenario).
- The three `06-UAT.md` human-verify rows stay **PENDING** — the human re-verifies on the rebuild.

## Fix Cycle 2 (post-UAT — idle hotkeys + double-click-to-create-text)

Two more items surfaced during the step-3 (seamless-loop) human-verify.

### Item 1 (bug) — idle tool hotkeys were dead in click-through — **RESOLVED**

- **Reported:** tool hotkeys (r/o/a/l/p/t/e/v/digits) did nothing while the overlay was
  idle/click-through; they only worked after a grab put focus inside the canvas.
- **Root cause:** while idle the overlay iframe is `pointerEvents:'none'` and keyboard focus is
  on the **host** page, so Excalidraw's own hotkeys (bound in-iframe with
  `handleKeyboardGlobally:false`) never received the keys.
- **Fix:** a capture-phase keydown forwarder in `entrypoints/content.ts` (gated on overlay-ON
  && `!capturing()` && no ctrl/meta/alt && non-editable target) maps the verified 0.18.1
  single-key tool hotkeys and posts a new `TOOL_HOTKEY` message (preventDefault +
  stopPropagation on consumed keys). `components/OverlayApp.tsx` enacts it via `setActiveTool`
  (the onChange-derived `wantsCapture` engages capture) and focuses the `.excalidraw` container
  so subsequent keys are native. `image` (`9`) is intentionally not forwarded (opens a file
  dialog; no letter key in Excalidraw either). Key→tool map read directly from the installed
  `@excalidraw/excalidraw@0.18.1` bundle (SHAPES array `Mm` + KEYS object), not guessed.
- **Verified headed:** idle `r` → `pointerEvents:'auto'`; a key into a focused host `<input>`
  and any Ctrl/Meta/Alt-modified key are ignored (no capture).

### Item 2 (user-requested addition) — double-click empty area creates text

- **Requested in-phase** (recorded as an addition, not a silent change): double-clicking an
  empty area with no host links should create a text element (native Excalidraw shortcut). This
  extends the D3 double-click-to-grab affordance, whose empty-area miss previously did nothing.
- **Implementation:** `entrypoints/content.ts` dblclick hit-test MISS branch grabs and posts a
  new `CREATE_TEXT` message (client coords) when the target is **not** interactive host content
  (links/buttons/fields/`[role]` widgets keep their own dblclick behavior — the accepted
  click-through caveat). `components/OverlayApp.tsx` dispatches a synthetic `dblclick` on the
  interactive canvas at those coords; Excalidraw's `handleCanvasDoubleClick` (Selection-tool
  path, satisfied from idle — verified in the bundle) opens a text editor there. Chose the
  synthetic-dblclick path over `setActiveTool('text')` because it matches the native shortcut
  and needs no async-flushed tool switch.
- **Verified headed:** dblclick empty → text editor (`.excalidraw-wysiwyg`) opens, committed
  text renders to the canvas; dblclick on a host `<a>` navigates (passes through, no grab).

### Fix-cycle-2 outcome

- **New message contracts:** `TOOL_HOTKEY`, `CREATE_TEXT` (`components/messages.ts`) — both
  follow the constant + interface + payload-validating-guard convention and the WR-01/WR-02
  source-check trust posture; the iframe enactors additionally allowlist the tool / validate the
  target before acting.
- **Two new permanent harness scenarios:** `hotkey-from-idle`, `dblclick-text`. Full headed
  matrix is now **13/13 PASS** (11 prior + 2 new) against the freshly-built `.output/chrome-mv3`;
  `bun run compile` + `bun run build` green.
- **Commits:** `e470930` (message contracts) · `17bf0bb` (Item 1 impl) · `b8c1db7` (Item 2 impl)
  · `6507d19` (both regression scenarios).
- The three `06-UAT.md` human-verify rows stay **PENDING** — the human re-verifies the enriched
  seamless-loop step (now including idle hotkeys + double-click-to-create-text) on the rebuild.

### Fix-cycle-3 addendum — idle hotkeys still dead after a toolbar-pill release (Item 1 re-opened)

- **Reported (verbatim):** "The hotkey only worked in click-through mode when it was initially in
  annotate mode and when I scrolled away and I don't click the screen. After I click the screen
  and move, the hotkey doesn't work."
- **Why fix-cycle 2 (17bf0bb) was incomplete:** the `hotkey-from-idle` guard only exercised a
  FRESH overlay (focus still on host/canvas), so it passed vacuously. It never covered the real
  post-interaction state: after grab → draw → **release via the toolbar pill**.
- **Real root cause (found empirically, not assumed):** a two-sided state trace + a
  `document.activeElement` probe showed the pill `<button>` takes DOM focus on click, so
  `document.activeElement` becomes the **TOOLBAR iframe** — a third keyboard-focus context that
  neither the host-document tool-hotkey forwarder nor Excalidraw (overlay-iframe-focus only)
  covers. The forwarder's content-side trace was **empty** in that state (the keydown never
  reached the host document). Activeelement path: `OVERLAY (idle) → TOOLBAR (grab) → OVERLAY
  (draw) → TOOLBAR (release)`. The trace also exposed a latent fragility: `setActiveTool` does
  not synchronously fire `onChange`, so the enactor's bare reassert re-posted the STALE idle
  intent and capture only engaged if the async onChange happened to land its `{true}` afterward.
- **Fix (two minimal changes):**
  - `entrypoints/content.ts` `handleGrabToggle` — blur the toolbar iframe when it holds keyboard
    focus after a grab/release, returning focus to the host document where `onToolHotkey` fires
    (guarded to the pill-click path so a canvas/host Alt+Shift+E never yanks focus off the canvas).
  - `components/OverlayApp.tsx` TOOL_HOTKEY enactor — set `lastWantsCaptureRef` to the armed
    tool's derived intent (any non-selection tool captures) and reassert un-gated, so the correct
    `CAPTURE_INTENT` posts immediately instead of racing the async onChange.
- **Regression guard:** new permanent `hotkey-after-release-cycle` scenario in
  `smart-passthrough-validate.cjs` — grab → draw + stay capturing → pill release → hotkey WITHOUT
  re-focusing the host must engage capture AND draw a new element. Verified **RED** pre-fix
  (`activeIsToolbar=true`, `engaged=false`, `drewNewElement=false`) and **GREEN** post-fix
  (`activeIsToolbar=false`, `engaged=true`, `drewNewElement=true`). Full headed matrix now
  **14/14 PASS**; `bun run compile` + `bun run build` green.
- **Commits:** `0414c91` (production fix) · `2fc381d` (regression scenario) · docs (this file + `06-UAT.md`).
- The three `06-UAT.md` human-verify rows remain **PENDING** — the human re-verifies the
  seamless-loop step (now including the pill-release → hotkey case, step 5b) on the rebuild.

### Fix-cycle-4 addendum — hotkeys still dead after clicking Annotate (the GRAB path)

- **Reported (verbatim):** "Currently when I try it, even when I click annotate, the hotkeys doesn't
  work. However, after I double click to enter the text mode and write notes, I'm able to use the
  hotkeys."
- **Why fix-cycle 3 was incomplete:** fix-cycle 3 fixed the **release** path
  (grab→draw→pill-release→`'none'`→hotkey), where `capturing()` is **false** so the forwarder was
  never blocked. The reported bug is the **grab** path: clicking the pill from click-through
  **grabs** (`grabLatch=true` → `capturing()` true, `pointerEvents:'auto'`), and the fix-cycle-3
  blur returns keyboard focus to the **host document** while the overlay iframe stays unfocused.
  The `hotkey-after-release-cycle` scenario never exercised that state.
- **Real root cause (traced empirically — headed `document.activeElement` + inner-frame probe):**
  the forwarder was gated `if (!ui || capturing()) return`. After a pill grab the state is
  **capturing + host focus + overlay iframe unfocused**, so the `capturing()` gate skipped the key
  while Excalidraw never saw it either (its iframe lacks keyboard focus) — a **capturing-gate dead
  zone**. The dblclick-to-text path only "fixed" it as a side effect (its enactor focuses the
  canvas). Confirmed trace (fixed harness, pre-fix build): `capturing=true`, host `activeElement=BODY`,
  overlay inner `activeElement=BODY`, `'r'` dropped → **no ink** (Selection rubber-band).
- **Fix (one minimal change):** `entrypoints/content.ts` — remove the `!capturing()` gate from
  `onToolHotkey`, replaced by the **focus invariant**: a keydown reaches exactly one focused
  document, so if this host-document capture-phase listener fires at all, the overlay iframe does NOT
  have keyboard focus and forwarding is always correct and can never double-handle. The overlay-on,
  modifier, and editable-target gates are unchanged. Uniformly covers every capture-engaging path
  that leaves host focus — pill grab, host Alt+Shift+E grab, and dblclick re-grab. The optional
  cross-iframe focus hand-off on grab (analysis item 2) was **deliberately skipped**: the forwarder
  invariant makes it unnecessary for correctness, and the enactor's existing `focusCanvas()` migrates
  focus to native handling after the first forwarded key, whereas focusing a cross-origin extension
  iframe from the content script is fragile.
- **Regression guard:** new permanent `hotkey-while-capturing` scenario in
  `smart-passthrough-validate.cjs` — pill-grab from click-through → tool hotkey WHILE capturing
  WITHOUT a canvas click → the armed rectangle must draw ink on a subsequent drag. Verified **RED**
  pre-fix (`capturing=true`, host focus `BODY`, `drewWithHotkeyTool=false`, `inkAfter=null`) and
  **GREEN** post-fix (`drewWithHotkeyTool=true`, 2191-px rectangle, `stillCapturing=true`). Two
  latent harness bugs were also hardened while reaching a trustworthy RED→GREEN: `clickToolbar` now
  selects the grab/release pill by `aria-keyshortcuts` (the toolbar has **two** `<button>`s — pill +
  move ⇅ — so the old bare `locator('button')` failed Playwright strict-mode and silently never
  grabbed), and the `dblclick-text` negative-half link moved out of Excalidraw's bottom-left
  zoom/footer chrome so the benign UI-chrome hover flip no longer reads `peAfterLink='auto'`. Full
  headed matrix now **15/15 PASS**; `bun run compile` + `bun run build` green.
- **Commits:** `cd9b74c` (production fix) · `101dd0c` (regression scenario + harness robustness) ·
  docs (this file + `06-UAT.md`).
- The three `06-UAT.md` human-verify rows remain **PENDING** — the human re-verifies the
  seamless-loop step (now including the click-Annotate → hotkey case, step 5c) on the rebuild.

### Fix-cycle-5 addendum — verification residuals WR-04 + WR-07 (developer opted "fix both now")

- **Trigger:** `06-VERIFICATION.md` resolved to `human_needed` on two phase-6-introduced residual
  defects from `06-REVIEW.md` (both behaviorally confirmed non-blocking by the verifier, routed to a
  developer severity call). The developer chose to fix both.
- **WR-04 (`components/OverlayApp.tsx`, TOOL_HOTKEY enactor):** the enactor asserted
  `lastWantsCaptureRef = tool !== 'selection'` from the pressed tool name alone. After fix-cycle 4
  removed the forwarder's `!capturing()` gate, a selection hotkey (`v`/`1`) pressed while an element
  is dblclick-selected posted a wrong `CAPTURE_INTENT{false}`, flipping the overlay to
  `pointerEvents:'none'` for the same tick (self-correcting `auto→none→auto` flicker). **Fix:** derive
  the intent from the live Excalidraw `appState` (`deriveWantsCapture(getAppState())`) after
  `setActiveTool`, ORed with the freshly-armed tool — the posted intent now always matches reality.
- **WR-07 (`components/ToolbarApp.tsx`):** initial `useState(true)` ("Annotate") contradicted the D2
  click-through-at-mount default. **Fix:** `useState(false)` + comment corrected to the D2 default.
- **Regression guard:** the WR-04 flicker is folded into the existing `capture-on-selection` scenario
  (not `hotkey-while-capturing` — that path's grabLatch masks the derived-intent flicker). A
  `MutationObserver` on the overlay iframe's `style` attribute records every `pointerEvents` write, so
  a transient `'none'` cannot slip between polls — deterministic, not timing-raced. Verified **RED**
  against a temporarily-reverted build (`wr04TransientNone=true`, `wr04NoFlicker=false`) and **GREEN**
  post-fix (`wr04Seen=[]`, no style writes at all), stable across repeated runs.
- **Result:** full headed matrix **15/15 PASS** (with the WR-04 guard folded in); `bun run compile` +
  `bun run build` green. Item 3 (folded-todo deletion) was already committed separately as `615c531`.
- **Commit:** `d79bd47` (WR-04 + WR-07 code fix + harness guard).

## Next Phase Readiness
- The phase's automated acceptance gate is green (11/11 + whole-project typecheck + build). The single-mode + canvas-lock rebuild across Plans 02/03/04 is proven end-to-end against a real headed Chromium.
- Remaining before phase close: the three human-verify rows in `06-UAT.md` and (on approval) deletion of the folded todo.

## Self-Check: PASSED
- Files: `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs`, `.planning/phases/06-seamless-always-on-annotate/06-UAT.md`, `.planning/phases/06-seamless-always-on-annotate/06-05-SUMMARY.md` — FOUND.
- Commit `f675cd5` (Task 1) — FOUND in git history.
- Harness `all` run: 10/10 PASS, `<RESULT_JSON>` present, `browse-unchanged` count = 0 in both output and source.
- No production diff (`components/`, `entrypoints/`) — clean.

---
*Phase: 06-seamless-always-on-annotate*
*Completed: 2026-07-05*
