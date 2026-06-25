---
phase: 02-persistence-layer
plan: 01
subsystem: persistence
tags: [dexie, indexeddb, excalidraw, url-normalization, messaging, leaf-contracts]
requires: []
provides:
  - "lib/db.ts: db (NotesDB singleton), NoteRecord, NotesDB"
  - "lib/normalizeUrl.ts: normalizeUrl(href) single-source save/restore key"
  - "lib/serialize.ts: serializeScene, sceneToInitialData"
  - "components/messages.ts: URL_PUSH, UrlPushMessage, isUrlPush"
affects:
  - components/messages.ts
tech-stack:
  added:
    - "dexie@4.4.4 (IndexedDB wrapper, per-URL note store)"
  patterns:
    - "Message contract triad (constant + interface + guard) mirrored for URL_PUSH"
    - "Single-source pure key function shared by save + restore"
    - "Untrusted-read try/catch boundary around JSON.parse + restore"
    - "Parameters<>/ReturnType<> typing to avoid deep Excalidraw type-path imports"
key-files:
  created:
    - lib/db.ts
    - lib/normalizeUrl.ts
    - lib/serialize.ts
  modified:
    - components/messages.ts
    - package.json
    - bun.lock
decisions:
  - "Store the Excalidraw scene as the raw serializeAsJSON string (scene: string), not a parsed object — avoids structured-clone surprises with nested files (RESEARCH Open Q3)."
  - "Type serialize wrappers via Parameters<typeof serializeAsJSON> / ReturnType<typeof restore> rather than importing internal Excalidraw type paths (not re-exported from the package root) — keeps imports stable and tsc clean."
metrics:
  duration: ~6m
  completed: 2026-06-25
  tasks: 3
  files: 6
---

# Phase 2 Plan 01: Persistence Leaf Contracts Summary

Installed Dexie 4.4.4 and created the four leaf contracts every other Phase-2 plan consumes — the iframe-owned Dexie note store, the single-source URL normalizer, the serialize/restore wrappers with a corrupt-record try/catch, and the `URL_PUSH` message triad — with no consumers wired yet.

## What Was Built

- **`dexie@4.4.4`** added to dependencies via `bun add dexie` (`bun.lock` updated).
- **`components/messages.ts`** extended with the `URL_PUSH` triad (`URL_PUSH` constant, `UrlPushMessage` interface carrying `normalizedUrl`, and the `isUrlPush` guard that additionally validates `typeof normalizedUrl === 'string'`). The existing `TOGGLE_OVERLAY` triad is unchanged.
- **`lib/normalizeUrl.ts`** — pure deterministic `normalizeUrl(href)`: lowercases protocol+hostname, drops default ports, strips trailing slashes (keeps root `/`), prunes a conservative tracking-param set then sorts remaining params, and drops the hash. Documented as the single source of truth for both the save key and the restore lookup, with ADOPTED DEFAULT A1 (drop hash) and A2 (tracking-param strip) recorded in-file.
- **`lib/db.ts`** — `NotesDB extends Dexie` with schema `'&normalizedUrl, updatedAt'`, `NoteRecord` carrying the four sync-ready fields (`normalizedUrl`, `schemaVersion`, `createdAt`, `updatedAt`) plus `scene` (string) and `elementCount`, and the `db` singleton. Header records the load-bearing decision that the DB lives in the iframe overlay, not the service worker (Chromium 40733525). Includes a commented `version(2)...upgrade(...)` migration example (PERSIST-06).
- **`lib/serialize.ts`** — `serializeScene` wraps `serializeAsJSON(..., 'database')`; `sceneToInitialData` wraps `JSON.parse` + `restore(..., { repairBindings: true })` inside a try/catch, forces `viewBackgroundColor: 'transparent'`, and on failure logs and returns an empty transparent scene without deleting the bad record.

## Verification

- `bun run compile` (`tsc --noEmit`) exits 0 after every task.
- All four artifacts present with the required named exports.
- Determinism check passed: `normalizeUrl('https://Ex.com/a/?b=2&a=1#x')` and `normalizeUrl('https://ex.com:443/a?a=1&b=2')` both produce `https://ex.com/a?a=1&b=2` (identical save+restore key).
- No consumers wired: `entrypoints/` and `components/OverlayApp.tsx` untouched (confirmed via `git diff --name-only` across the three task commits).

## Deviations from Plan

None - plan executed exactly as written.

## Threat Model Coverage

- **T-02-05 (DoS, corrupt record):** mitigated — `sceneToInitialData` guards `JSON.parse` + `restore` in try/catch, returns an empty transparent scene on failure, does not delete the record.
- **T-02-06 (key tampering/collision):** mitigated — one deterministic `normalizeUrl()` used for both save and restore; conservative tracking-param strip; A1 hash-handling default documented.
- **T-02-SC (dexie supply chain):** accepted per plan — `dexie@4.4.4` is CLAUDE.md-mandated, verified canonical source repo, confirmed on npm.

## Notes for Downstream Plans (Wave 2)

- Import the key function via `@/lib/normalizeUrl` and use it for BOTH the `db.notes.put` key and the `db.notes.get` lookup — never re-derive the key.
- Import `db` via `@/lib/db` only in the iframe context.
- The iframe `URL_PUSH` handler must gate on BOTH `event.origin === browser.runtime.getURL('/')` AND `isUrlPush(event.data)` before trusting the payload.
- `scene` is stored as a string; pass `rec.scene` straight into `sceneToInitialData`.

## Self-Check: PASSED

- FOUND: lib/db.ts
- FOUND: lib/normalizeUrl.ts
- FOUND: lib/serialize.ts
- FOUND: components/messages.ts (URL_PUSH triad)
- Commit 13c579e (Task 1), ee2dbfc (Task 2), f0c0d29 (Task 3) all present in git log.
