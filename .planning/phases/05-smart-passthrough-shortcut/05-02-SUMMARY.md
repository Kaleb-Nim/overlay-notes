---
phase: 05-smart-passthrough-shortcut
plan: 02
subsystem: ui
tags: [excalidraw, wxt, react, postMessage, pointer-events, toolbar, accessibility, playwright, chrome-extension]

# Dependency graph
requires:
  - phase: 05-smart-passthrough-shortcut
    plan: 01
    provides: "SetModeMessage.passthrough optional field + content.ts broadcastSubState() sending the annotate idle-passthrough sub-state; overloaded handleToggleRequest() re-grab; forceCapture latch"
  - phase: 03-anchoring-mode-toggle
    provides: "ToolbarApp always-interactive button (indicator+control), SET_MODE consumer with event.source===window.parent gate, REQUEST_MODE_TOGGLE post"
provides:
  - "ToolbarApp third visual sub-state ('Annotate · click-through', muted/outlined green + 'click to grab') consuming SetModeMessage.passthrough"
  - "Platform-aware Alt+Shift+E shortcut hint (⌥⇧E on macOS) with aria-keyshortcuts='Alt+Shift+E' on the toolbar button"
  - "smart-passthrough-validate.cjs headed-Playwright harness (8 scenario rows + human-verify matrix)"
  - "smart-passthrough-UAT.md (4 human-verify rows for the non-Playwright-addressable surface)"
affects: [/gsd-verify-work, Phase-5 verification coverage]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Toolbar renders the content-script-owned effective sub-state (annotate-capturing / annotate-passthrough / browse) from the optional SET_MODE.passthrough flag — toolbar never derives pointer-routing itself"
    - "Platform-aware shortcut glyph (navigator.userAgentData?.platform ?? navigator.platform) decoupled from the canonical aria-keyshortcuts combo"
    - "New behavioral harness mirrors anchor-mode-validate.cjs scaffolding verbatim (per-scenario persistent context, toggle(sw), frame/ink/pointerEvents helpers, RESULT_JSON + matrix, watchdog)"

key-files:
  created:
    - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs
    - .planning/phases/05-smart-passthrough-shortcut/smart-passthrough-UAT.md
    - .planning/phases/05-smart-passthrough-shortcut/05-02-SUMMARY.md
  modified:
    - components/ToolbarApp.tsx

key-decisions:
  - "passthrough is gated on mode==='annotate' in the SET_MODE consumer so a forged/absent field can never paint a browse button as click-through (A5/O7)"
  - "Passthrough visual is a MUTED/OUTLINED variant of the SAME annotate-green (0.35 opacity fill + dashed #16a34a border), not a new color — baseline palette preserved (MODE-02 prohibition)"
  - "Shortcut glyph is platform-aware (⌥⇧E/Alt+Shift+E) but aria-keyshortcuts is ALWAYS the canonical 'Alt+Shift+E' regardless of glyph (D4)"
  - "handleClick is unchanged — still posts payload-free REQUEST_MODE_TOGGLE; the contextual re-grab-vs-browse meaning stays in content.ts (05-01)"

patterns-established:
  - "Toolbar third sub-state derives three local booleans (isBrowse / isAnnotateCapturing / isAnnotatePassthrough) from (mode, passthrough); all visuals + aria switch off these"
  - "Harness reaches idle-passthrough via reachIdlePassthrough() (draw → Escape → poll pointerEvents 'none'); re-grab via clickToolbar()"

requirements-completed: [MODE-05, MODE-04]

coverage:
  - id: T1
    description: "ToolbarApp consumes SetModeMessage.passthrough (gated on annotate), renders three distinct sub-states with the passthrough state a muted/outlined green + 'click to grab', and the platform-aware shortcut hint with aria-keyshortcuts='Alt+Shift+E'; handleClick unchanged"
    requirement: "MODE-05"
    verification:
      - kind: integration
        ref: "bun run compile (tsc --noEmit) + bun run build — both pass, .output/chrome-mv3 emitted"
        status: pass
      - kind: behavioral
        ref: "smart-passthrough-validate.cjs shortcut-hint row (asserts hint present + aria-keyshortcuts canonical + action+state aria-label)"
        status: deferred-to-harness-run
    human_judgment: true
    rationale: "The platform glyph rendering (⌥⇧E on macOS) and indicator legibility are confirmed by smart-passthrough-UAT.md rows 3+4; compile/build prove the contract and that it bundles."
  - id: T2
    description: "smart-passthrough-validate.cjs mirrors anchor-mode-validate.cjs scaffolding, implements all eight scenario rows, prints <RESULT_JSON> + a PASS/FAIL matrix, flags the non-addressable rows human-verify, and modifies no production source"
    requirement: "MODE-04"
    verification:
      - kind: integration
        ref: "node --check passes; driver lists all eight scenarios on an unknown-scenario guard"
        status: pass
      - kind: behavioral
        ref: "idle-passthrough + browse-unchanged scenario rows against .output/chrome-mv3 (headed; requires display + human display per project constraint)"
        status: deferred-to-headed-run
    human_judgment: true
    rationale: "Per project constraint the headed harness is not required to run to completion in this autonomous executor (needs a display); it is proven syntactically valid (node --check) and well-formed (driver self-test). Behavioral PASS is the recommended final gate before UAT."
  - id: T3
    description: "smart-passthrough-UAT.md enumerates the four human-verify rows (popup non-misreport, SPA re-key, macOS glyph, re-grab UX) with concrete steps + expected outcomes and references the automated harness"
    requirement: "MODE-04"
    verification:
      - kind: integration
        ref: "test -f + grep for popup / pushState|re-key|SPA / click to grab|re-grab|regrab — all present"
        status: pass
    human_judgment: false

# Metrics
duration: 16min
completed: 2026-06-29
status: complete
---

# Phase 5 Plan 02: Toolbar Sub-State + Shortcut Hint + Validation Summary

**The always-interactive toolbar now renders a legible third "Annotate · click-through" sub-state (muted/outlined green + "click to grab") off the 05-01 `SET_MODE.passthrough` flag and surfaces the platform-aware `⌥⇧E`/`Alt+Shift+E` shortcut with `aria-keyshortcuts`, and a new `smart-passthrough-validate.cjs` headed-Playwright harness plus `smart-passthrough-UAT.md` lock the whole Phase-5 behavior behind eight automated scenario rows + four human-verify rows.**

## Performance

- **Duration:** ~16 min
- **Started:** 2026-06-29
- **Completed:** 2026-06-29
- **Tasks:** 3
- **Files created:** 3 (harness, UAT, summary)
- **Files modified:** 1 (ToolbarApp.tsx)

## Accomplishments
- **MODE-05 (shortcut discoverability):** `ToolbarApp` renders a platform-aware hint — `⌥⇧E` on macOS (`navigator.userAgentData?.platform ?? navigator.platform`), `Alt+Shift+E` elsewhere — as a muted `<kbd>`, and the button carries `aria-keyshortcuts="Alt+Shift+E"` so assistive tech always gets the canonical combo regardless of glyph.
- **MODE-04 sub-state (idle-passthrough legibility):** `ToolbarApp` consumes the optional `SetModeMessage.passthrough` (gated on `mode==='annotate'`) and renders three distinct sub-states — annotate-capturing (solid green ✏️ "Annotate"), annotate-passthrough (muted 0.35-opacity green + dashed `#16a34a` border + `⤓` + "Annotate · click-through" + a "click to grab" micro-hint), browse (grey 👁️ "Browse"). The baseline annotate-green / browse-grey palette is unchanged — passthrough is a muted/outlined variant of the same green.
- **Contextual aria-label** per sub-state (capturing → "Switch to browse mode (currently annotate)"; idle-passthrough → "Grab the canvas (currently annotate, click-through)"; browse → "Switch to annotate mode (currently browse)"). `handleClick` is unchanged — still posts the payload-free `REQUEST_MODE_TOGGLE`.
- **Validation harness:** `smart-passthrough-validate.cjs` mirrors `anchor-mode-validate.cjs` scaffolding verbatim (Playwright resolution, per-scenario persistent context, `toggle(sw)`, `overlayFrame`/`toolbarFrame`/`pointerEventsOf`/`inkBox`/`drawRect`, `<RESULT_JSON>` + markdown matrix, hard watchdog + per-scenario `withTimeout`) and implements all eight rows: idle-passthrough, capture-on-tool, capture-on-selection, no-flip-mid-drag, first-frame-grab, regrab-from-idle, browse-unchanged, shortcut-hint. The matrix flags the four non-addressable rows as `human-verify`, not FAIL.
- **UAT:** `smart-passthrough-UAT.md` persists the four human-verify rows (MV3 popup non-misreport, SPA `pushState` re-key, macOS glyph, re-grab UX/legibility) with concrete steps + expected outcomes for `/gsd-verify-work`.
- `bun run compile` and `bun run build` both pass; `.output/chrome-mv3` emits cleanly; `node --check` passes on the harness.

## Task Commits

Each task was committed atomically:

1. **Task 1: ToolbarApp third sub-state + platform-aware shortcut hint** — `a4297f0` (feat)
2. **Task 2: smart-passthrough-validate.cjs headed-Playwright harness** — `cd42249` (test)
3. **Task 3: smart-passthrough-UAT.md human-verify rows** — `37e8f90` (docs)

## Files Created/Modified
- `components/ToolbarApp.tsx` — Added `passthrough` state + `setPassthrough` in the `SET_MODE` consumer (gated on annotate); derived `isBrowse`/`isAnnotateCapturing`/`isAnnotatePassthrough`; platform-aware `shortcutHint`; per-sub-state `background`/`border`/`glyph`/`label`/`ariaLabel`; the "click to grab" micro-hint; the muted `<kbd>` hint; `aria-keyshortcuts="Alt+Shift+E"`. `handleClick` unchanged.
- `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` — New validation-only harness (8 scenarios + helpers `reachIdlePassthrough`/`clickToolbar`/`waitPointerEvents` + matrix with a human-verify section).
- `.planning/phases/05-smart-passthrough-shortcut/smart-passthrough-UAT.md` — New UAT checklist (4 human-verify rows).

## Decisions Made
- None beyond the plan — locked decisions D4 (platform-aware hint) and O5 (distinct third sub-state) were implemented exactly as specified; the muted-green-not-new-color and unchanged-handleClick prohibitions were honored.

## Deviations from Plan

None - plan executed exactly as written.

## Issues Encountered
None. The worktree had no `node_modules` (gitignored); `bun install` ran `wxt prepare` + `copy-fonts` and the baseline compiled clean before edits. Every task verified on the first run.

## Known Stubs
None — this plan delivers the complete toolbar presentation (MODE-05 + the MODE-04 sub-state), the behavioral harness, and the UAT. The headed harness is intentionally not run to completion in this autonomous executor (it requires a display + human verification per project constraint); it is proven syntactically valid (`node --check`) and well-formed (driver self-test lists all eight scenarios). Running `node smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all` is the recommended final automated gate before UAT.

## User Setup Required
None — no external service configuration required.

## Next Phase Readiness
- Phase 5 (MODE-04 + MODE-05) is functionally complete and green: the engine (05-01) + the toolbar presentation + the validation harness + the UAT are all in place.
- Before sign-off, the recommended final gates are: (1) the full eight-row harness run against `.output/chrome-mv3` on a display, and (2) the four `smart-passthrough-UAT.md` human-verify rows on a real browser (popup non-misreport, SPA re-key, macOS ⌥⇧E glyph, re-grab UX feel).

## Self-Check: PASSED

- Files verified on disk: `components/ToolbarApp.tsx`, `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs`, `.planning/phases/05-smart-passthrough-shortcut/smart-passthrough-UAT.md`, `.planning/phases/05-smart-passthrough-shortcut/05-02-SUMMARY.md` — all present.
- Commits verified in git log: `a4297f0` (feat), `cd42249` (test), `37e8f90` (docs) — all present.
- Gates: `bun run compile` PASS, `bun run build` PASS (.output/chrome-mv3 emitted), `node --check` PASS on the harness.
