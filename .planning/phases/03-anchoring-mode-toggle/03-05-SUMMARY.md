---
phase: 03-anchoring-mode-toggle
plan: 05
subsystem: mode-toggle
tags: [messaging, iframe, toolbar, mode-toggle, gap-closure, CR-01]
requires:
  - components/messages.ts (REQUEST_MODE_TOGGLE triad + isRequestModeToggle, from 03-04)
  - entrypoints/toolbar/index.html (toolbar.html WXT entrypoint, from 03-04)
  - components/ToolbarApp.tsx (toolbar button: REQUEST_MODE_TOGGLE on click + OVERLAY_READY handshake, from 03-04)
  - entrypoints/content.ts (overlay iframe lifecycle + setMode + OVERLAY_READY handshake)
  - components/OverlayApp.tsx (iframe-side message listener + SCROLL_SYNC anchoring)
provides:
  - second always-interactive toolbar iframe lifecycle in the content script (mount + parallel teardown)
  - unified source-validated window message listener (OVERLAY_READY both iframes + inbound REQUEST_MODE_TOGGLE)
  - SET_MODE fan-out to BOTH iframes (postModeToIframes helper)
  - CR-01 send side: OverlayApp capture-phase Alt+Shift+E forwarder posting REQUEST_MODE_TOGGLE to window.parent
affects:
  - entrypoints/content.ts
  - components/OverlayApp.tsx
tech-stack:
  added: []
  patterns:
    - "second createIframeUi mounted AFTER the main overlay iframe so DOM order breaks the z-index tie (toolbar stacks above)"
    - "always-interactive control iframe: pointerEvents:'auto' set once in onMount and NEVER toggled by setMode (reachable in both modes)"
    - "unified window 'message' listener registered before either iframe mounts, source-validated against BOTH iframes' contentWindow"
    - "child->parent capture-phase hotkey forwarder crossing the frame boundary that a focused-canvas keydown cannot (CR-01 fix)"
key-files:
  created: []
  modified:
    - entrypoints/content.ts
    - components/OverlayApp.tsx
decisions:
  - "The unified message listener is registered in the toggle() on-branch BEFORE either iframe is created/mounted, so a fast-loading iframe's OVERLAY_READY can never be missed (replaces the per-onMount onReady listener)."
  - "OVERLAY_READY now answers with BOTH sendUrlPush() (overlay re-key; toolbar ignores URL_PUSH) AND postModeToIframes(mode), so a late-mounting toolbar OR overlay is primed with the live mode race-free."
  - "setMode flips pointerEvents on ONLY the main overlay iframe; the toolbar iframe's pointerEvents stays 'auto' at all times — that is the single mechanism that keeps the toggle clickable in browse mode."
  - "REQUEST_MODE_TOGGLE is accepted from EITHER iframe's contentWindow (overlay hotkey forward OR toolbar click); both are source-validated before setMode toggles. The host-capture onModeKeydown is retained for the host-focus case (mutually exclusive by focus location — no double-toggle)."
metrics:
  duration: ~7m
  completed: 2026-06-27
  tasks: 2
  files: 2
status: complete
---

# Phase 3 Plan 05: Gap-Closure Wave 2 — Content-Script + Overlay Wiring Summary

Wired the wave-1 contract + toolbar surface together: the content script now mounts a SECOND always-interactive toolbar iframe (clickable in both modes), source-validates and enacts inbound `REQUEST_MODE_TOGGLE` from either iframe, and fans `SET_MODE` out to both — while the overlay iframe forwards Alt+Shift+E to its parent so the toggle hotkey survives canvas focus (closing CR-01) and its now-redundant display-only badge is removed.

## What Was Built

**Task 1 — `entrypoints/content.ts` (toolbar lifecycle + unified listener + inbound toggle + SET_MODE fan-out + parallel teardown)**
- Imported `isRequestModeToggle`.
- Added module-scoped `toolbarUi` + `toolbarIframe` refs (parallel to `ui` / `currentIframe`).
- Added `postModeToIframes(m)` — posts `{ type: SET_MODE, mode: m }` (targetOrigin `'*'`, null-guarded) to BOTH `currentIframe.contentWindow` and `toolbarIframe.contentWindow`. `setMode` now flips `pointerEvents` on ONLY the main overlay iframe, then calls the fan-out (the toolbar's `pointerEvents` is never touched).
- Replaced the per-onMount overlay-only `onReady` handshake with a single `onIframeMessage` listener registered in the on-branch BEFORE either iframe mounts. It source-validates `event.source` against the overlay OR toolbar `contentWindow`, then dispatches `OVERLAY_READY` → `sendUrlPush()` + `postModeToIframes(mode)` and `REQUEST_MODE_TOGGLE` → `setMode(opposite)` (the CR-01 + toolbar-click receiving end). Torn down via `stopIframeMessages` (replaced the old `stopReadyListen`).
- Mounted a SECOND `createIframeUi(ctx, { page: '/toolbar.html', ... })` AFTER `ui.mount()` (DOM-order comment notes the stacking requirement), styled as a compact fixed top-right box (`190x46`, `top/right:12px`, `zIndex:2147483647`, transparent) with `pointerEvents:'auto'` set ONCE in onMount.
- Overlay-off branch now also `toolbarUi?.remove()` + clears both toolbar refs + removes the unified listener — both iframes and the listener are torn down in parallel (zero leaks across on/off cycles).
- Retained the host-capture `onModeKeydown` (host-focus path) and updated the file-header doc comment.

**Task 2 — `components/OverlayApp.tsx` (CR-01 forwarder + badge removal)**
- Imported `REQUEST_MODE_TOGGLE`; dropped the now-unused `isSetMode` import.
- Inside the existing mount-once `useEffect`, registered a capture-phase `onModeHotkey` that, only on the exact `e.altKey && e.shiftKey && e.code === 'KeyE'` combo, calls `preventDefault()` + `stopPropagation()` and posts `{ type: REQUEST_MODE_TOGGLE }` to `window.parent` (`'*'`). Registered with `addEventListener('keydown', onModeHotkey, true)` and removed in the same effect cleanup.
- Removed the always-visible display-only badge JSX, the `mode` `useState` mirror, the `SET_MODE`-consuming branch, and the `isAnnotate` color selector — `OverlayApp` now renders only the Excalidraw wrapper `<div>`.
- Left the `SCROLL_SYNC` anchoring branch, the `URL_PUSH` re-key path, the `apiRef` capture, and `handleKeyboardGlobally={false}` untouched. Updated the file-header doc comment.

## Verification

- `bun run compile` (tsc --noEmit) exits 0 after both tasks.
- `bun run build` succeeds; `.output/chrome-mv3/manifest.json` AND `.output/chrome-mv3/toolbar.html` emitted.
- Task 1 greps: `isRequestModeToggle`, `/toolbar.html`, `toolbarIframe` present; `! grep "createElement('button')"` (no host-DOM toggle button injected).
- Task 2 greps: `REQUEST_MODE_TOGGLE` + `addEventListener('keydown'` present; `isScrollSync` retained; `! grep 'isAnnotate'` (badge + dead mirror removed).
- Prohibitions hold: `! grep "createElement('button')" entrypoints/content.ts` and `! grep 'isAnnotate' components/OverlayApp.tsx`.

## Deviations from Plan

None — plan executed exactly as written. (The plan's documented WR-01 `'*'` targetOrigin and WR-02-extended source posture were followed; no auto-fixes or architectural changes were needed.)

## Threat Surface

All three `mitigate` dispositions from the plan's STRIDE register are implemented:
- **T-03-12** (inbound REQUEST_MODE_TOGGLE tampering): handler acts only when `event.source` is one of the two known iframes' `contentWindow` AND `isRequestModeToggle(event.data)`; worst case is a cosmetic, view-only mode flip.
- **T-03-13** (host input integrity): the OverlayApp forwarder matches ONLY the exact Alt+Shift+E combo, preventDefault+stopPropagation ONLY on that match; every other key passes to Excalidraw.
- **T-03-14** (DoS/UX): both iframes + the unified listener are torn down by named refs in the same overlay-off branch; `setMode` is idempotent. No new endpoints, auth paths, file access, or schema changes introduced.

No new security surface beyond the plan's threat model — no `## Threat Flags`.

## Known Stubs

None. The behavioral proof (hotkey works after canvas focus; toolbar click toggles bidirectionally; indicator distinct in both modes) is delivered by the 03-06 validation harness, per the plan's verification note.

## Notes for 03-06 (validation harness)

- Drive the real headed Chromium (`chrome-extension-dev` skill): toggle overlay on, draw to give the canvas focus, then press Alt+Shift+E and assert the mode flips (CR-01 closed via the overlay forwarder → content-script receiver).
- Assert the top-right toolbar button is clickable in BOTH annotate and browse modes and toggles bidirectionally (its iframe `pointerEvents` is always `auto`).
- Assert SET_MODE keeps the toolbar indicator in sync (green/✏️ annotate vs grey/👁️ browse) in both modes.
- Assert on/off cycles leave zero iframes / zero leaked listeners.

## Self-Check: PASSED
- FOUND: entrypoints/content.ts (toolbar iframe + isRequestModeToggle + postModeToIframes + stopIframeMessages)
- FOUND: components/OverlayApp.tsx (REQUEST_MODE_TOGGLE forwarder; badge removed)
- FOUND: .output/chrome-mv3/toolbar.html (build emit)
- FOUND: .output/chrome-mv3/manifest.json (build emit)
- FOUND commit 1b405b8 (Task 1)
- FOUND commit 2e149f2 (Task 2)
