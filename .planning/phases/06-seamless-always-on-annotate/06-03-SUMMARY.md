---
phase: 06-seamless-always-on-annotate
plan: 03
subsystem: overlay-iframe
tags: [chrome-extension, excalidraw, viewport-lock, postMessage, derived-capture, wheel, bounds, mv3]

# Dependency graph
requires:
  - phase: 06
    plan: 01
    provides: "Single-mode message contract (WHEEL_FORWARD, ELEMENT_BOUNDS, SELECT_ELEMENT/isSelectElement, FORCE_IDLE/isForceIdle, GRAB_TOGGLE, RELEASE_GRAB, CAPTURE_INTENT kept)"
provides:
  - "components/OverlayApp.tsx viewport lock: capture-phase window wheel interceptor (Layer 1) + onChange scroll/zoom reassert guard (Layer 2) + CSS-hidden pan/zoom affordances (Layer 3)"
  - "ELEMENT_BOUNDS producer (document-coord AABBs via getCommonBounds) on scene-hash change, after re-key restore, and empty on CLEAR_PAGE"
  - "SELECT_ELEMENT + FORCE_IDLE enactors driving capture through Excalidraw's own state (derived signal stays single source of truth)"
  - "Alt+Shift+E -> GRAB_TOGGLE; Escape-when-idle -> RELEASE_GRAB (no preventDefault); anti-flap CAPTURE_INTENT reassert at pointerup/keyup + inbound control messages"
affects: [06-02, 06-05, content.ts]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Capture-phase window wheel interception in the iframe fires before Excalidraw's bubble-phase container handleWheel — primary viewport lock + wheel-delta source"
    - "onChange reassert guard: compare appState scroll/zoom against cached canonical, defer ONE rAF (reassertPendingRef), re-read lastScrollRef inside the callback, updateScene(...NEVER) — converges in one extra frame"
    - "getCommonBounds([el]) rotation-aware per-element AABB producer, pushed in raw document coords (Pitfall 7 scroll-invariant cache)"
    - "Enactor pattern: content changes the INPUTS (setActiveTool/selectedElementIds), never overrides the derived output signal (Pitfall 5)"
    - "Anti-flap reassert: re-post the current derived CAPTURE_INTENT un-gated at low-frequency interaction boundaries so a lost/reordered post heals within one interaction (Pitfall 1 structural fix)"

key-files:
  created: []
  modified:
    - components/OverlayApp.tsx
    - entrypoints/overlay/index.html

key-decisions:
  - "Zoom literal cast via the component's own `ChangeAppState['zoom']['value']` type alias instead of importing the non-root-exported NormalizedZoomValue — mirrors the file's existing Parameters<>/boundary-cast idiom"
  - "postElementBounds typed against `Parameters<typeof getCommonBounds>[0]` (the function's own input type) so no fragile internal element type-path is imported"
  - "SELECT_ELEMENT / FORCE_IDLE bare constants NOT imported — this file only CONSUMES them via their guards (isSelectElement/isForceIdle); importing unused constants would be dead imports"
  - "selectedElementIds value written as `true as const` (the AppState field is Readonly<{[id]:true}>, not boolean)"

patterns-established:
  - "Three-layer viewport lock (capture-phase wheel + onChange reassert + CSS-hide) as the ANCH-03 enforcement in the iframe"
  - "Interaction-boundary reassert (pointerup/keyup/inbound-control) as the deterministic desync heal for a change-gated cross-frame signal"

requirements-completed: [ANCH-03, MODE-06]

# Metrics
duration: 13min
completed: 2026-07-05
status: complete
---

# Phase 6 Plan 03: Iframe Viewport Lock + Re-grab Enactors Summary

**Locked the Excalidraw viewport to the page inside the overlay iframe (capture-phase wheel interception + onChange scroll/zoom reassert guard + CSS-hidden pan/zoom affordances), added the document-coord ELEMENT_BOUNDS producer, the SELECT_ELEMENT / FORCE_IDLE enactors that drive capture through Excalidraw's own state, repurposed the Alt+Shift+E hotkey to GRAB_TOGGLE with an Escape→RELEASE_GRAB branch, and made the derived CAPTURE_INTENT self-heal at every interaction boundary.**

## Performance
- **Duration:** ~13 min
- **Started:** 2026-07-05T08:09:47Z (worktree base)
- **Completed:** 2026-07-05T08:22Z
- **Tasks:** 2
- **Files modified:** 2 (0 created, 2 modified)

## Accomplishments

### Task 1 — Three-layer canvas viewport lock (ANCH-03 / D1 / D1b) — commit `0f65382`
- **Layer 1 (primary lock + D1b delta source):** a capture-phase `window` `wheel` listener registered `{ capture: true, passive: false }` that ALWAYS `preventDefault()` + `stopPropagation()`, so Excalidraw 0.18.1's bubble-phase container `handleWheel` never runs (no wheel pan, no Ctrl/Cmd+wheel zoom, no trackpad pinch — Chromium delivers pinch as ctrl+wheel). It returns without posting when `pointerDownRef.current` (mid-stroke freeze) or `e.ctrlKey || e.metaKey` (zoom gesture); otherwise posts `WHEEL_FORWARD{dx,dy}` to the host. Pointer state tracked by capture-phase `pointerdown`/`pointerup`/`pointercancel` in the SAME iframe context (Pitfall 3 — freeze decision is synchronous with the event, never racing a postMessage).
- **Layer 2 (backstop):** an `onChange` reassert guard placed BEFORE the `isRestoringRef` early-return (so it runs even during a re-key restore). It compares `appState.scrollX/scrollY/zoom.value` against the cached canonical (`-lastScrollRef` / `1`); on drift, and guarded by `reassertPendingRef`, it schedules ONE `requestAnimationFrame` that re-reads `lastScrollRef` and `updateScene(...)` with `zoom {value:1}` and `CaptureUpdateAction.NEVER`. Never calls `updateScene` synchronously in `onChange` (Pitfall 2). Covers space-drag, hand tool (`h`), keyboard zoom, and gesture-pinch residue.
- **Layer 3 (cosmetic):** `display: none !important` for `[data-testid="toolbar-hand"]`, `.zoom-actions`, and `.scroll-back-to-content` injected into the overlay entrypoint `<style>` (iframe-scoped — zero host-CSS risk).
- Effect cleanup removes all four capture-phase listeners with matching flags (no leaked listeners across remount).

### Task 2 — Bounds producer, enactors, hotkey repurpose, anti-flap (D3 / MODE-06) — commit `5e141d8`
- **ELEMENT_BOUNDS producer:** module-level `postElementBounds(elements)` filters `!el.isDeleted`, derives each element's rotation-aware AABB via `getCommonBounds([el])`, maps to `{id,x,y,w,h}` in RAW document coordinates (Pitfall 7 — no scroll offset applied; the viewport lock pins scene origin to document origin), and posts `ELEMENT_BOUNDS`. Wired to the existing `hashElementsVersion` change gate in `onChange`, re-published after a re-key restore in `handleKeyChange`, and posted as an EMPTY array in the `CLEAR_PAGE` branch.
- **SELECT_ELEMENT enactor:** validates the id still exists via `getSceneElements().some(...)` (T-06-08 — stale bounds cache after a rapid delete is skipped cleanly), then `updateScene({ appState: { selectedElementIds: { [id]: true as const } }, captureUpdate: NEVER })` so `deriveWantsCapture` self-confirms via `hasSelection`.
- **FORCE_IDLE enactor:** `setActiveTool({ type: 'selection' })` + clears `selectedElementIds` so the DERIVED signal itself drops to false (Pitfall 5 — changes the inputs, never overrides the output).
- **Hotkey repurpose:** `onModeHotkey` now posts `GRAB_TOGGLE` on the exact Alt+Shift+E combo (still `preventDefault` + `stopPropagation`), and a new Escape branch posts `RELEASE_GRAB` ONLY when the current derived intent is idle and with NO `preventDefault`/`stopPropagation` (Pitfall 6 — Excalidraw must still process Escape for deselect/cancel/close-dialog).
- **Anti-flap reassert (Pitfall 1 structural fix):** `reassertCaptureIntent()` re-posts the current derived `CAPTURE_INTENT` UN-gated at low-frequency boundaries — on every `pointerup`/`pointercancel`/`keyup` (new capture-phase `keyup` listener added + torn down) and after enacting `SELECT_ELEMENT`/`FORCE_IDLE`. The existing post-restore re-normalize block is kept.
- **`deriveWantsCapture` kept byte-for-byte identical** (verified via diff against the base file); dropped the now-removed `REQUEST_MODE_TOGGLE` import.

## Task Commits
1. **Task 1: Three-layer viewport lock + wheel forwarding + mid-stroke freeze** — `0f65382` (feat)
2. **Task 2: Bounds producer + select/idle enactors + grab-hotkey + anti-flap reassert** — `5e141d8` (feat)

_Plan metadata (SUMMARY) committed separately after this file._

## Files Modified
- `components/OverlayApp.tsx` — viewport lock (Layers 1 & 2), ELEMENT_BOUNDS producer, SELECT_ELEMENT/FORCE_IDLE enactors, GRAB_TOGGLE/RELEASE_GRAB hotkey handling, and the anti-flap CAPTURE_INTENT reassert; imports migrated off the deleted `REQUEST_MODE_TOGGLE` onto the single-mode contract + `getCommonBounds`.
- `entrypoints/overlay/index.html` — Layer-3 CSS hiding the hand-tool button, zoom cluster, and scroll-back-to-content button.

## Decisions Made
- **Zoom-value cast via existing type alias, not a new import.** `NormalizedZoomValue` is defined at `types.d.ts:358` but is NOT re-exported from the package root, so `1 as ChangeAppState['zoom']['value']` reaches the branded type through the component's own `Parameters<OnChange>[1]` alias — consistent with the file's boundary-cast idiom and requires no fragile deep-path import.
- **`postElementBounds` typed against the consumer's own input type** (`Parameters<typeof getCommonBounds>[0]`) so both the `onChange` (`OrderedExcalidrawElement[]`) and restore (`RestoredData['elements']`) call sites are covariantly assignable with no element type-path import.
- **Only the guards `isSelectElement`/`isForceIdle` imported, not the bare `SELECT_ELEMENT`/`FORCE_IDLE` constants** — this file consumes those messages (never posts them), so importing the constants would be dead imports. Structural-verify greps target the guards, which are present.
- **`selectedElementIds` written with `true as const`** because the AppState field is `Readonly<{[id:string]: true}>` (the `true` literal), not `boolean`.

## Deviations from Plan
None — plan executed as written. The two minor import refinements above (dropping the unused `SELECT_ELEMENT`/`FORCE_IDLE` constants the plan's action text listed, and casting zoom via the local type alias rather than a `NormalizedZoomValue` import) are type-hygiene choices that keep the standalone typecheck clean; every acceptance-criterion grep and behavior is satisfied.

## TDD Gate Compliance
The plan marks both tasks `tdd="true"`, but this refactor phase has **no unit-test infrastructure** (no vitest/jest, and the worktree has no `node_modules`), and the plan's own `<verification>` section explicitly defers full-integration typecheck (`bunx wxt prepare && bun run compile`) and runtime lock/re-grab behavior to **Wave 3 (Plan 05)** via the `chrome-extension-dev` Playwright MV3 harness. The behavioral test vehicle for these iframe/postMessage behaviors is that e2e harness, not a unit test. Accordingly the plan supplies **structural-grep `<verify>` blocks** as the automated gate, which were used as the RED→GREEN proxy:
- **RED (pre-implementation):** both task greps failed (`RED_TASK1_FAILS_AS_EXPECTED`, `RED_TASK2_FAILS_AS_EXPECTED`).
- **GREEN (post-implementation):** `LOCK_IFRAME_HALF_PRESENT` and `ENACTORS_PRESENT` both pass.
Installing a unit-test framework here was rejected: it would touch shared `package.json`/lockfile in a parallel worktree (merge-conflict risk with two sibling agents) and contradict the plan's Wave-3 verification design. MVP_MODE/TDD_MODE were not passed to this executor, so the MVP+TDD runtime halt gate did not apply.

## Threat Model
- **T-06-08 (malformed/dead SELECT_ELEMENT id, mitigate):** implemented — `isSelectElement` payload guard (upstream in messages.ts) + a live `getSceneElements().some(id)` existence check before `updateScene`; stale ids are skipped cleanly.
- **T-06-09 (ELEMENT_BOUNDS scroll-relative leak, mitigate):** implemented — bounds are pushed in raw document coordinates (Pitfall 7 invariant), so the content-side cache is scroll-invariant and only invalidates on a real scene change.
- **T-06-07 (host forges SELECT_ELEMENT/FORCE_IDLE, accept):** unchanged posture — the `event.source === window.parent` gate + payload guards bound the worst case to self-inflicted view-state on the page's own canvas (no data write, no cross-page reach).
- No new security surface beyond the plan's register; no packages installed (T-06-SC accept).

## Known Stubs
None. `postElementBounds([])` on CLEAR_PAGE is an intentional empty-scene signal, not a stub.

## Next Phase Readiness
- The overlay-iframe half of the single-mode/lock migration is complete and self-consistent. It now PRODUCES `WHEEL_FORWARD`, `ELEMENT_BOUNDS`, `GRAB_TOGGLE`, `RELEASE_GRAB`, `CAPTURE_INTENT` and CONSUMES `SELECT_ELEMENT`/`FORCE_IDLE` per the Plan-01 contract.
- **Expected/known:** whole-project `bun run compile` remains RED until the Wave-2 peer (`entrypoints/content.ts`, Plan 02) and the Wave-3 UI/SW plans migrate off the deleted `mode`/`REQUEST_MODE_TOGGLE` names — this is the wave gate, not a regression. This file's changes typecheck against the installed 0.18.1 types by inspection (no `node_modules` in the worktree to run `tsc`); the authoritative integration typecheck + Playwright lock/re-grab validation is Plan 05.

## Self-Check
- Files modified exist on disk: `components/OverlayApp.tsx`, `entrypoints/overlay/index.html` — FOUND.
- Task commits present: `0f65382` (Task 1), `5e141d8` (Task 2) — FOUND.
- Structural greps GREEN: `LOCK_IFRAME_HALF_PRESENT`, `ENACTORS_PRESENT`.
- `deriveWantsCapture` unchanged (diff vs base = empty); `REQUEST_MODE_TOGGLE` occurrences = 0; Escape branch has no `preventDefault`.

## Self-Check: PASSED

---
*Phase: 06-seamless-always-on-annotate*
*Completed: 2026-07-05*
