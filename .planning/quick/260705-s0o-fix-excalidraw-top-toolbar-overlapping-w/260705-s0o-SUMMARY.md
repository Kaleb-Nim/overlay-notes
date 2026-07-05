---
task: 260705-s0o-fix-excalidraw-toolbar-overlap
plan: "01"
subsystem: overlay-ui
status: complete
tags: [excalidraw, overlay, capture-state, css, postmessage]
requirements: [QUICK-TOOLBAR-HIDE]
requires:
  - CAPTURE_STATE broadcast (Phase 6 content.ts applyCapture)
  - isCaptureState guard (components/messages.ts)
provides:
  - Excalidraw UI-chrome visibility synced to derived capture state
affects:
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - entrypoints/overlay/index.html
key-files:
  created: []
  modified:
    - entrypoints/content.ts
    - components/OverlayApp.tsx
    - entrypoints/overlay/index.html
decisions:
  - "Option A (visibility <-> clickability): hide ALL Excalidraw chrome via CSS when click-through rather than restructuring the capture state machine."
  - "Direct classList mutation (not React state) for the body.overlay-idle toggle — presentation-only, low-frequency, listener closes over stable refs."
  - "body defaults to overlay-idle for a flash-free first paint (fresh overlay mounts click-through per D2)."
metrics:
  tasks: 3
  files_modified: 3
  completed: 2026-07-05
---

# Quick Task 260705-s0o: Fix Excalidraw Top-Toolbar Overlap Summary

Sync Excalidraw's UI-chrome visibility to the already-derived capture state: when the overlay is click-through, iframe-scoped CSS hides the entire `.layer-ui__wrapper` (top toolbar island, menus, footers) so host nav links are visible and clickable and no inert chrome catches a mis-click; when capturing, the chrome reappears and is genuinely clickable. Drawings (`.excalidraw__canvas*`, outside the wrapper) stay visible in both states. A pure presentation-layer change driven by the existing `CAPTURE_STATE` broadcast — the capture-derivation state machine is untouched.

## What Was Built

**Task 1 — Broadcast CAPTURE_STATE to the overlay iframe** (`entrypoints/content.ts`, commit `1f8e019`)
`applyCapture()` now posts the same `{ type: CAPTURE_STATE, capturing: capturing() }` to `currentIframe.contentWindow` alongside the existing toolbar post, via optional chaining (no-op when the overlay iframe is unmounted). No new imports; `capturing()`, the `pointerEvents` flip, and the wantsCapture/grabLatch/CAPTURE_INTENT derivation are unchanged. The existing OVERLAY_READY handshake already replies with `applyCapture()`, so the overlay iframe is primed on mount with no new handshake.

**Task 2 — Toggle body.overlay-idle from CAPTURE_STATE** (`components/OverlayApp.tsx`, commit `96a0bf9`)
Imported the existing `isCaptureState` guard. Added a branch in the mount `onMessage` handler, immediately after the `event.source !== window.parent` source gate and before the `isScrollSync` branch: `document.body.classList.toggle('overlay-idle', !event.data.capturing)` then `return`. Direct classList mutation — no new listener, teardown, or React state. All other message branches untouched.

**Task 3 — Iframe-scoped CSS + hide-from-first-paint** (`entrypoints/overlay/index.html`, commit `97a2b14`)
Verified against the installed `@excalidraw/excalidraw@0.18.1` bundle that `.layer-ui__wrapper` wraps the chrome (top-right island, footers, menus) and the canvas renders outside it under `.excalidraw__canvas` / `.excalidraw__canvas-wrapper`. Added:
- Base transition on `.layer-ui__wrapper` (`opacity 0.15s ease, visibility 0s`) so chrome fades in and is clickable immediately when capturing resumes.
- Idle-hide rule `body.overlay-idle .layer-ui__wrapper { opacity:0; visibility:hidden; pointer-events:none; transition: opacity 0.15s ease, visibility 0s 0.15s; }` — the delayed visibility flip keeps the wrapper visible during fade-out then removes it from the accessibility/tab order + pointer routing.
- `<body class="overlay-idle">` default so a freshly mounted (click-through) overlay shows no chrome before the primed CAPTURE_STATE arrives — no toolbar flash.
The three pre-existing pan/zoom affordance hide rules are unchanged; the canvas is never hidden.

## Data Flow (as wired)

`content.ts applyCapture()` → posts `CAPTURE_STATE{capturing}` to the overlay iframe → `OverlayApp onMessage` → `document.body.classList.toggle('overlay-idle', !capturing)` → iframe-scoped CSS hides `.layer-ui__wrapper` when idle. The primed CAPTURE_STATE (from the OVERLAY_READY → `applyCapture()` reply) confirms/flips the `overlay-idle` default on mount.

## Verification

- `bunx wxt prepare` regenerated types (node_modules was absent in the worktree — ran `bun install` first, bun.lock committed).
- `bun run compile` (`tsc --noEmit`) passes clean after each task.
- `bun run build` succeeds (`.output/chrome-mv3/`, 21.11 MB total).
- Greps confirm the wiring: `currentIframe?.contentWindow?.postMessage` = 4 (was 3), `isCaptureState` = 2 and `classList.toggle('overlay-idle'` = 1 in OverlayApp, `overlay-idle` = 4 and `layer-ui__wrapper` = 3 in overlay/index.html.

**Human-check (not Playwright-addressable per the project MV3 validation note):** load `.output/chrome-mv3/` unpacked in Chrome, open a site with a top nav (e.g. github.com), toggle the overlay ON. Confirm: (a) click-through default hides the Excalidraw top toolbar and the site nav is clickable; (b) earlier drawings stay visible; (c) grabbing (pill / Alt+Shift+E) makes chrome reappear and be clickable; (d) releasing hides it again with a brief fade; (e) the always-interactive toolbar pill still works in both states.

## Deviations from Plan

None — plan executed exactly as written.

## Threat Surface

No new security surface. The only new boundary crossing (CAPTURE_STATE to the overlay iframe) reuses the existing `event.source === window.parent` gate + `isCaptureState` payload guard; worst case of a forged CAPTURE_STATE is cosmetically hiding/showing this page's own overlay chrome (register T-QT-01, accepted). No package installs.

## Known Stubs

None.

## Self-Check: PASSED

- Files present: entrypoints/content.ts, components/OverlayApp.tsx, entrypoints/overlay/index.html
- Commits present: 1f8e019, 96a0bf9, 97a2b14
