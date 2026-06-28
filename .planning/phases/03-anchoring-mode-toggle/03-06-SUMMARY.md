---
phase: 03-anchoring-mode-toggle
plan: 06
subsystem: mode-toggle
tags: [validation, playwright, harness, gap-closure, CR-01, MODE-01, mode-toggle]
requires:
  - .claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs (the harness extended)
  - .output/chrome-mv3/toolbar.html (the rebuilt gap-closure build from 03-04/03-05)
  - components/ToolbarApp.tsx (the real toolbar <button> the harness clicks/reads)
  - entrypoints/content.ts (the REQUEST_MODE_TOGGLE receiver + SET_MODE fan-out the harness exercises)
provides:
  - "keyboard-after-draw scenario: real focused-canvas Alt+Shift+E toggle proof (CR-01 closed)"
  - "toolbar-toggle scenario: bidirectional toolbar-click mode flip proof (MODE-01)"
  - "toolbarFrame() helper + TOOLBAR_SEL for reaching the toolbar.html content frame"
  - "indicatorRow updated to read the indicator from the toolbar button (MODE-02)"
  - "captured RESULT_JSON matrix: all 11 rows PASS against the rebuilt extension"
affects:
  - .claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs
tech-stack:
  added: []
  patterns:
    - "draw-first -> assert host activeElement is the overlay iframe -> real page.keyboard.press (no host <input> focus, no synthetic host document.dispatchEvent)"
    - "click the real <button> inside the toolbar iframe content frame; assert overlay pointerEvents flips in BOTH directions (always-auto toolbar reachable in browse)"
    - "read the mode indicator from the toolbar button text + aria-label (overlay badge removed in 03-05)"
key-files:
  created: []
  modified:
    - .claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs
decisions:
  - "The new keyboard-after-draw scenario deliberately omits the ensureMode host-dispatch fallback and the hotkeyRow host-<input> focus — it asserts the host activeElement is the overlay iframe BEFORE pressing, so the keydown provably originates inside the focused canvas (the exact path CR-01 broke)."
  - "Mode flips for the indicator + toolbar scenarios are driven by the REAL toolbar click (REQUEST_MODE_TOGGLE -> SET_MODE), not the masked synthetic host dispatch, so the indicator read also re-exercises the live SET_MODE sync."
  - "Ran one-scenario-per-process (the documented reliable convention; sequential headed Chromium launches in one process are flaky), capturing each RESULT_JSON block; equivalent evidence to a single `all` run."
metrics:
  duration: ~12m
  completed: 2026-06-28
  tasks: 2
  files: 1
status: complete
---

# Phase 3 Plan 06: Gap-Closure Wave 3 (Validation) Summary

Extended the project `chrome-extension-dev` Playwright harness so it now drives the REAL post-drawing canvas-focused hotkey and the REAL toolbar-button click — the two paths the old harness masked (per D-5 / CR-01) — then ran the full matrix headed against the rebuilt `.output/chrome-mv3` and confirmed all 11 rows PASS, settling CR-01 (toggle survives canvas focus) and MODE-01 (bidirectional toolbar control) on live evidence.

## What Was Built

**Task 1 — two new scenarios + toolbar helper + indicator update (`anchor-mode-validate.cjs`)**
- Ran `bun run build` first → `.output/chrome-mv3/toolbar.html` present (gap-closure build confirmed; precondition satisfied).
- Added `TOOLBAR_SEL = 'iframe[src*="toolbar.html"]'` and a `toolbarFrame(page)` helper mirroring `overlayFrame` (reaches the toolbar iframe's content frame).
- **NEW `keyboard-after-draw` (`postDrawKeyboardToggleRow`, CR-01 / MODE-01):** overlay-on on example.com, draw a stroke via `drawRect` (which clicks into the canvas so the Excalidraw canvas/iframe takes focus), assert the host `document.activeElement` is the overlay iframe (`activeElementWasOverlayIframe`), read `pointerEvents` (`auto`), then deliver the combo via the REAL focused path — `page.keyboard.press('Alt+Shift+E')` — with NO host `<input>` focus and NO synthetic host `document.dispatchEvent`, and assert `pointerEvents` flips `auto → none`. Emits `toggledAfterCanvasFocus`.
- **NEW `toolbar-toggle` (`toolbarClickToggleRow`, MODE-01 bidirectional):** reach the toolbar content frame, click its real `<button>` (posts `REQUEST_MODE_TOGGLE`), assert overlay `pointerEvents` `auto → none`; click again and assert `none → auto` (the toolbar iframe stays `pointerEvents:'auto'`, so the second click lands while the overlay is click-through). Emits `annotateToBrowse`, `browseToAnnotate`, `bidirectional`.
- **UPDATED `indicatorRow` (MODE-02):** reads the indicator from the toolbar button's visible text + `aria-label` (the in-overlay badge was removed in 03-05), driving the mode flip via the real toolbar click. Emits `distinct`.
- **Regression guards retained as-is:** `anchorRow`, `zoomAnchorRow`, `browseRow` (gmail/notion), `hotkeyRow` (gmail/notion) — the latter legitimately keeps its host-`<input>` focus (it is the no-host-collision proof; the new draw-first scenario is the one scoped by the prohibition).
- Wired both scenarios into the `run` map (`keyboard-after-draw`, `toolbar-toggle`) and `printMatrix` (two new rows + the toolbar-sourced indicator row); updated the usage/header doc comment.
- `node -c` parses clean; all Task-1 `<verify>` greps pass.

**Task 2 — ran the matrix, recorded the verdict**
Ran each scenario headed (one-per-process) against the rebuilt `.output/chrome-mv3` (extId `hjldaljlgjbnijpmocpncjpekchomame`), capturing each `<RESULT_JSON>` block.

## Verification — Matrix Results (all PASS)

| Row | Result | Evidence |
|-----|--------|----------|
| anchor (ANCH-01 pin) | PASS | `pinnedToContent:true`, `actualViewportDeltaY:-236 == expected -236`, `longTaskCount:0` |
| anchor no-jank (longtask) | PASS | `longTaskCount:0` (coarse proxy — perceptual still human, see below) |
| browse-gmail passthrough (MODE-03) | PASS | click+wheel+text-selection pass-through all `true`; `drawingsStillVisible:true` |
| browse-notion passthrough (MODE-03) | PASS | all four pass-through assertions `true` |
| wheel-passthrough / Landmine-1 | PASS | `landmine1_wheelPassThroughFAILED:false` on both sites |
| mode-hotkey gmail no-collision (MODE-01) | PASS | `modeFlipped:true`, `hostBubbleSawCombo:0`, `noHostCollision:true` |
| mode-hotkey notion no-collision (MODE-01) | PASS | `modeFlipped:true`, `hostBubbleSawCombo:0`, `noHostCollision:true` |
| **keyboard-after-draw (CR-01 / MODE-01)** | **PASS** | `drewInk:true`, `activeElementWasOverlayIframe:true` (`src ...overlay.html`), `auto → none`, `toggledAfterCanvasFocus:true` |
| **toolbar-toggle bidirectional (MODE-01)** | **PASS** | `reachedToolbar:true`, `auto → none → auto`, `bidirectional:true` |
| zoom-anchor 80/100/150% (ANCH-01) | PASS | `allZoomsPinned:true` (each of 0.8/1.0/1.5 `pinned:true`) |
| mode-indicator distinct (MODE-02, toolbar) | PASS | annotate `✏️ Annotate` / browse `👁️ Browse` + matching aria-labels; `distinct:true` |

0 console errors across every scenario. **CR-01 is closed on evidence** (the real focused-canvas keydown now flips the mode via the overlay → content-script `REQUEST_MODE_TOGGLE` forward) and **MODE-01 is bidirectional on evidence** (the always-interactive toolbar button toggles both ways). A regression of either now FAILS the matrix instead of silently passing — the original D-5 defect is removed.

## Deviations from Plan

None — plan executed exactly as written. (Ran scenarios one-per-process per the documented `run-matrix.sh` reliability convention rather than a single `all` invocation; the captured RESULT_JSON evidence is equivalent and the Task-2 `<verify>` "RESULT_JSON" emit holds for every run.)

## Threat Surface

No new security surface. The harness loads only `.output/chrome-mv3` (the project's own build) via the bundled Chromium — no remote/CDN code, no new dependency (Playwright already present from Phase 1; no package install — T-03-SC mitigation holds). Gmail/Notion are driven on public/no-auth surfaces asserting behavior only, with no credentials and no data capture beyond pass/fail evidence (T-03-15 / T-03-16 `accept` dispositions). No production source was changed. No `## Threat Flags`.

## Known Stubs

None. The harness asserts against the real rebuilt extension; every row reports live evidence.

## Re-Queued End-of-Phase Human Verification (UAT)

The automated matrix settles correctness; these perceptual/visual items from 03-VERIFICATION remain human-judgment and are re-queued for the verifier to persist as UAT. Load the unpacked `.output/chrome-mv3` in Chrome on a real content-heavy page (and on Gmail or Notion):

1. **Anchor + smoothness (ANCH-01/02):** Draw a sketch beside a paragraph, then scroll — the sketch stays beside that paragraph with no bothersome lag/jank, and it tracks at Ctrl+/Ctrl- zoom. Scrolling with the overlay on should feel indistinguishable from (or at most marginally different than) scrolling with it off — no visible stuttering or frame drops (`longTaskCount:0` is only a coarse proxy).
2. **CR-01 hotkey-after-draw (MODE-01):** After drawing (canvas focused), press Alt+Shift+E — the mode flips annotate→browse. Press again to return to annotate.
3. **Bidirectional toolbar (MODE-01):** Click the top-right toolbar button to toggle BOTH ways (annotate→browse AND, while in browse mode, browse→annotate) — proving the control is reachable in both modes.
4. **Indicator + pass-through (MODE-02/03):** The toolbar button is an unmistakable mode indicator in BOTH modes; in browse mode, clicks/text/scroll still pass through the overlay and drawings stay visible.
5. **Phase-2 persistence regression:** Toggle the overlay off and on (or reopen the tab) — your annotations restore.

Reply "approved" or describe what looked wrong.

## Self-Check: PASSED
- FOUND: .claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs (TOOLBAR_SEL + toolbarFrame + keyboard-after-draw + toolbar-toggle + toolbar-sourced indicator)
- FOUND: .output/chrome-mv3/toolbar.html (rebuilt gap-closure build)
- FOUND commit d8f2728 (Task 1 harness changes)
- VERIFIED: node -c parses clean; all 11 matrix rows PASS with 0 console errors
