---
phase: quick
plan: 260708-i8q
subsystem: extension-onboarding-and-store-readiness
status: complete
tags: [onboarding, help, store-listing, mv3, wxt, iframe]
requires:
  - components/messages.ts (cross-frame message convention)
  - entrypoints/content.ts (two-iframe mount/route/teardown pattern)
  - components/ToolbarApp.tsx (always-interactive toolbar pill)
provides:
  - help.html onboarding iframe surface (HelpApp)
  - OPEN_HELP + HELP_STATE cross-frame messages
  - toolbar "?" re-open affordance
  - versioned 1.1.0 production Chrome Web Store zip
  - corrected single-mode STORE-LISTING.md
affects:
  - entrypoints/content.ts (third iframe lifecycle)
  - components/ToolbarApp.tsx (help button)
  - wxt.config.ts (help.html WAR)
  - package.json (version 1.1.0)
tech-stack:
  added: []
  patterns:
    - "Third injected iframe mirrors the overlay/toolbar createIframeUi pattern"
    - "Extension-page iframe reads browser.storage.local directly (no content-script round-trip)"
    - "Content script is the single authority for the help iframe's pointerEvents (HELP_STATE)"
key-files:
  created:
    - entrypoints/help/index.html
    - entrypoints/help/main.tsx
    - components/HelpApp.tsx
  modified:
    - components/messages.ts
    - entrypoints/content.ts
    - components/ToolbarApp.tsx
    - wxt.config.ts
    - package.json
    - store/STORE-LISTING.md
decisions:
  - "onboardingSeen flag owned by HelpApp via browser.storage.local (chrome.storage.local, CLAUDE.md-mandated settings store)"
  - "Help iframe mounts pointerEvents:'none' and flips to 'auto' only while the guide reports open — keeps toolbar/page/overlay reachable while hidden"
  - "Version bumped to 1.1.0 (minor) since onboarding is a new feature"
metrics:
  duration: ~12m
  completed: 2026-07-08
  tasks: 3
  files: 9
---

# Quick 260708-i8q: Prepare for Chrome Web Store Publish + Onboarding Guide Summary

Added an in-extension onboarding/how-to guide (a third injected `help.html` iframe with `HelpApp`) that auto-opens on first overlay launch, persists dismissal via `onboardingSeen`, and is re-openable from a new toolbar "?" button — and made the extension store-ready by bumping to 1.1.0, correcting the stale two-mode store copy to the shipped single-mode grab/release model, and producing a versioned production zip.

## What Was Built

**Task 1 — help/onboarding iframe surface** (`f1d8cd1`)
- `components/messages.ts`: added `OPEN_HELP` (shape-only guard `isOpenHelp`, used both child→parent and parent→child) and `HELP_STATE{open:boolean}` (payload-validating guard `isHelpState`), following the existing const+interface+guard convention.
- `entrypoints/help/index.html` + `entrypoints/help/main.tsx`: new entrypoint mirroring the overlay's full-viewport `#root` (fixed inset:0), no Excalidraw/CSS, no module-top `window.focus()`.
- `components/HelpApp.tsx`: inline-styled modal. On mount reads `onboardingSeen`; if falsy, auto-opens and posts `HELP_STATE{open:true}`. Listens for forwarded `OPEN_HELP` (re-open) and Escape (close). On open, pulls focus to the close button. Close (Got-it / backdrop / Escape) sets `onboardingSeen=true` and posts `HELP_STATE{open:false}`. Renders `null` while hidden. Guide covers overlay toggle, grab/release (Alt+Shift+E), tool tooltips, and double-click-to-add-text.
- `wxt.config.ts`: registered `help.html` in `web_accessible_resources`.

**Task 2 — content-script wiring + toolbar "?"** (`47e65f8`)
- `entrypoints/content.ts`: added `helpUi`/`helpIframe` module vars; mounts the third iframe LAST (pointerEvents:'none', full-viewport, max z-index) after `toolbarUi.mount()`; tears it down in the toggle-off branch; extended the `onIframeMessage` source guard to accept the help iframe; added two source-gated branches — `OPEN_HELP` from the toolbar iframe is relayed into the help iframe, and `HELP_STATE` from the help iframe flips that iframe's `pointerEvents` (single authority). Toolbar iframe width bumped 300→340px.
- `components/ToolbarApp.tsx`: added a compact "?" button (styled like the move button) that posts `OPEN_HELP` to `window.parent`.

**Task 3 — store-publish readiness** (`aec76c6`)
- `package.json`: version 1.0.0 → 1.1.0.
- `store/STORE-LISTING.md`: rewrote HOW TO USE to the shipped single always-on click-through model (grab via green pill / Alt+Shift+E, release to browse, tool arms auto-grab), added double-click-to-add-text, tool tooltips, and a line about the built-in first-run guide + "?" re-open. Dropped the removed annotate/browse two-mode wording.
- Produced `.output/overlay-notes-1.1.0-chrome.zip` via `bun run build` + `bun run zip`.

## Verification

- `bun run compile` (tsc --noEmit) clean after every task.
- `bun run build` succeeds; `.output/chrome-mv3/help.html` emitted (new WAR).
- `bun run zip` emits `.output/overlay-notes-1.1.0-chrome.zip`.
- Manifest completeness (read via node): version `1.1.0`, non-empty name/description, icons `16,32,48,96,128`, permissions exactly `activeTab,storage` (least-privilege). No manifest gap found — no `wxt.config.ts` change needed beyond the WAR.
- `STORE-LISTING.md` contains `grab` + `double-click` and no longer instructs switching between annotate/browse modes. 3 screenshots present in `store/screenshots/`.

## Deviations from Plan

None — plan executed exactly as written. The plan mentioned updating "two sections" of HOW TO USE; the listing has a single HOW TO USE block (inside the Detailed description), which was updated. No standalone HOW TO USE section exists, so no second edit was applicable.

## Threat Surface

Both new message branches (`OPEN_HELP`, `HELP_STATE`) are source-gated (toolbar iframe / help iframe contentWindow respectively) plus shape/payload guards, per the plan's threat register (T-i8q-01/03, mitigate). `onboardingSeen` is a cosmetic first-run flag (T-i8q-02, accept). No new dependencies (T-i8q-SC n/a). No new threat surface beyond the plan's `<threat_model>`.

## Human Verification Required

Playwright/tsc cannot confirm the modal renders or that first-run gating feels right. Load the unpacked `.output/chrome-mv3` build (or use the `chrome-extension-dev` skill) and verify:
1. Fresh profile / cleared `chrome.storage.local`: turn overlay on → guide auto-appears.
2. Dismiss with "Got it" → toggle overlay off/on → guide does NOT reappear.
3. Toolbar "?" → guide re-opens; Escape and backdrop-click both close it.
4. Guide text matches real gestures (Alt+Shift+E grab, double-click to add text).
5. Sanity-check the 1.1.0 zip in the Web Store Developer Dashboard draft (icons, description, screenshots).

## Self-Check: PASSED

- entrypoints/help/index.html — FOUND
- entrypoints/help/main.tsx — FOUND
- components/HelpApp.tsx — FOUND
- .output/overlay-notes-1.1.0-chrome.zip — FOUND
- Commits f1d8cd1, 47e65f8, aec76c6 — all present in git log
