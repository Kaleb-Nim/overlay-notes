# Pitfalls Research

**Domain:** Chrome MV3 content-script overlay that mounts `@excalidraw/excalidraw` (a heavy React app) as a transparent, content-anchored, locally-persisted sketch layer on any website
**Researched:** 2026-06-25
**Confidence:** HIGH (Excalidraw embedding/Shadow DOM, MV3 CSP/storage facts verified via Context7 + official Chrome docs + Excalidraw GitHub issues; content-anchoring failure modes verified via SPA/History API sources; some severity estimates are MEDIUM)

---

## Critical Pitfalls

### Pitfall 1: Mounting Excalidraw in Shadow DOM — its menus, context menu, and dropdowns break

**What goes wrong:**
You correctly use Shadow DOM to isolate the overlay from the host page's CSS. But Excalidraw's main menu popup, context menu, color pickers, and tool dropdowns stop working or render unstyled. Two independent failures combine: (1) Excalidraw injects its stylesheet into `document.head`, which is **outside** the shadow root, so the canvas and panels render with no styles; (2) Excalidraw's hit-testing reads `event.target`, which at a shadow boundary returns the shadow host, not the real clicked element — so menus mis-route clicks and "click outside to close" logic misfires.

**Why it happens:**
Excalidraw was built to mount in normal light DOM. Shadow DOM support is an open, unfinished issue (excalidraw/excalidraw #7322, PR #11426 still in flight as of research). Developers assume "it's a React component, it'll just work in a shadow root" — it does not, out of the box.

**How to avoid:**
Decide the isolation strategy **before** building the canvas mount. Two viable paths:
- **(Recommended for v1) Closed-ish same-document mount with a high-specificity wrapper + reset, NOT shadow DOM**, OR mount Excalidraw inside a same-origin **iframe** (`web_accessible_resources` extension page) so it gets a clean document with `head`, its own CSP, and natural style isolation — then position the iframe as the transparent overlay. The iframe sidesteps both the stylesheet-in-head problem and the `event.target` problem entirely.
- If you insist on Shadow DOM: clone the `data-source="excalidraw"` / Excalidraw `<style>`/`<link>` tags into the shadow root via a `useEffect`, configure your bundler's style handling to emit into the root, and accept that context-menu/`event.composedPath()` issues may still surface until upstream lands the fix. Higher risk.

**Warning signs:**
Canvas renders but toolbar is unstyled; clicking the hamburger/main menu does nothing or opens then instantly closes; right-click context menu missing or mispositioned; pickers don't dismiss on outside-click.

**Phase to address:**
Earliest Excalidraw-embedding spike phase. This is the single highest-risk decision — prototype the mount strategy (iframe vs shadow vs light DOM) as the very first technical task and let the result gate everything else.

---

### Pitfall 2: IndexedDB written from the content script lands in the HOST PAGE's origin, not the extension's — data is per-website and silently lost/leaked

**What goes wrong:**
You call `indexedDB.open(...)` directly inside the content script to save notes. It works in testing. But content-script web-storage APIs (`indexedDB`, `localStorage`, `caches`) resolve against **the host page's origin, not the extension's**. Consequences: (a) your notes for `nytimes.com` live in NYT's IndexedDB and your notes for `wikipedia.org` live in Wikipedia's — there is no single store you can later build a dashboard/sync over; (b) the host site or "clear site data" wipes your notes; (c) you're writing data into third-party origins, which is a privacy/footprint problem and can collide with the site's own DB names.

**Why it happens:**
Content scripts share the page's DOM and the page's storage. The isolation is on JS *variables*, not on web-storage origin. This is counterintuitive and a documented Chrome gotcha. PROJECT.md's "local-first via IndexedDB, keyed by normalized URL, designed so cloud sync can be added later" *requires* a single extension-origin store — naive content-script IndexedDB makes that impossible without a rewrite.

**How to avoid:**
Persist on the **extension origin**, never the page origin. Route all reads/writes from the content script through `chrome.runtime.sendMessage` to the **service worker**, which owns the IndexedDB (service workers can use IndexedDB). The normalized URL is just the primary key inside that single extension-origin DB. This also gives you one store to back the future sync/dashboard without a data migration.

**Warning signs:**
In DevTools → Application → IndexedDB you see your DB nested under the *website's* origin instead of `chrome-extension://<id>`; notes vanish after the user clears site data for a specific site; same note "key" behaves differently on different domains.

**Phase to address:**
Persistence-architecture phase, before any save/load code is written. Establish the SW-owned-IndexedDB + message-passing contract first; it's the spine of the "sync-ready data model" requirement.

---

### Pitfall 3: Excalidraw fonts/assets blocked because they default to CDN and aren't web-accessible

**What goes wrong:**
The hand-drawn aesthetic depends on Excalidraw's fonts (Virgil/Excalifont, etc.). By default Excalidraw **downloads fonts from its CDN** (`esm.run`/unpkg) at runtime. Inside an extension overlay this fails two ways: (1) the host page's CSP `font-src`/`connect-src` can block the CDN request, so text falls back to a system font and loses the aesthetic; (2) even self-hosted fonts must be declared in `web_accessible_resources` or the page can't load them, and the path must be resolved via `chrome.runtime.getURL`, not a relative `/` path.

**Why it happens:**
Excalidraw's `EXCALIDRAW_ASSET_PATH` defaults to CDN; devs forget it's a *runtime fetch*, not bundled. In a normal web app you'd just set it to `/`. In an extension there is no app-origin `/` — assets live under `chrome-extension://<id>/`, and the host page's CSP governs sub-resource loads made into the page DOM.

**How to avoid:**
1. Copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts` into the extension's bundled assets.
2. Set `window.EXCALIDRAW_ASSET_PATH` to `chrome.runtime.getURL('fonts/')` (it accepts a string or array of fallback paths).
3. Declare the fonts (and any other Excalidraw runtime assets) in `web_accessible_resources` matching `<all_urls>`.
4. If you mount Excalidraw in an **iframe** (Pitfall 1), the iframe has the extension's CSP, not the host page's — fonts load cleanly; this is another reason iframe-mount is attractive.

**Warning signs:**
Sketched text renders in Arial/Helvetica instead of the hand-drawn font; console shows blocked `font-src` CSP violations or 404s pointing at a CDN or a bare `/fonts/...` path; works on permissive sites (blogs) but breaks on strict-CSP sites (GitHub, banks, Google).

**Phase to address:**
Excalidraw-embedding phase, tested specifically against a high-CSP site (GitHub, Twitter/X) — not just a local test page.

---

### Pitfall 4: Anchoring to absolute document coordinates breaks on reflow, responsive breakpoints, and lazy-loaded content

**What goes wrong:**
v1 pins each drawing to document coordinates (x/y from top-left of the document) — the simplest approach and what PROJECT.md plans. It looks correct on the dev machine. But the moment the page reflows, the anchor is wrong: the user resizes the window or zooms; a responsive breakpoint changes the layout; an ad/image/lazy-loaded section above the annotation loads later and pushes everything down; the user revisits at a different viewport width than when they drew. The sketch that was "next to paragraph 3" is now floating over paragraph 7 or off-screen.

**Why it happens:**
Document pixel coordinates are not stable identifiers of content — they're a function of viewport width, font settings, loaded resources, and DOM state at a single moment. Web pages are fluid; absolute coordinates assume they're fixed.

**How to avoid:**
- For v1, reduce (not eliminate) the blast radius: store coordinates **relative to a stable container width** and re-scale, and capture the viewport width at draw time so you can detect mismatch on reload and warn/offset.
- Plan the **DOM-element anchoring** upgrade (PROJECT.md already names it) as a known follow-on: anchor each drawing to a nearby DOM element (via a robust selector / text-quote fragment, like Hypothesis's anchoring) plus an offset, and recompute pixel position from that element on load and on resize.
- Debounce a re-anchor pass on `ResizeObserver` and on `load`/late mutations so drawings re-settle after lazy content arrives.

**Warning signs:**
Drawings drift after window resize or browser zoom; annotations are correct on first paint then jump after images/ads load; sketches land in the wrong place when revisiting on a laptop vs external monitor.

**Phase to address:**
Content-anchoring phase. Ship document-coordinate anchoring for v1 but explicitly scope it as "viewport-width-aware," and flag DOM-element anchoring as a researched v2 robustness item so it isn't treated as a bug-fix later.

---

### Pitfall 5: SPA route changes (History API) don't fire `popstate` — notes don't load/save on navigation

**What goes wrong:**
On classic sites, navigation = full page load = your content script re-runs and loads the right notes. On SPAs (most modern sites: YouTube, GitHub, Twitter, Notion, docs sites), navigation happens via `history.pushState`/`replaceState` with **no page reload and no event you're listening to**. Two failure modes: (1) the URL changes but your overlay still shows the previous page's notes and saves them under the wrong key; (2) some SPAs change content *without* changing the URL (same URL, different view) — so keying purely off URL shows stale notes or merges unrelated notes.

**Why it happens:**
`pushState`/`replaceState` deliberately do **not** dispatch `popstate` (only back/forward do). Devs assume `popstate` covers all SPA navigation; it doesn't. This directly undermines "saved notes reappear when you revisit the same page, keyed off normalized URL."

**How to avoid:**
- Detect URL changes robustly: prefer the **Navigation API** (`navigation.addEventListener('navigate', ...)`) where available; fall back to monkey-patching `history.pushState`/`replaceState` to emit a custom event, plus listening to `popstate`, plus a `MutationObserver`/polling backstop on `location.href`.
- On every detected URL change: persist the current page's notes, then load notes for the new normalized URL, then re-anchor.
- Treat URL-without-content-change and content-without-URL-change as real cases in the keying design; document the chosen behavior rather than discovering it as a bug.

**Warning signs:**
Notes from the previous SPA page bleed onto the next; notes silently saved under the wrong URL on YouTube/GitHub navigation; works perfectly on static blog pages but misbehaves on any app-like site.

**Phase to address:**
URL/persistence-keying phase, tested explicitly on an SPA (YouTube or GitHub), not just static pages.

---

### Pitfall 6: The overlay captures host-page input — page becomes unusable, or browse-mode isn't truly click-through

**What goes wrong:**
A full-viewport overlay element sits on top of the page. In **browse mode** it must be invisible to input so the user can click links, select text, scroll — but a naive overlay swallows every pointer event and the page feels frozen. In **annotate mode** the overlay must capture drawing input but can still leak: scroll-wheel/keyboard not forwarded, or it blocks the page's own scrolling. Worst case, the two modes share one DOM node and you toggle behavior imperfectly.

**Why it happens:**
Developers forget that a top-layer element intercepts events by default. `pointer-events: none` makes the *whole* overlay click-through (good for showing static notes in browse mode) — but then you can't interact with Excalidraw at all, so it can't be the same element you draw on.

**How to avoid:**
- Drive the mode toggle off `pointer-events`: browse mode → overlay `pointer-events: none` (notes visible, all input flows to the page); annotate mode → `pointer-events: auto` (overlay captures drawing).
- If notes must stay visible *and* selectable-around in browse mode, render the static drawing as a non-interactive layer (`pointer-events: none`) separate from the interactive Excalidraw instance that only exists/activates in annotate mode.
- Never globally `preventDefault`/`stopPropagation` on the host page; only handle events on the overlay element while in annotate mode.

**Warning signs:**
Page can't be clicked/scrolled while the extension is on; text selection on the page is broken; mouse wheel does nothing over annotated regions; users report "the site is frozen."

**Phase to address:**
Mode-toggle phase. Define the click-through contract (which layer has `pointer-events` in each mode) as an explicit acceptance criterion.

---

### Pitfall 7: Keyboard shortcut collisions between Excalidraw, the extension toggle, and the host page

**What goes wrong:**
Excalidraw binds many keys (V, R, A, T, P, Delete, Ctrl/Cmd+Z, Ctrl/Cmd+A "select all", number keys for tools, etc.). The host page also binds keys (GitHub `s`, Gmail shortcuts, Notion, Google Docs). And you want a global toggle shortcut. In annotate mode, Excalidraw's `Ctrl+A` "select all shapes" can fight the page's `Ctrl+A`; your toggle key might collide with a site's key; and if events aren't scoped to focus, you delete shapes while the user meant to type in a page field.

**Why it happens:**
Keyboard events bubble globally; without focus scoping, three keymaps overlap on one document. Easy to miss because it only bites on specific sites.

**How to avoid:**
- Only let Excalidraw receive keys when the overlay is focused / in annotate mode; when in browse mode the overlay should not be listening for shape shortcuts at all.
- Register the global toggle via `chrome.commands` (manifest `commands`) rather than a content-script `keydown` listener where possible — it's less collision-prone and user-rebindable.
- In annotate mode, scope `keydown` handling to the overlay subtree and stop propagation only there, so the host page's shortcuts are untouched in browse mode.

**Warning signs:**
Typing in a page's search box deletes drawings; `Cmd+Z` undoes the wrong thing; the toggle key triggers a host-site action too; shortcuts behave differently per site.

**Phase to address:**
Mode-toggle / input-handling phase. Cross-check against a shortcut-heavy host (Gmail, Notion, GitHub).

---

### Pitfall 8: React/React-DOM duplication and 2–3 MB+ bundle injected into every page

**What goes wrong:**
Excalidraw is a large React app. If the build doesn't dedupe React, you can end up bundling react + react-dom twice (yours + Excalidraw's), or pulling in the whole package eagerly so a multi-MB content script is parsed/executed on **every page load**, hurting the very page-performance the project promises not to degrade. "Invalid hook call" / duplicate-React runtime errors are the classic symptom of two React copies.

**Why it happens:**
Excalidraw's browser/UMD builds inline React and rely on import maps to dedupe; bundlers (Vite/esbuild via Bun) need explicit config. Content scripts run on every match, so eager loading taxes all browsing, not just when notes are used.

**How to avoid:**
- Single React instance: configure the bundler to dedupe `react`/`react-dom`/`react/jsx-runtime` (alias to one copy). Verify with a duplicate-package check.
- **Lazy-load Excalidraw**: the always-on content script should be tiny — it only mounts a toggle and detects URL changes. Dynamically `import()` the heavy Excalidraw bundle **only when the user activates annotate mode** (or when saved notes exist for the page), so passive pages pay near-zero cost.
- Set Vite/esbuild `target: "es2022"` (Excalidraw requires it for "arbitrary module namespace identifier names") or the build silently breaks.
- Confirm Bun's bundler emits an extension-compatible content script (no inline-script CSP violations); CRXJS-style extension-aware tooling handles WAR/SW wiring that a generic config won't.

**Warning signs:**
"Invalid hook call" or "two copies of React" errors; content-script JS file is multiple MB; noticeable jank/CPU on page load for sites where you've drawn nothing; build succeeds but Excalidraw throws at runtime (missing es2022 target).

**Phase to address:**
Build-tooling + embedding phase. Make "lazy-load Excalidraw, tiny always-on script, single React" an architectural rule from day one.

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| Call `indexedDB` directly in the content script | One less message-passing layer | Data lands in host-page origin → no unified store, blocks sync/dashboard, data loss on "clear site data" | Never — violates the sync-ready data-model requirement |
| Anchor only to absolute document coordinates | Trivial to implement, ships fast | Drift on resize/zoom/lazy-load; rework when DOM-anchoring added | OK for v1 *if* viewport-width is captured and the limitation is documented; not for v2 |
| Key notes off raw `location.href` | Simple | Breaks on tracking params, fragments, trailing slashes, http/https, www; same content shows different notes | Never ship without a normalization function (strip/whitelist query params, hash, trailing slash, scheme/host casing) |
| Eagerly load full Excalidraw in the always-on content script | Simpler bundling | Multi-MB parse on every page load, degrades all browsing | Never — lazy-load on annotate activation |
| Mount Excalidraw in raw Shadow DOM without the style-clone workaround | "Proper" CSS isolation | Menus/context-menu/styling broken (open upstream issue) | Only after verifying the workaround works on target sites; prefer iframe |
| Rely on Excalidraw's default CDN fonts | Zero setup | Broken on CSP-strict sites, breaks offline (project is offline-first) | Never — self-host + WAR |

## Integration Gotchas

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| `@excalidraw/excalidraw` in Shadow DOM | Assuming it works; styles in `document.head` unreachable, `event.target` mis-routes menus | Iframe-mount (clean document + extension CSP), or clone styles into root + `event.composedPath()` workaround |
| Excalidraw fonts | Leaving `EXCALIDRAW_ASSET_PATH` at CDN default | Self-host fonts, set path via `chrome.runtime.getURL`, declare in `web_accessible_resources` |
| MV3 service worker | Treating it as a persistent background page holding state in globals | SW is ephemeral (terminates after ~30s idle); persist all state to IndexedDB; SW owns the DB, content script messages it |
| Host-page CSP | Expecting page CSP to block your content-script JS (it doesn't) — or expecting it never matters (it blocks DOM sub-resources) | Content-script JS runs in isolated world (page CSP doesn't apply to it); but fonts/images/iframes loaded into the page DOM ARE subject to page CSP — use iframe/WAR to dodge |
| Content-script web storage | `indexedDB`/`localStorage` in content script = host-page origin | Persist on extension origin via the service worker |
| Build tooling (Bun/Vite/esbuild) | Generic web config; missing es2022 target; React duplicated | Extension-aware bundling (WAR/SW/content-script outputs), `target: es2022`, dedupe React |

## Performance Traps

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Re-positioning drawings on every `scroll` event | Scroll jank, dropped frames on long pages | Anchor inside the document layer so it scrolls natively (no JS per scroll); if JS is needed, use `transform` + `requestAnimationFrame`, never layout reads in the handler | Long/heavy pages, low-end machines, immediately |
| Eager full-Excalidraw load on every page | CPU/parse cost on pages with no notes | Lazy-load on annotate activation; keep always-on script tiny | Every page visit once the extension is enabled |
| Re-anchoring with synchronous layout reads (`getBoundingClientRect` in a loop) | Forced reflow / layout thrashing | Batch reads, use `ResizeObserver`/`IntersectionObserver`, debounce | Pages with many anchored drawings |
| Loading all notes for an origin into memory at once | Slow activation, memory bloat | Key by normalized URL; load only the current page's record | Heavy long-term users with many annotated pages |
| Keep-alive ping spam to stop SW termination | Battery/CPU drain, fragile | Don't fight the lifecycle — make SW stateless, persist to IndexedDB, let it terminate | Always; "keep-alive hacks" are a smell |

## Security / Privacy Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| Writing notes into the host page's IndexedDB | Your data readable/wipeable by the third-party site; footprint in others' origins | Store only on the extension origin via the SW |
| Requesting `<all_urls>` host permissions broadly with no rationale | Review friction, user distrust, large attack surface | Justify in store listing; consider activeTab + on-demand injection where feasible |
| Injecting note content into page DOM without sanitization | Stored note text/HTML could XSS into the page (or future shared notes) | Treat notes as data; render via Excalidraw/canvas, never `innerHTML` of untrusted strings |
| Leaking which sites the user annotates if sync added naively later | Privacy: browsing history exposed | Design the (deferred) sync layer to store opaque/normalized keys; keep it out of v1 but don't paint into a corner |
| Over-broad `web_accessible_resources` matches | Any site can probe extension resources / fingerprint | Scope WAR `matches` as tightly as the overlay needs |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| No visual indication of current mode (annotate vs browse) | User clicks expecting to draw but edits the page, or vice versa | Clear persistent mode indicator + cursor change; toggle shortcut feedback |
| Drawings drift on resize with no recovery | User thinks notes are lost/wrong; trust gone | Re-anchor on resize; if drift unavoidable in v1, snap-back on reload using captured viewport width |
| Notes silently saved under wrong URL on SPA navigation | User loses notes or sees stale ones | Robust URL-change detection (Pitfall 5); show which page's notes are active |
| Heavy first-activation delay while Excalidraw loads | Feels broken on first draw | Show a loading state; optionally prefetch when page has saved notes |
| Notes invisible because overlay z-index lost to host page (or host modal covers it) | "My notes disappeared" | Manage z-index deliberately; accept some sites (full-screen apps) are out of scope and fail gracefully |
| Browser zoom misaligns drawings | Annotations off after zoom | Account for `devicePixelRatio`/zoom in the anchoring math |

## "Looks Done But Isn't" Checklist

- [ ] **Excalidraw embedding:** Works on a permissive blog — but verify menus/context-menu/fonts on a **strict-CSP site** (GitHub, Twitter/X) and after the page sets its own CSP headers.
- [ ] **Persistence:** Saves and reloads — but verify the DB is under `chrome-extension://<id>` in DevTools, NOT under the website's origin.
- [ ] **URL keying:** Reloads the right notes on a static page — but verify on an **SPA** (YouTube/GitHub) where the URL changes via `pushState`.
- [ ] **Anchoring:** Correct at the dev viewport — but verify after **window resize, browser zoom, and with lazy-loaded images/ads above the annotation**.
- [ ] **Click-through:** Annotate mode draws — but verify **browse mode** lets you click links, select text, and scroll the page underneath.
- [ ] **Service worker:** Works right after install — but verify after the SW has been **terminated** (wait 30s idle, then save/load) so state isn't secretly held in SW globals.
- [ ] **Bundle:** Builds — but verify only **one copy of React**, content script loads lazily, and `target: es2022` is set (or Excalidraw throws at runtime).
- [ ] **Fonts:** Hand-drawn font shows — but verify with **no network / offline** and on a CSP-strict site (no silent CDN fallback).
- [ ] **Keyboard:** Shortcuts work in the canvas — but verify they **don't fire** while typing in the host page's inputs in browse mode.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Notes written to host-page origin instead of extension | HIGH | Per-origin scavenge migration is messy/incomplete; far cheaper to get this right before launch. If caught post-launch, write a one-time content-script migrator that reads each site's DB and forwards to the SW. |
| Shadow DOM Excalidraw broken | MEDIUM | Switch mount strategy to iframe; re-test pointer routing and overlay positioning. Contained if isolation strategy was prototyped early (Pitfall 1). |
| Absolute-coordinate drift | MEDIUM | Add DOM-element anchoring as the planned v2 upgrade; viewport-width capture in v1 enables a snap-back heuristic in the meantime. |
| SPA navigation missed | LOW–MEDIUM | Add Navigation API + history-patch + mutation backstop; mostly additive listeners, not a data rewrite. |
| IndexedDB eviction wiped notes | HIGH (data already gone) | Prevent via `navigator.storage.persist()`; for recovery, only periodic export/backup helps — so design an export path even though export is "v2." |
| React duplicated / bundle bloat | LOW–MEDIUM | Bundler dedupe + dynamic import refactor; build-config change, no data impact. |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| Excalidraw Shadow-DOM/iframe mount breakage | Embedding spike (Phase 1) | Menus/context-menu/fonts work on GitHub + a blog |
| Asset/font CDN + CSP failure | Embedding spike (Phase 1) | Hand-drawn font renders offline and on strict-CSP site |
| React duplication / eager heavy bundle | Build-tooling + embedding (Phase 1) | Single React; lazy import on activation; es2022 target set |
| IndexedDB on wrong (page) origin | Persistence architecture (Phase 2) | DB under `chrome-extension://<id>` in DevTools |
| URL normalization edge cases | Persistence/keying (Phase 2) | Same content → same key across query params/fragment/scheme/www |
| SPA route-change detection | Persistence/keying (Phase 2) | Correct notes load on YouTube/GitHub `pushState` nav |
| Service-worker statelessness | Persistence architecture (Phase 2) | Save/load works after 30s SW termination |
| Absolute-coordinate anchoring drift | Content-anchoring (Phase 3) | Drawings stay placed after resize/zoom/lazy-load |
| Click-through / event capture | Mode toggle / input (Phase 3) | Browse mode fully passes input to page |
| Keyboard shortcut collisions | Mode toggle / input (Phase 3) | Host-page typing never edits/deletes shapes |
| Scroll/resize jank | Content-anchoring / perf pass (Phase 3+) | Smooth scroll on a long heavy page |
| Storage eviction / data loss | Persistence hardening (Phase 2, before launch) | `storage.persist()` requested; export path designed |

## Sources

- Excalidraw README / installation (via Context7 `/excalidraw/excalidraw`): container height requirement, `EXCALIDRAW_ASSET_PATH` self-hosting fonts, CSS import — HIGH
- Excalidraw GitHub Issue #7322 "Support for Shadow DOM" + PR #11426: styles-in-head, `event.target` vs `event.composedPath()`, broken menus/context-menu — HIGH
- Chrome for Developers — Content scripts (isolated world, host-page CSP applies to main-world/DOM sub-resources, `web_accessible_resources`, `chrome.runtime.getURL`) — HIGH
- Chrome for Developers — Storage and cookies (content-script web storage uses host-page origin; extension storage shared across SW/pages; SW can use IndexedDB) — HIGH
- Chrome for Developers — Service worker lifecycle (30s idle termination, no global state, persist to storage) — HIGH
- MDN — Storage quotas and eviction criteria; `navigator.storage.persist()` (best-effort LRU eviction, persistent storage exemption, ~60% disk quota) — HIGH
- MDN / Chrome — History API & Navigation API (`pushState`/`replaceState` don't fire `popstate`; `navigate` event) — HIGH
- npm `@excalidraw/excalidraw`, Excalidraw integration docs, v0.18.0 release notes (ESM build, import-map React dedupe, es2022 build target) — MEDIUM/HIGH
- dev.to "Self-Hosting Excalidraw with Custom Fonts"; Medium "Inject a React app into a Chrome Extension as a Content Script"; CRXJS docs (extension-aware bundling, content-script CSP) — MEDIUM (community, cross-checked with official docs)

---
*Pitfalls research for: MV3 content-script Excalidraw annotation overlay (overlay-notes)*
*Researched: 2026-06-25*
