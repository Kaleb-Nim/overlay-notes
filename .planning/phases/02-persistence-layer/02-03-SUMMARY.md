---
phase: 02-persistence-layer
plan: 03
subsystem: persistence
tags: [excalidraw, indexeddb, dexie, autosave, restore, postmessage, iframe-overlay]
requires:
  - "lib/db.ts: db (NotesDB singleton), NoteRecord (from 02-01)"
  - "lib/serialize.ts: serializeScene, sceneToInitialData (from 02-01)"
  - "components/messages.ts: URL_PUSH, isUrlPush (from 02-01)"
  - "entrypoints/content.ts: URL_PUSH sender on mount + route change (from 02-02, runtime input)"
provides:
  - "components/OverlayApp.tsx: iframe-owned autosave (hash-gated 600ms debounce -> db.notes.put) + restore (initialData first paint, updateScene re-key with capture suppressed) + validated URL_PUSH key holder"
affects:
  - components/OverlayApp.tsx
tech-stack:
  added: []
  patterns:
    - "Autosave pipeline: hashElementsVersion change gate + trailing debounce + db.notes.put (RESEARCH Pattern 1)"
    - "Restore split: async initialData on first paint, updateScene(captureUpdate: NEVER) on re-key (RESEARCH Pattern 2)"
    - "Flush-old-then-load-new ordering on key change (RESEARCH Pitfall 3)"
    - "Origin + shape validated postMessage handler (V5 control) before any DB action"
    - "Excalidraw types derived from component props via ComponentProps/Parameters (no fragile internal type-path imports)"
key-files:
  created: []
  modified:
    - components/OverlayApp.tsx
decisions:
  - "Co-located the URL_PUSH listener, current-key state, autosave, and restore inside OverlayApp (the plan's 'Decision for planner' option b) rather than splitting receiver into main.tsx — keeps the key->updateScene path next to the captured excalidrawAPI. main.tsx is unchanged (its asset-path-first bootstrap + focus dance preserved)."
  - "Handled the 02-02 first-mount race iframe-side with no content.ts change: the message handler's re-key path (handleKeyChange null->key) repaints the restored record via updateScene if the first URL_PUSH lands after Excalidraw's async initialData has already resolved with no key. No 'ready' round-trip to the content script was needed."
  - "createdAt is set to now on every put (v1) rather than read-modify-write to preserve the original; documented in-code as a future sync-layer reconciliation point. updatedAt is the authoritative indexed recency field."
  - "Cast restore's partial appState to UpdateSceneData['appState'] at the updateScene boundary — Excalidraw's SceneData widens appState to a full Pick<AppState> while restore() returns the canonical partial; the cast is the documented Pattern-2 input."
metrics:
  duration: ~12m
  completed: 2026-06-25
  tasks: 2
  files: 1
---

# Phase 2 Plan 03: Iframe-Owned Autosave + Restore Summary

Wired `components/OverlayApp.tsx` to own persistence end to end inside the iframe: it receives the host page's normalized URL via an origin- and shape-validated `URL_PUSH` message, auto-saves the Excalidraw scene as the user draws (hash-gated 600 ms trailing debounce -> `db.notes.put`), and restores the matching record on first paint (`initialData`) or on an SPA re-key (`updateScene` with capture suppressed) — realizing PERSIST-01, the restore half of PERSIST-02, and the iframe-owned-DB durability decision PERSIST-05.

## What Was Built

- **Validated `URL_PUSH` key holder (Task 1).** A `window` `message` listener in `OverlayApp` gates on BOTH `event.origin === browser.runtime.getURL('/')` (trimmed of its trailing slash to match `MessageEvent.origin`) AND `isUrlPush(event.data)` before trusting the payload. The current normalized-URL key lives in `currentKeyRef` (init `null`), updated only on a validated push, so the save/restore callbacks read the latest key synchronously. A forged host-page message fails the origin check and cannot drive persistence (threat T-02-03S).
- **Autosave pipeline (Task 2).** `onChange` computes `hashElementsVersion(elements)`; if unchanged it returns (skips pure pointer moves / no-ops), otherwise it snapshots the scene and (re)arms a 600 ms (`AUTOSAVE_DEBOUNCE_MS`, ADOPTED DEFAULT A3) trailing debounce. On fire, `writePendingSave` builds a `NoteRecord` (`scene: serializeScene(...)` -> `serializeAsJSON(..., 'database')`, `elementCount`, `schemaVersion: 1`, `createdAt`/`updatedAt` epoch-ms) and calls `db.notes.put`. No write runs while `currentKey` is `null`. The pending save is also flushed on unmount so the last strokes survive overlay teardown.
- **Restore — first paint.** The static `initialData` was replaced with the async loader form: it reads `currentKeyRef.current`, `db.notes.get(key)`, and returns `sceneToInitialData(rec.scene)` (transparent forced by the 02-01 wrapper) or an empty transparent scene when there is no record/key.
- **Restore — SPA re-key + first-mount race.** `handleKeyChange(previousKey, nextKey)` FIRST flushes the old key's pending debounced save (RESEARCH Pitfall 3), THEN `db.notes.get(newKey)` and repaints the live canvas via `excalidrawAPI.updateScene({ elements, appState, captureUpdate: CaptureUpdateAction.NEVER })` so the restore never lands on the undo stack (Pitfall 4). The change gate `lastHashRef` is reset to the restored scene's hash so the programmatic repaint is not mistaken for a user edit. This same path covers the 02-02 first-mount race: if the very first `URL_PUSH` arrives after Excalidraw's async `initialData` already resolved with no key, `handleKeyChange(null -> key)` repaints with the restored record.
- **Type derivation.** `onChange` / `excalidrawAPI` / `updateScene` arg types are derived from `ComponentProps<typeof Excalidraw>` + `Parameters<>` rather than importing internal Excalidraw element type-paths — mirrors the `Parameters<>/ReturnType<>` approach already used in `lib/serialize.ts` and keeps `tsc` clean across Excalidraw's subpath exports.
- **Doc comment updated** to record that Phase-2 persistence is now wired here (replacing the prior "deliberately NOT here" note), while reiterating `handleKeyboardGlobally={false}` and the transparency invariant.

## Verification

- `bun run compile` (`tsc --noEmit`) exits 0 after every task.
- `bun run build` produces `.output/chrome-mv3/manifest.json` (confirmed present).
- Task 1 greps pass: `isUrlPush`, `event.origin`, `runtime.getURL('/')`, `addEventListener('message'` all present in `components/OverlayApp.tsx`.
- Task 2 greps pass: `onChange`, `hashElementsVersion`, `db.notes.put`, `db.notes.get`, `CaptureUpdateAction.NEVER`, `excalidrawAPI`, `viewBackgroundColor` all present.
- Source assertion (PERSIST-05): `grep -L "lib/db" entrypoints/background.ts` lists the file — `background.ts` does NOT import `@/lib/db`; the DB stays iframe-owned.
- Scope respected: `git diff --name-only` across both task commits shows only `components/OverlayApp.tsx`. `entrypoints/content.ts` untouched (02-02 owns it); `entrypoints/overlay/main.tsx` unchanged (asset-path-first bootstrap + focus dance preserved); STATE.md / ROADMAP.md not modified (orchestrator owns those).

## Deviations from Plan

### Plan-sanctioned routing choice (not a true deviation)

**1. [Rule 3 adjacent — plan-offered option] Receiver lives in OverlayApp, main.tsx unchanged**
- **Context:** The plan's `must_haves.artifacts` lists `entrypoints/overlay/main.tsx` as providing the "URL_PUSH window-message receiver", and Task 1's `<files>` names both files. The plan body's "Decision for planner" (02-PATTERNS lines 94-117) explicitly offers option (b): co-locate the listener + key state inside `OverlayApp` via `useEffect` so the key->`updateScene` path sits next to the captured `excalidrawAPI`.
- **Choice:** Implemented option (b). All receiver + key + autosave + restore logic lives in `components/OverlayApp.tsx`; `entrypoints/overlay/main.tsx` was not modified.
- **Why:** The re-key restore needs the captured `excalidrawAPI` and the autosave-flush, both of which live in `OverlayApp`; keeping the receiver there avoids prop-drilling the key/db and a cross-file flush coupling. The Task 1 verify gate targets `components/OverlayApp.tsx` (not main.tsx), confirming this is the intended target.
- **Files modified:** components/OverlayApp.tsx
- **Commit:** 040933d

### Auto-fixed Issues

**2. [Rule 3 - Blocking] Excalidraw type-path imports did not resolve / appState type mismatch**
- **Found during:** Task 2
- **Issue:** `import type { OrderedExcalidrawElement, AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types'` failed — `OrderedExcalidrawElement` is declared but not exported from the `types` entry, and passing `restore()`'s partial `RestoredAppState` to `updateScene` tripped TS2322 (SceneData widens `appState` to a full `Pick<AppState, keyof AppState>`).
- **Fix:** Derived all needed types from the component's own props (`ComponentProps<typeof Excalidraw>` -> `onChange`/`excalidrawAPI`/`updateScene` arg types), matching the `Parameters<>` pattern in `lib/serialize.ts`. Cast the restore appState to `UpdateSceneData['appState']` at the single `updateScene` boundary (the values are the canonical Pattern-2 restore output). No behavioral change.
- **Files modified:** components/OverlayApp.tsx
- **Commit:** 8f2bb55

## Threat Model Coverage

- **T-02-03S (Spoofing/Tampering, URL_PUSH handler):** mitigated — the listener requires `event.origin === browser.runtime.getURL('/')` (trimmed) AND `isUrlPush(event.data)` before reading the key; all other messages are rejected. A forged host-page message fails the origin check.
- **T-02-03D (DoS, restore of a stored record):** mitigated — restore goes through `sceneToInitialData` (lib/serialize.ts, 02-01), whose `JSON.parse` + `restore` run inside a try/catch returning an empty transparent scene on failure; a corrupt/old record cannot crash the overlay.
- **T-02-05DB (Tampering/durability, DB ownership):** mitigated — `db` is imported and used only in `OverlayApp` (iframe document); `background.ts` does not import `@/lib/db` (verified). Notes survive SW restart because the iframe outlives a single SW lifecycle (PERSIST-05).
- **T-02-03U (Tampering, undo integrity):** mitigated — the re-key `updateScene` passes `captureUpdate: CaptureUpdateAction.NEVER`, so a programmatic restore never enters the undo stack and the user's first Ctrl+Z cannot erase restored notes (Pitfall 4).

## Notes for Downstream Plans

- The end-to-end save -> reload -> restore behavior is proven in plan 02-04 (validation). This plan ships the plumbing; 02-04 should exercise: draw -> wait > 600 ms -> reload -> notes reappear; SPA route change -> old-page notes saved and new-page notes restored; first Ctrl+Z after restore does not wipe restored notes; corrupt record -> empty transparent overlay (no crash).
- `createdAt` is overwritten on every put in v1. A future sync/edit-history layer that needs the true first-creation time should switch `writePendingSave` to a read-modify-write that preserves the existing `createdAt`.
- The first-mount race is handled entirely iframe-side; if 02-04 observes a missed initial restore, check `handleKeyChange`'s `apiRef.current` guard (the API may not be captured yet on a very early push — `initialData` then covers it once the key is set before first paint).

## Self-Check: PASSED

- FOUND: components/OverlayApp.tsx (modified)
- Commit 040933d (Task 1) present in git log.
- Commit 8f2bb55 (Task 2) present in git log.
- `bun run compile` exits 0; `bun run build` produced `.output/chrome-mv3/manifest.json`.
- `entrypoints/content.ts` and `entrypoints/overlay/main.tsx` NOT in this plan's diff (scope preserved).
