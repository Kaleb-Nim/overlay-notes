---
phase: 05-smart-passthrough-shortcut
plan: 01
subsystem: ui
tags: [excalidraw, wxt, react, postMessage, pointer-events, content-script, chrome-extension]

# Dependency graph
requires:
  - phase: 03-anchoring-mode-toggle
    provides: "annotate/browse mode ownership in content.ts (setMode + pointerEvents flip), the always-interactive toolbar iframe, REQUEST_MODE_TOGGLE + SET_MODE fan-out, OverlayApp onChange change-gate + isRestoringRef re-key suppression"
  - phase: 04-per-tab-state-popup
    provides: "REPORT_STATE per-tab snapshot path + isNotesChanged overlay-source-gated consumer pattern"
provides:
  - "CAPTURE_INTENT message triad (const + CaptureIntentMessage + payload-validating isCaptureIntent) in components/messages.ts"
  - "Optional SetModeMessage.passthrough?: boolean for the toolbar's third (annotate · click-through) sub-state"
  - "deriveWantsCapture(appState) in OverlayApp — smart-passthrough intent from live Excalidraw appState (tool + selection + verified in-progress fields + cursorButton)"
  - "Change-gated CAPTURE_INTENT post (lastWantsCaptureRef), robust against mid-interaction and SPA re-key"
  - "content.ts forceCapture latch + effectivePointerEvents() + applyEffective() + broadcastSubState() + overlay-source-gated CAPTURE_INTENT consumer + overloaded handleToggleRequest() re-grab control"
affects: [05-02-shortcut-discoverability, ToolbarApp, smart-passthrough-validate harness]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "appState-derived pointer-routing intent: overlay iframe REQUESTS (CAPTURE_INTENT), content script ENACTS the pointerEvents flip"
    - "forceCapture latch state machine: armed on every annotate-enable (t=0 palette reachability), released on first engagement, re-armed by external re-grab"
    - "effective-pointerEvents computation centralizing browse-always-none + annotate force||wants over a single applyEffective() choke point"

key-files:
  created:
    - .planning/phases/05-smart-passthrough-shortcut/05-01-SUMMARY.md
  modified:
    - components/messages.ts
    - components/OverlayApp.tsx
    - entrypoints/content.ts

key-decisions:
  - "Predicate is a strict superset of D1 (tool!=='selection' || hasSelection) plus the verified 0.18.1 in-progress fields + cursorButton==='down' to never flip click-through mid-interaction (O1=b, Pitfall 1)"
  - "Re-grab overloads the existing toolbar button + Alt+Shift+E hotkey via one handleToggleRequest() (O2=a); no new control surface"
  - "forceCapture auto-releases on first CAPTURE_INTENT{true} (O3=a); SET_MODE extended with optional passthrough rather than a new triad (O4=a)"

patterns-established:
  - "CAPTURE_INTENT rides the existing onIframeMessage listener with the overlay-source gate (event.source === currentIframe.contentWindow) + isCaptureIntent — no new listener, no new teardown"
  - "Read-only intent derivation runs BEFORE the isRestoringRef early-return so the reported intent never goes stale across an SPA re-key"

requirements-completed: [MODE-04]

coverage:
  - id: D1
    description: "CAPTURE_INTENT message triad + optional SET_MODE.passthrough field exist and type-check; isCaptureIntent validates typeof wantsCapture === 'boolean'; isSetMode unchanged"
    requirement: "MODE-04"
    verification:
      - kind: integration
        ref: "bun run compile (tsc --noEmit) — passes with new exports"
        status: pass
    human_judgment: false
  - id: D2
    description: "OverlayApp derives wantsCapture from live appState (tool + selection + verified in-progress fields, never draggingElement/editingElement) and posts a single change-gated CAPTURE_INTENT per flip, before isRestoringRef return, re-normalized to idle after re-key"
    requirement: "MODE-04"
    verification:
      - kind: integration
        ref: "bun run compile (tsc --noEmit) — confirms all referenced 0.18.1 appState fields exist"
        status: pass
    human_judgment: true
    rationale: "Behavioral correctness (idle-passthrough, no-flip-mid-drag, SPA re-key re-normalization) is proven by the smart-passthrough-validate.cjs harness delivered in plan 05-02 and live-SPA human-verify; compile only proves the type contract."
  - id: D3
    description: "content.ts forceCapture latch + effectivePointerEvents() (browse always 'none'; annotate 'auto' iff forceCapture||wantsCapture) + overlay-source-gated CAPTURE_INTENT consumer + overloaded handleToggleRequest() (browse->annotate / idle-passthrough->force-capture / capturing->browse) wired into both onModeKeydown and REQUEST_MODE_TOGGLE; overlay-off reset; toolbar widened to 250px"
    requirement: "MODE-04"
    verification:
      - kind: integration
        ref: "bun run compile && bun run build — both pass, .output/chrome-mv3 emitted cleanly"
        status: pass
    human_judgment: true
    rationale: "The dead-end-free re-grab UX, first-frame palette reachability, and browse-unchanged round-trip are behavioral guarantees verified by the 05-02 Playwright harness rows + UAT; the build only proves the engine compiles and bundles."

# Metrics
duration: 12min
completed: 2026-06-29
status: complete
---

# Phase 5 Plan 01: Smart-Passthrough Engine Summary

**Annotate mode now auto-passes clicks/scroll through to the page when Excalidraw is idle (Selection tool, nothing selected, no interaction) and auto-recaptures on any tool/selection/mid-interaction — driven off live appState via a change-gated CAPTURE_INTENT message, with a forceCapture latch that kills the first-frame and re-grab dead-ends and an overloaded toolbar/hotkey re-grab control.**

## Performance

- **Duration:** ~12 min
- **Started:** 2026-06-29
- **Completed:** 2026-06-29
- **Tasks:** 3
- **Files modified:** 3

## Accomplishments
- Added the `CAPTURE_INTENT` payload-validating message triad and an optional `SetModeMessage.passthrough` field without changing any existing guard signature (`isSetMode` untouched).
- Derived `wantsCapture` in `OverlayApp.onChange` from the verified 0.18.1 `appState` contract — `activeTool.type`, `selectedElementIds`, and the in-progress fields (`newElement`/`selectionElement`/`multiElement`/`editingTextElement`/`editingLinearElement`/`resizingElement`/`selectedElementsAreBeingDragged`/`isResizing`/`isRotating`) plus `cursorButton==='down'` — change-gated and robust against SPA re-key.
- Implemented the `forceCapture` latch + `effectivePointerEvents()` + `applyEffective()` + `broadcastSubState()` in `content.ts`, with an overlay-source-gated `CAPTURE_INTENT` consumer riding the existing `onIframeMessage` listener (no new listener/teardown) and an overloaded `handleToggleRequest()` that is the single handler for both `onModeKeydown` and `REQUEST_MODE_TOGGLE`.
- `bun run compile` and `bun run build` both pass; `.output/chrome-mv3` emits cleanly.

## Task Commits

Each task was committed atomically:

1. **Task 1: CAPTURE_INTENT triad + optional SET_MODE.passthrough** - `a967aff` (feat)
2. **Task 2: derive wantsCapture + change-gated CAPTURE_INTENT post** - `375eec2` (feat)
3. **Task 3: forceCapture latch + effectivePointerEvents + consumer + overloaded toggle** - `d4c6c64` (feat)

## Files Created/Modified
- `components/messages.ts` - Added `CAPTURE_INTENT` const, `CaptureIntentMessage`, payload-validating `isCaptureIntent`, and optional `passthrough?: boolean` on `SetModeMessage`.
- `components/OverlayApp.tsx` - Added `deriveWantsCapture(appState)`, `lastWantsCaptureRef`, the change-gated `CAPTURE_INTENT` post before the `isRestoringRef` early-return, and post-re-key idle re-normalization in `handleKeyChange`'s `finally`.
- `entrypoints/content.ts` - Added `wantsCapture`/`forceCapture` module state, `effectivePointerEvents()`/`applyEffective()`/`broadcastSubState()`, rewired `setMode` through `applyEffective` with latch re-arm, added `handleToggleRequest()` wired into `onModeKeydown` + `REQUEST_MODE_TOGGLE`, the overlay-source-gated `CAPTURE_INTENT` consumer, overlay-off state reset, and widened the toolbar iframe to 250px.

## Decisions Made
- None beyond the plan — the locked decisions D1/D2/D3 and the resolved open choices (O1=b, O2=a, O3=a, O4=a, O6 widen) were implemented exactly as specified in 05-RESEARCH.md.

## Deviations from Plan

None - plan executed exactly as written.

The plan instructed importing both `CAPTURE_INTENT` and `isCaptureIntent` into `content.ts`; only `isCaptureIntent` is referenced there (the const is unused in the consumer, which reads `event.data.wantsCapture`), so only `isCaptureIntent` was imported to avoid an unused-import compile error. This is a faithful reading of the intent (the consumer needs the guard, not the const) and not a behavioral deviation.

## Issues Encountered
None. Baseline compiled clean after `bun install` (postinstall ran `wxt prepare` + `copy-fonts`), and every task verified on the first run.

## Known Stubs
None — this plan delivers the complete MODE-04 engine. The toolbar's visual third sub-state rendering + platform-aware shortcut hint (MODE-05) and the `smart-passthrough-validate.cjs` behavioral harness are intentionally scoped to plan 05-02; this plan ships the data/`passthrough` flag they consume.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- The smart-passthrough engine is complete and green; plan 05-02 can consume `SetModeMessage.passthrough` to render the third toolbar sub-state and add the platform-aware `⌥⇧E`/`Alt+Shift+E` hint, then deliver the `smart-passthrough-validate.cjs` harness.
- Behavioral proof (idle-passthrough, capture-on-tool/selection, no-flip-mid-drag, first-frame-grab, regrab-from-idle, browse-unchanged) and the live-SPA re-key + MV3-popup checks are deferred to 05-02 / human-verify per project memory.

---
*Phase: 05-smart-passthrough-shortcut*
*Completed: 2026-06-29*
