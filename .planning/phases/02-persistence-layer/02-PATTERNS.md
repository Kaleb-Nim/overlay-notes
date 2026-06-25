# Phase 2: Persistence Layer - Pattern Map

**Mapped:** 2026-06-25
**Files analyzed:** 7 (3 new, 4 modified)
**Analogs found:** 7 / 7 (2 structural-sibling only — no existing IndexedDB/Dexie code)

## File Classification

| New/Modified File | New/Mod | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|---------|------|-----------|----------------|---------------|
| `components/messages.ts` | modified | bridge / contract | event-driven (postMessage) | itself — existing `TOGGLE_OVERLAY` + `isToggleOverlay` | exact (extend in place) |
| `entrypoints/content.ts` | modified | content-script | event-driven → request (postMessage send) | itself — existing `onMessage` listener + `createIframeUi` | exact (extend in place) |
| `entrypoints/overlay/main.tsx` | modified | iframe bootstrap | event-driven (postMessage receive) + lifecycle | itself — existing `createRoot` bootstrap | exact (extend in place) |
| `components/OverlayApp.tsx` | modified | component (React) | transform → CRUD (onChange → save) | itself — existing `<Excalidraw>` prop wiring | exact (extend in place) |
| `lib/db.ts` | new | model / data-access (Dexie) | CRUD (IndexedDB put/get) | none — first DB module | structural-sibling only |
| `lib/normalizeUrl.ts` | new | utility (pure fn) | transform (string → key) | none — first pure `lib/` util | structural-sibling only |
| `lib/serialize.ts` (optional) | new | utility (wrappers) | transform (scene ↔ JSON) | none — first serialize wrapper | structural-sibling only |

**Honest note on `lib/*`:** This is a greenfield codebase with no `lib/` directory and no IndexedDB/Dexie/URL-normalization code yet. For `lib/db.ts`, `lib/normalizeUrl.ts`, and `lib/serialize.ts` there is no behavioral analog to copy from — the planner should take the verified API shapes from `02-RESEARCH.md` Patterns 3/5 (and the optional serialize wrapper from Pattern 2). What the existing code DOES establish, and these new files must follow, is module-level convention: a single focused module with a top-of-file doc comment explaining *why* (see `messages.ts` lines 1-10), named exports, the `@/` path alias for cross-module imports, and the `as const` literal pattern.

## Pattern Assignments

### `components/messages.ts` (bridge contract — extend in place)

**Analog:** itself — the existing `TOGGLE_OVERLAY` triad is the exact template for the new `URL_PUSH` triad.

**Existing constant + interface + guard pattern** (lines 12-28) — mirror this 1:1 for `URL_PUSH`:
```typescript
export const TOGGLE_OVERLAY = 'TOGGLE_OVERLAY' as const;

export interface ToggleOverlayMessage {
  type: typeof TOGGLE_OVERLAY;
}

export function isToggleOverlay(msg: unknown): msg is ToggleOverlayMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TOGGLE_OVERLAY
  );
}
```

**New code to add** (mirror exactly — note the extra `normalizedUrl` field check, which the existing guard does not have because `TOGGLE_OVERLAY` carries no payload):
```typescript
export const URL_PUSH = 'URL_PUSH' as const;

export interface UrlPushMessage {
  type: typeof URL_PUSH;
  normalizedUrl: string;
}

export function isUrlPush(msg: unknown): msg is UrlPushMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === URL_PUSH &&
    typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string'
  );
}
```
**Convention to preserve:** keep the file-level doc comment style (lines 1-10) and the inline comment calling out the guard as the "V5 input-validation control." Add a sentence covering `URL_PUSH`.

---

### `entrypoints/content.ts` (content-script — extend in place)

**Analog:** itself. Two existing patterns to copy from: the message-listener guard and the import style.

**Import + guard-gated listener pattern** (lines 1, 60-62) — extend the import to add `URL_PUSH`/`isUrlPush` is NOT needed (content sends, doesn't receive `URL_PUSH`); it still receives `TOGGLE_OVERLAY`:
```typescript
import { isToggleOverlay } from '@/components/messages';
// ...
browser.runtime.onMessage.addListener((msg) => {
  if (isToggleOverlay(msg)) toggle();
});
```

**iframe handle capture point** (lines 19, 30-54) — the new `URL_PUSH` sender needs the live iframe `contentWindow`. The existing code holds the UI in `ui` and exposes the `iframe` element inside `onMount`. Capture the `iframe` reference there (it is currently only used for styling) so `iframe.contentWindow.postMessage(...)` can target it:
```typescript
let ui: ReturnType<typeof createIframeUi> | null = null;
// inside createIframeUi onMount(_wrapper, iframe) { ... }  ← iframe available here
```

**New code to add (from RESEARCH Patterns 3 & 4):**
- import `normalizeUrl` from `@/lib/normalizeUrl` (use the `@/` alias, matching line 1's `@/components/messages`).
- compute `normalizeUrl(location.href)` on mount and post `{ type: URL_PUSH, normalizedUrl }` via `iframe.contentWindow.postMessage(msg, browser.runtime.getURL('/'))` — target origin = the extension origin (mirrors the "extension security context" framing already in the file header, lines 4-9).
- install the history monkeypatch + `popstate`/`hashchange` listeners (RESEARCH Pattern 4); on each change re-post the freshly normalized key.

**Convention to preserve:** the `<all_urls>` matches, the off-by-default mount model, and the file-header doc comment explaining the isolation substrate. Add SPA-detection rationale to that header.

---

### `entrypoints/overlay/main.tsx` (iframe bootstrap — extend in place)

**Analog:** itself — the `EXCALIDRAW_ASSET_PATH`-first then `createRoot` bootstrap.

**Existing bootstrap order** (lines 12-24) — the asset-path assignment MUST stay the first executable statement; new DB/message wiring goes after the render or inside `OverlayApp`:
```typescript
(window as Window & { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH =
  browser.runtime.getURL('/');

import { createRoot } from 'react-dom/client';
import '@excalidraw/excalidraw/index.css';
import { OverlayApp } from '@/components/OverlayApp';

const rootEl = document.getElementById('root');
// ...
createRoot(rootEl).render(<OverlayApp />);
```

**New responsibility (RESEARCH component map, line 150):** receive `URL_PUSH` (validate `event.origin` against `browser.runtime.getURL('/')`; shape-check with `isUrlPush` from `@/components/messages`), hold the "current key", and own the Dexie `db` instance imported from `@/lib/db`. Orchestrate flush-old-then-load-new on key change.

**Decision for planner:** the existing structure renders `<OverlayApp />` with no props. The `window.message` listener + current-key state can live either (a) here in `main.tsx` passing key/db down as props, or (b) inside `OverlayApp` via `useEffect`. Given `OverlayApp` already owns the Excalidraw instance and `excalidrawAPI` must be captured there, option (b) keeps the key→`updateScene` path co-located. Either is consistent with the existing thin-bootstrap convention.

**Convention to preserve:** keep the `#root` null-check throw (lines 19-22) and the `window.focus()`/`rootEl.focus?.()` focus dance (lines 32-33). Validate `event.origin` (V5 control — mirror the guard discipline already in `content.ts`/`messages.ts`).

---

### `components/OverlayApp.tsx` (React component — extend in place)

**Analog:** itself — the existing `<Excalidraw>` prop wiring is the exact insertion point.

**Existing prop-wiring pattern** (lines 22-31):
```typescript
export function OverlayApp() {
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Excalidraw
        handleKeyboardGlobally={false}
        initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
      />
    </div>
  );
}
```

**New props to add (RESEARCH Patterns 1 & 2):**
- `excalidrawAPI={(api) => { /* capture for updateScene re-key */ }}`
- `onChange={onChange}` — hash-gated trailing debounce → `serializeAsJSON(..., 'database')` → `db.notes.put(...)` (RESEARCH Pattern 1).
- replace the static `initialData` with the async loader form `initialData={async () => { const rec = await db.notes.get(currentKey); return rec ? toScene(rec.scene) : { appState: { viewBackgroundColor: 'transparent' } }; }}` (RESEARCH Pattern 2).

**Critical convention to preserve:** `viewBackgroundColor: 'transparent'` must be forced after every restore (existing line 27 sets it on first mount; RESEARCH Pitfall 6 requires re-forcing it on every restore path). Keep `handleKeyboardGlobally={false}` (line 26). Keep the doc-comment style and update it to note that Phase-2 persistence (onChange/Dexie) — previously called out as deliberately absent (lines 20-21) — is now wired here.

---

### `lib/normalizeUrl.ts` (NEW — pure utility, no behavioral analog)

**Analog:** none. Structural sibling convention drawn from `messages.ts` (focused module, top doc comment, named export, `@/` import alias for consumers).

**Pattern source:** RESEARCH Pattern 3 (verified `URL` API). Single pure export `normalizeUrl(href: string): string`. Must be the single source of truth — imported by `content.ts` for both the save key and the restore lookup key. Flag A1 (drop hash) / A2 (tracking-param list) per RESEARCH Assumptions Log.

**Convention to apply:** named export (not default), a file-header comment explaining "single source of truth for save+restore key" (mirror the *why*-first comment style of `messages.ts` lines 1-10).

---

### `lib/db.ts` (NEW — Dexie data-access, no behavioral analog)

**Analog:** none — first IndexedDB module in the codebase. Structural sibling: a focused `lib/` module with a typed export, consumed via `@/lib/db` by `OverlayApp`/`main.tsx`.

**Pattern source:** RESEARCH Pattern 5 (verified against dexie@4.4.4). Export `NoteRecord` interface, `NotesDB extends Dexie` with `this.version(1).stores({ notes: '&normalizedUrl, updatedAt' })`, and `export const db = new NotesDB()`. Carry sync-ready fields (`schemaVersion`, `createdAt`, `updatedAt`, `elementCount`) per PERSIST-06.

**Convention to apply:** named exports; instantiated module-level singleton `db` (consumed in the iframe context only); file-header comment stating the DB lives in the iframe document, not the SW (the load-bearing architecture decision). Run `bun add dexie` before this file imports `dexie`.

---

### `lib/serialize.ts` (NEW, optional — wrapper utility, no behavioral analog)

**Analog:** none. Same structural-sibling convention as above.

**Pattern source:** RESEARCH Pattern 2. Thin wrappers centralizing `serializeAsJSON(..., 'database')` and `restore(parsed, null, null, { repairBindings: true })` with forced `viewBackgroundColor: 'transparent'` and a try/catch boundary (RESEARCH Pitfall 5). Optional — the planner may inline these in `OverlayApp.tsx` instead; extracting them keeps the deserialization try/catch in one tested place.

## Shared Patterns

### Message contract triad (constant + interface + guard)
**Source:** `components/messages.ts` lines 12-28.
**Apply to:** every new cross-context message. `URL_PUSH` mirrors `TOGGLE_OVERLAY` exactly, adding payload-field validation in the guard.
```typescript
export const X = 'X' as const;
export interface XMessage { type: typeof X; /* + payload fields */ }
export function isX(msg: unknown): msg is XMessage {
  return typeof msg === 'object' && msg !== null
    && (msg as { type?: unknown }).type === X
    /* + typeof payload checks */;
}
```

### Runtime input-validation at every boundary (V5 control)
**Source:** `content.ts` lines 57-62 (`if (isToggleOverlay(msg)) ...`).
**Apply to:** the new `window.message` (`URL_PUSH`) handler in the iframe — gate on BOTH `event.origin === browser.runtime.getURL('/')` AND `isUrlPush(event.data)` before acting. Never trust an unvalidated `postMessage`.

### `@/` path alias for cross-module imports
**Source:** `content.ts` line 1, `main.tsx` line 17 (`@/components/...`).
**Apply to:** all imports of the new `lib/*` modules → `@/lib/db`, `@/lib/normalizeUrl`, `@/lib/serialize`.

### `browser.*` (WebExtension polyfill), not `chrome.*`
**Source:** `background.ts` (`browser.tabs`, `browser.action`), `content.ts` (`browser.runtime`), `main.tsx` (`browser.runtime.getURL`).
**Apply to:** any new extension-API call (e.g. computing the target origin for `postMessage`).

### Why-first module doc comment
**Source:** `messages.ts` lines 1-10, `content.ts` lines 3-14, `main.tsx` lines 1-13.
**Apply to:** every new `lib/*` file — lead with a short comment explaining the *decision/why* (DB-in-iframe, single-source key), not just *what*.

### Excalidraw transparency invariant
**Source:** `OverlayApp.tsx` line 27, `main.tsx` (asset-path-first).
**Apply to:** every restore path — force `appState.viewBackgroundColor = 'transparent'` (RESEARCH Pitfall 6).

## No Analog Found

Files with no behavioral match in the codebase — planner uses RESEARCH patterns (verified against installed type defs / dexie 4.4.4), applying only the structural-sibling conventions above:

| File | Role | Data Flow | Reason | Use Instead |
|------|------|-----------|--------|-------------|
| `lib/db.ts` | model / Dexie | CRUD | No IndexedDB/Dexie code exists yet | RESEARCH Pattern 5 |
| `lib/normalizeUrl.ts` | utility | transform | No URL-normalization or `lib/` util exists | RESEARCH Pattern 3 |
| `lib/serialize.ts` | utility | transform | No serialize wrapper exists; first of its kind | RESEARCH Pattern 2 |

## Metadata

**Analog search scope:** entire Phase-1 source — `components/` (messages.ts, OverlayApp.tsx), `entrypoints/` (content.ts, background.ts, overlay/main.tsx). No `lib/` directory exists.
**Files scanned:** 5 source files (all read in full; each ≤ 65 lines).
**Pattern extraction date:** 2026-06-25
