---
phase: 06-seamless-always-on-annotate
plan: 02
subsystem: content-script
tags: [chrome-extension, content-script, postMessage, pointer-events, derived-state, wheel-forwarding, hit-test, mv3]

# Dependency graph
requires:
  - phase: 06
    plan: 01
    provides: "components/messages.ts single-mode contract (CAPTURE_STATE/GRAB_TOGGLE/RELEASE_GRAB/FORCE_IDLE/WHEEL_FORWARD/SELECT_ELEMENT/ELEMENT_BOUNDS + guards; mode vocabulary deleted)"
provides:
  - "entrypoints/content.ts single always-on click-through machine: two-boolean derived-capture (wantsCapture || grabLatch), one-shot grab latch, applyCapture() pointerEvents enactor + CAPTURE_STATE broadcast"
  - "host-side wheel forwarding (WHEEL_FORWARD -> rAF-accumulated window.scrollBy) and capture-phase dblclick-to-grab hit-test (ELEMENT_BOUNDS cache -> SELECT_ELEMENT)"
affects: [06-03, 06-04, 06-05, content.ts]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Derived-state machine: pointerEvents is a pure function capturing() = wantsCapture || grabLatch; release changes the INPUTS (clear latch / FORCE_IDLE the tool), never overrides the output (RESEARCH Pattern 2 / Pitfall 5)"
    - "One-shot grab latch spent on first real engagement (CAPTURE_INTENT{true}) — the empty-canvas-click pulse (true-then-false) self-clears the latch"
    - "rAF-coalesced delta ACCUMULATOR (wheel) vs rAF-coalesced absolute read (scroll): one enactment per frame as the DoS bound at a trust boundary (T-06-04)"

key-files:
  created: []
  modified:
    - entrypoints/content.ts

key-decisions:
  - "The overlay iframe's pointerEvents is the ONLY output; the toolbar iframe stays pointerEvents:'auto' permanently and is never touched by applyCapture (pill reachable in every capture state)"
  - "onDblClick deliberately omits preventDefault/stopPropagation (accepted D3 caveat T-06-05): the first click of the double-click still reaches the host page; a synthesized dblclick can at worst self-grab THIS page's own overlay (view-state only)"
  - "Wheel deltas used raw (Chromium deltaMode 0 = pixels); no deltaMode conversion applied"

patterns-established:
  - "Single-mode content script: capturing() derived signal replaces the annotate/browse mode + forceCapture matrix that caused the SC1/SC3 desync class"

requirements-completed: [MODE-06, ANCH-03]

# Metrics
duration: 4min
completed: 2026-07-05
status: complete
---

# Phase 6 Plan 02: Single-Mode Derived-Capture Machine + Canvas-Lock Host Half Summary

**Rewrote `entrypoints/content.ts` from the annotate/browse mode matrix into a single always-on click-through machine — a two-boolean derived-capture signal (`wantsCapture || grabLatch`) with a one-shot grab latch — and added the host-side halves of the canvas lock: WHEEL_FORWARD -> rAF-accumulated `window.scrollBy`, and a capture-phase double-click-to-grab hit-test against an ELEMENT_BOUNDS cache.**

## Performance
- **Duration:** ~4 min
- **Started:** 2026-07-05T08:10Z
- **Completed:** 2026-07-05T08:14Z
- **Tasks:** 2
- **Files modified:** 1 (`entrypoints/content.ts`)

## Accomplishments
- **Demolished the mode matrix.** Deleted `mode` (+ the `'annotate' | 'browse'` union), `forceCapture`, `effectivePointerEvents()`, `broadcastSubState()`, `postModeToIframes()`, `setMode()`, and the 3-way `handleToggleRequest()`. Dropped the now-deleted imports (`SET_MODE`, `SetModeMessage`, `isRequestModeToggle`) and removed the `mode` field from the outbound REPORT_STATE payload. Confirmed via greps: `forceCapture`=0, `effectivePointerEvents`=0, `'annotate'`=0, `'browse'`=0, `SET_MODE`=0, `setMode`=0.
- **Built the derived-capture machine (RESEARCH Pattern 2).** Two module booleans `wantsCapture` / `grabLatch`, a derived `capturing = () => wantsCapture || grabLatch`, and `applyCapture()` that sets the overlay iframe's `pointerEvents` to `'auto'` iff `capturing()` (else `'none'`) and posts `CAPTURE_STATE{capturing}` to the toolbar. The toolbar iframe's `pointerEvents` is never touched (stays `'auto'`).
- **2-way grab/release (`handleGrabToggle`).** Capturing -> RELEASE: clear `grabLatch`, and if a tool is still armed (`wantsCapture`) post `FORCE_IDLE` to the overlay so it resets to Selection + clears selection, dropping the derived signal at its source (never a content-side override flag — Pitfall 5). Not capturing -> GRAB: set `grabLatch`. `onModeKeydown` (Alt+Shift+E, capture-phase, preventDefault+stopPropagation only on that combo) routes here.
- **Rewired the inbound consumers.** CAPTURE_INTENT sets `wantsCapture` and spends the one-shot latch on the first real engagement (`wantsCapture && grabLatch` -> clear). Added GRAB_TOGGLE (either iframe) -> `handleGrabToggle`, and RELEASE_GRAB (overlay only) -> clear latch + re-derive. OVERLAY_READY now primes with `applyCapture()`; NOTES_CHANGED relay unchanged.
- **Fresh overlay is click-through (D2).** `onMount` sets `pointerEvents = 'none'` and calls `applyCapture()` (both inputs start false).
- **Wheel forwarding (D1b).** WHEEL_FORWARD (overlay-source-gated + `isWheelForward`) accumulates `dx/dy` into `wheelAccX/wheelAccY` and enacts ONE `window.scrollBy` per animation frame (`wheelRafId`). Raw pixel deltas (deltaMode 0). Host scroll loops back through the existing `sendScroll` -> SCROLL_SYNC path so drawings track.
- **Double-click-to-grab (D3 §3).** `boundsCache` (`ELEMENT_BOUNDS`, overlay-source-gated + `isElementBounds`) feeds a capture-phase `onDblClick` on the host document: returns early when `capturing()`, converts client->document coords (`+scrollX/Y`), hit-tests with symmetric `HIT_PAD = 6`, and on a hit sets `grabLatch`, calls `applyCapture()`, and posts `SELECT_ELEMENT{id}`. No `preventDefault`.
- **Full teardown.** The `toggle()` off-branch removes the dblclick listener, cancels `wheelRafId`, zeroes the wheel accumulators, clears `boundsCache`, and resets `wantsCapture`/`grabLatch` — no listener/rAF leaks across on/off cycles.

## Task Commits
Each task was committed atomically:
1. **Task 1: Replace the mode matrix with the derived-capture machine** — `8c764f2` (feat)
2. **Task 2: Host-side wheel forwarding + dblclick-to-grab hit-test** — `c999eaf` (feat)

_Plan metadata (SUMMARY) committed separately after this file._

## Files Created/Modified
- `entrypoints/content.ts` — rewritten to the single-mode derived-capture machine (Task 1) plus the canvas-lock host half (Task 2). All new listeners tear down on overlay-off.

## Decisions Made
- **Derived output, never overridden.** `capturing()` is a pure function of two inputs; every release path changes an INPUT (`grabLatch=false` and/or `FORCE_IDLE` so the iframe re-derives `wantsCapture=false`). This is the structural fix for the SC1/SC3 desync class the mode/forceCapture matrix produced.
- **`onDblClick` never preventDefaults** (accepted D3 caveat / T-06-05): the first click of a double-click still reaches the host page; worst-case hostile synthesized dblclick self-grabs this page's own overlay (view-state only, no note write, no cross-page reach).
- **Wheel deltas used raw** — Chromium wheel `deltaMode` is 0 (pixels), so no conversion is applied before `window.scrollBy`.

## Deviations from Plan
None - plan executed exactly as written.

## Known Stubs
None. All data paths are wired through the Plan-01 message contract (CAPTURE_STATE, FORCE_IDLE, SELECT_ELEMENT out; CAPTURE_INTENT, GRAB_TOGGLE, RELEASE_GRAB, WHEEL_FORWARD, ELEMENT_BOUNDS in). No hardcoded/placeholder values.

## Threat Model
- **T-06-02 (spoofed WHEEL_FORWARD/ELEMENT_BOUNDS/CAPTURE_INTENT, mitigate):** implemented — every overlay-originated consumer is gated on `event.source === currentIframe.contentWindow` PLUS the Plan-01 payload guard before acting; origin never trusted (WR-01/WR-02).
- **T-06-04 (wheel-forward flood DoS, mitigate):** implemented — the rAF accumulator collapses any flood to one `window.scrollBy` per frame; only the overlay iframe can feed it (source gate).
- **T-06-05 (hostile synthesized dblclick, accept):** the capture-phase dblclick listener never preventDefaults; worst case is a self-inflicted grab of this page's own overlay (view-state only).
- **T-06-06 (forged GRAB_TOGGLE/RELEASE_GRAB, accept):** same accepted posture as URL_PUSH — worst case toggles capture on the page's own overlay; no note corruption, no cross-page effect.
- No new security surface beyond the plan's threat register. No packages installed (T-06-SC accept).

## Next Phase Readiness
- content.ts now consumes/produces exactly the Plan-01 single-mode contract. The overlay iframe (Plan 03) must emit CAPTURE_INTENT, RELEASE_GRAB, WHEEL_FORWARD, ELEMENT_BOUNDS and consume FORCE_IDLE / SELECT_ELEMENT; the toolbar (Plan 04) must consume CAPTURE_STATE and emit GRAB_TOGGLE; the SW (Plan 04) must drop the `mode` field.
- **Expected/known:** whole-project `bun run compile` remains RED until the Wave-2 sibling consumers (OverlayApp.tsx, ToolbarApp.tsx, PopupApp.tsx, background.ts) migrate off the deleted `mode`/`SET_MODE`/`REQUEST_MODE_TOGGLE` names — this is the Wave-2/Wave-3 integration gate, not a regression. `entrypoints/content.ts` typechecks clean (0 errors) in isolation.
- Runtime behavior (idle settles to `'none'` with no flap; dblclick re-grab; wheel-over-overlay scrolls host) is validated in Wave 3 (Plan 05) once all consumers are migrated.

## Self-Check: PASSED
- Files: `entrypoints/content.ts`, `06-02-SUMMARY.md` — FOUND.
- Commits: `8c764f2` (Task 1), `c999eaf` (Task 2) — FOUND in git history.
- Own-file typecheck: `bunx tsc --noEmit` reports 0 errors in `entrypoints/content.ts`.

---
*Phase: 06-seamless-always-on-annotate*
*Completed: 2026-07-05*
