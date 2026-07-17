---
phase: quick-260717-wmz
plan: 01
subsystem: onboarding
status: complete
tags: [onboarding, help-guide, postmessage, excalidraw, coach-mark]
requires:
  - OPEN_HELP / HELP_STATE two-hop relay pattern (quick 260708-i8q)
  - grabLatch + applyCapture() idempotent grab path (Phase 6)
provides:
  - TRY_TEXT / TEXT_CREATED shape-only message contracts
  - baseline-diffed first-run text-created detector in the overlay iframe
  - first-run callout card + optional Try-it-now coach/success flow
affects:
  - components/messages.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - components/HelpApp.tsx
tech-stack:
  added: []
  patterns:
    - shape-only source-gated postMessage contracts (mirrors OPEN_HELP)
    - arm-only + baseline-diff gesture detection (no false-fire on load-restore)
    - scoped <style> @keyframes CSS demo (CSP/offline safe, no remote assets)
key-files:
  created: []
  modified:
    - components/messages.ts
    - entrypoints/content.ts
    - components/OverlayApp.tsx
    - components/HelpApp.tsx
decisions:
  - Dropped the dead TRY_TEXT/TEXT_CREATED const imports the plan listed for OverlayApp/HelpApp — only the guards/consts actually referenced are imported (keeps the build lint-clean).
metrics:
  duration: ~15m
  completed: 2026-07-17
  tasks: 3
  files: 4
---

# Quick 260717-wmz: Emphasize Double-Click-to-Add-Text in First-Launch Onboarding Summary

Promotes double-click-to-add-text from a buried help bullet into a highlighted dashed-violet callout card (with a looping CSS cursor demo) and adds an optional, first-run-only "Try it now" step that grabs the canvas, floats a passthrough coach-mark, and swaps to an auto-fading success confirmation the moment the user's real text-created gesture fires — without ever forcing it ("Got it" still dismisses instantly).

## What Was Built

**Task 1 — Two shape-only message contracts (`components/messages.ts`)**
Added `TRY_TEXT` and `TEXT_CREATED`, each modeled exactly on the existing `OPEN_HELP` pair: a payload-less const + interface (`type` only) + a shape-only guard (`isTryText`, `isTextCreated`). Both are reused across two relay hops with the V5 source-gated trust posture documented in the JSDoc (content trusts TRY_TEXT only from the help iframe, the overlay only from `window.parent`; symmetric for TEXT_CREATED).

**Task 2 — Relays + detector (`entrypoints/content.ts`, `components/OverlayApp.tsx`)**
- content.ts: two new branches in the unified `onIframeMessage` dispatcher. `TRY_TEXT` (gated on `helpIframe.contentWindow`) reuses the existing idempotent grab (`grabLatch = true; applyCapture()`) — no `handleGrabToggle`, no invented capture message — then forwards `TRY_TEXT` into the overlay iframe. `TEXT_CREATED` (gated on `currentIframe.contentWindow`) forwards to the help iframe. Both ride the existing listener (no teardown changes).
- OverlayApp: two refs (`textWatchArmedRef`, `textWatchBaselineRef`). An `isTryText` branch snapshots the current non-deleted text-element ids as the baseline and arms the watcher. Detection runs in `onChange` after the hash-change gate assignment (so it only sees genuine structural changes) and after the `isRestoringRef` early-return (so a programmatic load-restore never reaches it); on the first new non-baseline, non-deleted text element it disarms (fires once) and posts `TEXT_CREATED`.

**Task 3 — Restyled guide + coach flow (`components/HelpApp.tsx`)**
- Local `EXC` palette + `Assistant` font stack mirroring ToolbarApp; recolored "Got it" from green to Excalidraw violet, card chrome aligned to island greys.
- `firstRun` state (true only on first-run auto-open, false on `?` replay) gates the "Try it now" button and coach-mark.
- A dashed-violet callout card at the top of the body with an emphasized headline and a scoped `<style>` `@keyframes` cursor demo (double-tap pulse + tap ring + fading text chip; CSS-only, no remote assets). The old bullet #4 "Add text" was removed.
- `tryItNow` hides the modal, sets `coachPhase='coach'`, persists `onboardingSeen=true`, posts `HELP_STATE{open:false}` + `TRY_TEXT`.
- `coachPhase` (`'none' | 'coach' | 'success'`): when hidden with a phase set, renders a floating centered nudge with its own `pointerEvents:'none'` container and no backdrop. An inbound `TEXT_CREATED` (only while coaching) swaps to success; a `coachPhase` effect auto-fades success (~2s) and an ignored coach (~14s).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Dead code] Dropped unused const imports the plan enumerated**
- **Found during:** Tasks 2 and 3
- **Issue:** The plan text said to import `TRY_TEXT` into OverlayApp and `TEXT_CREATED` into HelpApp, but neither const is referenced in those files (OverlayApp only uses `isTryText` + posts `TEXT_CREATED`; HelpApp only uses `TRY_TEXT` + `isTextCreated`). Importing an unused const is dead code that a lint step would flag.
- **Fix:** Imported only the identifiers each file actually references. All required exports still exist in messages.ts and are consumed by the correct file.
- **Files modified:** components/OverlayApp.tsx, components/HelpApp.tsx
- **Commits:** 9f2a39b, 0794316

## Verification

Automated (both pass):
- `bunx wxt prepare && bunx tsc --noEmit` — no type errors across the four files.
- `bun run build` — WXT/Vite production build succeeds (new `<style>` keyframes + message branches bundle cleanly; self-hosted assets only).

Human-verify (interactive — the MV3 overlay gesture flow is not Playwright-addressable, per project memory): the 7-step flow in the PLAN `<verification>` block (fresh profile → callout card + Try it now → coach-mark → double-click → success toast → reload → `?` replay without button → Got-it instant dismiss → saved-page never false-fires).

## Threat Surface

No new trust boundaries beyond the two documented in the plan's threat register (T-Q717-01/02, both `mitigate`, both view-state-only worst case). Both new messages are shape-only and gated at every consumer on the expected `event.source` plus the shape guard, matching the accepted T-02-02 posture. No dependency changes (T-Q717-03).

## Self-Check: PASSED
