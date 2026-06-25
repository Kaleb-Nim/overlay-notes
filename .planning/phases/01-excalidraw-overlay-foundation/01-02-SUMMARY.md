---
phase: 01-excalidraw-overlay-foundation
plan: 02
subsystem: canvas
tags: [excalidraw, react19, createRoot, iframe-overlay, self-hosted-fonts, EXCALIDRAW_ASSET_PATH, web-accessible-resources, keyboard-scoping]

# Dependency graph
requires:
  - "01-01: transparent chrome-extension:// WAR iframe (overlay.html) injected via createIframeUi with a #root placeholder"
provides:
  - "@excalidraw/excalidraw@0.18.1 installed; full default hand-drawn toolset available in the overlay"
  - "entrypoints/overlay/main.tsx — sets EXCALIDRAW_ASSET_PATH=runtime.getURL('/') before render, createRoot-mounts OverlayApp into #root, focuses the iframe on mount"
  - "components/OverlayApp.tsx — <Excalidraw handleKeyboardGlobally={false} initialData transparent> wrapper (no UIOptions restriction)"
  - "public/fonts/<Family>/*.woff2 — 234 self-hosted Excalidraw fonts, reproducible via the copy-fonts script (postinstall)"
  - "wxt.config.ts web_accessible_resources expose fonts/* + *.woff2 so chrome-extension://<id>/fonts/... resolves (offline + strict-CSP safe)"
affects: [01-03-validation, phase-02-persistence, phase-03-anchoring-and-mode]

# Tech tracking
tech-stack:
  added:
    - "@excalidraw/excalidraw@0.18.1"
  patterns:
    - "set window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/') as the FIRST statement, before any Excalidraw import (asset resolution happens at module/first-render time)"
    - "self-host fonts: copy dist/prod/fonts -> public/fonts via a re-runnable copy-fonts script wired into postinstall; declare fonts/* + *.woff2 as web_accessible_resources"
    - "mount Excalidraw via React 19 createRoot inside the iframe's own document; import '@excalidraw/excalidraw/index.css' so the stylesheet attaches to THIS iframe's <head>"
    - "keep handleKeyboardGlobally={false} (default) + iframe browsing-context isolation => tool hotkeys/Delete/Ctrl+Z stay scoped to the overlay"
    - "focus the iframe (window.focus() + #root.focus()) on mount so the first keystroke lands in Excalidraw"

key-files:
  created:
    - entrypoints/overlay/main.tsx
    - components/OverlayApp.tsx
    - public/fonts/.gitkeep
  modified:
    - package.json
    - bun.lock
    - wxt.config.ts
    - entrypoints/overlay/index.html

key-decisions:
  - "EXCALIDRAW_ASSET_PATH = runtime.getURL('/') (extension root), not '/fonts/': confirmed on-disk that the loader expects ${ASSET_PATH}fonts/<Family>/..., so fonts live at public/fonts/<Family>/*.woff2 (Open Question 1 resolved by inspection, not assumption)"
  - "copy-fonts wired into postinstall (after wxt prepare) so a fresh checkout regenerates fonts; the 234 .woff2 binaries are also committed so the extension ships fonts even pre-install"
  - "imported '@excalidraw/excalidraw/index.css' in main.tsx so Excalidraw's stylesheet attaches to the iframe document head (the iframe-not-Shadow-DOM Critical Decision makes this collision-free)"

patterns-established:
  - "overlay iframe React entry: asset-path-first, then createRoot(OverlayApp), then focus — the canonical mount sequence for the extension's Excalidraw host"
  - "OverlayApp is the single Excalidraw wrapper; future Phase-2 onChange persistence and Phase-3 mode/scroll bridge hook in here, not in main.tsx"

requirements-completed: [SKETCH-01, SKETCH-02]

# Metrics
duration: 4min
completed: 2026-06-25
---

# Phase 1 Plan 02: Mount Excalidraw in the Overlay Iframe Summary

**Excalidraw 0.18.1 mounts via React 19 `createRoot` into the transparent overlay iframe with its full default hand-drawn toolset; fonts are self-hosted (234 `.woff2` under `public/fonts`) and resolved from the extension origin via `EXCALIDRAW_ASSET_PATH = runtime.getURL('/')` so the canvas renders offline and under strict CSP, with keyboard shortcuts scoped to the iframe.**

## Performance

- **Duration:** ~4 min
- **Started:** 2026-06-25T04:40:39Z
- **Completed:** 2026-06-25T04:44:31Z
- **Tasks:** 2
- **Files modified:** 7 (3 created, 4 modified) + 234 self-hosted font binaries

## Accomplishments
- Installed `@excalidraw/excalidraw@0.18.1` (Approved in the RESEARCH Package Legitimacy Audit — no install checkpoint needed) and pulled in its React 19 peer set, building cleanly with Bun.
- Self-hosted Excalidraw fonts offline/CSP-safe: inspected the real on-disk layout (`dist/prod/fonts/<Family>/*.woff2`, 234 files across 9 families), added a re-runnable `copy-fonts` script wired into `postinstall`, copied them into `public/fonts/`, and exposed `fonts/*` + `*.woff2` as `web_accessible_resources` — no CDN/remote origin anywhere.
- `entrypoints/overlay/main.tsx` sets `window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')` as the very first statement (before any Excalidraw import, so asset resolution uses the extension origin), imports `@excalidraw/excalidraw/index.css` (stylesheet attaches to the iframe's own `<head>`), `createRoot`-mounts `OverlayApp` into `#root`, then focuses the iframe so the first keystroke lands in Excalidraw.
- `components/OverlayApp.tsx` renders `<Excalidraw handleKeyboardGlobally={false} initialData={{ appState: { viewBackgroundColor: 'transparent' } }} />` with no `UIOptions`/`canvasActions` restriction — the entire default toolset (pen, rectangle/ellipse/diamond, line, arrow, text, select/move/resize, eraser/delete, stroke color+width, undo/redo) stays enabled (SKETCH-01 + SKETCH-02); shortcuts stay scoped via the default `handleKeyboardGlobally={false}` plus iframe isolation.
- `entrypoints/overlay/index.html` replaces the plan-01 `OVERLAY-PLACEHOLDER` with an empty `#root` and a `./main.tsx` module script; `bun run build` exits 0 (Excalidraw chunk + all `fonts/*` emitted into `.output/chrome-mv3`) and `tsc --noEmit` is clean.

## Task Commits

Each task was committed atomically:

1. **Task 1: Install Excalidraw and self-host its fonts into public/** — `a18e571` (feat)
2. **Task 2: Mount Excalidraw via createRoot with asset path set before render** — `4f1aee2` (feat)

**Plan metadata (this SUMMARY):** committed separately.

## Files Created/Modified
- `entrypoints/overlay/main.tsx` (created) — iframe React entry: asset-path-first, `createRoot(<OverlayApp/>)`, focus-on-mount.
- `components/OverlayApp.tsx` (created) — thin `<Excalidraw>` wrapper, transparent background, full default toolset, shortcuts scoped.
- `public/fonts/.gitkeep` (created) — documents the copy step; the 234 `.woff2` binaries live alongside it under `public/fonts/<Family>/`.
- `package.json` / `bun.lock` (modified) — added `@excalidraw/excalidraw@0.18.1` dependency and the `copy-fonts` script (also run on `postinstall`).
- `wxt.config.ts` (modified) — `web_accessible_resources` now expose `fonts/*` + `*.woff2` alongside `overlay.html`; `use_dynamic_url` stays unset.
- `entrypoints/overlay/index.html` (modified) — empty `#root` + `./main.tsx` module script (replaced the plan-01 placeholder).

## Decisions Made
- **Asset path = `runtime.getURL('/')`, fonts at `public/fonts/<Family>/`:** I inspected `node_modules/@excalidraw/excalidraw/dist/prod/fonts` rather than assuming the sub-path (RESEARCH Open Question 1 / A1). The loader fetches `${EXCALIDRAW_ASSET_PATH}fonts/...`, so with the asset path at the extension root the fonts must mirror under `public/fonts/`. Context7 `/excalidraw/excalidraw` confirmed the documented self-host flow (copy `dist/prod/fonts`, set `EXCALIDRAW_ASSET_PATH` to the static-asset root).
- **`copy-fonts` on `postinstall`:** keeps a fresh checkout reproducible (`postinstall: wxt prepare && bun run copy-fonts`), while the committed `.woff2` binaries ensure the extension ships fonts even before install.
- **Imported `@excalidraw/excalidraw/index.css` in `main.tsx`:** the iframe-not-Shadow-DOM Critical Decision (CLAUDE.md) makes attaching Excalidraw's stylesheet to the iframe `<head>` collision-free, so the standard CSS import is correct here.
- **Focus on mount via `window.focus()` + `#root.focus()`** (RESEARCH Open Question 2) so the first hotkey/Delete/Ctrl+Z reaches Excalidraw; deeper cross-site shortcut-scoping verification is plan 01-03.

## Deviations from Plan

None — plan executed exactly as written. Both tasks' verify commands passed (`bun run build` exits 0, `tsc --noEmit` clean) with no auto-fixes. See "Issues Encountered" for two verify-command false positives that did not require any change.

## Issues Encountered
- **`bun pm ls | grep -q '@excalidraw/excalidraw@0.18'` reported FAIL** even though 0.18.1 is installed — `bun pm ls` colorizes its output, so the literal substring match misses. Confirmed the real install via `node_modules/@excalidraw/excalidraw/package.json` (`0.18.1`) and an uncolored `grep -i excalidraw`. No behavior issue; the package is correctly installed and the build links it.
- **The Task 2 `grep -riE "...|cdn"` and the no-Dexie/no-`pointerEvents:'none'` scope checks matched my own explanatory comments** ("never a CDN (T-02-01)" in `main.tsx`; "no persistence/onChange/Dexie (Phase 2) and no pointerEvents browse-mode" in `OverlayApp.tsx`). These are documentation of what is deliberately absent, not real CDN URLs, Dexie imports, or browse-mode code. A targeted re-check (`grep -inE "https?://...(cdn|unpkg|jsdelivr|esm.run)"` and `grep -inE "from ['\"]dexie"`) confirmed zero real remote URLs and zero Dexie imports in `entrypoints/` and `components/`.

## Known Stubs

None. The placeholder `#root` from plan 01-01 is now replaced by a live Excalidraw mount; no empty-data UI or placeholder text remains. Persistence (Phase 2) and the browse/annotate pointer-events mode + scroll anchoring (Phase 3) are out of scope for this plan and are not stubbed in — they are clean future extension points on `OverlayApp`.

## Manual Verification Required (deferred to plan 01-03 / end-of-phase)
`human_verify_mode` is end-of-phase, so the visual/network checks are not run here. Plan 01-03 (validation) must, with `.output/chrome-mv3` loaded unpacked and the overlay toggled on:
- Confirm the Excalidraw toolbar/tool palette + color/stroke pickers render inside the transparent iframe; draw pen/rectangle/ellipse/diamond/line/arrow/text in the hand-drawn aesthetic; select/move/resize/erase/delete, change stroke color+width, undo/redo.
- DevTools Network: font requests resolve to `chrome-extension://<id>/fonts/...` with 200s and the hand-drawn font (not a system fallback) is used — online AND offline, with NO CDN request.
- Tool hotkeys (r/o/d/a/t), Delete, and Ctrl/Cmd+Z affect only the overlay, not the host page (deeper across-sites check including strict-CSP GitHub).

## Next Phase Readiness
- The Excalidraw canvas is mounted and building; the self-hosted asset path established here is exactly what plan 01-03 validates offline/under strict CSP.
- `OverlayApp` is the single integration point for Phase 2 (`onChange` -> Dexie persistence) and Phase 3 (mode toggle + `postMessage` scroll bridge); neither is pulled forward.
- No blockers.

## Self-Check: PASSED

All created/modified files exist on disk (`entrypoints/overlay/main.tsx`, `components/OverlayApp.tsx`, `entrypoints/overlay/index.html`, `public/fonts/.gitkeep` + 234 `.woff2`, `wxt.config.ts`, `package.json`) and both task commits are present in git history (`a18e571`, `4f1aee2`). `bun run build` exits 0 and `tsc --noEmit` is clean.

---
*Phase: 01-excalidraw-overlay-foundation*
*Completed: 2026-06-25*
