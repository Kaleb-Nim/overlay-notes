# Project Research Summary

**Project:** Overlay Notes
**Domain:** Chrome MV3 content-script extension — transparent Excalidraw sketch canvas overlaid on any website, drawings pinned to page content, local-first per-URL persistence
**Researched:** 2026-06-25
**Confidence:** HIGH

## Executive Summary

Overlay Notes is a Chrome MV3 browser extension that injects a full-page, transparent Excalidraw drawing canvas over any website, with drawings anchored to document coordinates so they scroll with page content, auto-saved per URL to IndexedDB, and restored on revisit — with no account or backend required. The research confirms this is technically feasible (validated by the `scrawl` prior art) and that the correct approach is: build with WXT + React 19 + `@excalidraw/excalidraw@0.18.1` + Dexie (IndexedDB); mount the canvas inside a **same-origin iframe overlay** rather than a Shadow DOM; own the persistence in the **service worker's** extension-scoped IndexedDB (not the host page's); and lazy-load the heavy Excalidraw bundle only on first annotate activation.

The single most important technical decision is the **iframe-over-Shadow-DOM** isolation strategy. All four research threads converge on this: Excalidraw issue #7322 (open since 2023) documents that Shadow DOM breaks Excalidraw's stylesheet injection and menu/dialog event routing. Mounting Excalidraw in a `web_accessible_resources` iframe sidesteps both problems entirely — the iframe is its own document, so Excalidraw's styles go into that iframe's head, menus work normally, and the extension's CSP governs font loading rather than the host page's. WXT's `createIframeUi` implements exactly this pattern. The light-DOM-with-all-initial-resets approach (ARCHITECTURE.md's alternative) remains a valid fallback but carries meaningful maintenance risk against Excalidraw internals; defer it unless iframe-specific constraints emerge during the Phase 1 spike.

The biggest risks in priority order are: (1) Excalidraw embed isolation — must be validated as a spike before any other work; (2) persistence data landing in the wrong (host-page) IndexedDB origin — a structural mistake with high recovery cost; (3) Excalidraw fonts blocked by host-page CSP — solvable by self-hosting fonts and declaring them in web_accessible_resources; (4) SPA pushState navigation silently breaking URL keying; (5) absolute-coordinate anchor drift on reflow (accepted for v1, flagged for v2 DOM-anchoring upgrade).

## Key Findings

### Recommended Stack

WXT (Vite-based MV3 framework) with @excalidraw/excalidraw@0.18.1 + React 19 + Dexie 4 is the correct, lowest-friction stack. WXT ships `createIframeUi` — a first-class helper that mounts extension pages as transparent overlays — which is precisely the isolation boundary Excalidraw requires. Dexie's versioned schema cleanly supports the sync-ready data model (stable URL keys, timestamps, schema migrations). Bun runs the entire toolchain as installer and task runner; the actual bundler is Vite/Rolldown invoked by WXT. Do not use `Bun.build` as the extension bundler — it has no MV3/manifest awareness or chunk-split control.

**Core technologies:**
- **WXT 0.20.27**: MV3 extension framework (Vite-based) — createIframeUi, manifest generation, MV3 SW handling, HMR
- **@excalidraw/excalidraw 0.18.1**: The drawing canvas (mandated by project; peer range ^17||^18||^19)
- **React 19.2.x + ReactDOM 19.2.x**: Runtime for Excalidraw; mount via createRoot inside the iframe document
- **Dexie 4.4.x**: IndexedDB wrapper for the per-URL note store; owned by the service worker
- **TypeScript 5.x + @types/chrome 0.2.x**: Type safety across all extension processes
- **Bun**: Package manager and task runner

**Critical install note:** Excalidraw fetches fonts from CDN by default. Self-host by copying node_modules/@excalidraw/excalidraw/dist/prod/fonts into bundled assets, set `window.EXCALIDRAW_ASSET_PATH = chrome.runtime.getURL('fonts/')`, and declare fonts in web_accessible_resources. Skipping this causes CSP violations and broken aesthetics on strict-CSP sites.

### Expected Features

The entire sketch toolset (pen, shapes, arrow, text, eraser, color, undo/redo, select/move/resize) collapses into a single dependency: once @excalidraw/excalidraw is successfully mounted, all tools are available. The critical-path work is the mount itself and the surrounding extension mechanics.

**Must have (table stakes — v1):**
- Toggle overlay on/off (extension icon + keyboard shortcut, per-tab, off by default)
- Annotate vs Browse mode toggle (pointer-events flip; clear visual state — the #1 UX requirement)
- Full Excalidraw sketch toolset (pen, rect/ellipse/diamond, line, arrow, text, eraser, select/move/resize, color, stroke, undo/redo)
- Document-coordinate anchoring — drawings scroll with page content (core value proposition)
- Auto-save per URL to IndexedDB (debounced, no save button, sync-ready schema)
- Auto-restore on revisit (normalized-URL keyed)
- Extension icon badge when current page has saved notes
- Clear-all for current page (with confirm dialog)
- CSS/JS isolation from host page (via iframe overlay)

**Should have — add after v1 validation (v1.x):**
- Per-domain vs per-URL note scope
- Auto-render saved notes in browse mode on load (show without entering annotate)
- SPA route-change robustness (Navigation API + history-patch)

**Defer (v2+):**
- Cross-page dashboard, export (PNG/SVG/.excalidraw), search across notes, cloud sync/accounts
- DOM-element / fuzzy anchoring (robustness upgrade over coordinate pinning)
- Text-highlight annotation mode, PDF annotation, Firefox/Safari support

**Anti-features to avoid:** Screenshot-as-primary-mode; fixed-viewport overlay; Hypothesis-grade DOM anchoring in v1; accounts/backend in v1.

### Architecture Approach

The extension is a four-process MV3 architecture. The service worker owns all persistence (extension-scoped IndexedDB via Dexie) and relays keyboard commands. The content script is intentionally lightweight: it manages the iframe lifecycle, drives the BROWSE vs ANNOTATE state machine, owns scroll/resize observers, and is a thin persistence client over chrome.runtime.sendMessage. The iframe overlay (a web_accessible_resources extension page) hosts Excalidraw in React and communicates with the content script via postMessage. The popup provides a per-tab toggle, clear, and mode indicator.

**Major components:**
1. **Service Worker** — persistence I/O (IDB), hotkey relay, per-tab on/off state, future sync engine
2. **Content Script** — overlay lifecycle, BROWSE vs ANNOTATE state machine, scroll/resize anchoring, debounced persistence client
3. **Iframe Overlay (OverlayApp)** — Excalidraw React 19 mount, transparent background, scene management, postMessage bridge to content script
4. **Popup/Action UI** — per-tab toggle, clear-page, mode indicator
5. **Anchoring Engine** — pure TS module (no React dependency), scene-coord vs document-coord transforms, unit-testable in isolation
6. **Shared contracts** (messages.ts, url-key.ts, schema.ts) — typed message discriminated unions, URL normalization, PageDoc data model with sync-ready fields

**Embedding strategy (resolved divergence):** Mount Excalidraw in a same-origin iframe overlay using WXT's createIframeUi. This is the consensus recommendation of STACK.md, PITFALLS.md, and the reconciliation note — it cleanly sidesteps excalidraw#7322 (Shadow DOM breakage) and the host-page CSP problem for fonts. ARCHITECTURE.md's light-DOM-with-all-initial approach is noted as a fallback: it avoids an iframe's postMessage overhead but requires fighting Excalidraw's style injection and carries ongoing maintenance risk. Use iframe for v1; revisit light-DOM only if iframe-specific constraints (e.g., postMessage latency for scroll sync) prove problematic under load.

**Mode toggle:** pointer-events: none (browse) vs pointer-events: auto (annotate) on the iframe element. Content script relays the current scroll offset to the iframe via postMessage for document-coordinate anchoring. Excalidraw's viewModeEnabled mirrors the mode.

**Persistence data model (sync-ready):**
```
PageDoc {
  schemaVersion, urlKey (normalized URL, PK), rawUrl, title,
  scene: { elements, appState, files },
  anchors: Record<elementId, Anchor>,  // v1: {kind:"doc",x,y}; v2: {kind:"dom",selector,dx,dy,quote}
  createdAt, updatedAt,
  rev?, deleted?, deviceId?  // sync fields, unused in v1
}
```

### Critical Pitfalls

1. **Excalidraw in Shadow DOM breaks menus and styles** — Excalidraw injects styles into document.head (outside the shadow root) and reads event.target instead of event.composedPath()[0], breaking all popups/dialogs. Prevention: use the iframe overlay; prototype this as the very first technical spike before building anything else.

2. **IndexedDB from the content script lands in the host page's origin** — content-script web storage APIs resolve against the host origin, not the extension. Notes are split per third-party origin, wipeable by "clear site data," and cannot support a unified store or sync. Prevention: always route persistence through the service worker (extension-scoped IDB). Never acceptable to skip — recovery cost is HIGH.

3. **Excalidraw fonts blocked by host-page CSP** — default CDN font loading fails on strict-CSP sites and violates the offline-first requirement. Prevention: self-host fonts, set EXCALIDRAW_ASSET_PATH to chrome.runtime.getURL, declare in web_accessible_resources. Iframe mount makes this easier (iframe runs under extension CSP).

4. **SPA pushState navigation goes undetected** — pushState/replaceState do not fire popstate; notes silently save/load under the wrong URL on SPAs. Prevention: Navigation API + pushState monkey-patch fallback + popstate listener; re-key and reload notes on every detected URL change.

5. **React/Excalidraw bundle eagerly loaded on every page** — 2-3 MB+ parsed on every page load; React duplication causes runtime errors. Prevention: always-on content script stays tiny; dynamically import the Excalidraw iframe chunk only on first annotate activation. Dedupe React in Vite config; set target: 'es2022'.

## Implications for Roadmap

Based on combined research, the dependency ordering is clear: Excalidraw embed viability gates everything; persistence architecture must be correct before any save/load code ships; mode toggle and anchoring build on top; v2 robustness is additive.

### Phase 1: De-risking Spike — Excalidraw Iframe Embed

**Rationale:** The riskiest and most uncertain element is Excalidraw running correctly inside a WXT-managed iframe overlay on real pages. Every subsequent phase builds on this foundation. Validate it before committing to anything else.

**Delivers:**
- WXT project scaffold with manifest, empty SW, content-script shell, popup shell
- Working iframe overlay: createIframeUi with Excalidraw mounted in React 19, transparent background, high z-index
- Self-hosted fonts (EXCALIDRAW_ASSET_PATH to chrome.runtime.getURL, declared in web_accessible_resources)
- Lazy import of the Excalidraw iframe chunk (not eagerly loaded on every page)
- Verified single React instance, target: 'es2022' build config
- Mode toggle proof-of-concept: pointer-events flip, basic browse/annotate switch
- Acceptance criteria: Excalidraw menus, context menu, color picker, and hand-drawn font all work on a permissive blog AND on a strict-CSP site (GitHub or Twitter/X), both online and offline

**Addresses features:** Style/CSS isolation, Excalidraw sketch toolset foundation
**Avoids pitfalls:** Pitfall 1 (Shadow DOM), Pitfall 3 (CDN fonts/CSP), Pitfall 5 (bundle bloat/React duplication)
**Research flag:** NEEDS research-phase — Excalidraw iframe-embed in WXT context has not been validated; this is the primary unknown

### Phase 2: Persistence Layer + URL Keying

**Rationale:** Persistence architecture must be structurally correct before a single note is saved. The wrong storage origin (content script IDB) is a HIGH-recovery-cost mistake. URL normalization must be settled before any save/load code is written.

**Delivers:**
- Service-worker-owned IndexedDB via Dexie (verified under chrome-extension://id in DevTools, NOT website origin)
- PageDoc schema with sync-ready fields (schemaVersion, urlKey, updatedAt, rev, deleted, deviceId)
- normalizeUrl() function: strip hash + tracking params, lowercase host, handle trailing slash
- Typed message contracts (SAVE_SCENE, LOAD_SCENE, CLEAR_SCENE) in shared/messages.ts
- Debounced save (500ms idle) from content script via chrome.runtime.sendMessage
- Anchor discriminated union (kind:"doc" for v1, kind:"dom" slot for v2)
- navigator.storage.persist() called on first save to prevent LRU eviction
- SPA route-change detection (Navigation API + pushState patch + popstate + URL polling backstop)
- Acceptance criteria: Correct note save/load on a static site AND on an SPA (YouTube/GitHub); DB visible under extension origin in DevTools; save/load works after 30s SW termination

**Addresses features:** Auto-save per page, auto-restore on revisit, clear-all, badge indicator
**Avoids pitfalls:** Pitfall 2 (wrong IDB origin), Pitfall 4 (URL normalization edge cases), Pitfall 6 (SPA navigation), SW statelessness
**Research flag:** Standard patterns — MV3 SW messaging + Dexie are well-documented; no research-phase needed

### Phase 3: Document-Coordinate Anchoring + Mode Toggle Polish

**Rationale:** Once embed and persistence are validated, the core product loop is anchoring (drawings scroll with content) + the full annotate/browse toggle UX. These are tightly coupled — the save format depends on the coordinate space.

**Delivers:**
- Document-coordinate canvas: iframe/overlay sized to full document height/width, positioned at (0,0) absolute, scrolls natively with the page (no JS in scroll path)
- Scroll offset relay: content script owns scroll listener, sends offset to iframe via postMessage for Excalidraw scene translation
- Full BROWSE vs ANNOTATE state machine with clear visual indicator (toolbar color, cursor change, status badge)
- chrome.commands keyboard shortcut for mode toggle (user-rebindable, collision-resistant)
- Keyboard event scoping: Excalidraw shortcuts suppressed in browse mode; host-page inputs unaffected
- Viewport-width capture at draw time (enables drift warning and snap-back heuristic)
- Acceptance criteria: Drawings stay adjacent to their paragraph on scroll, after page resize, and after browser zoom; browse mode passes all clicks/text-selection/scroll to page; shortcut fires correctly on a shortcut-heavy site (Gmail, Notion)

**Addresses features:** Document-coordinate anchoring (core value), annotate/browse mode toggle, keyboard shortcut
**Avoids pitfalls:** Pitfall 7 (input capture freezing page), Pitfall 8 (keyboard shortcut collisions), scroll jank anti-pattern
**Research flag:** Standard patterns — pointer-events toggle + document-coordinate canvas are well-documented; no research-phase needed

### Phase 4: Complete V1 Feature Loop + Polish

**Rationale:** With embed, persistence, and anchoring solid, fill out the remaining table-stakes features and harden against real-world page diversity.

**Delivers:**
- Extension icon badge (action.setBadgeText) per tab, driven by IndexedDB lookup on page load
- Popup UI: per-tab toggle, mode indicator, clear-page button, notes-exist indicator
- Clear-all for current page: removes PageDoc from IDB + clears Excalidraw scene, with confirm dialog
- Auto-render saved notes in browse mode on load (show without entering annotate)
- Per-tab enable/disable state tracked in SW (survives tab navigation, drives badge + popup)
- Hardening pass: test on real study sites (arxiv, MDN, Wikipedia, Notion, GitHub); handle sites with extreme z-index headers; graceful failure on full-screen apps
- Acceptance criteria: Complete annotate-save-close-reopen-restore loop works on 5+ real study sites; badge appears and disappears correctly; clear-all with accidental-deletion prevention

**Addresses features:** Badge, clear-all, popup toggle, per-tab state, real-world site compatibility
**Avoids pitfalls:** UX pitfalls (no mode indicator, invisible notes, z-index overlay loss)
**Research flag:** Standard patterns — no research-phase needed

### Phase 5: V1.x Robustness (post-validation additions)

**Rationale:** Ship after v1 core is validated with real users. These address edge cases surfaced by real usage.

**Delivers:**
- SPA route-change hardening (gaps found in Phase 2)
- Per-domain vs per-URL note scope (user choice)
- Prefetch/warm the Excalidraw iframe when saved notes exist (reduce first-activation delay)

**Research flag:** Standard patterns — no research-phase needed

### Phase 6: V2 Robustness + Dashboard (future)

**Delivers:** DOM-element anchoring (Hypothesis-style selector + text-quote fallback), cross-page dashboard, export (PNG/SVG/.excalidraw), search across notes, cloud sync using the sync-ready PageDoc schema already in place from v1.

**Research flag:** NEEDS research-phase for DOM-element anchoring (selector generation, fuzzy text matching); cloud sync architecture; export compositing.

### Phase Ordering Rationale

- Phase 1 before 2: The iframe embed is the technical unknown; persistence is meaningless if the canvas doesn't render. Validate the unknown first.
- Phase 2 before 3: The coordinate space used in anchoring determines what gets serialized in PageDoc. Settling the schema before anchoring implementation avoids schema rewrites.
- Phase 3 before 4: Core value (scroll anchoring + mode toggle) must be solid before investing in surrounding polish.
- Phases 5-6 are additive: The sync-ready schema designed in Phase 2 makes v2 cloud sync additive rather than a rewrite.

### Research Flags

Phases likely needing deeper research during planning:
- **Phase 1:** Excalidraw + WXT createIframeUi integration is not a well-trodden path; the spike IS the research
- **Phase 6:** DOM-element anchoring (selector generation, fuzzy text matching, Hypothesis-grade fallback chains) is genuinely complex; cloud sync architecture

Phases with standard patterns (skip research-phase):
- **Phase 2:** MV3 SW messaging + Dexie + chrome.runtime.sendMessage are well-documented
- **Phase 3:** pointer-events mode toggle + document-coordinate canvas are established patterns
- **Phase 4:** Popup/badge/clear-all are standard extension patterns
- **Phase 5:** SPA navigation detection (Navigation API + history patch) is documented

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Core libs verified against npm registry + Context7 + official docs; WXT createIframeUi verified in WXT docs; Excalidraw#7322 verified directly |
| Features | HIGH | Landscape well-established across many shipping extensions; complexity estimates MEDIUM for anchoring-dependent features |
| Architecture | HIGH (component model) / MEDIUM (anchoring) | MV3 messaging + IDB boundary are HIGH; iframe vs content-script postMessage protocol for scroll sync needs Phase 1 validation |
| Pitfalls | HIGH | Shadow DOM limitation, IDB origin gotcha, MV3 SW lifecycle, CSP font failure all verified against official Chrome docs + Excalidraw GitHub issues |

**Overall confidence:** HIGH for v1 scope; MEDIUM for v2 DOM-anchoring complexity

### Gaps to Address

- **Iframe scroll-sync latency:** Content script relays scrollY to iframe via postMessage for scene translation. Whether this introduces visible lag on fast scrolls requires empirical validation in the Phase 1 spike. Fallback: CSS transform positioning driven by the host's scroll position without per-frame JS relay.
- **WXT createIframeUi + transparent overlay exact API:** The exact CSS needed for full-page transparent positioning with correct z-index on all sites (especially those with position:fixed navbars and extreme z-indexes) must be validated against real pages.
- **Excalidraw onChange performance with large scenes:** The 500ms debounce is standard but has not been profiled against scenes with many elements. May need tuning.
- **URL normalization edge cases for SPA:** Which query params to strip, how to handle hash routing, URL-without-content-change — document chosen behavior explicitly before Phase 2 ships.

## Sources

### Primary (HIGH confidence)
- npm registry API — verified versions: @excalidraw/excalidraw@0.18.1, wxt@0.20.27, react/react-dom@19.2.7, dexie@4.4.4, @types/chrome@0.2.0; Excalidraw peerDependencies (^17||^18||^19)
- Context7 /excalidraw/excalidraw — embedding HTML, EXCALIDRAW_ASSET_PATH self-hosting, onChange API, excalidrawImperativeAPI
- GitHub issue excalidraw/excalidraw#7322 "Support for Shadow DOM" (open since 2023, PR #11426 pending) — styles-in-head + event.target menu breakage confirmed
- WXT docs (wxt.dev) — createIframeUi, createShadowRootUi, web_accessible_resources wiring
- Chrome for Developers — Content scripts isolated world, web-storage host-origin behavior, MV3 service worker lifecycle (30s termination), web_accessible_resources, chrome.runtime.getURL
- MDN — navigator.storage.persist(), History API / Navigation API, getBoundingClientRect, ResizeObserver
- Hypothesis anchoring research — fuzzy anchoring, 27% orphan rate, TextQuote + TextPosition fallback chain

### Secondary (MEDIUM confidence)
- scrawl (lukesmurray/scrawl) — prior art validating Excalidraw-on-any-page technical feasibility
- Comparison articles (dev.to "Plasmo vs CRXJS vs WXT 2026", redreamality 2025) — WXT actively maintained, CRXJS slowing, Plasmo CSUI forces Shadow DOM
- Web Paint / Draw-on-Page extensions (Chrome Web Store / chrome-stats) — competitor feature landscape
- Sticky-note extensions (WebNotes, OurStickys, Browser Sticky Notes) — per-URL local persistence patterns
- Bun vs Vite bundling guides — Bun.build limitations for extensions

### Tertiary (LOW confidence)
- Hypothesis 27% orphan-annotation rate figures — used only to scope v1 expectations, not as design spec

---
*Research completed: 2026-06-25*
*Ready for roadmap: yes*
