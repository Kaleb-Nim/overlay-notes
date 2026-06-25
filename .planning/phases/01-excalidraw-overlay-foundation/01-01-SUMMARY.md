---
phase: 01-excalidraw-overlay-foundation
plan: 01
subsystem: infra
tags: [wxt, chrome-mv3, react19, content-script, service-worker, iframe-overlay, createIframeUi]

# Dependency graph
requires: []
provides:
  - Buildable WXT MV3 extension (bun run build exits 0) scaffolded into the repo
  - Popup-less browser action + toggle-overlay command (Ctrl/Command+Shift+Y) that relay TOGGLE_OVERLAY to the active tab
  - Content script that injects/removes a transparent full-page fixed iframe via createIframeUi (overlay.html WAR), off by default
  - Shared message module (TOGGLE_OVERLAY constant + isToggleOverlay type guard)
  - overlay.html web-accessible-resource entrypoint with a #root placeholder for Excalidraw
affects: [01-02-excalidraw-mount, 01-03-validation, phase-02-persistence, phase-03-anchoring-and-mode]

# Tech tracking
tech-stack:
  added:
    - wxt@0.20.27
    - "@wxt-dev/module-react@1.2.2"
    - react@19.2.7
    - react-dom@19.2.7
    - "@types/chrome@0.2.0"
  patterns:
    - "iframe overlay via createIframeUi (chrome-extension:// WAR) — NOT Shadow DOM (excalidraw#7322)"
    - "background owns action.onClicked + commands.onCommand; relays a typed message to the active tab"
    - "runtime.onMessage gated behind a runtime type guard (allowlist on msg.type)"
    - "least-privilege manifest: action:{} (no popup), permissions:['activeTab'], stable WAR origin (no use_dynamic_url)"

key-files:
  created:
    - wxt.config.ts
    - entrypoints/background.ts
    - entrypoints/content.ts
    - entrypoints/overlay/index.html
    - components/messages.ts
    - package.json
    - tsconfig.json
    - .gitignore
  modified: []

key-decisions:
  - "Scaffolded WXT into a temp dir then moved files in (WXT init refuses a non-empty repo), preserving CLAUDE.md and .planning/"
  - "Dropped the scaffold popup entrypoint and Firefox build scripts: a default_popup suppresses action.onClicked (Pitfall 3) and v1 is Chrome-MV3-only"
  - "Pinned react/react-dom to exactly 19.2.7 (Excalidraw 0.18 tested range) instead of the scaffold's ^19.2.4 caret range"
  - "overlay.html ships a visible #root placeholder with no <script> so the plan builds standalone; Excalidraw main.tsx mount is deferred to plan 02"

patterns-established:
  - "iframe-overlay isolation substrate: full-page fixed transparent iframe, zIndex 2147483647, pointerEvents:'auto' (browse-mode toggle deferred to Phase 3)"
  - "typed message bridge: components/messages.ts is the single source of the TOGGLE_OVERLAY contract for both background and content script"

requirements-completed: [OVL-01]

# Metrics
duration: 6min
completed: 2026-06-25
---

# Phase 1 Plan 01: Excalidraw Overlay Foundation Summary

**WXT MV3 extension scaffolded with React 19.2.7; a popup-less action icon and Ctrl/Command+Shift+Y command toggle a transparent full-page createIframeUi overlay (chrome-extension:// WAR) that is off by default.**

## Performance

- **Duration:** 6 min
- **Started:** 2026-06-25T04:29:02Z
- **Completed:** 2026-06-25T04:35:22Z
- **Tasks:** 3
- **Files modified:** 13 created (incl. 5 icon assets)

## Accomplishments
- WXT 0.20.27 React extension scaffolded into the repo and building cleanly with Bun (`bun run build` exits 0; `tsc --noEmit` clean), React/react-dom pinned to 19.2.7, `@types/chrome` 0.2.0 — Excalidraw and Dexie deliberately NOT installed.
- Manifest wired least-privilege: `action: {}` (no popup so `onClicked` fires), `permissions: ['activeTab']`, `commands.toggle-overlay` bound to Ctrl+Shift+Y / Command+Shift+Y, and `web_accessible_resources` exposing `overlay.html` with a stable origin (no `use_dynamic_url`).
- Background service worker relays `{ type: TOGGLE_OVERLAY }` to the active tab from both the icon click and the keyboard command; the content script injects a transparent full-page fixed iframe (`createIframeUi`, zIndex 2147483647) on the first toggle and removes it on the next, with nothing mounted on fresh load.
- Toggle is gated behind the `isToggleOverlay` runtime type guard (V5 input validation / T-01-01) and `pointerEvents` is pinned to `'auto'` (the browse-mode click-through toggle is explicitly Phase 3).

## Task Commits

Each task was committed atomically:

1. **Task 1: Scaffold WXT React project with locked dependencies** - `de654df` (feat)
2. **Task 2: Wire manifest (action, commands, WAR, permissions) + overlay HTML entrypoint** - `9b5bb9e` (feat)
3. **Task 3: Background toggle relay + content-script createIframeUi transparent overlay** - `085286f` (feat)

**Plan metadata:** committed separately with this SUMMARY.

## Files Created/Modified
- `wxt.config.ts` - Manifest config: popup-less action, `activeTab`, `toggle-overlay` command, `overlay.html` WAR; `modules: ['@wxt-dev/module-react']`.
- `entrypoints/background.ts` - Service worker: `action.onClicked` + `commands.onCommand('toggle-overlay')` relay `TOGGLE_OVERLAY` to the active tab via `tabs.sendMessage`.
- `entrypoints/content.ts` - Content script (`matches: ['<all_urls>']`): `createIframeUi` transparent full-page fixed overlay; mount/remove on `TOGGLE_OVERLAY`, gated by `isToggleOverlay`.
- `entrypoints/overlay/index.html` - Iframe HTML page entrypoint (built to `overlay.html`) with a `#root` placeholder (Excalidraw mounts here in plan 02).
- `components/messages.ts` - Shared `TOGGLE_OVERLAY` constant + `isToggleOverlay` type guard.
- `package.json` - Bun scripts (`dev`/`build` → WXT, never `Bun.build`); React 19.2.7, `@types/chrome` 0.2.0.
- `tsconfig.json`, `.gitignore` - WXT TS config; ignores `.output/`, `.wxt/`, `node_modules/`.
- `public/icon/*.png` - Default action icon assets (16/32/48/96/128).

## Decisions Made
- **Temp-dir scaffold + move-in:** `wxt init` refuses a non-empty directory, so I scaffolded into a temp dir and copied the generated files into the repo root, preserving `CLAUDE.md` and `.planning/`. This is the plan's stated fallback.
- **Removed scaffold popup entrypoint:** WXT auto-generates `manifest.action.default_popup` from a `popup` entrypoint, which would silently swallow `action.onClicked` (Pitfall 3). Dropped it; popup UI is Phase 4.
- **Dropped Firefox scripts:** v1 is Chrome-MV3-only (PROJECT.md / CLAUDE.md scope), so `dev:firefox`/`build:firefox`/`zip:firefox` were removed to keep the surface minimal.
- **Pinned React exactly:** scaffold used `^19.2.4`; pinned to `19.2.7` to match Excalidraw 0.18's tested range exactly.

## Deviations from Plan

None - plan executed exactly as written. (Build, type-check, and all three task verify commands passed without auto-fixes. The temp-dir scaffold and popup-entrypoint removal are explicit plan instructions/fallbacks, not deviations.)

## Issues Encountered
- The Task 2 verify command's `! grep -q 'default_popup' wxt.config.ts` initially failed because my explanatory comments contained the literal tokens `default_popup` and `use_dynamic_url`. Rephrased the comments to describe the keys without using the literal tokens; verify then passed. No behavior change — the manifest keys were always correct (confirmed in `.output/chrome-mv3/manifest.json`).

## Known Stubs

| Stub | File | Line | Reason / Resolving plan |
|------|------|------|--------------------------|
| `OVERLAY-PLACEHOLDER` `#root` div with no `<script>` | `entrypoints/overlay/index.html` | ~30 | Intentional. This plan stands up the iframe injection substrate only; the Excalidraw React app (`main.tsx` + `createRoot(<Excalidraw>)`) mounts into `#root` in **plan 01-02**. The placeholder makes the iframe injection visually verifiable in this plan. Does not block OVL-01 (toggle plumbing), which is fully satisfied. |

## User Setup Required

None - no external service configuration required. (Manual verification is a separate phase-end step: load `.output/chrome-mv3` unpacked in Chrome and confirm icon-click + Ctrl/Command+Shift+Y toggle a transparent overlay that is absent on fresh load. `human_verify_mode` is `end-of-phase`.)

## Next Phase Readiness
- The isolation substrate (transparent `chrome-extension://` WAR iframe) is in place and building; plan 01-02 can add `main.tsx`, mount `<Excalidraw>` via `createRoot`, copy/self-host fonts, and set `EXCALIDRAW_ASSET_PATH`.
- Plan 01-03 (validation) will empirically confirm the load-bearing A3 claim (strict-CSP iframe isolation on GitHub, online + offline) and shortcut scoping.
- No blockers. The `bun pm untrusted` postinstall block reported during install is a Bun trust prompt for a transitive package's lifecycle script and does not affect the build (build and type-check both succeed without it).

## Self-Check: PASSED

All created files exist on disk (`wxt.config.ts`, `entrypoints/background.ts`, `entrypoints/content.ts`, `entrypoints/overlay/index.html`, `components/messages.ts`, `package.json`, `tsconfig.json`) and all task commits are present in git history (`de654df`, `9b5bb9e`, `085286f`).

---
*Phase: 01-excalidraw-overlay-foundation*
*Completed: 2026-06-25*
