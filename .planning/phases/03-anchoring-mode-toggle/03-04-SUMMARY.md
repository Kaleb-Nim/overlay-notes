---
phase: 03-anchoring-mode-toggle
plan: 04
subsystem: mode-toggle
tags: [messaging, iframe, toolbar, accessibility, mode-toggle, gap-closure]
requires:
  - components/messages.ts (existing TOGGLE_OVERLAY / OVERLAY_READY / SET_MODE triads as templates)
  - entrypoints/overlay/ (the entrypoint template mirrored for the toolbar)
  - components/OverlayApp.tsx (badge colors/glyphs/labels carried into ToolbarApp)
provides:
  - REQUEST_MODE_TOGGLE message triad (child -> parent toggle request)
  - toolbar.html WXT HTML entrypoint (always-interactive mode-toggle iframe surface)
  - components/ToolbarApp.tsx (single accessible button: indicator + control)
  - toolbar.html declared as a web-accessible resource
affects:
  - components/messages.ts
  - entrypoints/toolbar/index.html
  - entrypoints/toolbar/main.tsx
  - components/ToolbarApp.tsx
  - wxt.config.ts
tech-stack:
  added: []
  patterns:
    - "const + interface + shape-only guard triad for payload-less postMessage contracts"
    - "OVERLAY_READY race-safe handshake (listener attached before readiness ping)"
    - "WR-01 targetOrigin '*' + WR-02 event.source === window.parent trust posture for cross-process extension iframes"
    - "native <button> as both mode indicator and control with action+state aria-label"
key-files:
  created:
    - entrypoints/toolbar/index.html
    - entrypoints/toolbar/main.tsx
    - components/ToolbarApp.tsx
  modified:
    - components/messages.ts
    - wxt.config.ts
decisions:
  - "REQUEST_MODE_TOGGLE guard is shape-only (no payload) — mirrors isToggleOverlay / isOverlayReady, not the payload-validating isSetMode / isScrollSync."
  - "Toolbar lives in its own toolbar.html iframe (NOT in the click-through overlay iframe, NOT a host-DOM element) to preserve iframe isolation while staying interactive in browse mode."
  - "Toolbar entrypoint omits EXCALIDRAW_ASSET_PATH, the Excalidraw CSS import, and window.focus()/rootEl.focus() so it never steals focus from the canvas (would re-break CR-01)."
metrics:
  duration: ~3m
  completed: 2026-06-26
  tasks: 2
  files: 5
status: complete
---

# Phase 3 Plan 04: Mode-Toggle Contract + Toolbar UI Surface Summary

Added the `REQUEST_MODE_TOGGLE` message contract and a separate always-interactive toolbar iframe entrypoint whose single accessible `<button>` is both the mode indicator and the click-to-toggle control — closing the MODE-01 verification BLOCKER (no clickable toggle) and laying the contract for the CR-01 hotkey forward, ready for the 03-05 content-script wiring.

## What Was Built

**Task 1 — REQUEST_MODE_TOGGLE triad (`components/messages.ts`)**
Appended a fourth shape-only triad after SET_MODE: `REQUEST_MODE_TOGGLE` const, `RequestModeToggleMessage` interface (type-only, no payload), and `isRequestModeToggle` guard. It is the child -> parent (iframe -> content script) request that both the overlay iframe's hotkey forwarder (CR-01) and the toolbar button (MODE-01) will post. The guard mirrors `isOverlayReady` exactly — shape-only, since the request itself is the whole signal. The five existing triads (TOGGLE_OVERLAY, URL_PUSH, OVERLAY_READY, SCROLL_SYNC, SET_MODE) were left unchanged.

**Task 2 — Toolbar entrypoint + ToolbarApp + WAR declaration**
- `entrypoints/toolbar/index.html`: a transparent toolbar iframe document with `overflow:hidden` and an inline-block `#root` that sizes to the button (the iframe is a small fixed box, not a full-page surface). Builds to `toolbar.html`.
- `entrypoints/toolbar/main.tsx`: mirrors the overlay bootstrap (`createRoot(#root).render(<ToolbarApp />)` with the same missing-`#root` guard) MINUS the three focus/Excalidraw concerns — no `EXCALIDRAW_ASSET_PATH`, no Excalidraw CSS import, no `window.focus()`/`rootEl.focus()` (so it never steals canvas focus and re-breaks CR-01).
- `components/ToolbarApp.tsx`: one native `<button>` that is BOTH indicator and control. It shows the current mode using the exact annotate-green (`rgba(34,139,84,0.95)` / `#16a34a` / ✏️ / "Annotate") and browse-grey (`rgba(71,85,105,0.95)` / `#94a3b8` / 👁️ / "Browse") styling carried from the OverlayApp badge (MODE-02 distinctness). On click it posts `{ type: REQUEST_MODE_TOGGLE }` to `window.parent` (targetOrigin `'*'`, WR-01). A mount-once `useEffect` attaches a `message` listener gated on `event.source === window.parent` (WR-02) + `isSetMode`, then posts `{ type: OVERLAY_READY }` to the parent (race-safe: listener attached before the ping); cleanup removes the listener. Accessibility (D-4/IN-03): action+state `aria-label` ("Switch to browse mode (currently annotate)" / inverse), button not aria-hidden, emoji wrapped in `<span aria-hidden="true">`.
- `wxt.config.ts`: added `'toolbar.html'` to `web_accessible_resources[0].resources` (the list is manual — a new entrypoint does not auto-register) with an updated comment.

## Verification

- `bun run compile` (tsc --noEmit) exits 0.
- `bun run build` succeeds; `.output/chrome-mv3/toolbar.html` emitted (1.18 kB) alongside `overlay.html` and `manifest.json`.
- All automated `<verify>` greps for both tasks pass (triad exports; ToolbarApp contains REQUEST_MODE_TOGGLE / aria-label / OVERLAY_READY / isSetMode; wxt.config.ts contains toolbar.html).

## Deviations from Plan

None — plan executed exactly as written.

## Known Stubs

None. The `mode` state initializes to `'annotate'` (matching the content-script default) and is authoritatively repainted via the SET_MODE handshake; it is wired, not a placeholder. The behavioral proof (click actually toggles; hotkey works after canvas focus) is intentionally deferred to 03-05 (content-script wiring) and asserted by the 03-06 validation harness, per the plan's verification note.

## Notes for 03-05 / 03-06

- The content script must mount `toolbar.html` as a SECOND iframe with `pointerEvents:'auto'` in BOTH modes, validate `event.source` against the toolbar iframe's `contentWindow` before acting on REQUEST_MODE_TOGGLE / OVERLAY_READY, answer OVERLAY_READY with the initial SET_MODE, and broadcast SET_MODE to the toolbar on every flip.
- The OverlayApp badge removal is 03-05's job (NOT done here) — the badge and the toolbar button currently both exist by design.

## Self-Check: PASSED
- FOUND: components/messages.ts (REQUEST_MODE_TOGGLE triad)
- FOUND: entrypoints/toolbar/index.html
- FOUND: entrypoints/toolbar/main.tsx
- FOUND: components/ToolbarApp.tsx
- FOUND: wxt.config.ts (toolbar.html in WAR list)
- FOUND: .output/chrome-mv3/toolbar.html (build emit)
- FOUND commit 83b3e27 (Task 1)
- FOUND commit 1026ff2 (Task 2)
