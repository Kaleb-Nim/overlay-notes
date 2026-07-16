---
phase: 06-seamless-always-on-annotate
plan: 04
subsystem: ui
tags: [chrome-extension, mv3, toolbar, popup, service-worker, single-mode, react]

# Dependency graph
requires:
  - phase: 06
    plan: 01
    provides: "single-mode components/messages.ts contract (CAPTURE_STATE/isCaptureState, GRAB_TOGGLE; mode field deleted from ReportStateMessage/TabStateView)"
provides:
  - "components/ToolbarApp.tsx: two-state single-hue (green) capture pill driven by a single `capturing` boolean — consumes CAPTURE_STATE, posts GRAB_TOGGLE"
  - "components/PopupApp.tsx: two-control popup (overlay toggle + clear-with-confirm), Mode row removed"
  - "entrypoints/background.ts: mode-free per-tab TabState snapshot (badge/overlayOn/hasNotes/trust gates unchanged)"
affects: [06-05]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single-boolean capture-state mirror replaces the mode+passthrough state pair in a postMessage-driven iframe indicator"
    - "Field-deletion demolition: removing a message-contract field propagates as compiler-enforced deletions across popup + SW consumers"

key-files:
  created: []
  modified:
    - components/ToolbarApp.tsx
    - components/PopupApp.tsx
    - entrypoints/background.ts

key-decisions:
  - "Chose the 06-UI-SPEC DEFAULT (remove the popup Mode row entirely) over the allowed static 'Always-on annotate' line — deletion beats vestigial UI (D5)"
  - "Deleted the orphaned rowStyle/labelStyle/valueStyle style objects since the Mode row was their sole consumer"
  - "Kept ToolbarApp's `capturing` initial state = true to match the content-script capturing default on overlay-on"

# Metrics
duration: 3min
completed: 2026-07-05
status: complete
---

# Phase 6 Plan 04: Slim UI + SW to the Single-Mode Model Summary

**Collapsed the toolbar pill from three states to a two-state single-hue green capture indicator/control, removed the popup Mode row, and deleted the `mode` field from the service worker's per-tab snapshot — completing the mode-vocabulary removal across the UI + SW and resolving the Plan 01 deleted-symbol tripwire project-wide.**

## Performance

- **Duration:** ~3 min
- **Tasks:** 2
- **Files modified:** 3 (0 created, 3 modified)

## Accomplishments

- **Toolbar pill (Task 1):** Rewrote `components/ToolbarApp.tsx` to a single `capturing` boolean driving exactly two visual states per 06-UI-SPEC — Capturing (solid `rgba(34,139,84,0.95)` + `2px solid #16a34a`, glyph `✏️`, label `Annotate`) and Click-through (muted `rgba(34,139,84,0.35)` + `2px dashed #16a34a`, glyph `⤓`, label `Click-through`, micro-hint `click to grab`). Now consumes `CAPTURE_STATE` via `isCaptureState` and posts `{ type: GRAB_TOGGLE }` on click. Kept the WR-02 `event.source === window.parent` gate, the OVERLAY_READY handshake + cleanup, the platform-aware `⌥⇧E`/`Alt+Shift+E` hint, and `aria-keyshortcuts="Alt+Shift+E"`. Updated the aria-label to the grab/release wording.
- **Popup + SW (Task 2):** Deleted the popup Mode row, the `modeLabel` derivation, the `st.mode` read, and the now-orphaned `rowStyle`/`labelStyle`/`valueStyle` objects — the popup is now exactly two controls (overlay on/off toggle + inline two-step clear-confirm, preserved verbatim). Removed the `mode` field from `background.ts`'s local `TabState` interface, the REPORT_STATE fold write (`msg.mode`), and both GET_TAB_STATE reply objects; the badge set/clear, `hasNotes` live re-read, `overlayOn` handling, and `sender.tab?.id` / `!sender.tab` trust gates are byte-for-byte behaviorally unchanged.

## Removed Symbols (deletions — do not reference downstream)

- `ToolbarApp.tsx`: browse-grey slate fill `rgba(71,85,105,0.95)` + border `#94a3b8`, the `👁️` glyph, the `isBrowse`/`isAnnotatePassthrough`/`isAnnotateCapturing` sub-state derivations, the `mode`/`passthrough` state pair, and the old `REQUEST_MODE_TOGGLE`/`isSetMode` imports.
- `PopupApp.tsx`: `modeLabel`, the Mode `rowStyle` row, the `st.mode` read, and the orphaned `rowStyle`/`labelStyle`/`valueStyle` style objects.
- `background.ts`: the `mode` field on the local `TabState`, its REPORT_STATE fold write, and both GET_TAB_STATE reply fields.

## New Symbols (created)

- `ToolbarApp.tsx`: single `capturing` boolean state (replaces the `mode`/`passthrough` state pair).

## Task Commits

Each task was committed atomically:

1. **Task 1: Collapse the toolbar pill from 3 states to a 2-state capture indicator** - `ef13c5f` (feat)
2. **Task 2: Remove the popup Mode row and the SW mode field** - `f571ef3` (feat)

_Plan metadata (SUMMARY) committed separately after this file._

## Verification

- **Task 1 greps (my worktree):** `isCaptureState` present, `GRAB_TOGGLE` present, `Click-through` present, `aria-keyshortcuts` present; `71, 85, 105` = 0, `94a3b8` = 0, `isBrowse` = 0, `👁️` = 0, `REQUEST_MODE_TOGGLE` = 0, `isSetMode` = 0. All pass.
- **Task 2 greps:** `st.mode` = 0, `modeLabel` = 0, `rowStyle` = 0 in PopupApp; `mode:` = 0, `msg.mode` = 0, `s.mode` = 0 in background.ts; `setBadgeText` (4), `sender.tab?.id` (5), `!sender.tab` (4) all still present. All pass.
- **Typecheck:** `bun run compile` reports zero errors in the three plan-owned files (ToolbarApp.tsx, PopupApp.tsx, background.ts). The whole-project integration typecheck is exercised in Wave 3 (Plan 05) once all Wave-2 plans land; sibling-owned files (content.ts, OverlayApp.tsx, overlay/index.html) are being migrated in parallel and are out of scope here.

## Deviations from Plan

None - plan executed exactly as written. Chose the 06-UI-SPEC DEFAULT (remove the popup Mode row) over the allowed static-line alternative, as the spec recommends.

## Threat Model

- **T-06-10 (spoofed CAPTURE_STATE to the toolbar iframe, mitigate):** preserved — ToolbarApp still gates on `event.source === window.parent` (WR-02) + `isCaptureState` payload guard before repainting; the state surface shrank from a mode enum to a single boolean.
- **T-06-11 (forged REPORT_STATE mis-badges a tab, mitigate):** preserved — the `sender.tab?.id` content-origin gate is unchanged; removing the `mode` field shrinks (never widens) the payload surface.
- **T-06-SC (package installs, accept):** no packages installed this plan.

No new security surface introduced (pure deletions + a pill rewrite reusing the existing trust posture).

## Self-Check: PASSED

- Files: `components/ToolbarApp.tsx`, `components/PopupApp.tsx`, `entrypoints/background.ts` — all FOUND on disk.
- Commits: `ef13c5f` (Task 1), `f571ef3` (Task 2) — both FOUND in git history.

---
*Phase: 06-seamless-always-on-annotate*
*Completed: 2026-07-05*
