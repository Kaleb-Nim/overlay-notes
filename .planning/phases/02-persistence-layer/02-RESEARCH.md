# Phase 2: Persistence Layer - Research

**Researched:** 2026-06-25
**Domain:** IndexedDB persistence (Dexie), Excalidraw scene (de)serialization, normalized-URL keying, SPA navigation detection, MV3 cross-context messaging
**Confidence:** HIGH

## Summary

This phase wires auto-save / auto-restore onto the Phase 1 iframe overlay. As the user draws, the Excalidraw scene is serialized and written to an IndexedDB store (Dexie) keyed by a **normalized URL**; on revisit (including SPA route changes) the matching record is restored back into the canvas. The data model carries sync-ready fields so cloud sync can be layered on later without a rewrite.

The single most consequential decision is **where the database lives**. The DB must live in the **iframe overlay document (`entrypoints/overlay`), NOT the MV3 service worker.** Both are `chrome-extension://` origin — so notes are extension-owned and DevTools-visible (PERSIST-05) either way — but the service worker is killed arbitrarily by Chromium and has a documented record of losing in-flight IndexedDB transactions (Chromium issue 40733525). The iframe document is long-lived while the overlay is open, which is exactly when writes happen. The service worker stays a lightweight relay (and is the natural future home for a cloud-sync push). Because the DB lives in the iframe, the URL key is the *only* thing that has to cross the content-script→iframe bridge — restore needs no request/response correlation.

All Excalidraw API specifics below were **confirmed against the installed `@excalidraw/excalidraw@0.18.1` type definitions** in this worktree, not from memory: `serializeAsJSON`, `restore`, `hashElementsVersion` (with `getSceneVersion` marked `@deprecated`), `updateScene` accepting `captureUpdate`, `CaptureUpdateAction.NEVER`, the `excalidrawAPI` / `initialData` / `onChange` props.

**Primary recommendation:** Add `dexie@4.4.4` (`bun add dexie`). Own the Dexie DB in the iframe overlay. Compute the normalized URL key in the content script (the iframe's own `location` is `overlay.html` and useless as a key), detect SPA navigation via history-API monkeypatch + `popstate`/`hashchange` (avoiding the `webNavigation` permission), and push the key to the iframe via a new `URL_PUSH` message. Persist with `serializeAsJSON(elements, appState, files, "database")` on a `hashElementsVersion`-gated trailing debounce (~500–800 ms); restore with `restore(parsed, null, null, { repairBindings: true })` forcing `viewBackgroundColor: 'transparent'`.

<user_constraints>
## User Constraints (from CONTEXT.md)

**No CONTEXT.md exists for this phase** (`has_context: false`). The binding constraints below are extracted from the project `CLAUDE.md` PRESCRIPTIVE stack, which the objective states are LOCKED and must not be re-litigated. Treat them with the same authority as locked decisions.

### Locked Decisions (from CLAUDE.md — do not re-litigate)
- **Persistence engine:** `dexie@4` (IndexedDB wrapper) for the per-URL note store. `chrome.storage.local` only for small settings/flags — NEVER for note data.
- **NOT `chrome.storage.local` for notes:** ~10 MB quota, not built for large/structured blobs; Excalidraw scenes with embedded image `files` blow past it.
- **NOT `localStorage` for notes:** synchronous, ~5 MB cap, string-only, unavailable in service workers, blocks the main thread.
- **Embedding model:** Excalidraw is mounted in the iframe overlay (`createIframeUi`), NOT Shadow DOM. (Phase 1, already shipped — Phase 2 builds on it.)
- **Package manager:** Bun for install + scripts. `bun add`, never `npm`/`npx`.
- **Bridge:** content-script ↔ iframe ↔ service-worker via `postMessage` / `chrome.runtime` messaging. No new messaging library.
- **Storage scope:** Local-first IndexedDB; no backend in v1; must work offline with no account.

### Claude's Discretion
- Exact Dexie schema string and record shape (recommended below).
- Debounce interval, URL-normalization rule set, SPA-detection mechanism (recommended below; the riskiest defaults are flagged in the Assumptions Log for user confirmation).

### Deferred Ideas (OUT OF SCOPE for Phase 2)
- Cloud sync / multi-device (SYNC-01) — schema must be *ready* for it, but do not build it.
- Badge/indicator for saved notes (PERSIST-03) → Phase 4.
- Clear-all-for-page with confirmation (PERSIST-04) → Phase 4.
- Per-domain (vs per-URL) scope option (SCOPE-01) → v2.
- DOM-element / fuzzy text anchoring (ANCHOR-V2-01) → v2; document-coordinate anchoring is Phase 3.
- Auto-render saved notes in browse mode on load (RESTORE-01) → v2.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PERSIST-01 | Auto-save to IndexedDB as the user draws, no explicit save | `Excalidraw onChange` → `hashElementsVersion`-gated trailing debounce → `serializeAsJSON(...,"database")` → `db.notes.put(record)`. See *Autosave Pipeline* pattern + Don't-Hand-Roll (serialization, change detection). |
| PERSIST-02 | Auto-restore on revisit, keyed by a normalized URL shared by save+restore, across SPA navigations | Normalize URL in content script; share the *same* `normalize()` for the put key and the restore lookup. `URL_PUSH` bridge message carries the key into the iframe. SPA detection via history monkeypatch re-keys: save current, load new. `restore()` → `updateScene({captureUpdate: NEVER})` (re-key) or `initialData` (first mount). |
| PERSIST-05 | Stored in the extension's OWN chrome-extension-origin IndexedDB; survives clearing host-site data AND service-worker termination | DB lives in iframe overlay document (`chrome-extension://` origin), separate IndexedDB namespace from the host page → unaffected by clearing the host site's data. Iframe (not SW) ownership avoids SW-termination mid-transaction loss (Chromium 40733525). DevTools-visible under the extension origin. |
| PERSIST-06 | Sync-ready model: stable element IDs, normalized URL key, timestamps, schema version | Stable element IDs come free from each Excalidraw element's `id` (preserved through serialize/restore). Dexie schema `'&normalizedUrl, updatedAt'`; record carries `schemaVersion`, `createdAt`, `updatedAt`. `db.version(n).stores().upgrade()` demonstrates forward-compatible migration. |
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| IndexedDB read/write (Dexie) | Iframe overlay document | — | Long-lived while overlay open; `chrome-extension` origin; avoids SW mid-transaction loss (Chromium 40733525). |
| Excalidraw serialize / restore | Iframe overlay document | — | Excalidraw (elements, appState, files, API) lives only in the iframe; serialization must happen where the scene is. |
| Autosave debounce + change-hash gate | Iframe overlay document | — | Fed by `onChange`, which only fires inside the iframe. |
| URL normalization (the key) | Content script | — | Has access to the *host page's* `location`; the iframe's own `location` is `overlay.html`. |
| SPA navigation detection | Content script | — | Must observe host-page history/route changes; only the content script runs in the host context. |
| Key transport (URL_PUSH) | Content-script → iframe bridge | — | Only the key crosses the boundary; DB stays in iframe. |
| Toggle relay (existing) | Service worker | — | Unchanged from Phase 1; lightweight relay. Future cloud-sync push would also live here. |

## Standard Stack

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| dexie | 4.4.4 | IndexedDB wrapper — the per-URL note store | CLAUDE.md-mandated. Versioned schema + `upgrade()` make the sync-ready / migration requirement (PERSIST-06) clean with little code. `[VERIFIED: npm registry]` current 4.4.4. |
| @excalidraw/excalidraw | 0.18.1 | Scene serialize/restore + canvas API | Already installed. Provides `serializeAsJSON` / `restore` / `hashElementsVersion` / `updateScene` / `CaptureUpdateAction` — all confirmed in the installed `.d.ts`. `[VERIFIED: installed type defs]` |

### Supporting
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| (built-in) `postMessage` | — | content-script ↔ iframe key transport | The `URL_PUSH` message. Validate `event.origin`. |
| (built-in) History API + `popstate`/`hashchange` | — | SPA navigation detection | Monkeypatch `pushState`/`replaceState`; listen for `popstate`/`hashchange`. No new permission. |
| (existing) `components/messages.ts` | — | Bridge type definitions + guards | EXTEND with `URL_PUSH` + a `isUrlPush` guard mirroring `isToggleOverlay`. |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| dexie | `idb@8` | Thinner raw-IndexedDB wrapper; you hand-write schema/migration. CLAUDE.md mandates dexie; its versioned schema is the reason (cleaner PERSIST-06). |
| DB in iframe | DB in service worker | SW is killed arbitrarily → documented mid-transaction IndexedDB loss (Chromium 40733525). Rejected. |
| History monkeypatch | `chrome.webNavigation.onHistoryStateUpdated` | More robust event but requires adding the broad `webNavigation` permission to a currently minimal manifest. Rejected to preserve least-privilege (ASVS V1 / PERSIST-05 spirit). `[ASSUMED — flag to user]` |

**Installation:**
```bash
bun add dexie
```

**Version verification:** `bun pm view dexie version` → `4.4.4` (confirmed current on npm registry, this session). `@excalidraw/excalidraw@0.18.1` and `react@19.2.7` already in `package.json`.

## Package Legitimacy Audit

| Package | Registry | Age | Downloads | Source Repo | slopcheck | Disposition |
|---------|----------|-----|-----------|-------------|-----------|-------------|
| dexie | npm | ~10 yrs (1.x 2014, 4.x line mature) | millions/wk | github.com/dexie/Dexie.js | not run (unavailable) | Approved — CLAUDE.md-mandated, well-known, source repo verified |

**Packages removed due to slopcheck [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

*slopcheck was not run in this session. `dexie` is the single new dependency: it is explicitly mandated by the project `CLAUDE.md`, is one of the most-downloaded IndexedDB libraries on npm, has a verified canonical source repo (`github.com/dexie/Dexie.js`), and its current version `4.4.4` was confirmed against the npm registry. The planner should still gate the install behind a quick human glance per the standard protocol, but legitimacy risk here is negligible.*

## Architecture Patterns

### System Architecture Diagram

```
                          HOST PAGE CONTEXT                          │        IFRAME OVERLAY CONTEXT (chrome-extension://…/overlay.html)
                                                                     │
  ┌─────────────────────── content.ts ──────────────────────────┐   │   ┌──────────────────── main.tsx / OverlayApp.tsx ─────────────────────┐
  │                                                              │   │   │                                                                    │
  │  host page load / TOGGLE_OVERLAY                             │   │   │   Excalidraw component                                             │
  │        │                                                     │   │   │      │  onChange(elements, appState, files)                        │
  │        ▼                                                     │   │   │      ▼                                                             │
  │  normalize(location.href) ──┐                                │   │   │   hashElementsVersion(elements) ≠ lastHash ?                       │
  │        │                    │                                │   │   │      │ yes                                                         │
  │        │     SPA route change (pushState/replaceState        │   │   │      ▼                                                             │
  │        │        monkeypatch, popstate, hashchange)           │   │   │   trailing debounce (~500–800 ms)                                  │
  │        │              │                                      │   │   │      │                                                            │
  │        │              ▼                                      │   │   │      ▼                                                             │
  │        └────► recompute normalize() ──┐                      │   │   │   serializeAsJSON(elements, appState, files, "database")           │
  │                                        │                     │   │   │      │                                                            │
  │                            postMessage │ {URL_PUSH, key}      │   │   │      ▼                                                             │
  │                            (iframe.contentWindow,            │   │   │   db.notes.put({ normalizedUrl:key, scene, … })  ──► IndexedDB     │
  │                             targetOrigin = extension)        │   │   │                                                  (iframe origin)   │
  │                                        │                     │   │   │                                                       ▲            │
  └────────────────────────────────────────┼────────────────────┘   │   │                                                       │            │
                                            │                        │   │   on URL_PUSH(key):  (validate event.origin)          │            │
                                            └────────────────────────┼──►│     1. flush pending save for OLD key                 │            │
                                                                     │   │     2. rec = await db.notes.get(key) ─────────────────┘            │
                                                                     │   │     3. data = restore(rec.scene, null, null, {repairBindings})     │
                                                                     │   │        force appState.viewBackgroundColor='transparent'           │
                                                                     │   │     4. first mount → initialData ;                                │
                                                                     │   │        re-key → updateScene({…, captureUpdate: NEVER})            │
                                                                     │   └────────────────────────────────────────────────────────────────────┘
   background.ts (service worker): unchanged lightweight relay for TOGGLE_OVERLAY only. NOT in the save/restore path.
```

Trace the primary use case: user draws → `onChange` → hash gate → debounce → `serializeAsJSON` → `db.notes.put`. User revisits / SPA-navigates → content script normalizes URL → `URL_PUSH` → iframe flushes old, `db.notes.get`, `restore`, paints via `initialData`/`updateScene`.

### Component Responsibilities

| File | Responsibility (Phase 2 additions) |
|------|------------------------------------|
| `entrypoints/content.ts` | Compute normalized URL on load; install SPA-navigation detection (history monkeypatch + popstate/hashchange); send `URL_PUSH` to the iframe on initial mount and every route change. Validate that the iframe is the intended target. |
| `entrypoints/overlay/main.tsx` | Receive `URL_PUSH` (validate `event.origin`); hold the "current key"; own the Dexie DB instance; orchestrate flush-old-then-load-new on key change. |
| `components/OverlayApp.tsx` | Wire `onChange` → autosave pipeline; capture `excalidrawAPI`; apply `initialData` for first paint and `updateScene` for re-key. |
| `components/messages.ts` | EXTEND with `URL_PUSH` constant, `UrlPushMessage` interface (carries `normalizedUrl`), `isUrlPush` type guard. Optional `SAVE_OK`. |
| `lib/db.ts` (new) | Dexie schema + `NoteRecord` type + put/get helpers. |
| `lib/normalizeUrl.ts` (new) | Pure `normalize(href: string): string`. Used by the content script (single source of truth for save+restore key). |
| `lib/serialize.ts` (new, optional) | Thin wrappers around `serializeAsJSON` / `restore` to centralize the "database" type + transparent-background forcing + try/catch. |

### Recommended Project Structure
```
entrypoints/
├── content.ts        # + URL normalize call, SPA detection, URL_PUSH sender
├── background.ts     # unchanged
└── overlay/
    └── main.tsx      # + URL_PUSH receiver, DB ownership, load/flush orchestration
components/
├── OverlayApp.tsx    # + onChange autosave, excalidrawAPI, initialData/updateScene restore
└── messages.ts       # + URL_PUSH / isUrlPush
lib/
├── db.ts             # Dexie schema + NoteRecord + helpers   (new)
├── normalizeUrl.ts   # pure normalize()                       (new)
└── serialize.ts      # serialize/restore wrappers (optional)  (new)
```

### Pattern 1: Autosave Pipeline (hash-gated trailing debounce)
**What:** `onChange` fires extremely often (including pure pointer moves). Skip no-ops by comparing `hashElementsVersion`, then debounce the write.
**When to use:** Every Phase-2 save (PERSIST-01).
```typescript
// Source: confirmed against installed @excalidraw/excalidraw@0.18.1 .d.ts
//   onChange?: (elements, appState, files) => void
//   hashElementsVersion(elements): number   // getSceneVersion is @deprecated
//   serializeAsJSON(elements, appState, files, "local" | "database"): string
import { serializeAsJSON, hashElementsVersion } from '@excalidraw/excalidraw';

let lastHash = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function onChange(elements, appState, files) {
  const h = hashElementsVersion(elements);
  if (h === lastHash) return;            // pointer move / no structural change
  lastHash = h;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const json = serializeAsJSON(elements, appState, files, 'database');
    void db.notes.put(buildRecord(currentKey, json, elements.length));
  }, 600);                                // [ASSUMED interval — see Assumptions Log]
}
```

### Pattern 2: Restore — first mount vs SPA re-key
**What:** On first iframe mount use `initialData`; on a later URL change re-paint the live canvas with `updateScene`, suppressing undo capture.
```typescript
// Source: confirmed against installed .d.ts
//   restore(data, localAppState, localElements, { repairBindings }): RestoredDataState
//   SceneData.captureUpdate?: CaptureUpdateActionType
//   CaptureUpdateAction.NEVER === "NEVER"
import { restore, CaptureUpdateAction } from '@excalidraw/excalidraw';

function toScene(rawJsonOrParsed: unknown) {
  const parsed = typeof rawJsonOrParsed === 'string'
    ? JSON.parse(rawJsonOrParsed) : rawJsonOrParsed;
  const data = restore(parsed, null, null, { repairBindings: true });
  // keep the overlay see-through regardless of what was stored
  data.appState = { ...data.appState, viewBackgroundColor: 'transparent' };
  return data;
}

// first mount:
<Excalidraw initialData={async () => {
  const rec = await db.notes.get(currentKey);
  return rec ? toScene(rec.scene) : { appState: { viewBackgroundColor: 'transparent' } };
}} />

// SPA re-key (canvas already mounted), via captured excalidrawAPI:
const data = rec ? toScene(rec.scene) : { elements: [], appState: { viewBackgroundColor: 'transparent' } };
api.updateScene({
  elements: data.elements,
  appState: data.appState,
  captureUpdate: CaptureUpdateAction.NEVER,   // don't pollute undo history
});
```

### Pattern 3: URL normalization (single source of truth)
**What:** One pure function produces the key used by BOTH save and restore — they must never diverge.
```typescript
// lib/normalizeUrl.ts — runs in the content script (host-page location)
export function normalizeUrl(href: string): string {
  const u = new URL(href);
  u.protocol = u.protocol.toLowerCase();
  u.hostname = u.hostname.toLowerCase();
  if ((u.protocol === 'https:' && u.port === '443') ||
      (u.protocol === 'http:'  && u.port === '80')) u.port = '';
  // strip trailing slash on path (but keep root '/')
  u.pathname = u.pathname.replace(/\/+$/,'') || '/';
  // prune known tracking params, then sort for stability
  const TRACKING = new Set(['utm_source','utm_medium','utm_campaign','utm_term',
    'utm_content','gclid','fbclid','ref','ref_src']); // [ASSUMED list — see log]
  const keep = [...u.searchParams.entries()]
    .filter(([k]) => !TRACKING.has(k))
    .sort(([a],[b]) => a.localeCompare(b));
  u.search = new URLSearchParams(keep).toString();
  u.hash = '';                       // [ASSUMED: drop hash — risky for hash-router SPAs, flag to user]
  return u.toString();
}
```

### Pattern 4: SPA navigation detection (no extra permission)
**What:** Catch `history.pushState`/`replaceState` (which fire no event) plus `popstate`/`hashchange`.
```typescript
// entrypoints/content.ts
function onRouteChange(cb: () => void) {
  for (const m of ['pushState','replaceState'] as const) {
    const orig = history[m];
    history[m] = function (...args) { const r = orig.apply(this, args as any); cb(); return r; };
  }
  window.addEventListener('popstate', cb);
  window.addEventListener('hashchange', cb);
}
// on each change: push the freshly normalized URL to the iframe
onRouteChange(() => sendUrlPush(normalizeUrl(location.href)));
```

### Pattern 5: Dexie schema (sync-ready + forward-compatible)
```typescript
// lib/db.ts — instantiated INSIDE the iframe overlay document
import Dexie, { type Table } from 'dexie';

export interface NoteRecord {
  normalizedUrl: string;   // primary key (the shared save/restore key)  → PERSIST-02/06
  schemaVersion: number;   // record-level version for forward migration → PERSIST-06
  scene: string;           // serializeAsJSON(..., "database") output (or parsed object)
  elementCount: number;    // cheap "has notes?" signal (feeds Phase-4 badge)
  createdAt: number;       // epoch ms                                   → PERSIST-06
  updatedAt: number;       // epoch ms, indexed                          → PERSIST-06
}

export class NotesDB extends Dexie {
  notes!: Table<NoteRecord, string>;
  constructor() {
    super('overlay-notes');
    // '&normalizedUrl' = unique primary key; 'updatedAt' = secondary index
    this.version(1).stores({ notes: '&normalizedUrl, updatedAt' });
    // Forward-compat demo (PERSIST-06 "without a rewrite"): a future v2 can add
    // fields/indexes and migrate existing rows in-place:
    // this.version(2).stores({ notes: '&normalizedUrl, updatedAt, *tags' })
    //   .upgrade(tx => tx.table('notes').toCollection().modify(r => { r.tags = []; }));
  }
}
export const db = new NotesDB();
```

### Anti-Patterns to Avoid
- **`JSON.stringify(appState)` directly:** `appState.collaborators` is a `Map` and many fields are transient UI state — they don't round-trip and bloat/corrupt the record. Use `serializeAsJSON(...,"database")`, which strips them. (Confirmed: `serializeAsJSON` signature in the installed `.d.ts`.)
- **`getSceneVersion` for change detection:** marked `@deprecated unsafe` in 0.18.1. Use `hashElementsVersion`.
- **Saving on every `onChange`:** thrashes IndexedDB and the main thread. Hash-gate + debounce.
- **`updateScene` without `captureUpdate: NEVER` on restore:** restore would land on the undo stack, so the user's first Ctrl+Z erases the restored notes.
- **DB in the service worker:** arbitrary SW termination → mid-transaction loss (Chromium 40733525).
- **Deriving the key from the iframe's `location`:** it's `overlay.html` for every page — all notes would collide on one key. Always normalize the *host* URL in the content script.
- **Unvalidated `postMessage` handlers:** always check `event.origin` against the extension origin before trusting `URL_PUSH`.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Serialize Excalidraw scene | Custom `JSON.stringify` of elements+appState | `serializeAsJSON(...,"database")` | Strips `collaborators` Map + transient appState, handles `files`, stable shape. |
| Restore / repair a scene | Manual element rehydration | `restore(data,null,null,{repairBindings:true})` | Repairs arrow/text bindings, fixes versions, tolerates older formats. |
| Detect a meaningful change | Deep-diff elements | `hashElementsVersion(elements)` | Built-in djb2 hash over `versionNonce`; cheap and correct. |
| IndexedDB schema + migration | Raw `indexedDB.open`/`onupgradeneeded` | Dexie `version().stores().upgrade()` | Declarative, versioned, forward-compatible (PERSIST-06). |
| Stable element IDs | Generate your own IDs | Each Excalidraw element's `id` | Already stable + preserved through serialize/restore (PERSIST-06). |
| Suppress undo on programmatic load | Fork/disable history | `captureUpdate: CaptureUpdateAction.NEVER` | First-class Excalidraw option. |

**Key insight:** Excalidraw already ships the entire persistence-adjacent surface (serialize, restore, repair, change-hash, undo-suppression). The phase's real work is *plumbing* — key derivation, transport, debounce, schema — not scene logic.

## Common Pitfalls

### Pitfall 1: Save and restore keys drift apart
**What goes wrong:** A page saves under one key and restores under a slightly different one (e.g. trailing slash, query-param order) → notes silently never reappear.
**Why:** Normalization logic duplicated or applied inconsistently.
**How to avoid:** One pure `normalizeUrl()` in `lib/`, called for both the `put` key and the `get` lookup. Unit-think the rules; the same string must come out.
**Warning signs:** Notes restore on the exact URL but vanish when a `?utm_…` or trailing `/` differs.

### Pitfall 2: Service-worker-owned DB loses writes
**What goes wrong:** Writes routed through the SW are lost when Chromium kills it mid-transaction.
**Why:** MV3 SWs are ephemeral (Chromium issue 40733525).
**How to avoid:** Own the DB in the iframe document; keep the SW out of the save/restore path.
**Warning signs:** Intermittent missing notes after periods of inactivity, no error.

### Pitfall 3: SPA route change doesn't re-key
**What goes wrong:** User navigates within a SPA (URL changes, no full load); overlay keeps the old key → saves new notes under the wrong page and never restores the new page's notes.
**Why:** `pushState`/`replaceState` fire no event; only `popstate` does, and only for back/forward.
**How to avoid:** Monkeypatch `pushState`/`replaceState` + listen `popstate`/`hashchange`; on change, flush the old key's pending save THEN load the new key.
**Warning signs:** Notes "leak" between SPA views; back/forward works but in-app link clicks don't.

### Pitfall 4: First-Ctrl+Z erases restored notes
**What goes wrong:** Restored scene is on the undo stack; the user's first undo wipes it.
**Why:** `updateScene` defaults to capturing the update.
**How to avoid:** `captureUpdate: CaptureUpdateAction.NEVER` on restore.

### Pitfall 5: Corrupt/old record crashes the overlay
**What goes wrong:** A malformed or older-format record throws in `JSON.parse`/`restore`, taking down the whole iframe app.
**Why:** No defensive boundary around deserialization.
**How to avoid:** Wrap parse+restore in try/catch; on failure, log and mount an empty transparent scene (don't destroy the bad record automatically — it may be recoverable).
**Warning signs:** Blank/black overlay on certain pages after an extension update.

### Pitfall 6: Lost background color → opaque overlay
**What goes wrong:** A scene saved with a non-transparent `viewBackgroundColor` restores opaque and hides the page.
**How to avoid:** Force `appState.viewBackgroundColor = 'transparent'` after `restore`, every time.

## Code Examples

(See Patterns 1–5 above — each is a verified, copy-ready snippet citing the installed `0.18.1` type defs. The planner should reference those directly for task actions.)

### Bridge extension (messages.ts)
```typescript
// EXTEND components/messages.ts — mirror the existing isToggleOverlay guard
export const URL_PUSH = 'URL_PUSH' as const;
export interface UrlPushMessage { type: typeof URL_PUSH; normalizedUrl: string; }
export function isUrlPush(msg: unknown): msg is UrlPushMessage {
  return typeof msg === 'object' && msg !== null
    && (msg as { type?: unknown }).type === URL_PUSH
    && typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string';
}
```

## Runtime State Inventory

> This is a greenfield-additive phase (new DB, new files), not a rename/refactor. Included for completeness because it introduces persistent state.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | New IndexedDB database `overlay-notes`, table `notes`, key = normalized URL. Does not yet exist. | Created on first write by Dexie; no migration of existing data (none exists). |
| Live service config | None — no external services. | None. |
| OS-registered state | None. | None. |
| Secrets/env vars | None — local-first, no backend, no keys. | None. |
| Build artifacts | New `lib/*.ts` files + `dexie` dependency in `package.json`/lockfile. | `bun add dexie` updates `bun.lock`; commit it. |

**Nothing found for live-service/OS/secrets categories** — verified: project is offline-first IndexedDB-only with no backend (CLAUDE.md, REQUIREMENTS "Out of Scope: accounts/backend in v1").

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `getSceneVersion(elements)` for change detection | `hashElementsVersion(elements)` | 0.18.x (`getSceneVersion` marked `@deprecated unsafe`) | Use the hash variant for the autosave gate. |
| `history: { commitToHistory }` flags on updateScene | `captureUpdate: CaptureUpdateAction.{IMMEDIATELY,NEVER,EVENTUALLY}` | 0.17→0.18 store refactor | Restore must pass `CaptureUpdateAction.NEVER`. |
| SW-owned IndexedDB in MV3 examples | Document/iframe-owned DB, SW as relay | Ongoing MV3 guidance (SW lifecycle) | Drives the "DB in iframe" decision. |

**Deprecated/outdated:**
- `getSceneVersion` — superseded by `hashElementsVersion` (still exported but flagged unsafe).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Drop the URL hash by default when normalizing | Pattern 3 / Stack | Hash-router SPAs (e.g. some Angular/legacy apps, in-page anchors used as routes) would collapse multiple distinct "pages" onto one key → notes collide/overwrite. Medium-high risk; confirm with user. |
| A2 | Strip this specific tracking-param set (utm_*, gclid, fbclid, ref, ref_src) | Pattern 3 | Too aggressive → two genuinely different pages share a key; too lax → same page gets two keys. Low-medium risk; the set is conservative. |
| A3 | Debounce interval ~600 ms (range 500–800 ms) | Pattern 1 | Too long → notes lost if the tab closes within the window; too short → IndexedDB thrash. Low risk; tunable. |
| A4 | Do NOT call `navigator.storage.persist()` in this phase | Open Questions | Without it, IndexedDB could be evicted under storage pressure, losing notes silently. Worth confirming whether to request persistence now. Low-medium risk. |
| A5 | SPA detection via history monkeypatch (NOT `chrome.webNavigation`) | Stack / Pattern 4 | Monkeypatch can miss exotic routers or be undone by the host page; `webNavigation` is more robust but adds a broad permission. Medium risk; trades robustness for least-privilege. |

**These five are flagged for user confirmation before they become locked decisions.** The discuss-phase / planner should surface them.

## Open Questions

1. **Hash handling for SPAs (A1).**
   - What we know: most SPAs use path-based routing; hash is usually an in-page anchor.
   - What's unclear: whether the user visits hash-router sites where the hash IS the page.
   - Recommendation: ship hash-dropped default; add a TODO to make it configurable in v2 (`SCOPE-01`-adjacent). Confirm with user.

2. **Eviction resistance (A4).**
   - What we know: `navigator.storage.persist()` can prevent eviction; extension-origin storage is generally durable but not guaranteed.
   - Recommendation: call `persist()` once on first write (cheap, idempotent) unless the user objects. Confirm.

3. **Scene stored as string vs parsed object in Dexie.**
   - What we know: `serializeAsJSON` returns a string; IndexedDB can store either.
   - Recommendation: store the string (`scene: string`) — it's exactly what `serializeAsJSON` produces and what `JSON.parse`→`restore` consumes; avoids structured-clone surprises with nested `files`. Low risk; planner can decide.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Bun | install + build | ✓ (project standard) | — | — |
| dexie | note store | to install | 4.4.4 (npm) | none needed; `idb` is theoretical alt |
| IndexedDB | persistence | ✓ (Chromium runtime) | — | none (mandated) |
| @excalidraw/excalidraw | serialize/restore | ✓ installed | 0.18.1 | — |
| Playwright + Chromium | validation (chrome-extension-dev skill) | assumed per Phase 1 | — | manual DevTools check |

**Missing dependencies with no fallback:** none (only `dexie` is new; standard install).
**Missing dependencies with fallback:** none blocking.

## Validation (chrome-extension-dev skill)

> `nyquist_validation: false` in config → the full Validation Architecture section is intentionally omitted. This section documents how the phase's behavior CAN be validated using the existing project skill, for the planner's verification steps.

The `.claude/skills/chrome-extension-dev` skill loads the built unpacked MV3 extension (`.output/chrome-mv3/`) in a headed Chromium via Playwright. For Phase 2 it can validate the success criteria end-to-end:

- **PERSIST-01/02 (auto-save/restore):** open a page, toggle the overlay, draw, reload, assert the drawing is present (compare element count or a scene hash before/after reload).
- **PERSIST-02 (SPA):** drive an in-app navigation, assert the canvas re-keys (old notes gone, new page's notes loaded).
- **PERSIST-05 (extension-origin DB):** via Playwright, evaluate `indexedDB.databases()` / open `overlay-notes` **from the extension-origin context** and assert the `notes` record exists; confirm it is NOT in the host page's IndexedDB namespace. (Or assert visibility under the chrome-extension origin in DevTools Application tab.)
- **PERSIST-05 (SW termination survival):** notes persist across a forced service-worker restart because the DB lives in the iframe, not the SW — the skill can reload the page (which re-mounts the iframe) and confirm restore still works.

The planner should add a validation task invoking this skill for the save/restore loop after the core wiring lands.

## Security Domain

> `security_enforcement: true`, ASVS Level 1, block-on: high.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Architecture / least-privilege | yes | Do NOT add `webNavigation` (or any new) permission; SPA detection via history monkeypatch keeps the manifest minimal. |
| V2 Authentication | no | No accounts/backend in v1. |
| V3 Session Management | no | No sessions. |
| V4 Access Control | partial | Notes are extension-origin and not exposed to host pages; the host page cannot read the iframe's IndexedDB (cross-origin isolation). |
| V5 Input Validation | yes | Type-guard `URL_PUSH` (`isUrlPush`); validate `event.origin` on every `postMessage` handler; wrap `JSON.parse`/`restore` of stored records in try/catch (treat stored data as untrusted on read). |
| V6 Cryptography | no | No secrets/crypto in this phase. |

### Known Threat Patterns for MV3 iframe + IndexedDB

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Host page forges a `postMessage` to the iframe (spoof a URL key) | Spoofing / Tampering | Validate `event.origin` === extension origin AND shape-check via `isUrlPush` before acting. |
| Malformed/old stored record crashes the overlay | Denial of Service | try/catch around parse+restore; fall back to empty transparent scene. |
| Over-broad permission creep | Elevation of Privilege | Reject `webNavigation`; keep `<all_urls>` content-script + existing minimal manifest; justify any new permission. |
| Key collision overwrites another page's notes | Tampering (data integrity) | Deterministic single-source `normalizeUrl`; conservative param stripping; flag hash handling (A1) to user. |

## Sources

### Primary (HIGH confidence)
- Installed `node_modules/@excalidraw/excalidraw@0.18.1` type definitions — confirmed signatures: `serializeAsJSON(elements, appState, files, "local"|"database")`; `restore(data, localAppState, localElements, {refreshDimensions?, repairBindings?})`; `hashElementsVersion(elements)` + `getSceneVersion` `@deprecated`; `updateScene` via `SceneData.captureUpdate?: CaptureUpdateActionType`; `CaptureUpdateAction.NEVER === "NEVER"`; props `onChange`, `initialData` (sync or `() => MaybePromise<...>`), `excalidrawAPI`.
- Phase 1 source (`content.ts`, `background.ts`, `overlay/main.tsx`, `OverlayApp.tsx`, `messages.ts`) — current bridge shape, iframe createIframeUi setup, existing `isToggleOverlay` guard pattern to mirror.
- npm registry — `dexie` current version `4.4.4` (this session).
- Project `CLAUDE.md` — locked stack (dexie@4, Bun, iframe-not-Shadow-DOM, no chrome.storage for notes).
- `.planning/REQUIREMENTS.md` / `ROADMAP.md` — PERSIST-01/02/05/06 scope and Phase 3/4 boundaries.

### Secondary (MEDIUM confidence)
- MV3 service-worker lifecycle guidance / Chromium issue 40733525 (SW termination mid-IndexedDB-transaction) — basis for the DB-in-iframe decision. `[CITED]` (referenced from prior verified investigation; not re-fetched this session).

### Tertiary (LOW confidence)
- Specific tracking-param strip list and debounce interval — engineering defaults, flagged `[ASSUMED]` (A2, A3).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — dexie version verified on npm; Excalidraw APIs verified in installed `.d.ts`.
- Architecture (DB-in-iframe, bridge): HIGH — grounded in actual Phase 1 files + MV3 SW lifecycle reality.
- Excalidraw serialize/restore/hash/updateScene: HIGH — exact signatures read from installed type defs.
- URL normalization / SPA detection specifics: MEDIUM — sound approach, but 5 default choices flagged `[ASSUMED]` for user confirmation.
- Pitfalls: HIGH — each tied to a confirmed API behavior or documented MV3 constraint.

**Research date:** 2026-06-25
**Valid until:** ~2026-07-25 (stable; revisit if Excalidraw minor bumps or dexie 5 ships)
