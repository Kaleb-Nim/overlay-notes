---
phase: 04-v1-loop-closure-hardening
plan: 01
subsystem: messaging-contracts + persistence-helpers
tags: [messages, type-guards, dexie, indexeddb, badge, popup]
requires: []
provides:
  - "components/messages.ts: REPORT_STATE/NOTES_CHANGED/GET_TAB_STATE/TOGGLE_OVERLAY_FROM_POPUP/CLEAR_PAGE triads"
  - "components/messages.ts: TabStateView interface"
  - "lib/db.ts: hasNotes(url), deleteNote(url)"
affects:
  - entrypoints/background.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - entrypoints/popup/PopupApp.tsx
tech-stack:
  added: []
  patterns:
    - "const + interface + is<Name> guard triad (shape-only vs payload-validating)"
    - "SW-safe DB reads/single-delete via the iframe-owned db singleton"
key-files:
  created: []
  modified:
    - components/messages.ts
    - lib/db.ts
decisions:
  - "REPORT_STATE/NOTES_CHANGED use payload-validating guards (V5 control, mitigates T-04-01)"
  - "TOGGLE_OVERLAY_FROM_POPUP is a DISTINCT message from TOGGLE_OVERLAY (OD-4) so the SW can audit popup origin"
  - "No schema bump — hasNotes reads the already-stored elementCount; deleteNote is a single SW-safe delete"
metrics:
  duration: ~10m
  completed: 2026-06-28
status: complete
requirements: [PERSIST-03, PERSIST-04]
---

# Phase 4 Plan 01: Message Contracts + DB Helpers Foundation Summary

Added the five new Phase-4 cross-context message triads (with runtime type guards) plus a shared `TabStateView` reply type to `components/messages.ts`, and two SW-safe read/delete helpers (`hasNotes`, `deleteNote`) to `lib/db.ts` — the pure, dependency-free foundation every Wave-2 file imports. No behavior changes; nothing imports these yet.

## What Was Built

### Task 1 — 5 message triads + TabStateView (`components/messages.ts`)
Appended AFTER the last existing Phase-3 triad (`isRequestModeToggle`, line 190), each preceded by a house-style block doc-comment stating direction + V5 input-validation rationale:

- **REPORT_STATE** / `ReportStateMessage` { type; normalizedUrl: string; overlayOn: boolean; mode } — `isReportState` is **payload-validating**: checks string URL, boolean flag, and the mode literal (reusing the `isSetMode` pattern). V5 control mitigating T-04-01.
- **NOTES_CHANGED** / `NotesChangedMessage` { type; hasNotes: boolean } — `isNotesChanged` validates `typeof hasNotes === 'boolean'`.
- **GET_TAB_STATE** / `GetTabStateMessage` — shape-only guard.
- **TOGGLE_OVERLAY_FROM_POPUP** / `ToggleOverlayFromPopupMessage` — shape-only; a DISTINCT message from `TOGGLE_OVERLAY` per OD-4.
- **CLEAR_PAGE** / `ClearPageMessage` — shape-only; the gate the SW pairs with a `!sender.tab` popup-origin check (T-04-02).
- **TabStateView** interface { normalizedUrl: string \| null; hasNotes; overlayOn; mode } — the shared GET_TAB_STATE reply type for PopupApp.tsx + background.ts.

The 6 existing triads (`isToggleOverlay`, `isUrlPush`, `isOverlayReady`, `isScrollSync`, `isSetMode`, `isRequestModeToggle`) are byte-for-byte unchanged.

### Task 2 — DB helpers (`lib/db.ts`)
Added below the `db` singleton (line 59):
- `hasNotes(url): Promise<boolean>` → `(((await db.notes.get(url))?.elementCount) ?? 0) > 0` — cheap badge signal, never parses the scene (PERSIST-03).
- `deleteNote(url): Promise<void>` → `await db.notes.delete(url)` — one-shot SW-safe clear (PERSIST-04).

`NoteRecord`, the `db` export, and `this.version(1)` schema are untouched — no `db.version(2)`, no migration.

## Precondition Gate
Phase-3 precondition confirmed before any append: `messages.ts` already exports `SET_MODE`/`isSetMode`, and `entrypoints/content.ts` owns a module-scoped `mode` (line 98) plus a `setMode()` function (line 190). No Phase-3 mode ownership was re-implemented.

## Verification
- `bun run compile` (`tsc --noEmit`) exits **0** after both tasks.
- One-time worktree setup: `bunx wxt prepare` was run to generate `.wxt/tsconfig.json` (the gitignored config that provides the `@/*` path aliases + `bundler` moduleResolution). Without it, tsc cannot resolve `@/lib/db` / `@/components/messages` in a fresh worktree. This is an environment bootstrap step, not a code change.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Generated missing `.wxt/tsconfig.json` so `bun run compile` could run**
- **Found during:** Task 1 verification
- **Issue:** The worktree had no `node_modules` symlink and no generated `.wxt/` directory, so `tsc` (which extends `./.wxt/tsconfig.json`) failed with hundreds of module-resolution errors in `node_modules` and could not resolve the `@/*` path aliases.
- **Fix:** Ran `bunx wxt prepare` (the project's own `postinstall` step) to regenerate `.wxt/tsconfig.json`. No source change; `.wxt/` is gitignored and not committed.
- **Files modified:** none (generated artifact only)
- **Commit:** n/a (no committable change)

No other deviations — the plan executed as written.

## Commits
- `6da280b`: feat(04-01): add 5 Phase-4 message triads + TabStateView to messages.ts
- `d920a37`: feat(04-01): add hasNotes + deleteNote SW-safe helpers to lib/db.ts

## Known Stubs
None — all additions are functional contracts/helpers wired in Wave 2.

## Self-Check: PASSED
- Artifacts present: REPORT_STATE, NOTES_CHANGED, GET_TAB_STATE, TOGGLE_OVERLAY_FROM_POPUP, CLEAR_PAGE, TabStateView (messages.ts); hasNotes, deleteNote (db.ts).
- Commits verified in git log: 6da280b, d920a37.
- `bun run compile` exits 0.
