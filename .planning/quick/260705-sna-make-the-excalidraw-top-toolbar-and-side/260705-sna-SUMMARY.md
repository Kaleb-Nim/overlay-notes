---
phase: quick
plan: 260705-sna
subsystem: ui
tags: [excalidraw, chrome-extension, wxt, pointer-events, postmessage, chrome-storage]

requires:
  - phase: 06-seamless-always-on-annotate
    provides: derived-capture model (wantsCapture/grabLatch), unified iframe message listener, ELEMENT_BOUNDS pattern, always-interactive toolbar pill
provides:
  - Translucent Excalidraw UI chrome (single --island-bg-color rgba override, light + dark)
  - UI-chrome hover hit-test (UI_RECTS/UI_HOVER) so toolbar/panel clicks land on Excalidraw while the overlay is click-through
  - Persisted top/bottom Excalidraw-toolbar position (toolbarPosition in chrome.storage.local) with a move button on the pill
affects: [overlay UI, smart-passthrough, toolbar pill]

tech-stack:
  added: []
  patterns:
    - "Third pointer-events input (hoverUI) widens iframe interactivity without touching the derived-capture model"
    - "Extension-page iframes share settings via browser.storage.local + storage.onChanged (no postMessage channel)"

key-files:
  created:
    - entrypoints/overlay/overlay-ui.css
  modified:
    - entrypoints/overlay/main.tsx
    - components/messages.ts
    - components/OverlayApp.tsx
    - components/ToolbarApp.tsx
    - entrypoints/content.ts
    - wxt.config.ts

key-decisions:
  - "Toolbar-bottom CSS uses the plan's PRIMARY candidate (flex column + justify-content:flex-end on .FixedSideContainer_side_top), plus position:relative on .App-menu_top so the style panel can anchor above the row (its default containing block is the FULL-height FixedSideContainer, which would have pushed bottom:calc(100%+...) off-screen)"
  - "Island translucency alpha = 0.72 (the plan's suggested starting value; range 0.72-0.85 available if icons wash out)"
  - "Hamburger .dropdown-menu re-anchored to open upward under html.toolbar-bottom (not in plan text but required so the menu is not clipped below the viewport in bottom mode)"
  - "Manifest gains the 'storage' permission — required for chrome.storage.local in the extension-page iframes (found by the validation matrix; both iframes crashed at mount without it)"

patterns-established:
  - "UI_RECTS/UI_HOVER: enter-detection on the host (pointermove hit-test vs cached client rects), exit-detection in the iframe (target.closest leave-detection) — the two halves of hover routing across a pointerEvents flip"

requirements-completed: [QUICK-260705-SNA]

coverage:
  - id: D1
    description: "Excalidraw top toolbar island + left style panel render translucent (host nav readable beneath); toolbar-bottom CSS present in bundle"
    requirement: QUICK-260705-SNA
    verification:
      - kind: automated
        ref: "bun run compile && bun run build && grep -rq 'toolbar-bottom' .output/chrome-mv3/ && grep -rq 'island-bg-color' .output/chrome-mv3/"
        status: pass
    human_judgment: true
    rationale: "Translucency legibility and bottom-position layout (panel opens upward, footer clearance) are visual judgments in a headed browser"
  - id: D2
    description: "Clicking an Excalidraw toolbar tool while the overlay is idle arms the tool instead of clicking the host nav link beneath; empty-area idle clicks still pass through"
    requirement: QUICK-260705-SNA
    verification:
      - kind: automated
        ref: "bun run compile && bun run build && grep -rq 'UI_RECTS' .output/chrome-mv3/ && grep -rq 'UI_HOVER' .output/chrome-mv3/"
        status: pass
      - kind: e2e
        ref: "bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh .output/chrome-mv3 (permissive/github/offline/shortcut all PASS)"
        status: pass
    human_judgment: true
    rationale: "The hover->click routing needs a real pointer over a real site with a top navbar; the harness does not synthesize hover-then-click sequences over iframe chrome"
  - id: D3
    description: "Move button on the pill flips the Excalidraw toolbar to bottom/top; choice persists across reloads and browser restarts via chrome.storage.local"
    requirement: QUICK-260705-SNA
    verification:
      - kind: automated
        ref: "bun run compile && bun run build && grep -rq 'toolbarPosition' .output/chrome-mv3/ && manifest permissions == ['activeTab','storage']"
        status: pass
    human_judgment: true
    rationale: "Persistence across browser restart and both-position click routing are interactive checks"

duration: ~45min
completed: 2026-07-05
status: complete
---

# Quick Task 260705-sna: Excalidraw Toolbar Translucency + Idle Click Routing + Move Option Summary

**Excalidraw UI chrome is now translucent, clickable while the overlay is click-through (host pointermove hit-test vs iframe-reported UI_RECTS flips the iframe interactive on hover), and repositionable top/bottom via a persisted chrome.storage.local setting on the pill.**

## Performance

- **Duration:** ~45 min (including a mid-run connection-error resume)
- **Started:** 2026-07-05T12:52:34Z
- **Tasks:** 3/3 completed
- **Files modified:** 7 (1 created)

## Accomplishments

- **Click-routing bug fixed (the core issue):** while idle/click-through, the overlay iframe now reports its UI-chrome client rects (`UI_RECTS`, viewport coords, 1:1 with host coords because the iframe is full-viewport `fixed inset:0`); the content script hit-tests host pointermoves against them (4px pad) and widens `pointerEvents` to `'auto'` via a third input `hoverUI` — so clicking a toolbar tool arms the tool instead of activating the nav link beneath. Exit path is the overlay's own leave-detection (`UI_HOVER{overUI:false}` via `target.closest`), since the host stops seeing pointermove once the iframe is interactive. The derived-capture model (`wantsCapture`/`grabLatch`), pill repaint semantics (CAPTURE_STATE stays `capturing()` only), and latch spend are untouched.
- **Translucent chrome:** one `--island-bg-color` rgba override (0.72 alpha, light `rgba(255,255,255,.72)` / dark `rgba(35,35,41,.72)`) covers the toolbar island, style panel, dropdowns and zoom/undo footer. No `opacity`, no `backdrop-filter` (the iframe cannot sample the host page behind it).
- **Move-toolbar option:** a `⇅` button next to the pill writes `toolbarPosition` to `browser.storage.local`; OverlayApp applies `html.toolbar-bottom` on mount + on `storage.onChanged` and re-measures the UI rects (a class flip fires no Excalidraw onChange, so the storage listener is the only re-measure trigger). Setting survives reloads, new tabs and browser restarts.

## Task Commits

1. **Task 1: Translucent Excalidraw UI chrome + toolbar-bottom CSS** — `8afe090` (feat)
2. **Task 2: UI-chrome hover hit-test** — `96d4098` (fix)
3. **Task 3: Move-toolbar option (persisted top/bottom toggle)** — `1373466` (feat)
4. **Deviation fix: `storage` permission** — `1b61335` (fix)

## Files Created/Modified

- `entrypoints/overlay/overlay-ui.css` — created: `--island-bg-color` rgba overrides + `html.toolbar-bottom` rules (flex-to-bottom container, footer-clearance margin, style panel + dropdown re-anchored upward)
- `entrypoints/overlay/main.tsx` — imports overlay-ui.css AFTER the Excalidraw stylesheet
- `components/messages.ts` — `UI_RECTS` (+`UI_RECTS_MAX=12`, payload-validating `isUiRects`) and `UI_HOVER` (boolean `isUiHover`), mirroring ELEMENT_BOUNDS/CAPTURE_INTENT trust posture
- `components/OverlayApp.tsx` — `postUiRects` producer (change-gated on rounded-rect JSON; rAF single-frame scheduler fired from mount, resize, and onChange), capture-phase pointermove leave-detection, `toolbar-bottom` class application from storage + re-measure on change
- `components/ToolbarApp.tsx` — flex row wrapping the pill + new `⇅` move button; reads/writes/subscribes `toolbarPosition` directly via `browser.storage.local`
- `entrypoints/content.ts` — `hoverUI`/`uiRects` state, widened pointerEvents expression, passive capture-phase host pointermove hit-test (ENTER half), `isUiRects`/`isUiHover` consumer branches (overlay-source-gated), full teardown + reset in toggle-off, toolbar iframe width 250→300px
- `wxt.config.ts` — `permissions: ['activeTab', 'storage']`

## Decisions Made

- **Toolbar-bottom CSS candidate:** the plan's PRIMARY candidate (flex column + `justify-content:flex-end` on `.FixedSideContainer_side_top`), with two verified-necessary additions: `position:relative` on `.App-menu_top` (the style panel's nearest positioned ancestor is otherwise the FULL-height FixedSideContainer, so the plan's `bottom: calc(100% + 0.75rem)` would anchor it off-screen above the viewport) and `margin-bottom: 3.25rem` on the row to clear the bottom-left zoom/undo footer.
- **Final alpha for `--island-bg-color`:** 0.72 (plan's suggested start of the 0.72–0.85 range).
- **UI_RECTS selector list (as planned):** `.excalidraw .Island, .excalidraw .App-toolbar-container, .excalidraw .dropdown-menu-button, .excalidraw .undo-redo-buttons, .excalidraw .zoom-actions, .excalidraw .footer-center` — all verified present in the 0.18.1 bundle. Leave-detection uses the broader closest() list including `.dropdown-menu, .Modal, .Dialog`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Missing `storage` permission crashed both extension-page iframes**
- **Found during:** overall verification (headed validation matrix) after Task 3
- **Issue:** `browser.storage.local.get` threw `Cannot read properties of undefined (reading 'local')` in overlay.html and toolbar.html — the manifest requested only `activeTab`, and `chrome.storage` is undefined without the `storage` permission. Excalidraw never mounted (all matrix rows FAILED).
- **Fix:** added `'storage'` to `manifest.permissions` in wxt.config.ts (least-privilege note updated: storage.local holds ONLY the tiny settings flag; note data stays in IndexedDB/Dexie).
- **Files modified:** wxt.config.ts
- **Verification:** rebuilt; manifest shows `['activeTab','storage']`; matrix re-run — permissive/github/offline/shortcut all PASS with 0 console errors.
- **Committed in:** `1b61335`

**2. [Rule 2 - Missing critical functionality] Hamburger dropdown clipped in bottom mode**
- **Found during:** Task 1 (CSS design against the verified bundle layout)
- **Issue:** `.dropdown-menu` opens downward (`top:100%`); with the toolbar row at the viewport bottom it would render below the viewport / under the footer.
- **Fix:** `html.toolbar-bottom .excalidraw .dropdown-menu { top:auto; bottom:100%; }` (mirrors Excalidraw's own mobile bottom-bar variant).
- **Files modified:** entrypoints/overlay/overlay-ui.css
- **Committed in:** `8afe090` (part of task commit)

---

**Total deviations:** 2 auto-fixed (1× Rule 1, 1× Rule 2). **Impact:** both necessary for correctness; no scope creep.

## Deferred Issues

- **`z-index/sticky` matrix row FAILs (pre-existing, NOT caused by this task):** the row asserts `topmostIsOverlay` via `document.elementFromPoint`, which skips `pointer-events:none` elements. Since Phase 6 (06-02) the overlay mounts click-through by default, so the probe can never return the iframe. At probe time `hoverUI=false`, so this task's widened expression yields the identical `'none'` — behavior unchanged. The plan's own regression list ("permissive, github, offline, shortcut") excludes this row. Fix belongs in the harness (assert zIndex + presence instead of elementFromPoint, or grab before probing).

## Issues Encountered

- Executor run was interrupted by an API connection error mid-Task-2; resumed from the Task-1 commit with no rework (working tree was clean at the interrupt point).
- Worktree had no `node_modules`; ran `bun install` + `bunx wxt prepare` before first compile (per the project's stale-`.wxt`-types note).

## Known Stubs

None — no placeholder values or unwired data paths were introduced.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: permission-expansion | wxt.config.ts | Manifest permission set grew from `[activeTab]` to `[activeTab, storage]`. `chrome.storage.local` is extension-scoped (not page-readable); used only for the `toolbarPosition` settings flag. Not in the plan's threat model (which covered only the two postMessage boundaries). |

## Verification Results

1. `bun run compile` (tsc --noEmit) — PASS
2. `bun run build` (wxt build) — PASS; bundle greps: `toolbar-bottom`, `island-bg-color`, `UI_RECTS`, `UI_HOVER`, `toolbarPosition` all present in `.output/chrome-mv3/`
3. Validation matrix (`run-matrix.sh`, headed): permissive-online PASS, github-online (A3) PASS, offline PASS, shortcut-scoping PASS — the plan's full regression set; 0 console errors. (`z-index/sticky` FAIL is pre-existing — see Deferred Issues.)
4. Human visual check (translucency legibility, idle toolbar click arms tool, bottom-position layout, persistence across restart) — REQUIRES HUMAN VERIFY in a headed browser on a site with a top navbar (e.g. github.com).

## User Setup Required

None — no external service configuration required. (Chrome will show the extension now uses the "storage" permission on update; no user action needed.)

## Self-Check: PASSED

- `entrypoints/overlay/overlay-ui.css` — FOUND
- Commits `8afe090`, `96d4098`, `1373466`, `1b61335` — FOUND in git log
- Working tree clean; no unexpected deletions in any task commit
