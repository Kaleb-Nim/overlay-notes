# Phase 4: V1 Loop Closure & Hardening - Research

**Researched:** 2026-06-27
**Domain:** MV3 action popup (React) + per-tab toolbar badge + cross-context messaging (content ↔ SW ↔ popup ↔ iframe) + clear-all-with-confirmation + real-site hardening
**Confidence:** HIGH (codebase-grounded; the few Chrome-platform claims are CITED and flagged where empirical confirmation is cheap)

## Summary

Phase 4 closes the v1 loop by adding the **discoverability + management surface** on top of the already-built annotate→anchor→persist→restore machinery: a per-tab toolbar **badge** that shows "this page has saved notes" (PERSIST-03), a **popup** exposing the overlay toggle + mode indicator + a **clear-all-with-confirmation** action (PERSIST-04 / criterion 3), and a **5+ real-study-site hardening pass** (criterion 4). No new drawing, persistence, or anchoring code — this phase is almost entirely **cross-context plumbing and a small React popup UI**.

The single most consequential architectural fact, which makes the whole phase work **without broadening permissions**, is that the **service worker, the popup, and the overlay iframe are all `chrome-extension://<id>` origin and therefore share ONE IndexedDB database** (`overlay-notes`). The SW and popup can `import { db }` from `lib/db.ts` and read the *same* records the iframe writes (PERSIST-05's "extension-owned DB" is exactly what enables this). The **content script CANNOT** read that DB — a content script's `indexedDB` is the *host page's* origin, not the extension's. So the division of labor is: the content script *knows the host URL* (and reports it), while the SW/popup/iframe *own the DB*. The badge therefore needs **no `tabs` and no host permission**: the content script (already injected on `<all_urls>`) reports the normalized URL to the SW, the SW gets `sender.tab.id` for free on content-script messages, queries the shared DB, and sets the per-tab badge via `chrome.action.setBadgeText({ tabId, text })`.

Three landmines are pre-resolved below: (1) **adding a popup `default_popup` disables `chrome.action.onClicked`** — so the icon click now opens the popup and the toggle MUST move into the popup; the keyboard command (`Ctrl+Shift+Y`) keeps toggling directly via `commands.onCommand`. (2) **The badge must be proactive** (appear when you land on a page with notes, before any click) — `activeTab` does NOT grant proactive per-tab URLs, but the content-script-reports-URL pattern does, with zero new permissions. (3) **Clear-all has an autosave race** — if the overlay is live when you clear, you must clear the on-screen scene *and* delete the record in the **iframe** (the DB owner), or the iframe's next debounced autosave re-creates the record you just deleted.

**Primary recommendation:** Add a WXT `entrypoints/popup/` React app. Make the **service worker the per-tab state authority** (`Map<tabId, {normalizedUrl, hasNotes, overlayOn, mode}>`, optionally mirrored to `chrome.storage.session`). Have the **content script report `{normalizedUrl, overlayOn, mode}` to the SW** on inject + every route change + every toggle/mode change. The SW queries the shared DB for `hasNotes` and drives `setBadgeText` per `tabId`. The **popup queries the SW** for the active tab's state and drives toggle/clear **through the SW**. Clear routes to the **iframe when the overlay is live** (it clears the scene + deletes its own record) and to the **SW/DB directly when the overlay is off**. Confirmation is an **inline two-step React confirm**, never `window.confirm`. Validate end-to-end with the `chrome-extension-dev` skill across arXiv, MDN, Wikipedia, Notion, GitHub with badge-appears / badge-disappears assertions.

<phase_dependency_precondition>
## Precondition: Phase 3 must be merged before Phase 4 executes

At research time (2026-06-27) **Phase 3 (anchoring & mode toggle) is PLANNED but NOT executed** — `components/messages.ts` has only the Phase-1/2 triads (`TOGGLE_OVERLAY`, `URL_PUSH`, `OVERLAY_READY`); there is **no `SET_MODE` / `SCROLL_SYNC` yet**, and `entrypoints/content.ts` does not yet own `mode`. Execution order is strictly sequential (1→2→3→4), so Phase 4 WILL run on a post-Phase-3 tree.

Phase 4 **depends on and must not duplicate** Phase-3 infrastructure (03-01 / 03-02):
- `entrypoints/content.ts` will own a module-scoped `mode: 'annotate' | 'browse'` and a `setMode()` that flips `iframe.style.pointerEvents` and posts `SET_MODE`. Phase 4 **extends `setMode()` to also report the new mode to the SW** (for the popup indicator) — it does not re-implement mode ownership.
- `components/messages.ts` will carry the `SET_MODE` triad + `isSetMode` guard. Phase 4 appends its own new triads; it does not touch `SET_MODE`.
- `components/OverlayApp.tsx` will paint the in-iframe annotate/browse indicator. Phase 4's **popup mode indicator is a SECOND, separate surface** that reads mode from the SW — it does not replace or move the in-iframe indicator (MODE-02 stays satisfied by Phase 3).

If, at execution time, the tree is unexpectedly Phase-2-only (no `SET_MODE` in `messages.ts`, no `mode` ownership in `content.ts`), STOP and surface the precondition violation rather than re-creating Phase-3 mode ownership inside Phase 4.
</phase_dependency_precondition>

<user_constraints>
## User Constraints (no CONTEXT.md — extracted from project `CLAUDE.md`, treated as locked)

No `CONTEXT.md` exists for this phase (research-driven). The binding constraints are the project `CLAUDE.md` prescriptive stack + prior locked decisions, which carry the same authority as a CONTEXT.md `## Decisions` section.

### Locked Decisions (from CLAUDE.md + prior phases — do not re-litigate)
- **Framework:** WXT (Vite-based). Popup is a WXT `entrypoints/popup/` HTML entrypoint. No raw manifest hand-editing.
- **UI runtime:** React 19 + ReactDOM 19 (the popup is a React app, same as the overlay).
- **Persistence:** `dexie@4` IndexedDB store (`lib/db.ts`), keyed by normalized URL. `chrome.storage.local`/`.session` only for **small settings/flags** — NEVER note data.
- **Embedding:** Excalidraw in the **iframe overlay** (`createIframeUi`), NOT Shadow DOM. Unchanged.
- **Least privilege (locked since Phase 1, V4/T-01-02):** manifest is `permissions: ['activeTab']` only — **no `tabs`, no host permissions, no `webNavigation`.** Phase 4 must not broaden this unless forced; the recommended badge design does NOT force it.
- **Package manager:** Bun for install + scripts (`bun add`, `bun run build`). No npm/npx.
- **Messaging:** `postMessage` (content↔iframe) + `chrome.runtime`/`chrome.tabs` messaging (content↔SW↔popup). No new messaging library.
- **DB ownership (Phase 2, PERSIST-05):** the iframe overlay owns the Dexie **writes** during autosave (SW is killed mid-transaction — Chromium 40733525). Phase 4 keeps autosave writes in the iframe; SW/popup do **reads** and the one-shot **clear delete**.
- **Offline-first:** no backend, no network; everything works offline.

### Claude's Discretion (recommended below; the riskiest are in the Assumptions Log)
- Badge glyph/text and color; per-tab state container (SW `Map` vs `chrome.storage.session`); exact new message names; popup layout; confirmation interaction details.

### Deferred Ideas (OUT OF SCOPE for Phase 4)
- **RESTORE-01 (v2):** auto-render saved notes in browse mode on page load. Phase 4's badge signals "notes exist" but does NOT auto-mount the overlay on a fresh page load (that would collide with OVL-01 "off by default" and tread on RESTORE-01). See Open Decision OD-2.
- **DASH-01 / EXPORT-01 / SEARCH-01 (v2):** cross-page dashboard, export, search. The popup is per-active-page only.
- **SYNC-01 (v2):** cloud sync. Schema is already sync-ready (PERSIST-06); build nothing.
- **SCOPE-01 (v2):** per-domain note scope. Stays per-URL.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| PERSIST-03 | Show a badge/indicator when the current page has saved notes, so restored notes are discoverable | Badge design: content script reports normalized URL → SW queries the **shared extension-origin IndexedDB** (`db.notes.get(key)`, `elementCount > 0`) → `chrome.action.setBadgeText({ tabId, text })`. No `tabs`/host perm. Trigger list in *Badge Update Triggers*. |
| PERSIST-04 | Clear all annotations for the current page, with a confirmation step to prevent accidental loss | Popup **inline two-step confirm** (never `window.confirm`). Clear routes to the **iframe when overlay live** (clear scene + delete own record, avoids the autosave re-create race) or **SW/DB when overlay off**. Then badge clears. See *Pattern 4* + *Pitfall 3*. |

> Criterion 3 ("popup exposes toggle + mode indicator + clear; per-tab state survives navigation") and criterion 4 (5+-site loop) are success criteria spanning both requirements plus Phase-1/3 toggle/mode state; covered in *Per-Tab State Design* and *Validation Architecture*.
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Toolbar badge set/clear per tab | **Service worker** | — | Only the SW is always-alive across tabs and can call `chrome.action.setBadgeText({ tabId })`; only the SW (extension origin) can read the shared DB to decide. |
| "Does this URL have notes?" DB read | **Service worker** (and popup) | Iframe (already reads on restore) | SW/popup are `chrome-extension://` origin → share the iframe's IndexedDB. The content script canNOT (host-page origin). |
| Reporting the host page's normalized URL | **Content script** | — | Only the content script sees the host `location`; it computes `normalizeUrl(location.href)` and reports it (it cannot read the extension DB itself). |
| Per-tab state authority (overlayOn, mode, url, hasNotes) | **Service worker** (`Map<tabId>` ± `chrome.storage.session`) | Content script (live source of overlayOn/mode) | The popup is short-lived and the content script dies on full reload; the SW is the durable cross-query authority the popup reads. |
| Popup UI (toggle, mode indicator, clear+confirm) | **Popup document** (React) | SW (state source + clear coordinator) | The popup is the new user surface; it owns no state, it queries/commands the SW. |
| Clear: delete record + clear live scene | **Iframe** when overlay live; **SW/DB** when overlay off | Popup (initiates) | Iframe owns autosave writes (Phase 2); deleting there avoids the autosave re-create race. SW deletes only when no live iframe exists. |
| Overlay toggle relay (existing) | **Service worker** | Content script | Unchanged Phase-1 path; popup now feeds it (icon click no longer can — popup suppresses `onClicked`). |

## Standard Stack

**No new packages.** The popup reuses the already-installed React 19 / ReactDOM 19; the badge + messaging use built-in `chrome.*` / `browser.*` APIs; the DB read/delete uses the already-installed `dexie@4`. WXT's `@wxt-dev/module-react` (already a devDependency) wires the popup React entrypoint.

### Core (all already present)
| Library | Version (in `package.json`) | Phase-4 use |
|---------|-----------------------------|-------------|
| `wxt` | ^0.20.27 | `entrypoints/popup/` → auto-generates `action.default_popup` `[CITED: wxt.dev/guide/essentials/entrypoints]` |
| `react` / `react-dom` | 19.2.7 | Popup React app (`createRoot`) |
| `dexie` | ^4.4.4 | SW/popup read + clear delete on the shared `overlay-notes` DB |
| `@types/chrome` | 0.2.0 | `chrome.action.setBadgeText`, `tabs`, `runtime` types |
| `@wxt-dev/module-react` | ^1.1.5 | React entrypoint support (popup) |

### Built-in platform APIs (no install)
| API | Purpose | Permission needed |
|-----|---------|-------------------|
| `chrome.action.setBadgeText({ text, tabId })` / `setBadgeBackgroundColor` | Per-tab badge | **none** beyond having an `action` `[CITED: developer.chrome.com/docs/extensions/reference/api/action]` |
| `chrome.runtime.sendMessage` / `onMessage` (`sender.tab.id`) | content→SW, popup→SW; `sender.tab.id` is populated for content-script senders | **none** `[CITED: developer.chrome.com/docs/extensions/mv3/messaging]` |
| `chrome.tabs.query({active,currentWindow})` / `tabs.sendMessage` | SW resolves the active tab id; relays to content script | **none** for `id`; `tabs.sendMessage` already works under `activeTab` (background uses it today) |
| `chrome.tabs.onActivated` / `onRemoved` | re-assert badge on tab switch / cleanup map on close | **none** (we never read `tab.url` from these — we have it from content reports) `[CITED]` |
| `chrome.storage.session` *(optional, OD-3)* | per-tab state survival across SW death | **`storage`** permission (already anticipated by CLAUDE.md "chrome.storage.local for small settings") |

### Alternatives Considered
| Instead of | Could Use | Why rejected for v1 |
|------------|-----------|---------------------|
| Content-script-reports-URL → SW reads DB | Add `"tabs"` permission so SW reads `tab.url` directly on `tabs.onUpdated` | Broadens permissions (exposes URL/title of every tab) — violates the locked least-privilege decision. Content-script reporting needs **zero** new permission. `[ASSUMED tradeoff — see A1]` |
| SW reads DB for badge | Iframe pushes count to SW only | Iframe only exists while overlay is on; the badge must work with the overlay **off**. SW-reads-DB is the only design that covers overlay-off. |
| Inline two-step confirm | `window.confirm()` in popup | `window.confirm`/`alert` in an MV3 action popup is unreliable — it can dismiss the popup and blocks the popup's event loop. Inline confirm is the standard popup pattern. `[ASSUMED — A2, cheap to verify]` |
| SW `Map<tabId>` | `chrome.storage.session` | `Map` is simplest and covers SPA + tab-switch survival; `storage.session` adds SW-death survival at the cost of the `storage` permission. Recommend `Map` for v1, flag `storage.session` as OD-3. |

## Package Legitimacy Audit

**N/A — Phase 4 installs no external packages.** The popup uses already-approved React/ReactDOM (legitimacy verified in 01-RESEARCH), the DB uses already-approved `dexie` (verified in 02-RESEARCH), and everything else is built-in `chrome.*` APIs. The only possible manifest change is adding the `"storage"` permission (OD-3), which is a Chrome built-in, not an npm package. No slopcheck surface.

**Packages removed [SLOP]:** none. **Packages flagged [SUS]:** none.

## Architecture Patterns

### System Architecture Diagram

```
        ┌───────────────────── chrome-extension://<id>  (ONE IndexedDB: overlay-notes) ─────────────────────┐
        │                                                                                                    │
        │   ┌─────────────── BACKGROUND service worker (entrypoints/background.ts) ───────────────┐          │
   icon │   │  per-tab authority:  Map<tabId, {normalizedUrl, hasNotes, overlayOn, mode}>          │          │
  click │   │  • commands.onCommand('toggle-overlay') → relay TOGGLE_OVERLAY to active tab          │          │
   ───▶ │   │  • onMessage:  REPORT_STATE(content)  → update map + db.notes.get(url) → setBadge     │  reads   │
 (opens │   │               GET_TAB_STATE(popup)   → reply {url,hasNotes,overlayOn,mode}            │ ───────▶ │ db.notes
  popup)│   │               TOGGLE_OVERLAY(popup)  → relay to active tab content script             │  (Dexie) │
        │   │               CLEAR_PAGE(popup)      → if overlayOn: relay to content→iframe          │          │
        │   │                                        else: db.notes.delete(url); setBadge('')       │ deletes  │
        │   │  • tabs.onActivated → re-assert badge from map ;  tabs.onRemoved → map.delete         │ ◀──────▶ │
        │   │  ✗ action.onClicked  (DEAD once default_popup exists — REMOVE)                         │          │
        │   └───────▲───────────────────────────────▲───────────────────────────────┬──────────────┘          │
        │           │ REPORT_STATE / NOTES_CHANGED   │ GET_TAB_STATE / TOGGLE / CLEAR │ TOGGLE_OVERLAY/CLEAR_PAGE│
        │           │ (chrome.runtime, sender.tab.id)│ (chrome.runtime)               │ (chrome.tabs.sendMessage)│
        │   ┌───────┴──────────────┐        ┌────────┴─────────────────┐      ┌───────▼──────────────────────┐ │
        │   │ POPUP (entrypoints/  │        │  POPUP renders:          │      │ CONTENT SCRIPT (content.ts)  │ │
        │   │  popup/ — React)     │        │  • overlay toggle         │      │ • normalizeUrl(location.href)│ │
        │   │  on open: GET_TAB_   │        │  • mode indicator (R/O)   │      │   → REPORT_STATE on inject + │ │
        │   │  STATE → render      │        │  • Clear page  [confirm?] │      │     every route change       │ │
        │   └──────────────────────┘        └───────────────────────────┘      │ • setMode()→ also REPORT_    │ │
        │                                                                       │   STATE(mode) [extends P3]   │ │
        │                                                                       │ • relays CLEAR_PAGE + NOTES_ │ │
        │                                                                       │   CHANGED between iframe↔SW   │ │
        │                                                                       └───────┬──────────────────────┘ │
        │                                                                  postMessage  │ ▲ NOTES_CHANGED / CLEAR │
        │                                                                  (URL_PUSH…)  ▼ │  (iframe↔content)      │
        │   ┌──────────────────────────── IFRAME overlay (overlay.html / OverlayApp.tsx) ┴──────────────────┐    │
        │   │  owns autosave WRITES → db.notes.put  •  on 0↔>0 element transition: postMessage NOTES_CHANGED │    │
        │   │  on CLEAR_PAGE: updateScene([], captureUpdate NEVER) + db.notes.delete(currentKey)             │    │
        │   └───────────────────────────────────────────────────────────────────────────────────────────────┘    │
        └────────────────────────────────────────────────────────────────────────────────────────────────────────┘

   Content script's own indexedDB == HOST page origin (NOT the extension) → it can never read db.notes; it only REPORTS the URL.
```

Trace the badge: page load → content `REPORT_STATE{url}` → SW `db.notes.get(url)` → `setBadgeText({tabId, text:'●'|''})`. Trace clear: popup confirm → SW `CLEAR_PAGE` → (overlay on) iframe clears scene + deletes record → SW `setBadgeText('')`.

### Component Responsibilities (Phase-4 additions)

| File | Phase-4 responsibility |
|------|------------------------|
| `entrypoints/popup/index.html` *(new)* | Popup shell: `<div id="root">`, `<title>` (→ `action.default_title`), loads `main.tsx`. |
| `entrypoints/popup/main.tsx` *(new)* | `createRoot(#root).render(<PopupApp/>)`. |
| `components/PopupApp.tsx` *(new)* | Popup React UI: on mount `GET_TAB_STATE`→SW; render overlay toggle, read-only mode indicator, Clear button with inline two-step confirm; dispatch `TOGGLE_OVERLAY` / `CLEAR_PAGE` to SW. |
| `entrypoints/background.ts` *(modify)* | **Remove dead `action.onClicked`**; add per-tab `Map<tabId, TabState>`; import `db`; on `REPORT_STATE` update map + query DB + `setBadgeText`; answer `GET_TAB_STATE`; relay `TOGGLE_OVERLAY`/`CLEAR_PAGE`; relay `NOTES_CHANGED`→badge; `tabs.onActivated`/`onRemoved` housekeeping; `setBadgeBackgroundColor` once on install; keep `commands.onCommand` (also update map.overlayOn). |
| `entrypoints/content.ts` *(modify)* | Report `{normalizedUrl, overlayOn, mode}` to SW via `REPORT_STATE` on **inject (overlay off too)** + every route change + every toggle/mode change; reuse the existing `normalizeUrl` + `onRouteChange`; relay `CLEAR_PAGE` (SW→iframe) and `NOTES_CHANGED` (iframe→SW); handle `GET_STATE` if popup queries content directly (optional). |
| `components/OverlayApp.tsx` *(modify)* | On autosave, detect `elementCount` 0↔>0 transition → `postMessage NOTES_CHANGED{hasNotes}` to parent (content relays to SW). Handle `CLEAR_PAGE`: `updateScene({elements:[], appState:{viewBackgroundColor:'transparent'}, captureUpdate: NEVER})` + `db.notes.delete(currentKey)`. |
| `lib/db.ts` *(modify, small)* | Add tiny read/delete helpers usable from the SW: e.g. `hasNotes(url): Promise<boolean>` (`(await notes.get(url))?.elementCount ?? 0) > 0`) and `deleteNote(url)`. Same singleton works in the SW context (reads/one-shot delete are safe; only burst autosave writes were the SW risk). |
| `components/messages.ts` *(modify)* | Append new triads + guards (see *New Message Types*). |
| `wxt.config.ts` *(modify)* | Popup entrypoint auto-adds `default_popup`; keep `action: {}` (merges) or add `default_title`. Add `"storage"` only if OD-3 chosen. **No new host/tabs permission.** |

### Pattern 1: Proactive per-tab badge with zero new permissions
**What:** The content script reports the host URL; the SW reads the shared DB and sets the badge for `sender.tab.id`.
```typescript
// entrypoints/content.ts — runs on <all_urls>, overlay on OR off
import { REPORT_STATE } from '@/components/messages';
import { normalizeUrl } from '@/lib/normalizeUrl';
function reportState() {                       // call on inject + route change + toggle + mode change
  browser.runtime.sendMessage({
    type: REPORT_STATE,
    normalizedUrl: normalizeUrl(location.href),
    overlayOn,                                 // module-scoped (ui != null)
    mode,                                      // Phase-3 module-scoped mode
  });
}

// entrypoints/background.ts
import { isReportState } from '@/components/messages';
import { db } from '@/lib/db';                 // SAME extension-origin IndexedDB the iframe writes
browser.runtime.onMessage.addListener(async (msg, sender) => {
  if (isReportState(msg) && sender.tab?.id != null) {
    const tabId = sender.tab.id;               // [CITED] populated for content-script senders, no `tabs` perm
    state.set(tabId, { ...state.get(tabId), normalizedUrl: msg.normalizedUrl, overlayOn: msg.overlayOn, mode: msg.mode });
    const has = (((await db.notes.get(msg.normalizedUrl))?.elementCount) ?? 0) > 0;
    state.set(tabId, { ...state.get(tabId)!, hasNotes: has });
    await browser.action.setBadgeText({ tabId, text: has ? '●' : '' });  // [CITED] per-tab, no perm
  }
});
```
> `setBadgeBackgroundColor({ color })` is set ONCE (no tabId) on `runtime.onInstalled`. Per-tab `setBadgeText` text persists per tab in Chrome, so tab switches show the right badge automatically.

### Pattern 2: WXT popup entrypoint
**What:** A directory entrypoint becomes the action popup; WXT writes `action.default_popup` into the manifest.
```html
<!-- entrypoints/popup/index.html -->
<!doctype html><html><head>
  <meta charset="UTF-8"/>
  <title>Overlay Notes</title>          <!-- → action.default_title -->
</head><body><div id="root"></div><script type="module" src="./main.tsx"></script></body></html>
```
```tsx
// entrypoints/popup/main.tsx
import { createRoot } from 'react-dom/client';
import { PopupApp } from '@/components/PopupApp';
createRoot(document.getElementById('root')!).render(<PopupApp/>);
```
> Source: wxt.dev/guide/essentials/entrypoints — "Popup entrypoint defines the content displayed when the action button is clicked." `[CITED]` Keeping `action: {}` in `wxt.config.ts` is fine; WXT merges the entrypoint-derived `default_popup` in. **Once `default_popup` exists, `chrome.action.onClicked` no longer fires** — the icon opens the popup. `[CITED: developer.chrome.com chrome.action]`

### Pattern 3: Popup ↔ SW state query + command
```tsx
// components/PopupApp.tsx
const [st, setSt] = useState<TabStateView | null>(null);
useEffect(() => { browser.runtime.sendMessage({ type: GET_TAB_STATE }).then(setSt); }, []);
// toggle:
const onToggle = () => browser.runtime.sendMessage({ type: TOGGLE_OVERLAY_FROM_POPUP });
// clear (after inline confirm): see Pattern 4
```
> The popup talks to the **SW**, not the active tab, because the SW already holds the resolved per-tab state (incl. `hasNotes` from the DB, which the popup could also read itself since it's extension-origin — but routing through the SW keeps one authority). The SW resolves the active tab via `tabs.query({active:true,currentWindow:true})` and looks up its `Map` entry.

### Pattern 4: Clear-all with confirmation, race-safe
**What:** Two-step inline confirm; the **iframe** does the delete+scene-clear when the overlay is live (so autosave can't re-create the record), the **SW** deletes when it isn't.
```tsx
// components/PopupApp.tsx — inline confirm, NOT window.confirm
const [confirming, setConfirming] = useState(false);
{!confirming
  ? <button disabled={!st?.hasNotes} onClick={() => setConfirming(true)}>Clear page notes</button>
  : <><span>Delete all notes for this page?</span>
     <button onClick={() => { browser.runtime.sendMessage({ type: CLEAR_PAGE }); setConfirming(false); }}>Confirm</button>
     <button onClick={() => setConfirming(false)}>Cancel</button></>}
```
```typescript
// entrypoints/background.ts — CLEAR_PAGE handler
if (isClearPage(msg)) {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const s = tab?.id != null ? state.get(tab.id) : undefined;
  if (s?.overlayOn && tab?.id != null) {
    await browser.tabs.sendMessage(tab.id, { type: CLEAR_PAGE });   // → content → iframe: clear scene + delete record
  } else if (s?.normalizedUrl) {
    await db.notes.delete(s.normalizedUrl);                          // overlay off: SW deletes directly
  }
  if (tab?.id != null) { await browser.action.setBadgeText({ tabId: tab.id, text: '' });
    state.set(tab.id, { ...s!, hasNotes: false }); }
}
```
```typescript
// components/OverlayApp.tsx — iframe CLEAR_PAGE branch (inside the existing origin-validated message listener)
if (isClearPage(event.data)) {
  apiRef.current?.updateScene({ elements: [], appState: { viewBackgroundColor: 'transparent' },
                               captureUpdate: CaptureUpdateAction.NEVER });
  lastHashRef.current = hashElementsVersion([]);       // reset gate so the empty scene isn't re-saved
  pendingSceneRef.current = null; clearTimeout(saveTimerRef.current);
  if (currentKeyRef.current) void db.notes.delete(currentKeyRef.current);
}
```
> **Why the iframe deletes when live:** the iframe's debounced autosave (and unmount flush) would otherwise re-`put` the still-on-screen elements right after the SW deleted the row. Clearing the scene first + deleting from the same context that owns autosave is the only race-free ordering. (Phase-2's `writePendingSave` must see an empty scene / cleared pending state.)

### Anti-Patterns to Avoid
- **Adding `"tabs"` or host permissions for the badge.** Unnecessary — content-script URL reporting + `sender.tab.id` covers it. (Violates locked least-privilege.)
- **Reading `db.notes` from the content script.** A content script's `indexedDB` is the host page's origin; it will silently read the wrong (empty) database. URL-report to the SW instead.
- **`window.confirm` / `alert` in the popup.** Unreliable in MV3 popups; can close the popup. Use inline React confirm.
- **Deleting the DB record from the SW/popup while the overlay is live.** Autosave re-creates it. Route the live-clear through the iframe.
- **Leaving `action.onClicked` in `background.ts`.** It's dead once `default_popup` exists; keeping it is misleading and untested. Remove it; the keyboard command stays the direct-toggle path.
- **Auto-mounting the overlay on full page load because "the page has notes."** That's RESTORE-01 (v2) and conflicts with OVL-01 "off by default." Badge only signals; it does not summon. (OD-2.)
- **Re-implementing Phase-3 mode ownership in Phase 4.** Extend `setMode()` to report to the SW; don't fork it.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Per-tab toolbar indicator | Custom DOM badge / injected element | `chrome.action.setBadgeText({ tabId })` + `setBadgeBackgroundColor` | First-class per-tab API; survives tab switches automatically. |
| Popup HTML/manifest wiring | Hand-written `default_popup` + popup.html copy steps | WXT `entrypoints/popup/` | WXT generates `default_popup`, bundles React, gives HMR. |
| Knowing the active tab's URL | `"tabs"`/host permission + `tabs.onUpdated` | Content-script `REPORT_STATE` + `sender.tab.id` | Zero new permission; the content script already runs everywhere. |
| Sharing note state across SW/popup/iframe | Custom IPC/state store | Shared `chrome-extension://` IndexedDB (already there) | All three are same-origin; one DB, no sync code. |
| Confirmation dialog | Custom modal lib / `window.confirm` | Inline two-step React state | Tiny, reliable in a popup, no dependency. |

**Key insight:** Phase 4 is *plumbing + a 60-line React popup*. The hard parts (DB, normalize, serialize, autosave, restore, mode) already exist; Phase 4 wires a UI and a badge onto them and respects the existing iframe-owns-writes ownership.

## New Message Types (components/messages.ts additions)

All follow the existing **const + interface + `is<Name>` payload-validating guard** pattern (the V5 input-validation control). Add after the Phase-3 `SET_MODE` triad.

| Constant | Direction | Payload | Guard checks | Purpose |
|----------|-----------|---------|--------------|---------|
| `REPORT_STATE` | content → SW (`chrome.runtime`) | `{ normalizedUrl: string; overlayOn: boolean; mode: 'annotate'\|'browse' }` | `type` + `typeof normalizedUrl==='string'` + `typeof overlayOn==='boolean'` + mode enum | Feeds SW map + badge query (PERSIST-03) + popup mode indicator. |
| `NOTES_CHANGED` | iframe → content (`postMessage`) → SW (`chrome.runtime`) | `{ hasNotes: boolean }` | `type` + `typeof hasNotes==='boolean'` | Live 0↔>0 badge update while overlay is on. |
| `GET_TAB_STATE` | popup → SW (request) | `{}` (+ a typed response `{ normalizedUrl, hasNotes, overlayOn, mode }`) | `type` | Popup renders toggle + mode indicator + clear-enabled. |
| `TOGGLE_OVERLAY_FROM_POPUP` | popup → SW | `{}` | `type` | Popup drives the toggle (icon click can't anymore). SW relays existing `TOGGLE_OVERLAY` to the active tab. *(Or reuse `TOGGLE_OVERLAY` directly from the popup→SW; a distinct type keeps popup-origin auditable — OD-4.)* |
| `CLEAR_PAGE` | popup → SW; SW → content → iframe (`postMessage`) | `{}` | `type` | Clear-all (PERSIST-04). |

> Reuse-not-duplicate: `TOGGLE_OVERLAY`, `URL_PUSH`, `OVERLAY_READY` (Phase 1/2) and `SET_MODE`, `SCROLL_SYNC` (Phase 3) are unchanged. The popup→SW and content→SW messages travel over `chrome.runtime` (validate with the guard; `sender.tab`/`sender.id` give origin); the SW→content `CLEAR_PAGE` and iframe↔content `NOTES_CHANGED`/`CLEAR_PAGE` travel as before (origin/`event.source` validated like the existing `URL_PUSH`/`OVERLAY_READY` guards).

## Badge Update Triggers (PERSIST-03 — complete enumeration)

| # | Trigger | Path | Badge action |
|---|---------|------|--------------|
| 1 | Content-script inject / full page load | content `REPORT_STATE{url}` → SW `db.get` | set `●` if `elementCount>0`, else clear |
| 2 | First stroke saved (elements 0→>0) | iframe `NOTES_CHANGED{true}` → content → SW | set `●` |
| 3 | Page emptied via erase/undo (>0→0) | iframe `NOTES_CHANGED{false}` → content → SW | clear |
| 4 | Clear-all (PERSIST-04) | popup `CLEAR_PAGE` → SW (delete) | clear |
| 5 | SPA route change / re-key | content `REPORT_STATE{new url}` (reuses Phase-2 `onRouteChange`) → SW `db.get` | set/clear for the new URL |
| 6 | Tab activated / switched | `tabs.onActivated` → SW re-assert from `Map` (no DB hit) | set/clear from cached `hasNotes` |
| 7 | Overlay toggled OFF | (none) | **no change** — notes persist; badge reflects DB, not overlay state |
| 8 | Tab closed | `tabs.onRemoved` → `Map.delete(tabId)` | n/a (cleanup) |

> Triggers 2/3 require the iframe to track its own `elementCount` and emit only on the 0↔>0 boundary (cheap; it already computes `pending.elements.length` in `writePendingSave`). Trigger 5 is **free** — Phase 2's content-script route watcher already fires; Phase 4 just also calls `reportState()` there. (Note the route watcher is currently installed only while the overlay is on; Phase 4 must report URL on **every** page even with the overlay off — see *Per-Tab State Design*.)

## Per-Tab State Design (criterion 3: "per-tab state that survives navigation")

**State shape (authority = SW, keyed by `tabId`):**
```typescript
interface TabState { normalizedUrl: string; hasNotes: boolean; overlayOn: boolean; mode: 'annotate' | 'browse'; }
const state = new Map<number, TabState>();   // optionally mirrored to chrome.storage.session (OD-3)
```

**What "per-tab" means:** overlay on/off and mode are tracked **per tab id**, never global — toggling in tab A never affects tab B. (Phase 1 already toggles per active tab; Phase 4 makes the SW the explicit authority so the popup can read it.)

**What "survives navigation" means — two cases:**
1. **SPA in-tab navigation** (history pushState/replaceState/popstate/hashchange): the content script document persists, so its `overlayOn`/`mode`/`ui` survive natively. The content script `reportState()`s the new URL; the SW updates `normalizedUrl` + re-queries `hasNotes` + re-badges. **Overlay stays on, mode unchanged.** ✓ (This is the realistic, in-scope reading.)
2. **Full document navigation / reload:** the content script is **destroyed and re-injected fresh**; the iframe is gone. The new content script `reportState()`s on inject (overlayOn=false, default mode). **Recommended v1 behavior: overlay returns to OFF** (consistent with OVL-01 "off by default on a fresh page"; auto-re-mounting is RESTORE-01, a v2 item). The badge still appears (DB read). The popup is the discoverability + re-summon surface. → **Open Decision OD-2.**

**Why the SW (not the content script) holds it:** the popup is short-lived and the content script dies on reload; only the SW spans queries. **Survival across SW death** (Chromium kills the SW after ~30s idle) is the one gap of an in-memory `Map`: after SW restart the `Map` is empty, but it self-heals — the next content `REPORT_STATE` (and `tabs.onActivated`) rebuild it and the badge re-derives from the DB. The only thing not recoverable from the DB is `overlayOn`/`mode` for a tab the user hasn't interacted with since SW restart; if that matters, mirror to **`chrome.storage.session`** (needs `storage` perm — OD-3). For v1 the `Map` + self-heal is sufficient because overlayOn defaults to off on reload anyway.

**Re-apply mechanism (handshake):** on content-script inject, send `REPORT_STATE` (acts as "content ready"). The SW, on receiving it, sets the badge and — if it had a prior `overlayOn=true` for that tab AND OD-2 is decided "re-mount on reload" — relays `TOGGLE_OVERLAY`. Default (OD-2 = "off on reload") sends no toggle.

## Common Pitfalls

### Pitfall 1: Adding the popup silently kills click-to-toggle
**What goes wrong:** After adding `entrypoints/popup/`, clicking the icon opens the popup; the overlay never toggles from the icon, and `background.ts`'s `action.onClicked` listener never fires.
**Why:** A `default_popup` on the action suppresses `chrome.action.onClicked` (documented Chrome behavior; Phase-1 left `action: {}` empty *precisely* to keep `onClicked` alive).
**How to avoid:** Move the toggle into the popup (a button → `TOGGLE_OVERLAY_FROM_POPUP` → SW → active tab). **Remove** the dead `onClicked` listener. Keep `commands.onCommand('toggle-overlay')` as the direct keyboard path (`Ctrl+Shift+Y`).
**Warning signs:** `onClicked` never logs; only the keyboard shortcut toggles.

### Pitfall 2: Content script tries to read the extension DB (reads the wrong origin)
**What goes wrong:** A "just let the content script check `db.notes`" shortcut returns empty — notes never show a badge.
**Why:** Content scripts share the **host page's** storage origin, not `chrome-extension://`. `db.notes` opened there is a different, empty database.
**How to avoid:** Content script only **reports the URL**; the SW/popup (extension origin) read the DB.
**Warning signs:** Badge never appears even though notes restore fine in the overlay.

### Pitfall 3: Clear-all "comes back" (autosave re-create race)
**What goes wrong:** User clears; the record is deleted; a moment later the notes are saved again and the badge reappears.
**Why:** The overlay was live; its debounced autosave (or unmount flush) re-`put` the still-on-screen elements after the SW deleted the row.
**How to avoid:** When the overlay is live, route clear to the **iframe**: clear the scene (`updateScene([])`, `captureUpdate NEVER`), reset the hash gate + pending save, **then** `db.notes.delete`. Only delete from the SW when no live iframe exists.
**Warning signs:** Notes/badge return 0.6s (the autosave debounce) after clearing.

### Pitfall 4: Popup shows stale or empty state
**What goes wrong:** Popup opens before the SW `Map` is populated (e.g. right after SW restart) and shows "no notes"/wrong mode.
**Why:** The popup is short-lived and races the content `REPORT_STATE`.
**How to avoid:** `GET_TAB_STATE` makes the SW **resolve fresh**: look up the active tab, and if the `Map` lacks `hasNotes`, do a live `db.notes.get` using the last-known URL; if it lacks the URL entirely, fall back to messaging the active tab's content script for it. Render a brief "loading" state.
**Warning signs:** First popup open after idle shows wrong toggle/mode; second open is correct.

### Pitfall 5: Badge not cleared when navigating an SPA from a noted page to an un-noted one
**What goes wrong:** Badge stays `●` after an in-app navigation to a page with no notes.
**Why:** The re-key reported the new URL but the badge wasn't recomputed/cleared.
**How to avoid:** On every `REPORT_STATE` (incl. route changes), always `setBadgeText` to the *recomputed* value (set OR clear) — never only set.
**Warning signs:** Badge "sticks" across SPA views.

### Pitfall 6: Popup mode indicator has no source (Phase 3 not merged)
**What goes wrong:** Popup can't show annotate/browse because no context reports `mode`.
**Why:** `SET_MODE`/mode ownership is Phase 3; if Phase 4 runs on a Phase-2-only tree the field is undefined.
**How to avoid:** Honor the precondition (Phase 3 merged first). The popup reads `mode` from `REPORT_STATE` which the content script's Phase-3 `setMode()` feeds. If `mode` is ever undefined, default the indicator to "annotate" and don't crash.

## Runtime State Inventory

> Phase 4 is greenfield-additive (new popup, new messages, badge), not a rename/refactor. Included because it adds runtime behavior touching existing stored state.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Existing IndexedDB `overlay-notes` / table `notes` (created Phase 2). Phase 4 adds **reads** (SW/popup) and a **delete** path (clear-all). No schema change, no migration. `elementCount` (already in the record) is the badge signal — no new field. | None structural; ensure the clear delete + autosave race is handled (Pitfall 3). |
| Live service config | None — no external services. | None. |
| OS-registered state | The toolbar **badge** is per-tab UI state held by Chrome, re-derived from the DB on each report; nothing persisted OS-side. `chrome.storage.session` (if OD-3) is in-memory, cleared on browser close. | None (badge self-heals from DB). |
| Secrets/env vars | None — local-first, no backend, no keys. | None. |
| Build artifacts | New `entrypoints/popup/*` + `components/PopupApp.tsx`; WXT regenerates `manifest.json` with `default_popup`. | `bun run build` regenerates `.output/chrome-mv3`; re-load unpacked. |

**Verified nothing in live-service / secrets categories** — project is offline-first IndexedDB-only (CLAUDE.md; REQUIREMENTS "Out of Scope: accounts/backend in v1").

## State of the Art

| Old Approach | Current Approach | Impact |
|--------------|------------------|--------|
| `chrome.browserAction` (MV2) | `chrome.action` (MV3) — `setBadgeText`/`setBadgeBackgroundColor` with per-`tabId` | Use `browser.action.*`; WXT's `browser` polyfill maps it. |
| Reading every tab's URL via `"tabs"` permission | `activeTab` + content-script reporting (`sender.tab.id`) | Least-privilege; no broad URL access. |
| `window.confirm` dialogs | Inline two-step confirm in the popup React tree | Reliable in MV3 popups. |
| MV2 persistent background page holding state | Ephemeral SW + `chrome.storage.session` / self-healing map | State must survive SW death or be re-derivable (badge is re-derived from the DB). |

## Assumptions Log

| # | Claim | Section | Risk if wrong |
|---|-------|---------|---------------|
| A1 | Content-script `REPORT_STATE` + `sender.tab.id` is sufficient for a proactive per-tab badge with **no** `tabs`/host permission | Pattern 1 / Map | Low — `sender.tab` is documented as populated for content-script senders; cheap to verify in the chrome-extension-dev harness. If wrong, fallback is `"tabs"` permission (broadens privilege — would need user OK). |
| A2 | `window.confirm` is unreliable in an MV3 popup; inline confirm is correct | Pattern 4 / Alternatives | Low — even if `confirm` worked, inline is strictly safer; no downside. |
| A3 | The SW can open the same Dexie `overlay-notes` DB and **read** the iframe's committed writes (shared extension origin) | Summary / Pattern 1 | Low — IndexedDB is origin-partitioned and all three extension contexts share `chrome-extension://<id>`; standard platform behavior. Verify by asserting `hasNotes` in the harness after a draw. |
| A4 | Overlay returns to **off** on full reload (no auto-remount) is the right v1 reading of "survives navigation" | Per-Tab State / OD-2 | Medium — it's a product call; auto-remount risks OVL-01 + RESTORE-01 scope. **Flag to user (OD-2).** |
| A5 | Badge glyph `●` + a brand color is acceptable (vs a count, vs `setBadgeText('1')`) | Pattern 1 | Low — cosmetic; `elementCount` is available if a count is wanted later. |
| A6 | An in-memory SW `Map` (no `chrome.storage.session`) is sufficient for v1 per-tab state | Per-Tab State / OD-3 | Low-Medium — self-heals for the badge; only un-interacted-since-SW-restart overlayOn/mode is lost, and overlay defaults off on reload anyway. |

**A4 and (to a lesser degree) A6 should be confirmed before they become locked decisions** — see Open Decisions.

## Open Decisions (planner must make these explicit)

- **OD-1 — Badge appearance.** Glyph/dot vs element count; badge color. Recommend a single dot `●` in a brand color (least visual noise; PERSIST-03 only needs presence/absence). *(Discretion; low risk.)*
- **OD-2 — Does "survives navigation" include re-mounting the overlay on a full reload?** Recommend **NO** for v1 (overlay off on fresh load per OVL-01; auto-show is RESTORE-01/v2). SPA-nav survival is in scope and free. **Confirm with user** (A4).
- **OD-3 — Per-tab state container: SW `Map` vs `chrome.storage.session`.** Recommend `Map` + self-heal for v1; adopt `chrome.storage.session` (and add `"storage"` permission, already anticipated by CLAUDE.md) only if overlayOn/mode must survive SW death for un-interacted tabs. *(A6.)*
- **OD-4 — Distinct `TOGGLE_OVERLAY_FROM_POPUP` message vs reusing `TOGGLE_OVERLAY` from popup→SW.** Recommend a **distinct** type so popup-origin commands are auditable and the SW can validate `sender` (popup vs content). *(Low risk.)*
- **OD-5 — Does the popup also let the user *switch* mode, or only display it?** Criterion 3 says "mode indicator" (display). MODE-01 (toggle) is already satisfied by Phase-3's Alt+Shift+E + (optional) toolbar control. Recommend **display-only in the popup for v1** (a mode toggle in the popup is a nice-to-have; if added, popup→SW→content `setMode`). *(Scope call.)*
- **OD-6 — Who reads `hasNotes` for the popup: SW (cached/`db.get`) or the popup itself (`db.get`)?** Both are extension-origin and can. Recommend **SW via `GET_TAB_STATE`** (single authority), with the popup able to fall back to its own `db.notes.get` if the SW map is cold (Pitfall 4).

## Environment Availability

| Dependency | Required by | Available | Version | Fallback |
|------------|-------------|-----------|---------|----------|
| Bun | install + `bun run build` | ✓ (project standard) | 1.3.x | — |
| WXT | popup entrypoint + manifest gen | ✓ installed | ^0.20.27 | — |
| React/ReactDOM | popup UI | ✓ installed | 19.2.7 | — |
| dexie | SW/popup DB read + clear delete | ✓ installed | ^4.4.4 | — |
| Chrome/Chromium | load unpacked + manual + Playwright | ✓ (dev machine) | — | — |
| Playwright + Chromium | chrome-extension-dev validation harness | ✓ (present since Phase 1) | — | manual DevTools/by-eye |

**No missing dependencies.** No new install. Possible manifest change: add `"storage"` only if OD-3 chooses `chrome.storage.session`.

## Validation Architecture (chrome-extension-dev skill)

> `nyquist_validation: false` in config → the formal per-requirement Nyquist test map is intentionally omitted (matching Phase 2). This section specifies the **`chrome-extension-dev`-driven hardening matrix** that proves criterion 4, plus the badge appear/disappear assertions. The harness pattern mirrors `overlay-validate.cjs` / `anchor-mode-validate.cjs` (portable Playwright resolver, fresh persistent context per scenario, headed Chromium, `<RESULT_JSON>` emit, watchdog). Add a new `loop-validate.cjs` scenario file.

**Test framework / commands**

| Property | Value |
|----------|-------|
| Harness | `.claude/skills/chrome-extension-dev/scripts/loop-validate.cjs` *(new, mirrors existing harnesses)* |
| Build first | `bun run build` → `.output/chrome-mv3/manifest.json` |
| Run one | `node .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs "$(pwd)/.output/chrome-mv3" <site>` |
| Run all | `bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh` (extend) or `... loop-validate.cjs ... all` |
| Type/compile gate | `bun run compile` (tsc --noEmit) + `bun run build` per plan |

**5+-site loop matrix (criterion 4) — for each site, assert the full annotate→save→close→reopen→restore loop AND badge appear/disappear:**

| Site | URL class | What it stresses | Loop + badge assertions |
|------|-----------|------------------|-------------------------|
| **arXiv** | static paper / abstract | long static page, anchoring | toggle on → draw → `NOTES_CHANGED` → **badge `●` appears**; reload → notes restore + badge still `●`; clear → notes gone + **badge clears** |
| **MDN** | docs, permissive CSP | baseline + fonts offline | same loop; assert restore element-count matches; badge toggles correctly |
| **Wikipedia** | content + some JS | normalize-URL stability (query/anchor params) | draw on an article; navigate to a section anchor → **badge persists/recomputes** (Pitfall 5); restore on return |
| **Notion** | SPA, shortcut-heavy | SPA re-key + badge re-key (trigger 5) | draw on page A → badge `●`; in-app nav to page B (no notes) → **badge clears**; back to A → **badge `●`, notes restore** |
| **GitHub** | strict CSP (A3 gate) | popup + badge under strict CSP | popup opens + renders; toggle from popup works; draw → badge; clear+confirm → badge clears; no CSP violations |

**Badge-specific assertions (PERSIST-03):** read the badge via the SW context: `chrome.action.getBadgeText({ tabId })` in `sw.evaluate(...)` — assert `'●'` after a save and `''` after clear / on a fresh un-noted page. **Popup assertions:** open the popup page (`chrome-extension://<id>/popup.html`) in a tab or drive via the action; assert the toggle control, the mode indicator text (annotate vs browse), and that the clear button is **disabled when `hasNotes` is false** and requires the **two-step confirm**. **Clear-race assertion (Pitfall 3):** with the overlay **on**, clear, wait > autosave debounce (700ms), assert the record stays deleted and the badge stays clear.

**Wave 0 gaps:** new `loop-validate.cjs` harness (covers PERSIST-03/04 + criterion 4); optionally a popup-render smoke. *(No unit-test framework exists in the project; validation is the Playwright harness, consistent with Phases 1–3.)*

**Human-verify (end-of-phase, per `human_verify_mode: end-of-phase`):** load unpacked, on 2–3 real sites confirm by eye — badge appears after drawing and clears after clear-all; popup toggle + mode indicator + clear-with-confirm behave; closing/reopening the page restores notes with the badge present.

## Security Domain

> `security_enforcement: true`, ASVS Level 1, `block_on: high`. Phase 4 adds two surfaces: the **popup** (a new extension-origin UI) and the **badge/messaging** fan-out. No network, no auth, no secrets. Continues the T-0x threat series.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard control |
|---------------|---------|------------------|
| V1 Architecture / least-privilege | yes | **Do NOT add `tabs`/host/`webNavigation`.** Badge via content-report + `sender.tab.id`. `"storage"` only if OD-3 (`chrome.storage.session`), justified + minimal. |
| V2 Authentication | no | No accounts (local-first). |
| V3 Session Management | no | No sessions (`chrome.storage.session` here is per-tab UI state, not auth). |
| V4 Access Control | partial | Popup/SW read+delete only the **active tab's own** record (keyed by the reported normalized URL); no cross-page enumeration. The popup never exposes the DB to host pages. |
| V5 Input Validation | yes | Every new message (`REPORT_STATE`, `NOTES_CHANGED`, `GET_TAB_STATE`, `CLEAR_PAGE`, `TOGGLE_OVERLAY_FROM_POPUP`) gets an `is<Name>` shape guard; SW checks `sender.tab`/`sender.id` (content vs popup origin) before acting; iframe-side `CLEAR_PAGE`/`NOTES_CHANGED` keep the existing `event.source`/origin guards. |
| V6 Cryptography | no | None. |
| V14 Config (CSP) | yes | Popup runs under the extension's own strict CSP; no remote code/assets (reuses bundled React). |

### Known Threat Patterns (continuing the series)
| Threat ID | Pattern | STRIDE | Mitigation |
|-----------|---------|--------|------------|
| T-04-01 | Host/foreign page forges `REPORT_STATE` or `NOTES_CHANGED` to flip another page's badge | Spoofing/Tampering | SW validates the message guard AND `sender.tab.id` (content-script origin); a web page can't set `sender.tab` to another tab. Worst case is a cosmetic wrong badge on the **forging tab itself** — no cross-tab effect, no data access. |
| T-04-02 | Forged `CLEAR_PAGE` deletes notes | Tampering (data loss) | `CLEAR_PAGE` is accepted only from the **popup** (`sender.id === runtime.id`, no `sender.tab`) → SW; the SW→content→iframe leg reuses the existing `event.source === window.parent` + origin guards. A host page cannot originate a popup-authenticated `CLEAR_PAGE`. The two-step confirm guards accidental (not malicious) loss (PERSIST-04). |
| T-04-03 | Over-broad permission creep to power the badge | Elevation of Privilege | Reject `tabs`/host perms; content-report design needs none. Any `"storage"` add (OD-3) is minimal + CLAUDE.md-anticipated. |
| T-04-04 | Popup exposes the note DB / other tabs' data to a host page | Information Disclosure | The popup is a separate extension-origin document unreachable from host JS; it only ever reads/clears the **active tab's** single record. No enumeration API surfaced to content. |
| T-04-05 | Clear-all race re-creates a deleted record (data-correctness) | Tampering (data integrity) | Iframe-owned clear when live (Pitfall 3); SW delete only when no live writer. |
| T-04-SC | npm/pip installs | Tampering (supply chain) | **No package installs this phase** — Package Legitimacy Audit N/A. No slopcheck surface. |

**Block-on-high check:** no high-severity items — all forgery paths are gated by `sender`/origin guards and degrade to cosmetic-only on the forging tab; data deletion requires popup origin + a two-step confirm. Cleared for ASVS L1.

## Sources

### Primary (HIGH confidence)
- **Project source (this worktree)** — `wxt.config.ts` (`action:{}`, `permissions:['activeTab']`, commands, WAR), `entrypoints/background.ts` (onClicked + commands relay), `entrypoints/content.ts` (iframe inject, `normalizeUrl`, `onRouteChange`, READY handshake), `entrypoints/overlay/main.tsx` + `components/OverlayApp.tsx` (iframe-owned Dexie autosave/restore, `writePendingSave`, re-key epoch), `lib/db.ts` (`NoteRecord.elementCount` — the badge signal already exists), `lib/normalizeUrl.ts`, `lib/serialize.ts`, `components/messages.ts` (triad+guard pattern). — exact current contracts.
- **Prior research** — `01-RESEARCH.md` (popup-suppresses-onClicked Pitfall 3, least-privilege T-01-02, per-tab toggle), `02-RESEARCH.md` (DB-in-iframe ownership, Chromium 40733525, normalize single-source, `elementCount` "feeds Phase-4 badge"). `03-01/03-02/03-03-PLAN.md` (Phase-3 `SET_MODE`/mode ownership the popup indicator reads; validation-harness conventions).
- **Context7 `/websites/wxt_dev_guide`** — Popup entrypoint (`entrypoints/popup`, `default_popup`/`default_title` generation, manifest meta tags); extension-API-in-`main()` rule. `[CITED]`
- **`.claude/skills/chrome-extension-dev/SKILL.md` + `overlay-validate.cjs`** — harness conventions (persistent context, reach SW, `chrome.tabs.sendMessage`, `<RESULT_JSON>`) to mirror for `loop-validate.cjs`.
- **`.planning/config.json`** — `nyquist_validation:false`, `security_enforcement:true`/ASVS L1/block-on-high, `human_verify_mode:end-of-phase`.

### Secondary (MEDIUM confidence)
- developer.chrome.com — `chrome.action.setBadgeText`/`setBadgeBackgroundColor` per-`tabId`; `default_popup` suppresses `action.onClicked`; `sender.tab` populated for content-script messages; `tabs.onActivated`/`onRemoved` fire without `tabs` (URL redacted). `[CITED — verify badge per-tab + sender.tab in the harness, A1/A3]`

### Tertiary (LOW confidence / flagged)
- `window.confirm` unreliability in MV3 popups (A2) — engineering convention; inline confirm chosen regardless.
- "Survives navigation = SPA only, overlay off on full reload" (A4/OD-2) — product reading, confirm with user.

## Metadata

**Confidence breakdown:**
- Cross-context architecture (shared extension-origin DB; content-reports-URL badge; iframe-owned clear): **HIGH** — grounded in the actual Phase-1/2 source + the standard extension origin model.
- WXT popup mechanics: **HIGH** — Context7 official docs.
- Chrome platform specifics (per-tab badge, `sender.tab`, onClicked suppression): **MEDIUM-HIGH** — well-documented; A1/A3 flagged for one cheap harness check.
- Per-tab "survives navigation" scope (OD-2): **MEDIUM** — a product decision, recommended + flagged.
- Pitfalls: **HIGH** — each tied to a confirmed Phase-1/2 behavior or documented MV3 constraint.

**Research date:** 2026-06-27
**Valid until:** ~2026-07-27 (stable libs; re-verify if WXT or Chrome MV3 action API changes before planning).

## RESEARCH COMPLETE

**Phase:** 4 - V1 Loop Closure & Hardening
**Confidence:** HIGH (architecture + WXT); MEDIUM-HIGH on the Chrome badge/permission specifics (A1/A3 — one harness check) and OD-2 (a flagged product decision)

One-line summary: Phase 4 is a React **popup** + a per-tab **badge** wired with **zero new host/tabs permissions** — the content script reports the host URL, the SW/popup read the **shared extension-origin IndexedDB** the iframe already writes, the popup's toggle replaces the now-dead icon `onClicked`, and clear-all deletes **in the iframe when live** (race-safe) or the SW when off, all proven across arXiv/MDN/Wikipedia/Notion/GitHub with badge appear/disappear assertions.
