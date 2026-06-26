# Phase 4: V1 Loop Closure & Hardening - Pattern Map

**Mapped:** 2026-06-27
**Files analyzed:** 10 (3 new, 6 modified, 1 new validation harness)
**Analogs found:** 10 / 10 (every Phase-4 file has a same-repo analog — this phase is plumbing + a small React popup, no greenfield patterns)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `entrypoints/popup/index.html` *(new)* | config / HTML entrypoint | request-response (boot) | `entrypoints/overlay/index.html` | exact (sibling WXT HTML entrypoint) |
| `entrypoints/popup/main.tsx` *(new)* | provider / React mount | request-response (boot) | `entrypoints/overlay/main.tsx` | exact (createRoot mount) |
| `components/PopupApp.tsx` *(new)* | component (React UI) | request-response + event-driven | `components/OverlayApp.tsx` | role-match (React + chrome messaging + refs/hooks) |
| `.claude/skills/.../loop-validate.cjs` *(new)* | test harness | event-driven (Playwright drive) | `.../persist-validate.cjs` | exact (same harness skeleton) |
| `entrypoints/background.ts` *(modify)* | service worker / relay | event-driven (message router) | itself + `content.ts` onMessage | exact (extend own file) |
| `entrypoints/content.ts` *(modify)* | content script / bridge | event-driven + pub-sub | itself (`sendUrlPush`, `onRouteChange`, onMessage) | exact (extend own file) |
| `components/OverlayApp.tsx` *(modify)* | component (iframe DB owner) | CRUD + event-driven | itself (autosave hash-gate + URL_PUSH listener) | exact (extend own file) |
| `lib/db.ts` *(modify)* | model / data access | CRUD | itself (`NoteRecord`, `db` singleton) | exact (add helpers) |
| `components/messages.ts` *(modify)* | utility / contract | transform (type guards) | itself (const+interface+is<Name> triad) | exact (append triads) |
| `wxt.config.ts` *(modify)* | config (manifest) | n/a | itself (current manifest block) | exact (extend own file) |

---

## Pattern Assignments

### `components/messages.ts` (utility, type-guard triad) — THE load-bearing convention

**Analog:** itself. Every existing message is a **const + interface + `is<Name>` guard** triad. Append the 5 new triads AFTER the Phase-3 `SET_MODE` triad (line 151). Match the exact guard shape: `typeof msg === 'object' && msg !== null && (msg as {type?:unknown}).type === CONST && <payload checks>`.

**Shape-only guard** (copy for `GET_TAB_STATE`, `TOGGLE_OVERLAY_FROM_POPUP`, `CLEAR_PAGE`) — mirror `isToggleOverlay`/`isOverlayReady` (messages.ts:28-34, 63-69):
```typescript
export const CLEAR_PAGE = 'CLEAR_PAGE' as const;
export interface ClearPageMessage { type: typeof CLEAR_PAGE; }
export function isClearPage(msg: unknown): msg is ClearPageMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CLEAR_PAGE
  );
}
```

**Payload-validating guard** (copy for `REPORT_STATE` and `NOTES_CHANGED`) — mirror `isUrlPush`/`isSetMode` (messages.ts:77-84, 143-151), which ALSO check payload fields. `REPORT_STATE` must validate the string, the boolean, AND the mode literal (reuse the `isSetMode` mode-literal pattern):
```typescript
export const REPORT_STATE = 'REPORT_STATE' as const;
export interface ReportStateMessage {
  type: typeof REPORT_STATE;
  normalizedUrl: string;
  overlayOn: boolean;
  mode: 'annotate' | 'browse';
}
export function isReportState(msg: unknown): msg is ReportStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === REPORT_STATE &&
    typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string' &&
    typeof (msg as { overlayOn?: unknown }).overlayOn === 'boolean' &&
    ((msg as { mode?: unknown }).mode === 'annotate' ||
      (msg as { mode?: unknown }).mode === 'browse')
  );
}
```
`NOTES_CHANGED` guard checks `typeof hasNotes === 'boolean'`. For the `GET_TAB_STATE` typed RESPONSE, declare a `TabStateView` interface in messages.ts (`{ normalizedUrl: string|null; hasNotes: boolean; overlayOn: boolean; mode: 'annotate'|'browse' }`) so popup + SW share one type.

**Convention notes:** each triad is preceded by a block comment explaining direction + the V5 input-validation rationale (see messages.ts:86-105). Keep that doc-comment style. Do NOT touch the existing 5 triads.

---

### `entrypoints/popup/index.html` (config, new)

**Analog:** `entrypoints/overlay/index.html` (read in full). Copy the doctype/head/`<div id="root">`/`<script type="module" src="./main.tsx">` skeleton. Keep `<title>Overlay Notes</title>` (WXT maps it to `action.default_title`). Drop the overlay's transparent/fixed `#root` CSS — a popup wants a fixed pixel width (e.g. `body{width:260px;font-family:sans-serif}`), NOT `position:fixed; inset:0`.

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <title>Overlay Notes</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./main.tsx"></script>
  </body>
</html>
```

---

### `entrypoints/popup/main.tsx` (provider, new)

**Analog:** `entrypoints/overlay/main.tsx` (lines 15-24 are the relevant mount). Copy the `createRoot(rootEl).render(...)` pattern with the same `#root` null-check. DO NOT copy the `EXCALIDRAW_ASSET_PATH` line (lines 12-13) or the `import '@excalidraw/excalidraw/index.css'` or the `window.focus()` block — those are Excalidraw-only.

```tsx
import { createRoot } from 'react-dom/client';
import { PopupApp } from '@/components/PopupApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('[popup] #root not found in popup.html');
}
createRoot(rootEl).render(<PopupApp />);
```
Note: WXT's `@wxt-dev/module-react` (already in `wxt.config.ts:5`) auto-enables JSX, same as the overlay entrypoint.

---

### `components/PopupApp.tsx` (component, new)

**Analog:** `components/OverlayApp.tsx`. Mirror its conventions: a single exported function component, hooks at top, a `useEffect` that runs once (`[]` deps) for setup. UNLIKE OverlayApp (which uses refs to avoid re-subscribing), the popup is short-lived UI — use `useState` for render-driving state (`st`, `confirming`).

**Mount query pattern** (mirror OverlayApp's once-only effect at OverlayApp.tsx:258-298, but using `chrome.runtime` request/response instead of postMessage):
```tsx
import { useEffect, useState } from 'react';
import {
  GET_TAB_STATE, TOGGLE_OVERLAY_FROM_POPUP, CLEAR_PAGE,
  type TabStateView,
} from '@/components/messages';

export function PopupApp() {
  const [st, setSt] = useState<TabStateView | null>(null);   // null = loading (Pitfall 4)
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    let alive = true;
    browser.runtime
      .sendMessage({ type: GET_TAB_STATE })
      .then((reply) => { if (alive) setSt(reply as TabStateView); });
    return () => { alive = false; };
  }, []);

  const onToggle = () =>
    browser.runtime.sendMessage({ type: TOGGLE_OVERLAY_FROM_POPUP });
  // ... render below
}
```

**Inline two-step confirm** (RESEARCH Pattern 4 — NEVER `window.confirm`). Clear button `disabled={!st?.hasNotes}`:
```tsx
{!confirming
  ? <button disabled={!st?.hasNotes} onClick={() => setConfirming(true)}>Clear page notes</button>
  : <>
      <span>Delete all notes for this page?</span>
      <button onClick={() => { browser.runtime.sendMessage({ type: CLEAR_PAGE }); setConfirming(false); }}>Confirm</button>
      <button onClick={() => setConfirming(false)}>Cancel</button>
    </>}
```
Render a brief "loading…" when `st === null`. Mode indicator is **display-only** (OD-5): `st?.mode === 'browse' ? 'Browse (read-only)' : 'Annotate'`, default to "Annotate" if `mode` is undefined (Pitfall 6 resilience).

**Convention:** use the `browser.*` polyfill (NOT `chrome.*`) in app code — every existing file (`background.ts`, `content.ts`, `overlay/main.tsx`) uses `browser.`. Reserve `chrome.*` for the Playwright `sw.evaluate` harness context only.

---

### `entrypoints/background.ts` (service worker, modify)

**Analog:** itself (read in full, 29 lines) + the `content.ts` onMessage/onRouteChange patterns. The current file has `toggleActiveTab()` (the reusable active-tab relay — KEEP IT), `action.onClicked` (DELETE — dead once `default_popup` exists, Pitfall 1), and `commands.onCommand` (KEEP; also update `Map.overlayOn`).

**Active-tab relay (existing, reuse for popup-driven toggle + CLEAR_PAGE)** — background.ts:12-20:
```typescript
function toggleActiveTab() {
  browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
    if (tab?.id != null) browser.tabs.sendMessage(tab.id, { type: TOGGLE_OVERLAY });
  });
}
```

**New per-tab Map + DB-backed badge** (RESEARCH Pattern 1). Add `import { db } from '@/lib/db'` (or the new `hasNotes` helper) and the guards from messages.ts. Mirror the `content.ts` onMessage guard-dispatch style (content.ts:311-313) but use `sender.tab?.id`:
```typescript
import { db } from '@/lib/db';
import {
  TOGGLE_OVERLAY,
  isReportState, isNotesChanged, isGetTabState,
  isToggleOverlayFromPopup, isClearPage,
} from '@/components/messages';

interface TabState { normalizedUrl: string; hasNotes: boolean; overlayOn: boolean; mode: 'annotate' | 'browse'; }
const state = new Map<number, TabState>();

browser.runtime.onInstalled.addListener(() => {
  void browser.action.setBadgeBackgroundColor({ color: '#6741d9' });   // once, no tabId
});

browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (isReportState(msg) && sender.tab?.id != null) {
    const tabId = sender.tab.id;                            // populated for content senders, no `tabs` perm
    const has = (((await db.notes.get(msg.normalizedUrl))?.elementCount) ?? 0) > 0;
    state.set(tabId, { normalizedUrl: msg.normalizedUrl, overlayOn: msg.overlayOn, mode: msg.mode, hasNotes: has });
    await browser.action.setBadgeText({ tabId, text: has ? '●' : '' });  // ALWAYS set OR clear (Pitfall 5)
    return;
  }
  // GET_TAB_STATE → resolve active tab, reply from Map (cold-Map fallback: live db.notes.get on last url) — Pitfall 4
  // TOGGLE_OVERLAY_FROM_POPUP → toggleActiveTab() + flip Map.overlayOn
  // CLEAR_PAGE → see Pattern 4 (route to iframe if overlayOn else db.notes.delete + clear badge)
  // NOTES_CHANGED (relayed by content) → recompute badge for sender.tab.id
});

browser.tabs.onActivated.addListener(({ tabId }) => {
  const s = state.get(tabId);
  void browser.action.setBadgeText({ tabId, text: s?.hasNotes ? '●' : '' });   // re-assert from Map, no DB hit
});
browser.tabs.onRemoved.addListener((tabId) => { state.delete(tabId); });
```
**CRITICAL async-listener gotcha:** an `onMessage` listener that returns a Promise (async) must `return true` semantics — with the `browser` polyfill, returning the Promise from the async function is how you reply to `GET_TAB_STATE`. Keep the GET_TAB_STATE branch returning the resolved value.

**Removals (Pitfall 1):** delete `browser.action.onClicked.addListener(...)` (background.ts:23) and update the head comment that says "The action has no popup ... so onClicked fires."

---

### `entrypoints/content.ts` (content script, modify)

**Analog:** itself. The reusable pieces already exist: `normalizeUrl(location.href)` (content.ts:104), `sendUrlPush()` posting shape (content.ts:101-109), `onRouteChange(cb)` watcher (content.ts:193-215), module-scoped `mode` + `setMode()` (content.ts:80, 159-171), and the guard-dispatch onMessage (content.ts:311-313).

**New `reportState()`** — mirror `sendUrlPush` but send to the SW over `chrome.runtime` (not postMessage to iframe):
```typescript
import { REPORT_STATE, type ReportStateMessage } from '@/components/messages';
function reportState() {
  browser.runtime.sendMessage({
    type: REPORT_STATE,
    normalizedUrl: normalizeUrl(location.href),
    overlayOn: ui != null,        // module-scoped `ui` (content.ts:64) is the live overlayOn source
    mode,                         // module-scoped Phase-3 mode (content.ts:80)
  } satisfies ReportStateMessage);
}
```

**Wire-in points** (the badge trigger table):
- **On inject (overlay OFF too):** call `reportState()` in `main(ctx)` body, AND install the route watcher unconditionally so URL is reported on every page. NOTE the current `onRouteChange` is installed only inside `onMount` (content.ts:301-302, overlay-on only). Phase 4 must report URL even with overlay off — install a SECOND always-on route watcher in `main()` that calls `reportState()` (or hoist the existing one). Reuse `onRouteChange(reportState)`.
- **In `setMode()`** (content.ts:159-171): append `reportState()` after the postMessage so the popup mode indicator updates (extends Phase-3, don't fork it).
- **In `toggle()`** (both on and off branches, content.ts:217+): call `reportState()` so `overlayOn` change reaches the SW.

**Relay legs** in the onMessage listener (content.ts:311) — extend the guard dispatch:
- `CLEAR_PAGE` from SW → forward to iframe via `currentIframe?.contentWindow?.postMessage({ type: CLEAR_PAGE }, '*')` (same '*' targetOrigin / WR-01 contract as `sendUrlPush`, content.ts:105-108).
- For `NOTES_CHANGED` from the iframe → relay to SW: add a branch in the OVERLAY_READY-style window message listener (content.ts:283-289) that validates `event.source === currentIframe?.contentWindow` + `isNotesChanged(event.data)`, then `browser.runtime.sendMessage(event.data)`.

**Origin-guard convention (reuse exactly):** iframe→content messages gate on `event.source === currentIframe?.contentWindow` (content.ts:285); never gate on `event.origin` (it's the host origin — see the long WR-01 comment at content.ts:84-100).

---

### `components/OverlayApp.tsx` (component, modify)

**Analog:** itself. Two additions hang off existing machinery:

**(1) NOTES_CHANGED on 0↔>0 transition** — `writePendingSave` already computes `pending.elements.length` (OverlayApp.tsx:138 sets `elementCount: pending.elements.length`). Add a `hadNotesRef = useRef(false)`; in `writePendingSave` after building the record, compare `record.elementCount > 0` to `hadNotesRef.current`, and on a boundary crossing `window.parent?.postMessage({ type: NOTES_CHANGED, hasNotes: record.elementCount > 0 }, '*')` then update the ref. Use the same `'*'` targetOrigin as the OVERLAY_READY post (OverlayApp.tsx:288).

**(2) CLEAR_PAGE branch** inside the existing origin-validated `onMessage` listener (OverlayApp.tsx:258-298). It already imports `CaptureUpdateAction` + `hashElementsVersion` (OverlayApp.tsx:2-6) and owns `apiRef`, `lastHashRef`, `pendingSceneRef`, `saveTimerRef`, `currentKeyRef`, `db`. Add after the `isUrlPush` block (race-safe ordering from RESEARCH Pattern 4 / Pitfall 3):
```typescript
if (isClearPage(event.data)) {
  apiRef.current?.updateScene({
    elements: [],
    appState: { viewBackgroundColor: 'transparent' },
    captureUpdate: CaptureUpdateAction.NEVER,         // keep restore/clear off the undo stack (OverlayApp.tsx:219)
  });
  lastHashRef.current = hashElementsVersion([]);       // reset the change gate so empty scene isn't re-saved
  pendingSceneRef.current = null;
  clearTimeout(saveTimerRef.current);
  saveTimerRef.current = undefined;
  if (currentKeyRef.current) void db.notes.delete(currentKeyRef.current);
  hadNotesRef.current = false;
  window.parent?.postMessage({ type: NOTES_CHANGED, hasNotes: false }, '*');
  return;
}
```
**Why iframe-side (not SW) when live:** the debounced autosave (`writePendingSave`, OverlayApp.tsx:109-143) and the unmount flush (OverlayApp.tsx:294) would re-`put` the on-screen elements after a SW delete. Clearing the scene + resetting the gate + delete in the autosave-owning context is the only race-free order (Pitfall 3). Note the `unmount` flush at OverlayApp.tsx:294 must see the now-empty `pendingSceneRef`.

---

### `lib/db.ts` (model, modify)

**Analog:** itself. Add two tiny helpers below the `db` singleton (line 59). The singleton is safe to import in the SW for **reads + one-shot delete** (only burst autosave writes were the SW risk — see the file's head comment, db.ts:1-18). Mirror the `elementCount`-as-badge-signal note already documented at db.ts:29.
```typescript
/** Cheap badge signal (PERSIST-03): true when the URL has a saved record with elements. */
export async function hasNotes(url: string): Promise<boolean> {
  return (((await db.notes.get(url))?.elementCount) ?? 0) > 0;
}
/** One-shot clear-all delete (PERSIST-04). Safe from the SW (single delete, not a burst write). */
export async function deleteNote(url: string): Promise<void> {
  await db.notes.delete(url);
}
```
Keep the existing `NoteRecord` interface and the `db` export untouched. No schema bump, no `db.version(2)` (Runtime State Inventory: no migration).

---

### `wxt.config.ts` (config, modify)

**Analog:** itself (read in full). Adding `entrypoints/popup/` auto-injects `action.default_popup`; WXT MERGES it into the existing `action: {}` (wxt.config.ts:10), so **keep `action: {}`** (optionally add `default_title`). **Do NOT add `tabs`, host, or `webNavigation` permissions** — `permissions: ['activeTab']` (wxt.config.ts:14) stays. Only add `"storage"` IF OD-3 chooses `chrome.storage.session` (default recommendation: don't). Update the `action: {}` comment (wxt.config.ts:7-9) — it currently says "no popup, so onClicked fires"; Phase 4 adds the popup and that comment becomes false.

---

### `.claude/skills/chrome-extension-dev/scripts/loop-validate.cjs` (test harness, new)

**Analog:** `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs` (read in full — it is the closest harness; note there is NO `anchor-mode-validate.cjs`/`overlay-validate.cjs` is the other sibling). Copy the entire skeleton:
- **Portable Playwright resolver** `loadChromium()` (persist-validate.cjs:39-45) — copy verbatim.
- **`launch()`** with `launchPersistentContext`, headed (`headless:false`), `--disable-extensions-except`/`--load-extension`, `ctx.route` host stub, and `serviceWorkers()[0]` / `waitForEvent('serviceworker')` acquisition (persist-validate.cjs:72-89) — copy, but the matrix runs across REAL sites (arXiv/MDN/Wikipedia/Notion/GitHub) so accept a `<site>` argv and a `'all'` mode instead of the single stubbed `HOST`.
- **`toggle(sw)`** via `sw.evaluate` + `chrome.tabs.sendMessage` (persist-validate.cjs:91-95) — reuse for the toggle; ADD popup-driven assertions by opening `chrome-extension://<extId>/popup.html` as a page and clicking the rendered controls.
- **`<RESULT_JSON>` emit + watchdog + `withTimeout`/`sleep`** (persist-validate.cjs:66-70, 359-365) — copy verbatim.
- **`drawRectangle`** (persist-validate.cjs:120-136) and **`readExtDbRecord`** read-from-inside-iframe (persist-validate.cjs:141-180) — reuse for the loop assertions.
- **NEW badge assertion:** in `sw.evaluate`, call `chrome.action.getBadgeText({ tabId })` — assert `'●'` after a save, `''` after clear / on a fresh page.
- **NEW clear-race assertion (Pitfall 3):** overlay ON → trigger CLEAR_PAGE → wait > `DEBOUNCE_MS + 700` (700ms) → assert record stays deleted AND badge stays `''`.

Mirror the `printMatrix()` + `process.exit(0)` tail (persist-validate.cjs:350-365). Keep the file `.cjs` + `require()` (the skill scripts are CommonJS, not ESM).

---

## Shared Patterns

### Message contract (const + interface + `is<Name>` guard)
**Source:** `components/messages.ts` (all 5 existing triads; payload-validating example at lines 77-84 / 143-151).
**Apply to:** every new message in `messages.ts`; every consumer (`background.ts`, `content.ts`, `PopupApp.tsx`, `OverlayApp.tsx`) imports the guard and dispatches on it — NEVER inspects `msg.type` ad hoc.

### `browser.*` polyfill in app code, `chrome.*` only in harness
**Source:** `background.ts` / `content.ts` / `overlay/main.tsx` all use `browser.`; `persist-validate.cjs` uses `chrome.` inside `sw.evaluate`.
**Apply to:** `PopupApp.tsx`, `background.ts` additions → `browser.`; `loop-validate.cjs` → `chrome.` in evaluated SW context.

### postMessage origin guard (iframe ↔ content)
**Source:** `OverlayApp.tsx:262` (`event.source !== window.parent`) and `content.ts:285` (`event.source !== currentIframe?.contentWindow`); targetOrigin always `'*'` (WR-01, content.ts:84-100). NEVER gate on `event.origin`.
**Apply to:** the new iframe→content `NOTES_CHANGED` relay and the SW→content→iframe `CLEAR_PAGE` leg.

### chrome.runtime sender-origin guard (content vs popup)
**Source:** RESEARCH T-04-01/02 — content senders carry `sender.tab?.id`; popup senders carry `sender.id === runtime.id` with NO `sender.tab`.
**Apply to:** `background.ts` onMessage — `REPORT_STATE`/`NOTES_CHANGED` require `sender.tab?.id`; `CLEAR_PAGE`/`GET_TAB_STATE`/`TOGGLE_OVERLAY_FROM_POPUP` are popup-origin (`!sender.tab`).

### Race-safe clear (iframe owns the delete when live)
**Source:** `OverlayApp.tsx` autosave machinery (`writePendingSave` 109-143, hash gate `lastHashRef`, unmount flush 294).
**Apply to:** the `CLEAR_PAGE` handler split — iframe when `overlayOn`, SW `db.notes.delete` when off.

### Iframe-owns-DB-writes; SW/popup read + one-shot delete
**Source:** `lib/db.ts:1-18` head comment (Chromium 40733525). The `db` singleton is import-safe in any extension-origin context for reads/single-delete.
**Apply to:** `background.ts` (`db.notes.get` for badge, `db.notes.delete` for overlay-off clear), `lib/db.ts` helpers.

---

## No Analog Found

None. Every Phase-4 file extends or mirrors an existing same-repo file. The only genuinely new UI surface — the popup — is a structural twin of the overlay entrypoint trio (`index.html` + `main.tsx` + React component), and the popup's chrome-messaging logic mirrors the content/background relay patterns already in the tree.

---

## Metadata

**Analog search scope:** `entrypoints/`, `components/`, `lib/`, `.claude/skills/chrome-extension-dev/scripts/`, `wxt.config.ts`.
**Files scanned (read in full):** `components/messages.ts`, `components/OverlayApp.tsx`, `entrypoints/background.ts`, `entrypoints/content.ts`, `lib/db.ts`, `entrypoints/overlay/main.tsx`, `entrypoints/overlay/index.html`, `wxt.config.ts`, `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs` (+ directory listing of skill scripts).
**Pattern extraction date:** 2026-06-27
