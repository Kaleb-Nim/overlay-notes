---
phase: 06-seamless-always-on-annotate
reviewed: 2026-07-06T11:15:01Z
depth: standard
files_reviewed: 9
files_reviewed_list:
  - components/messages.ts
  - components/OverlayApp.tsx
  - components/PopupApp.tsx
  - components/ToolbarApp.tsx
  - entrypoints/background.ts
  - entrypoints/content.ts
  - entrypoints/overlay/index.html
  - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs
  - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs
findings:
  critical: 1
  warning: 7
  info: 8
  total: 16
status: issues_found
---

# Phase 6: Code Review Report

**Reviewed:** 2026-07-06T11:15:01Z
**Depth:** standard
**Files Reviewed:** 9
**Status:** issues_found

## Summary

Reviewed the phase-6 always-on derived-capture rewrite: the shared message contract, the overlay/toolbar/popup React apps, the content-script capture machine, the service worker, the overlay HTML shell, and the two Playwright harness scripts. The derived-capture core (wantsCapture || grabLatch, change-gated CAPTURE_INTENT, reassert sync-points, epoch-guarded re-key) is carefully built and its known-risky patterns (targetOrigin `'*'` with `event.source` gating, capture-phase wheel preventDefault) are deliberate and documented — those were not flagged.

The review found one Critical defect: the SPA re-key mechanism relies on monkeypatching `history.pushState`/`replaceState` from the content script's **isolated world**, which by Chrome's isolated-world semantics cannot intercept the host page's own (main-world) calls — so pushState SPAs never re-key, and strokes drawn after an SPA navigation persist under the previous view's URL key (the exact Pitfall-3 corruption the CR-01 epoch machinery was built to prevent). Seven Warnings cover: a save-flush path that is unreachable on toggle-off, soft-deleted elements corrupting the `elementCount`/badge signal, a stale `hadNotesRef` across re-keys, a derived-intent desync in the TOOL_HOTKEY enactor, stale per-tab SW state enabling wrong-page note deletion, an `undefined`-reply crash path in the popup, and a wrong initial pill state in the toolbar. Info items include the known harness hint-level diagnostics and several documented-tradeoff edges.

## Critical Issues

### CR-01: Isolated-world `history` monkeypatch cannot see host-page pushState — SPA navigations never re-key; strokes saved under the wrong URL

**File:** `entrypoints/content.ts:534-556` (also affects the always-on watcher at `entrypoints/content.ts:870`)
**Issue:** `onRouteChange` intercepts SPA navigation by assigning `history.pushState = wrapped` (and `replaceState`) inside the content script. WXT content scripts run in Chrome's **isolated world** by default (no `world: 'main'` is set in `defineContentScript`). In the isolated-world model, DOM objects share underlying state but each world has its **own JS wrappers**: an own-property assignment on the isolated world's `History` wrapper is invisible to the page's main world. The host page's framework (React Router, Next.js, YouTube's SPA router, etc.) calls the *main-world* native `pushState`, so the wrapper never runs and `cb()` never fires. Only `popstate` (back/forward) and `hashchange` — real DOM events, delivered to both worlds — are caught.

Consequences on any pushState SPA (the dominant SPA style):
1. **Re-key never happens** (`onRouteChange(sendUrlPush)` at line 795): the overlay stays keyed to view A while the user is on view B. View A's drawings remain painted over view B, and — worse — new strokes drawn on view B are autosaved under **view A's key**, silently corrupting view A's record. This is precisely the "notes leak between views" failure the file's own comment (lines 55-58) claims this code prevents, and the cross-page corruption class the OverlayApp CR-01 epoch guard exists to stop.
2. **Badge/report state goes stale** (`onRouteChange(reportState)` at line 870): the SW's per-tab snapshot and badge reflect the pre-navigation URL.

Note: the phase memory marks "main-world pushState re-key" as *human-verify* because the Playwright harness cannot drive it — meaning this path is currently **untested**, not verified working. Platform semantics make it provably non-functional.

**Fix:** Hook history in the main world, or observe navigation from the SW. Two least-privilege options:

```ts
// Option A (no new permission): register a MAIN-world script that re-dispatches
// history changes as a DOM CustomEvent the isolated world can hear.
// main-world script (e.g. entrypoints/history-hook.content.ts with world: 'main'):
for (const m of ['pushState', 'replaceState'] as const) {
  const orig = history[m];
  history[m] = function (...args) {
    const r = orig.apply(this, args as never);
    window.dispatchEvent(new CustomEvent('overlaynotes:navigate'));
    return r;
  };
}
// isolated world (content.ts onRouteChange):
window.addEventListener('overlaynotes:navigate', cb);
window.addEventListener('popstate', cb);
window.addEventListener('hashchange', cb);
```

```ts
// Option B: chrome.webNavigation.onHistoryStateUpdated in background.ts, relayed
// to the tab's content script (adds the `webNavigation` permission — the tradeoff
// the current comment declined, but the declined alternative does not work).
```

A cheap belt-and-suspenders addition either way: poll `location.href` on the existing rAF/scroll cadence (or a 500ms interval) and re-push when it changes.

## Warnings

### WR-01: "Flush pending save on unmount" never runs on toggle-off — up to 600 ms of strokes lost, contrary to the code's own claim

**File:** `components/OverlayApp.tsx:1028-1030` (cleanup), `entrypoints/content.ts:560-563` (teardown path), `entrypoints/overlay/main.tsx` (no pagehide handler)
**Issue:** The useEffect cleanup calls `writePendingSave(currentKeyRef.current)` "so the last strokes survive the overlay being torn down." But the real teardown path is the content script calling `ui.remove()`, which detaches the iframe from the host DOM. Detaching an iframe destroys its document immediately — React effect cleanups do **not** run (nothing calls `root.unmount()`, and `main.tsx` registers no `pagehide` flush). So any stroke drawn within the 600 ms `AUTOSAVE_DEBOUNCE_MS` window before toggling the overlay off (icon/hotkey/popup) is silently dropped, along with the armed `pendingSceneRef` snapshot. The cleanup only ever runs under dev-HMR remounts.
**Fix:** Flush from a lifecycle event that actually fires in the iframe document:

```ts
// OverlayApp mount effect:
const onPageHide = () => writePendingSave(currentKeyRef.current);
window.addEventListener('pagehide', onPageHide);
// ...and remove it in cleanup.
```

`pagehide` fires in the iframe's window when the iframe is removed and when the tab closes/navigates, covering both loss paths. (Alternatively, have content.ts post a FLUSH message and wait one tick before `ui.remove()` — but `pagehide` is simpler and race-free.)

### WR-02: `elementCount` / NOTES_CHANGED count soft-deleted elements — badge and popup claim notes exist after the user erases everything

**File:** `components/OverlayApp.tsx:392,404` (writePendingSave), cross-referenced with `lib/serialize.ts:40` and `lib/db.ts:30`
**Issue:** Excalidraw's `onChange` delivers elements **including soft-deleted tombstones** (`isDeleted: true`). `writePendingSave` uses `pending.elements.length` both for the stored `elementCount` and for the `has` boundary that drives NOTES_CHANGED. Meanwhile `serializeAsJSON(..., 'database')` strips deleted elements from the stored scene. So after the user selects-all and deletes every drawing: the stored scene is empty, but `elementCount` is still > 0, `has` stays `true`, NOTES_CHANGED{false} is never posted, the badge dot stays lit, and the popup's "Clear page notes" stays enabled for a page with no visible notes. `hasNotesLive`/`hasNotes` (SW + popup) read the same wrong `elementCount`. Notably `postElementBounds` (line 159) already filters `isDeleted` — the save path forgot to.
**Fix:**

```ts
const liveCount = pending.elements.filter((el) => !el.isDeleted).length;
// use liveCount for both elementCount and the `has` boundary:
elementCount: liveCount,
...
const has = liveCount > 0;
```

### WR-03: `hadNotesRef` is never re-primed on re-key — NOTES_CHANGED boundary suppressed/spurious after SPA navigation

**File:** `components/OverlayApp.tsx:522-601` (handleKeyChange), `components/OverlayApp.tsx:256`
**Issue:** `hadNotesRef` tracks the 0↔>0 boundary **per page**, but a URL_PUSH re-key restores a different page's scene without resetting it. Example: page A has notes (`hadNotesRef=true`), SPA-navigate to empty page B, draw one stroke → `has === true === hadNotesRef` → NOTES_CHANGED{true} is **not** posted even though B just crossed 0→>0; the badge (cleared by the route-change REPORT_STATE) stays off despite saved notes. Mirror case: navigate from empty A to note-bearing B, erase B's notes → NOTES_CHANGED{false} suppressed, badge stays lit. The badge only self-corrects on the next route change or tab switch.
**Fix:** In `handleKeyChange`, after computing the restored scene, re-prime the boundary:

```ts
hadNotesRef.current = scene.elements.some((el) => !el.isDeleted);
```

(And likewise in the `!api` branch / CLEAR_PAGE already resets it correctly.)

### WR-04: TOOL_HOTKEY enactor force-sets `lastWantsCaptureRef` from the tool alone — posts a wrong CAPTURE_INTENT{false} when a selection exists, and the desync can stick

**File:** `components/OverlayApp.tsx:729-754`
**Issue:** The enactor assumes "the forwarder only fires while click-through (nothing selected, no interaction)" (line 746-747) and sets `lastWantsCaptureRef.current = tool !== 'selection'`. That assumption was invalidated by fix-cycle 4, which removed the forwarder's `!capturing()` gate (`entrypoints/content.ts:388-397`): the forwarder now fires while **capturing with host focus** — exactly the post-pill-grab and post-dblclick-SELECT_ELEMENT states, where an element **is** selected. Pressing `v` or `1` there sends TOOL_HOTKEY{selection}; the enactor posts CAPTURE_INTENT{false} while `deriveWantsCapture` is actually `true` (`hasSelection`). The content script flips the overlay to `pointerEvents:'none'` with a selected element still showing its handles. Worse, if the active tool was already `selection`, `setActiveTool({type:'selection'})` is a no-op and fires **no corrective onChange**, and every subsequent `keyup` reassert re-posts the wrong cached `false` — the desync persists until a genuine appState flip. Clicks on the "selected" element now land on the host page.
**Fix:** Derive instead of asserting — read the live appState after arming the tool:

```ts
apiRef.current?.setActiveTool({ type: event.data.tool } as SetActiveToolArg);
focusCanvas();
const app = apiRef.current?.getAppState();
const derived = app
  ? deriveWantsCapture(app as ChangeAppState) || event.data.tool !== 'selection'
  : event.data.tool !== 'selection';
lastWantsCaptureRef.current = derived;
reassertCaptureIntent();
```

(Or minimally: `lastWantsCaptureRef.current = event.data.tool !== 'selection' || Object.keys(apiRef.current?.getAppState().selectedElementIds ?? {}).length > 0`.)

### WR-05: SW per-tab state Map is never invalidated on navigation — popup can show, and CLEAR_PAGE can delete, the *previous* page's notes

**File:** `entrypoints/background.ts:46,144-156,62-71`
**Issue:** `state` entries are only written by REPORT_STATE and only removed on `tabs.onRemoved`. When a tab navigates from a normal page to one where the content script cannot run (chrome://, Chrome Web Store, PDF viewer, extension pages), the stale entry survives:
1. `GET_TAB_STATE` returns the **previous** page's `normalizedUrl`/`hasNotes` (live-read against the old URL), so the popup renders the old site's state on the new page and enables "Clear page notes."
2. `CLEAR_PAGE` then calls `deleteNote(s.normalizedUrl)` — deleting the previous page's notes while the user believes they are acting on "this page" (the confirm text says "Delete all notes for this page?"). User-confirmed, but against the wrong target: a real data-loss path.
3. `toggleActiveTab` optimistically flips `s.overlayOn` and fires `void browser.tabs.sendMessage(...)`, which **rejects** on such pages (no receiver) — the rejection is unhandled and no `reportState()` ever corrects the flip, so `overlayOn` stays permanently wrong for that tab; a later CLEAR_PAGE with stale `overlayOn=true` routes through `tabs.sendMessage` into the void and the record is never deleted while the badge is cleared anyway.
**Fix:** Drop stale entries on navigation and stop flipping optimistically on failure:

```ts
browser.tabs.onUpdated.addListener((tabId, info) => {
  // Any top-level navigation invalidates the snapshot until the content
  // script re-reports; restricted pages never will.
  if (info.url || info.status === 'loading') state.delete(tabId);
});

async function toggleActiveTab() {
  const tabId = await getActiveTabId();
  if (tabId == null) return;
  try {
    await browser.tabs.sendMessage(tabId, { type: TOGGLE_OVERLAY });
    const s = state.get(tabId);
    if (s) s.overlayOn = !s.overlayOn;
  } catch {
    /* no content script on this page — do not flip state */
  }
}
```

### WR-06: PopupApp crashes on an `undefined` GET_TAB_STATE reply — the `st === null` guard does not cover it

**File:** `components/PopupApp.tsx:36-46,62`
**Issue:** `setSt(reply as TabStateView)` stores whatever comes back. If the SW resolves with `undefined` (no branch matched — e.g. a future guard change, or the polyfill resolving with no responder), `st` becomes `undefined`, which fails the strict `st === null` loading check and falls through to `st.overlayOn` → `TypeError: Cannot read properties of undefined`, blanking the popup. Additionally, the promise has no `.catch`: if the SW listener throws (a Dexie error in `hasNotesLive`), the rejection is unhandled and the popup is stuck on "Loading…" forever.
**Fix:**

```ts
void browser.runtime
  .sendMessage({ type: GET_TAB_STATE })
  .then((reply) => {
    if (alive)
      setSt(
        (reply as TabStateView | undefined) ?? {
          normalizedUrl: null,
          hasNotes: false,
          overlayOn: false,
        },
      );
  })
  .catch(() => {
    if (alive) setSt({ normalizedUrl: null, hasNotes: false, overlayOn: false });
  });
```

(Or change the render guard to `if (!st)`.)

### WR-07: ToolbarApp initial state `capturing = true` contradicts the phase-6 D2 default — pill first-paints the wrong state, and the comment is stale

**File:** `components/ToolbarApp.tsx:34-38`
**Issue:** `useState(true)` is documented as "to match the content-script default when the overlay turns on" — that was the pre-phase-6 model. Under D2 a fresh overlay mounts **click-through** (`wantsCapture=false`, `grabLatch=false` → `capturing()===false`, `entrypoints/content.ts:758-761`). The pill therefore first paints solid-green "Annotate ✏️" and only flips to "Click-through" after the OVERLAY_READY→CAPTURE_STATE round trip; if that priming message is ever lost there is no periodic re-broadcast, so the pill shows the inverted state until the next real capture transition — the indicator actively misleads in exactly the state (fresh overlay) where the user most needs it.
**Fix:** `const [capturing, setCapturing] = useState(false);` and update the comment to the D2 default (click-through).

## Info

### IN-01: Harness stale docs + known hint-level diagnostics (validate.cjs)

**File:** `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs:84-89,132`
**Issue:** The header usage/scenario list omits the `hotkey-after-release-cycle` and `hotkey-while-capturing` rows that exist in the `run` map (line 1249-1250). Known hint-level TS diagnostics acknowledged per review config: the `results.__meta.extId` property assignment (~line 132) and an unused `frame` destructure.
**Fix:** Add the two scenarios to the header usage block; optionally type `__meta` loosely or pre-declare `extId: null`.

### IN-02: validate.cjs watchdog exits without closing browser contexts

**File:** `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs:120`
**Issue:** The 600 s watchdog `emit()`s and `process.exit(0)`s while a headed persistent context may still be open; orphaned Chromium processes linger after a hung run.
**Fix:** Track live contexts in an array and `await Promise.allSettled(ctxs.map(c => c.close()))` (with its own short timeout) before exiting.

### IN-03: Badge background color set only in `onInstalled` — reverts to default after a browser restart

**File:** `entrypoints/background.ts:75-77`
**Issue:** `setBadgeBackgroundColor` is not persisted across browser restarts, and `onInstalled` fires only on install/update — after a normal restart the badge falls back to Chromium's default color until the next update.
**Fix:** Call it unconditionally at SW top level (it is idempotent and cheap) instead of / in addition to `onInstalled`.

### IN-04: TOOL_HOTKEYS misses CapsLock (uppercase `e.key`)

**File:** `entrypoints/content.ts:347-357,409`
**Issue:** The map is keyed on lowercase `e.key`. With CapsLock on (no Shift), `e.key` is uppercase, so every forwarded tool hotkey silently misses — a parity gap with Excalidraw's own case-insensitive matching. (Shift-held misses are intentional per the comment; CapsLock is not.)
**Fix:** Look up with `const tool = e.shiftKey ? undefined : TOOL_HOTKEYS[e.key.toLowerCase()];` (the explicit `shiftKey` guard preserves the "never hijack Shift-combos" property the case trick used to provide).

### IN-05: dblclick hit branch ignores interactive host targets — double-action when a drawing overlaps a link

**File:** `entrypoints/content.ts:464-499`
**Issue:** The MISS branch checks `isInteractiveTarget` before creating text, but the HIT branch does not: a double-click on a link/button that sits inside a cached drawing's (padded) bounds both grabs+selects the drawing **and** lets the host's dblclick behavior run (no preventDefault), producing an ambiguous double action (e.g. navigation plus a grab that dies with the page). Consider either preferring the interactive target (skip the grab) or documenting this as part of the accepted D3 caveat.

### IN-06: ELEMENT_BOUNDS producer does not cap at ELEMENT_BOUNDS_MAX — >5000-element scenes silently freeze the dblclick hit-test cache

**File:** `components/OverlayApp.tsx:155-165`, `components/messages.ts:340,380`
**Issue:** `postElementBounds` posts every non-deleted element's bounds, but the content-side `isElementBounds` rejects any payload longer than 5000 **wholesale**. A legitimate scene that crosses 5000 elements stops updating `boundsCache` entirely (stale re-grab targets, no error anywhere). The DoS cap punishes the honest producer.
**Fix:** `bounds.slice(0, ELEMENT_BOUNDS_MAX)` in the producer (accepting a partial cache), or log once when the cap trims.

### IN-07: FORCE_IDLE does not exit an in-flight text edit — pill release silently no-ops while typing

**File:** `components/OverlayApp.tsx:795-804`
**Issue:** The enactor resets the tool and clears `selectedElementIds`, but an active `editingTextElement` keeps `deriveWantsCapture` true, so a pill/hotkey release during a text edit does nothing visible (the pill stays "Annotate"). Arguably correct under Pitfall 1 (never release mid-interaction), but it reads as a dead button. Consider committing the text edit first (e.g. dispatching Escape to the wysiwyg) or documenting the behavior in the toolbar aria-label/UAT notes.

### IN-08: Tool-hotkey forwarder hijacks bare letter/digit keys on every page while the overlay is on

**File:** `entrypoints/content.ts:405-417`
**Issue:** With the overlay on — even fully idle/click-through — `r/d/o/a/l/p/x/t/e/v/1-8/0` are preventDefault'ed globally (non-editable targets), breaking host single-key shortcuts (Gmail `e` archive, YouTube `t`, GitHub navigation). This is a documented, deliberate tradeoff of the fix-cycle-2/4 design; recording it here so the UX cost is a conscious accept rather than an unnoticed side effect. A future refinement could gate the forwarder on a recent grab or require a modifier.

---

_Reviewed: 2026-07-06T11:15:01Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
