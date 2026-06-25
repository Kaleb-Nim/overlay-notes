# Architecture Research

**Domain:** Chrome MV3 browser extension — transparent Excalidraw overlay for per-page web annotation (local-first, IndexedDB)
**Researched:** 2026-06-25
**Confidence:** HIGH (component model, MV3 message passing, Excalidraw API), MEDIUM (content-anchoring strategy — multiple viable approaches, exact one depends on v1 robustness target), MEDIUM (Excalidraw Shadow DOM isolation — confirmed limitation with a concrete workaround)

## Standard Architecture

### System Overview

This is a four-process MV3 extension. The hard work lives in the content script + injected overlay; the service worker and popup are thin.

```
┌──────────────────────────────────────────────────────────────────┐
│                      EXTENSION PROCESSES                           │
├──────────────────────────────────────────────────────────────────┤
│  ┌────────────────┐        chrome.runtime         ┌────────────┐  │
│  │ Popup / Action │◄────── messaging ────────────►│  Service   │  │
│  │   (React UI)   │                                │  Worker    │  │
│  │  toggle, clear │                                │ (background)│ │
│  └────────────────┘                                └─────┬──────┘  │
│         │ chrome.tabs.sendMessage                        │         │
│         │ / chrome.runtime.sendMessage                   │ command │
│         ▼                                                ▼ (hotkey)│
├──────────────────────────────────────────────────────────────────┤
│                    PAGE (per-tab, isolated world)                  │
│  ┌──────────────────────────────────────────────────────────────┐ │
│  │  CONTENT SCRIPT  (extension isolated world, runs in page)     │ │
│  │  - lifecycle: inject/teardown overlay                         │ │
│  │  - mode state machine: BROWSE ⇄ ANNOTATE                      │ │
│  │  - anchoring engine: doc-coords ↔ Excalidraw scene coords     │ │
│  │  - scroll/resize/mutation observers                           │ │
│  │  - persistence client (debounced read/write to IDB)           │ │
│  │  ┌────────────────────────────────────────────────────────┐  │ │
│  │  │  OVERLAY HOST  (single fixed/absolute container, top z)  │ │ │
│  │  │  ┌──────────────────────────────────────────────────┐  │  │ │
│  │  │  │  Excalidraw (React 19) mounted in container        │ │  │ │
│  │  │  │  viewMode/zenMode, transparent bg, scene = notes   │ │  │ │
│  │  │  └──────────────────────────────────────────────────┘  │  │ │
│  │  └────────────────────────────────────────────────────────┘  │ │
│  └──────────────────────────────────────────────────────────────┘ │
│                              │                                     │
│                              ▼                                     │
│  ┌──────────────────────────────────────────────────────────────┐ │
│  │  HOST PAGE DOM  (the website — untouched except overlay host) │ │
│  └──────────────────────────────────────────────────────────────┘ │
├──────────────────────────────────────────────────────────────────┤
│                        PERSISTENCE                                 │
│  ┌────────────────────────────────────────────────────────────┐  │
│  │  IndexedDB (per-origin, in the PAGE's IDB — see note)        │ │
│  │  store: pages  { urlKey → PageDoc(scene, anchors, meta) }    │ │
│  └────────────────────────────────────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────┘
```

**IndexedDB location note (important boundary decision):** A content script's `indexedDB` is the **host page's** IndexedDB (partitioned per-origin), NOT a private extension store. Two options:

1. **Write IDB from the content script** — simple, fast, no message round-trip per save. Downside: data is partitioned per-origin and technically visible to that origin's own scripts; clearing site data wipes notes. Acceptable for a personal v1 study tool.
2. **Route persistence through the service worker** — the SW owns a single extension-scoped IDB (or uses the `chrome.storage` API). Content script sends `SAVE_SCENE`/`LOAD_SCENE` messages; SW does the IDB I/O. Survives host "clear site data", centralizes data for future sync, but adds a message hop and the SW can be killed mid-write.

**Recommendation: Option 2 (persistence in the service worker), with the content script as a thin persistence client.** It cleanly isolates note data from host origins, gives a single place to bolt on cloud sync later, and matches the "data model designed for sync" requirement. Use `chrome.storage`-style request/response messages; debounce in the content script so the SW isn't hammered.

### Component Responsibilities

| Component | Responsibility | Typical Implementation |
|-----------|----------------|------------------------|
| **Service Worker** (background) | Owns persistence (IDB I/O), responds to `SAVE/LOAD/CLEAR` messages, handles the keyboard `command` (hotkey) and relays it to the active tab, tracks per-tab on/off state, future: sync engine | MV3 `service_worker`, event-driven, `idb` library inside SW context; assume it can be killed any time (stateless between events) |
| **Content Script** | Lifecycle (inject/teardown overlay), the BROWSE⇄ANNOTATE state machine, the anchoring engine (doc-coord ↔ scene-coord transforms), scroll/resize/mutation observers, debounced persistence client | `content_scripts` with `run_at: document_idle`; vanilla TS for the mechanics, React only inside the overlay |
| **Overlay UI** | Renders Excalidraw in a top-z container, exposes the `excalidrawAPI` (updateScene/getSceneElements), transparent background, view/zen mode chrome trimmed to just drawing tools | `@excalidraw/excalidraw` React 19 component mounted via `createRoot` into a container the content script created |
| **Popup / Action UI** | Per-tab enable toggle, "clear notes for this page", mode indicator, link to shortcut settings | Small React (or plain HTML) popup; talks to SW + active tab via messaging |
| **Persistence layer** | Schema, URL normalization, serialize/deserialize `PageDoc`, migration/versioning | `idb` wrapper around IndexedDB, owned by SW; versioned schema |
| **Anchoring engine** | Convert each Excalidraw element's scene position to a stable page anchor on save; resolve anchors back to scene coords on load and on layout change | Pure TS module, unit-testable in isolation, no DOM-framework dependency |

## Recommended Project Structure

```
src/
├── background/
│   └── service-worker.ts      # message router, persistence I/O, hotkey relay, tab state
├── content/
│   ├── index.ts               # entry: bootstrap, observers, message handlers
│   ├── overlay-host.ts        # creates the top-z container + mounts/unmounts React root
│   ├── mode.ts                # BROWSE⇄ANNOTATE state machine + pointer-events toggle
│   ├── anchoring/
│   │   ├── transform.ts       # scene-coord ↔ document-coord math
│   │   ├── anchor-resolver.ts # element → anchor (save) and anchor → position (load)
│   │   └── observers.ts       # scroll / resize / mutation wiring + reposition
│   └── persistence-client.ts  # debounced SAVE/LOAD messages to SW
├── overlay/
│   ├── OverlayApp.tsx         # <Excalidraw> wrapper, transparent bg, exposes excalidrawAPI
│   └── excalidraw-assets.ts   # window.EXCALIDRAW_ASSET_PATH = bundled local path
├── popup/
│   ├── Popup.tsx              # toggle, clear, mode indicator
│   └── popup.html
├── shared/
│   ├── messages.ts            # typed message contracts (discriminated unions)
│   ├── url-key.ts             # normalizeUrl() → urlKey
│   └── schema.ts              # PageDoc / Anchor / SceneData types + SCHEMA_VERSION
└── manifest.json              # MV3: content_scripts, background, action, commands, web_accessible_resources (fonts)
```

### Structure Rationale

- **`content/anchoring/` is its own module with zero React dependency** — it is the hardest and most test-critical code. Keeping it pure TS means it can be unit-tested with synthetic rects and fixtures, and swapped (doc-coord → DOM-anchor) without touching the overlay.
- **`overlay/` is the only place React/Excalidraw lives** — isolates the heavy bundle so the content-script mechanics stay lightweight and the React root can be lazy-mounted only when annotate is first used.
- **`shared/` holds the contracts** (`messages.ts`, `url-key.ts`, `schema.ts`) used by all three processes — single source of truth for the data model and message shapes, which is exactly the seam future cloud sync plugs into.
- **Excalidraw fonts/assets must ship in the extension** and be declared in `web_accessible_resources`; `EXCALIDRAW_ASSET_PATH` points at `chrome.runtime.getURL(...)` so nothing is fetched from a CDN (offline-first requirement).

## Architectural Patterns

### Pattern 1: Content-anchoring — document-coordinate canvas (RECOMMENDED for v1)

**What:** The overlay is a single absolutely-positioned container sized to the **full document height/width** (`document.documentElement.scrollHeight/scrollWidth`), positioned at document origin `(0,0)`. Excalidraw scene coordinates map 1:1 to document coordinates. Because the container lives in the normal document flow region (absolute, not fixed), it scrolls with the page natively — no per-frame scroll syncing needed. Each saved element stores its scene `(x,y)` which equals its document `(x,y)`.

**When to use:** v1, and any page where content is laid out at stable document offsets. This is the simplest correct model and directly satisfies "scroll with content."

**Trade-offs:**
- ✅ Scrolling is free (browser scrolls the absolutely-positioned container with the page; no JS in the scroll path → smooth).
- ✅ Coordinate math is trivial: scene coord == document coord.
- ✅ Survives the common case (static articles, docs, blogs — the primary study target).
- ❌ Does NOT survive **reflow**: if content above a sketch grows/shrinks (responsive resize, expanded section, injected ad, font swap), the sketch stays at its absolute Y while the paragraph moves. The annotation drifts away from its target.
- ❌ Document height changes (infinite scroll / SPA route change) require re-sizing the container and can leave the canvas too short.

**Example:**
```typescript
// overlay-host.ts — size the canvas to the whole document
function sizeOverlayToDocument(host: HTMLElement) {
  const doc = document.documentElement;
  host.style.position = "absolute";
  host.style.top = "0";
  host.style.left = "0";
  host.style.width = `${doc.scrollWidth}px`;
  host.style.height = `${doc.scrollHeight}px`;
}
// element.x/element.y in the Excalidraw scene === document coordinates. No scroll listener required.
```

### Pattern 2: Content-anchoring — DOM-element anchor + offset (robustness upgrade, v1.x/v2)

**What:** On save, for each drawn element (or cluster), find the nearest stable host DOM element under/near it, record a **robust anchor**: a selector (XPath or stable CSS path) **plus** the element's offset relative to that anchor's box, **plus** a text-quote fallback (à la Hypothesis: the anchor element's text + ~32 chars context). On load and on every reflow, resolve the anchor to its current `getBoundingClientRect()` (+ scrollX/scrollY) and place the sketch at `anchorRect.topLeft + offset`. If the selector fails, fall back to text-quote fuzzy matching; if that fails, fall back to raw document coordinates.

**When to use:** When you need annotations to survive reflow, responsive layout, and minor content edits — the Hypothesis-grade experience. Heavier; defer past v1.

**Trade-offs:**
- ✅ Survives reflow, responsive resize, content insertion above the anchor — the sketch tracks its paragraph.
- ✅ Multi-strategy fallback (position → quote → fuzzy) is a proven, battle-tested model (Hypothesis client).
- ❌ Significantly more complex: selector generation, fuzzy text matching, per-element reposition on layout change, recomputing transforms.
- ❌ Excalidraw elements are free-floating vectors, not tied to text ranges — you must invent the "nearest anchor + offset" heuristic; a sketch spanning whitespace between elements has no obvious anchor.
- ❌ Repositioning many elements on resize means recomputing `updateScene` — watch performance on dense pages.

**Example (anchor shape, sync-ready):**
```typescript
type Anchor =
  | { kind: "doc"; x: number; y: number }                       // v1 fallback
  | { kind: "dom"; selector: string; dx: number; dy: number;    // v2 robust
      quote?: { exact: string; prefix: string; suffix: string } };
```

### Pattern 3: Input routing / mode toggle — single host, `pointer-events` flip (RECOMMENDED)

**What:** One overlay host element at a very high `z-index` covering the document. A two-state machine:
- **BROWSE mode (default):** host has `pointer-events: none`. All clicks/scrolls/selection pass straight through to the page; the sketch is visible but inert. The page is 100% usable.
- **ANNOTATE mode:** host gets `pointer-events: auto`. The overlay now captures pointer events for Excalidraw. The page beneath is non-interactive while annotating (acceptable — you're drawing).

Toggle is driven by (a) the popup button, (b) a `chrome.commands` keyboard shortcut relayed through the SW, both flipping a single boolean in the content-script state machine, which sets the `pointer-events` style and Excalidraw `viewModeEnabled`.

**When to use:** Always — this is the canonical, low-risk approach for click-through overlays and is what the requirements describe.

**Trade-offs:**
- ✅ Dead simple, one CSS property, no event-capture gymnastics, no `composedPath` reattachment needed for pass-through.
- ✅ No interference with host scroll/selection in BROWSE mode.
- ❌ In ANNOTATE mode the underlying page can't be clicked (expected; that's the mode contract).
- ⚠️ Some host pages set extreme `z-index` or `position: fixed` headers that can paint over the overlay — mitigate with a max z-index and `isolation: isolate`.

**Example:**
```typescript
// mode.ts
function setMode(host: HTMLElement, api: ExcalidrawImperativeAPI, mode: "browse" | "annotate") {
  host.style.pointerEvents = mode === "annotate" ? "auto" : "none";
  api.updateScene({ appState: { viewModeEnabled: mode === "browse" } });
}
```

### Pattern 4: CSS isolation — closed-ish container, but Excalidraw forces a compromise

**What:** Ideal isolation = mount the overlay in a **Shadow DOM** so the host page's CSS can't leak in and the overlay's CSS can't leak out. **However, Excalidraw does NOT natively support Shadow DOM** (confirmed: its styles attach to `document.head`, and it uses `event.target` rather than `event.composedPath()[0]`, which breaks menus/popups inside a shadow root — issue #7322, open).

**Recommended compromise for v1:**
- Use a host container in the **light DOM** (top-level, direct child of `<body>` or `<html>`) with a unique attribute namespace and **defensive resets** (`all: initial` on the host, scoped class prefixes).
- Apply `isolation: isolate`, an extreme `z-index`, and `position: absolute/fixed` so the host page's stacking context can't easily override it.
- Bundle Excalidraw's CSS into the extension and inject it into `document.head` (where Excalidraw expects it) — accept that this is global, scope-prefixed by Excalidraw's own class names.
- If stronger isolation is needed later: mount in Shadow DOM and apply the community workaround — copy Excalidraw's `<style>` tags into the shadow root via `useEffect`, and patch event handling. Treat as a v2 hardening task, not v1.

**Trade-offs:**
- ✅ Light-DOM mount = Excalidraw "just works" with no patching; fastest path to the Excalidraw feel (the project's #1 constraint).
- ❌ Light DOM = host page CSS could theoretically affect the overlay; mitigate with `all: initial` + scoped resets.
- ❌ Excalidraw's global styles in `document.head` could (rarely) affect the host page; class-prefixed, low risk.

## Data Flow

### Stroke → persisted state

```
User draws in ANNOTATE mode
    ↓
Excalidraw fires onChange(elements, appState, files)
    ↓
content/index.ts: debounce (e.g. 500ms idle)
    ↓
anchoring/anchor-resolver.ts: for each element compute Anchor
   (v1: kind:"doc" {x,y} == scene coords;  v2: kind:"dom" selector+offset+quote)
    ↓
persistence-client.ts: sendMessage(SW, { type:"SAVE_SCENE", urlKey, pageDoc })
    ↓
service-worker.ts: IDB put  pages[urlKey] = PageDoc
```

### Revisit → restored drawing

```
Page load → content script injects (or lazy on first toggle)
    ↓
shared/url-key.ts: normalizeUrl(location.href) → urlKey
    ↓
persistence-client.ts: sendMessage(SW, { type:"LOAD_SCENE", urlKey }) → PageDoc | null
    ↓
anchoring/anchor-resolver.ts: resolve each Anchor → current scene coords
   (v1: doc coords used directly;  v2: selector/quote → rect → coords, with fallbacks)
    ↓
overlay/OverlayApp: excalidrawAPI.updateScene({ elements }) — render notes
    ↓
observers.ts (v2): on scroll(no-op for doc-canvas) / resize / mutation → re-resolve & reposition
```

### Mode toggle flow

```
Popup button click ──► chrome.tabs.sendMessage(activeTab, {type:"TOGGLE_MODE"})
Hotkey (chrome.commands) ──► SW onCommand ──► chrome.tabs.sendMessage(activeTab, {type:"TOGGLE_MODE"})
    ↓
content/mode.ts: flip state → set host pointer-events + Excalidraw viewModeEnabled
```

### State management

```
Authoritative state:
  - Mode (browse/annotate)      → content-script in-memory state machine (per tab)
  - Per-tab enabled on/off      → service worker (survives, drives badge/popup)
  - Scene + anchors (the notes) → IndexedDB via service worker (durable)
Excalidraw owns its own internal editor state; content script treats elements[] as the
serializable source of truth and persists via onChange.
```

## Suggested Build Order (dependency-driven)

1. **Manifest + skeleton processes** — MV3 `manifest.json`, empty SW, content script that logs, popup shell. Establishes the four-process wiring and message plumbing (`shared/messages.ts`). *Depends on: nothing.*
2. **Overlay mount + Excalidraw embed (feasibility spike FIRST)** — bundle `@excalidraw/excalidraw` with Bun, ship fonts via `web_accessible_resources` + `EXCALIDRAW_ASSET_PATH`, mount transparent Excalidraw in a light-DOM top-z container on a real page. This is the #1 unknown — validate before building anything else on top. *Depends on: 1.*
3. **Mode toggle / input routing** — `pointer-events` flip + viewMode, wired to popup and `chrome.commands` hotkey. Cheap and high-value; proves the browse/annotate contract. *Depends on: 2.*
4. **Persistence layer (SW-owned IDB) + URL normalization** — `schema.ts`, `url-key.ts`, SW SAVE/LOAD/CLEAR handlers, content-script persistence client with debounce. Round-trip a hardcoded scene. *Depends on: 1 (messaging), shape agreed with 6.*
5. **Doc-coordinate anchoring (Pattern 1)** — size canvas to document, scene==doc coords, save/restore real drawings keyed by URL. This is v1's "pinned to content." *Depends on: 2, 4.*
6. **Anchor data model shaped for sync + robustness hook** — even in v1, store the `Anchor` discriminated union (`kind:"doc"` now) and `SCHEMA_VERSION`, so the v2 `kind:"dom"` upgrade and cloud sync are additive, not a rewrite. *Cross-cuts 4 and 5.*
7. **(v2) DOM-anchor robustness + observers** — Pattern 2 + scroll/resize/mutation repositioning. Defer. *Depends on: 5, 6.*

**Critical path / risk:** Step 2 (Excalidraw embed offline + isolation) gates everything. Do it as a spike before committing to the rest.

## Persistence Data Model (shaped for future cloud sync)

```typescript
const SCHEMA_VERSION = 1;

// URL normalization: lowercase host, strip hash, strip tracking params,
// optionally strip trailing slash. Keep pathname + meaningful query.
// urlKey = normalizeUrl(location.href)
type UrlKey = string;

interface PageDoc {
  schemaVersion: number;        // migration safety
  urlKey: UrlKey;               // primary key (normalized URL)
  rawUrl: string;               // original, for display/debug
  title: string;                // page <title> at save time
  scene: {                      // Excalidraw payload (source of truth for rendering)
    elements: ExcalidrawElement[];
    appState: Partial<AppState>; // viewBackgroundColor: "transparent", etc.
    files?: BinaryFiles;
  };
  anchors: Record<string /*elementId*/, Anchor>; // anchoring metadata, parallel to elements
  createdAt: number;            // epoch ms
  updatedAt: number;            // epoch ms — drives last-write-wins sync
  // --- sync-ready fields (unused in v1, present so sync is additive) ---
  rev?: string;                 // server revision / vector clock slot
  deleted?: boolean;            // soft delete (tombstone) for sync
  deviceId?: string;            // origin device, for conflict UI later
}

type Anchor =
  | { kind: "doc"; x: number; y: number }                          // v1
  | { kind: "dom"; selector: string; dx: number; dy: number;       // v2
      quote?: { exact: string; prefix: string; suffix: string } };
```

**Why this shape survives the sync upgrade:**
- **Stable primary key** (`urlKey`) is the natural sync collection key — no rekeying needed when a backend appears.
- **`updatedAt` + `rev` + `deleted`** give last-write-wins + tombstones out of the box; sync becomes "push docs where `updatedAt > lastSynced`, reconcile by `rev`."
- **`anchors` is separate from `scene.elements`** — robustness strategy can evolve (`doc` → `dom`) without touching the Excalidraw payload or the sync protocol.
- **`schemaVersion`** lets the SW run forward migrations on read.
- Storing the **whole `scene`** (not diffs) keeps v1 trivial; sync can later move to per-element deltas without changing the doc identity.

## Scaling Considerations

This is a single-user local tool; "scale" means data volume and per-page DOM complexity, not concurrent users.

| Scale | Architecture Adjustments |
|-------|--------------------------|
| Few hundred annotated pages | IndexedDB keyed by `urlKey` is trivially fine; load one `PageDoc` per page. |
| Thousands of pages / large scenes | Keep `scene` serialization fast; lazy-mount Excalidraw only when annotate is used; index by `urlKey`. Consider compressing large scenes. |
| Add cloud sync later | SW becomes sync host: dirty-flag by `updatedAt`, push/pull `PageDoc`s, LWW by `rev`. No schema rewrite (fields already present). |

### Scaling Priorities

1. **First bottleneck — Excalidraw bundle + mount cost on every page.** Fix: lazy-load the React/Excalidraw chunk; only inject the overlay host on demand (first toggle), not on every page load.
2. **Second bottleneck — reposition cost on reflow (v2 DOM anchoring).** Fix: batch `updateScene`, debounce ResizeObserver/MutationObserver, only re-resolve anchors whose host rects actually changed.

## Anti-Patterns

### Anti-Pattern 1: Viewport-fixed canvas synced to scroll in JS

**What people do:** Make the overlay `position: fixed` at viewport size and reposition every element on each `scroll` event to fake document anchoring.
**Why it's wrong:** Runs JS in the scroll path → jank; fights the browser's native scrolling; complex coordinate math; the requirement explicitly wants smooth scrolling.
**Do this instead:** Use a full-document-height **absolutely-positioned** canvas (Pattern 1). The browser scrolls it with the page for free; zero scroll-handler work.

### Anti-Pattern 2: Forcing Excalidraw into Shadow DOM in v1

**What people do:** Wrap Excalidraw in a closed Shadow DOM for "perfect isolation."
**Why it's wrong:** Excalidraw doesn't support Shadow DOM today (styles attach to `document.head`; `event.target` breaks menus — issue #7322). You'll spend the milestone patching Excalidraw internals instead of shipping.
**Do this instead:** Light-DOM mount with `all: initial` + scoped resets + high z-index + `isolation: isolate` for v1. Revisit Shadow DOM as a v2 hardening task with the known `useEffect` style-copy + `composedPath` workaround.

### Anti-Pattern 3: Persisting on every Excalidraw onChange tick

**What people do:** Write to IDB on each `onChange`.
**Why it's wrong:** `onChange` fires constantly during a stroke; you'll thrash IDB and the SW message channel.
**Do this instead:** Debounce (idle ~500ms) in the content script before sending `SAVE_SCENE`.

### Anti-Pattern 4: Keying notes off the raw URL

**What people do:** Use `location.href` verbatim as the storage key.
**Why it's wrong:** Tracking params, fragments, and trailing-slash differences fragment notes across "the same" page; SPA navigations don't change `href` the way you expect.
**Do this instead:** `normalizeUrl()` (strip hash + tracking params, lowercase host) → `urlKey`. For SPAs, listen to `history` API / `popstate` to re-key on soft navigation.

### Anti-Pattern 5: Storing notes in the content script's `indexedDB`

**What people do:** Call `indexedDB` directly from the content script assuming it's extension-private.
**Why it's wrong:** That's the **host origin's** partitioned IDB — visible to the site's scripts and wiped when the user clears site data; also not a single store you can sync.
**Do this instead:** Own the data in the service worker (extension-scoped IDB / `chrome.storage`); content script is a thin client over messages.

## Integration Points

### External Services

| Service | Integration Pattern | Notes |
|---------|---------------------|-------|
| Excalidraw fonts/assets | Bundle into extension; `web_accessible_resources` + `window.EXCALIDRAW_ASSET_PATH = chrome.runtime.getURL("assets/")` | MUST be local — offline-first requirement; default CDN fetch will fail/violate CSP. React 19 + react-dom 19 peer deps; mount client-side only. |
| (v2) Cloud sync backend | SW-hosted sync engine over the `PageDoc` schema | Fields (`rev`, `updatedAt`, `deleted`, `deviceId`) already present; additive. |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| Popup ↔ Service Worker | `chrome.runtime.sendMessage` | toggle state, clear-page, badge. |
| Popup / SW ↔ Content Script | `chrome.tabs.sendMessage(tabId, …)` | TOGGLE_MODE, CLEAR_SCENE relayed to active tab. |
| Content Script ↔ Service Worker | `chrome.runtime.sendMessage` (request/response) | SAVE_SCENE / LOAD_SCENE / CLEAR_SCENE — the persistence channel. |
| Content Script ↔ Overlay (Excalidraw) | In-process: `excalidrawAPI` (updateScene/getSceneElements) + `onChange` | No message passing — same JS context. |
| Hotkey ↔ Content Script | `chrome.commands` → SW `onCommand` → `tabs.sendMessage` | MV3 commands fire in the SW, which relays to the active tab. |
| Anchoring engine ↔ Overlay | Pure function calls (scene coords ↔ doc/anchor) | Keep DOM-framework-free for testability. |

## Sources

- Excalidraw programmatic API (`updateScene`, `onChange`, `initialData`, `excalidrawAPI`) — Context7 `/excalidraw/excalidraw` v0.18.0 (HIGH)
- Excalidraw Shadow DOM limitation + workaround (styles in `document.head`, `event.composedPath()` fix) — GitHub issue excalidraw/excalidraw#7322 (HIGH)
- Excalidraw self-hosting / asset path (`window.EXCALIDRAW_ASSET_PATH`, React 19 peer deps, fonts dir) — docs.excalidraw.com integration guide (HIGH)
- Hypothesis fuzzy/robust anchoring (TextQuote + TextPosition + Range/XPath, fallback chain, ±32 char context) — web.hypothes.is/blog/fuzzy-anchoring, W3C Robust Anchoring (HIGH)
- CSS scroll anchoring / `overflow-anchor`, SPA caveats — MDN, W3C css-scroll-anchoring-1 (HIGH)
- `getBoundingClientRect()` + `scrollX/scrollY` → document coordinates; MutationObserver/ResizeObserver for reflow tracking — MDN (HIGH)
- MV3 content-script Shadow DOM injection + `pointer-events` click-through patterns — crxjs, dev.to/railwaymen shadow-DOM articles, javascript.info/shadow-dom-events (MEDIUM)

---
*Architecture research for: Chrome MV3 Excalidraw web-annotation overlay (local-first)*
*Researched: 2026-06-25*
