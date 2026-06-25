# Feature Research

**Domain:** Browser-extension on-page annotation / overlay sketch canvas (study tool)
**Researched:** 2026-06-25
**Confidence:** HIGH (feature landscape is well-established across many shipping extensions; complexity estimates MEDIUM where they depend on Excalidraw-in-content-script feasibility, which is flagged separately for the stack/architecture research)

## Scope Reminder

This document categorizes features for the **v1 = on-page only** scope defined in PROJECT.md.
Cross-page dashboard, export (PNG/SVG/`.excalidraw`), search, and cloud sync are **explicitly v2** and appear under "Future Consideration," not table stakes. v1 is the *annotate → anchor → persist → restore* loop on a single page.

---

## Feature Landscape

### Table Stakes (Users Expect These)

Missing any of these makes the tool feel broken for active studying. These define "an Excalidraw-style overlay that works."

| Feature | Why Expected | Complexity | Notes |
|---------|--------------|------------|-------|
| **Toggle overlay on/off** (extension icon + keyboard shortcut) | Core entry point. Every draw-on-page extension leads with this. The overlay must be *off by default* on a fresh page and explicitly summoned. | LOW | MV3 `action.onClicked` + `commands` API for the shortcut. Toggle must be per-tab, not global. |
| **Annotate ⇄ Browse mode toggle** (toolbar button + shortcut) | The single most important UX decision. In annotate mode the overlay captures pointer input; in browse mode it is click-through (`pointer-events: none`) so the page stays fully usable while notes remain visible. Extensions that *can't* do this ("can't interact with the page while drawing") are the #1 complaint. | MEDIUM | Implemented via toggling `pointer-events` on the overlay root. Excalidraw itself wants pointer events, so browse mode = disable input capture but keep the rendered scene visible. Must show clear visual state (e.g. toolbar color / cursor) so the user always knows which mode they're in. |
| **Freehand pen / draw tool** | The defining tool of a sketch overlay. The hand-drawn freehand stroke IS the Excalidraw aesthetic. | LOW | Native Excalidraw freedraw tool. |
| **Basic shapes: rectangle, ellipse/diamond, line** | Universally present in every draw-on-page and whiteboard tool. Users box things and circle things constantly. | LOW | Native Excalidraw tools (R / O / D / L). Free once Excalidraw is mounted. |
| **Arrow tool** | Pointing at a specific element/paragraph is the most common study annotation ("this connects to that"). | LOW | Native Excalidraw arrow (A). |
| **Text tool** (typed + hand-drawn font) | Writing a margin note next to content. The Virgil hand-drawn font reinforces the aesthetic. | LOW | Native Excalidraw text (T). |
| **Eraser / delete** | Non-negotiable editing affordance. Includes selecting and deleting elements. | LOW | Native Excalidraw eraser (E) + select + Delete. |
| **Stroke color palette** | Color is how users categorize annotations (red = important, etc.). Excalidraw ships ~15 presets + hex. | LOW | Native Excalidraw color picker. |
| **Stroke width / style controls** | Expected adjacent to color in every drawing tool. | LOW | Native Excalidraw property panel. |
| **Undo / redo** | Drawing is error-prone; Ctrl+Z is muscle memory. Missing this feels broken instantly. | LOW | Native Excalidraw history (Ctrl+Z / Ctrl+Shift+Z). Verify shortcuts route to the overlay, not the host page. |
| **Select / move / resize existing elements** | Annotations are rarely perfect first try; repositioning is expected. | LOW | Native Excalidraw selection tool. |
| **Drawings anchored to page document (scroll with content)** | THE core value proposition. A sketch beside a paragraph must stay beside that paragraph on scroll, not float on a fixed viewport. This is what separates this tool from a screenshot-markup tool. | HIGH | Anchor to document coordinates (Excalidraw scene offset by `scrollY`/`scrollX`), not the viewport. The hardest v1 problem. Smooth scroll tracking is a perf requirement (PROJECT.md). DOM-element anchoring is a v2 robustness upgrade — see anti-features. |
| **Auto-save per page (no explicit save button)** | Sticky-note and annotation extensions all auto-persist. Users will not click "save"; they expect notes to just be there. | MEDIUM | Debounced write of Excalidraw scene JSON to IndexedDB on change. Key = normalized URL. |
| **Auto-restore on revisit** | The payoff of saving. Returning to a URL must silently re-render the saved scene. | MEDIUM | Load-by-URL on content-script init, hydrate Excalidraw scene. Depends on URL normalization. |
| **Visual indicator that a page has saved notes** | Without it the user can't tell which pages have annotations, so they never reopen them — auto-restore is invisible. Minimum: extension icon badge when notes exist for current URL. | LOW | `action.setBadgeText` per tab based on IndexedDB lookup. Cheapest possible discovery mechanism for v1 (full dashboard is v2). |
| **Style/CSS isolation from host page** | If the host page's CSS bleeds into the toolbar (or vice versa) the tool looks broken on half the web. | MEDIUM | Shadow DOM (closed) hosting the overlay + Excalidraw. A known integration concern flagged in PROJECT.md. |
| **Clear-all / reset for current page** | Users need an escape hatch to wipe a page's annotations. | LOW | Delete the IndexedDB record for the URL + clear scene. Confirm dialog to avoid accidental loss. |

### Differentiators (Competitive Advantage)

Where this tool can stand out. Most align with the "active studying" Core Value. **Most are v2** — listed here so the data model and UI leave room, but not built in v1.

| Feature | Value Proposition | Complexity | Notes |
|---------|-------------------|------------|-------|
| **True Excalidraw engine + aesthetic on any page** | Existing draw-on-page extensions use crude canvas painters; full Excalidraw (libraries, shape binding, hand-drawn font, infinite-feel scene) on top of the live web is genuinely differentiated. | MEDIUM | This is the v1 differentiator and comes "for free" by reusing `@excalidraw/excalidraw`. Prior art: `scrawl` (lukesmurray/scrawl) does exactly this — validates feasibility. |
| **DOM-element anchoring** (annotation re-locates after reflow) | Document-coordinate pinning breaks when content reflows (responsive layout, dynamic content). Anchoring to a DOM element/text range (Hypothesis-style fuzzy anchoring) survives reflow. | HIGH | **v2.** Hypothesis-grade anchoring is a research project in itself (27% of their annotations orphan anyway). v1 ships document-coordinate pinning; this is the robustness upgrade path. |
| **Cross-page dashboard** (list of all annotated pages) | Turns per-page notes into a reviewable study corpus. | MEDIUM | **v2** per PROJECT.md. Needs the per-URL index that v1's data model should already produce. |
| **Export** (PNG / SVG / `.excalidraw`) | Share or archive annotations; `.excalidraw` round-trips into desktop Excalidraw. | LOW–MEDIUM | **v2** per PROJECT.md. Excalidraw has native export APIs, so cost is mostly wiring + screenshot compositing for PNG-over-page. |
| **Search across notes** | Find a past annotation by text content. | MEDIUM | **v2.** Requires indexing text elements across the per-URL store. |
| **Cloud sync / multi-device** | Notes follow you across machines. | HIGH | **v2/deferred.** PROJECT.md mandates the v1 IndexedDB model be sync-ready (stable IDs, normalized URL keys, timestamps, no local-only assumptions) so this is additive, not a rewrite. |
| **Pin-to-element via click** (point at an element, drop a note that tracks it) | A study-specific interaction nicer than free-floating sketches. | HIGH | Subset of DOM-element anchoring; v2. |
| **PDF annotation** | Much studying happens in PDFs (Chrome's built-in viewer / arXiv). | HIGH | Deferred — different rendering surface than HTML overlay; do not conflate with v1. |
| **Per-domain vs per-URL scope choice** | Some notes belong to a whole site, not one URL (sticky-note extensions like OurStickys offer this). | MEDIUM | Possible v1.x refinement once URL normalization exists. |

### Anti-Features (Commonly Requested, Often Problematic)

Things that look essential but should be deliberately avoided in v1 (and some, ever).

| Feature | Why Requested | Why Problematic | Alternative |
|---------|---------------|-----------------|-------------|
| **Screenshot / capture-and-markup as the primary mode** | Every "Web Paint" competitor leads with it; feels expected. | It's a *different product* — markup of a frozen image, not live anchored notes. It quietly kills the scroll-anchoring value (a screenshot doesn't scroll). Conflating the two confuses the data model. | Keep v1 purely live-overlay + anchored. Offer export (a *render* of notes-over-page) only in v2, framed as output, not the core mode. |
| **Fixed-viewport overlay (notes float, don't scroll)** | Far easier to build; many extensions do it. | Directly contradicts Core Value — a note that doesn't stay next to its paragraph is useless for studying. | Document-coordinate anchoring from day one (table stakes above). |
| **Hypothesis-grade fuzzy DOM anchoring in v1** | "Notes should survive any page change." | Massive complexity; Hypothesis still orphans 27%+ of annotations. Trying to nail this blocks v1 shipping. | Ship document-coordinate pinning; accept that heavy reflow may misalign notes; flag DOM anchoring as the v2 robustness track. |
| **Accounts / login / backend in v1** | "I want my notes synced." | Backend + auth is the single biggest scope multiplier and contradicts local-first. | IndexedDB local-first now; sync-ready schema so v2 cloud sync is additive. |
| **Collaboration / shared annotations** | Hypothesis's headline feature; social annotation is trendy. | Out of scope (single-user tool per PROJECT.md); requires backend, identity, conflict resolution. | Explicitly single-user. Revisit only after v1 PMF. |
| **Highlight-text annotations (select text → highlight)** | Hypothesis's other core mode; users associate "web annotation" with it. | It's text-anchored, not sketch-anchored — a whole separate anchoring system (DOM ranges) competing with the freehand canvas. Doubles the surface area. | Stay sketch-first in v1. Text highlighting is a possible v2 mode, not v1. |
| **Multi-browser support (Firefox/Safari) in v1** | Wider reach. | MV3 + content-script + Shadow DOM behaviors differ per engine; multiplies QA. | Chrome/Chromium only per PROJECT.md; revisit post-v1. |
| **"Always on" overlay (auto-enable on every page)** | Saves a click. | Capturing pointer input on every page by default breaks normal browsing and terrifies users about a drawing layer they didn't ask for. | Off by default; explicit toggle. Optionally auto-*restore* (render, click-through) saved notes in browse mode without entering annotate mode. |
| **Emoji / stamps / blur / spray-brush gimmick tools** | Web Paint competitors ship them. | Bloat that dilutes the focused Excalidraw aesthetic and adds toolbar noise. | Stick to Excalidraw's native toolset; don't add non-Excalidraw painter gimmicks. |

---

## Feature Dependencies

```
Toggle overlay on/off
    └──requires──> Content-script overlay mount (Shadow DOM)
                       └──requires──> Style/CSS isolation
                       └──requires──> Excalidraw mounted in content script

Annotate ⇄ Browse mode toggle
    └──requires──> Content-script overlay mount
    └──conflicts(partial)──> Excalidraw's own pointer handling
                              (browse mode must suppress capture, keep render)

Drawings anchored to page document (scroll-with-content)
    └──requires──> Excalidraw mounted in content script
    └──enables───> Auto-save per page (you save the anchored scene)

Auto-save per page
    └──requires──> URL normalization
    └──requires──> IndexedDB persistence layer (sync-ready schema)

Auto-restore on revisit
    └──requires──> URL normalization (same key as save)
    └──requires──> IndexedDB persistence layer

Visual indicator (badge) page has notes
    └──requires──> IndexedDB lookup by normalized URL

Sketch toolset (pen/shapes/arrow/text/eraser/color/undo/redo/select)
    └──provided-by──> Excalidraw engine (single dependency unlocks all)

--- v2 boundary ---
Cross-page dashboard ──requires──> per-URL index (produced by v1 auto-save)
Export ──requires──> Excalidraw scene + page render compositing
Search ──requires──> text indexing over per-URL store
Cloud sync ──requires──> sync-ready schema (designed in v1, implemented v2)
DOM-element anchoring ──upgrades──> document-coordinate anchoring
```

### Dependency Notes

- **The entire sketch toolset collapses into one dependency.** Pen, shapes, arrow, text, eraser, colors, width, undo/redo, and select/move/resize are all native Excalidraw. Once `@excalidraw/excalidraw` is successfully mounted in the content script, every table-stakes *tool* is satisfied. This makes the **Excalidraw-mount feasibility** the critical-path item — flag for stack/architecture research.
- **Browse mode and Excalidraw input handling partially conflict.** Excalidraw expects to own pointer events. Browse mode = render the scene but route pointer events to the host page (`pointer-events: none` on the overlay root). The toggle must not unmount Excalidraw (that would lose undo history and force re-hydration) — just gate input.
- **URL normalization is shared by save, restore, and badge.** It must be a single function; if save and restore normalize differently, notes silently never reappear. Decide handling of query params, fragments, and SPA route changes (`history.pushState`) up front.
- **Auto-save depends on anchoring being chosen first.** You persist whatever coordinate space you anchor in; choosing document-coordinate anchoring fixes what the schema stores.
- **v2 dashboard/search/sync all consume the v1 per-URL store.** Designing that store correctly (stable element IDs, normalized URL key, timestamps, schema version) in v1 is what makes v2 additive rather than a rewrite — directly satisfies the PROJECT.md "sync-ready" requirement.

---

## MVP Definition

### Launch With (v1) — Table Stakes Only

The minimum that makes the *annotate → anchor → persist → restore* loop feel complete:

- [ ] **Toggle overlay on/off** (icon + shortcut, per-tab, off by default) — entry point
- [ ] **Annotate ⇄ Browse mode toggle** (button + shortcut, clear visual state) — keeps page usable; defining UX
- [ ] **Excalidraw sketch toolset** (pen, rect/ellipse/diamond, line, arrow, text, eraser, select/move/resize, color, stroke width, undo/redo) — one dependency, the whole toolbar
- [ ] **Document-coordinate anchoring** (drawings scroll with content) — Core Value
- [ ] **Auto-save per page to IndexedDB** (debounced, no save button, sync-ready schema) — persistence
- [ ] **Auto-restore on revisit** (normalized-URL keyed) — the payoff
- [ ] **Badge / indicator that current page has saved notes** — makes restore discoverable
- [ ] **Clear-all for current page** (with confirm) — escape hatch
- [ ] **Shadow DOM isolation** — works across the messy real web

### Add After Validation (v1.x)

- [ ] **Per-domain vs per-URL note scope** — trigger: users annotate site-wide content (nav, headers) and want it everywhere on the domain
- [ ] **Robustness for SPA route changes** — trigger: real usage on SPAs shows notes leaking across virtual routes
- [ ] **Auto-render saved notes in browse mode on load** (show without entering annotate) — trigger: users want to *see* notes without arming the pen

### Future Consideration (v2+) — per PROJECT.md, deliberately deferred

- [ ] **Cross-page dashboard** — defer: management UI; ship the core loop first
- [ ] **Export PNG / SVG / `.excalidraw`** — defer: output feature, not core loop
- [ ] **Search across notes** — defer: needs corpus + indexing
- [ ] **Cloud sync / accounts** — defer: backend; v1 stays local-first with sync-ready schema
- [ ] **DOM-element / fuzzy text anchoring** — defer: high-complexity robustness upgrade over coordinate pinning
- [ ] **Text-highlight annotation mode** — defer: separate anchoring system
- [ ] **PDF annotation** — defer: different rendering surface
- [ ] **Firefox / Safari support** — defer: per-engine QA cost

---

## Feature Prioritization Matrix

| Feature | User Value | Implementation Cost | Priority |
|---------|------------|---------------------|----------|
| Toggle overlay on/off | HIGH | LOW | P1 |
| Annotate ⇄ Browse mode toggle | HIGH | MEDIUM | P1 |
| Excalidraw sketch toolset (mount) | HIGH | MEDIUM | P1 |
| Document-coordinate anchoring (scroll-with-page) | HIGH | HIGH | P1 |
| Auto-save per page (IndexedDB) | HIGH | MEDIUM | P1 |
| Auto-restore on revisit | HIGH | MEDIUM | P1 |
| Shadow DOM isolation | HIGH | MEDIUM | P1 |
| Page-has-notes badge | MEDIUM | LOW | P1 |
| Clear-all for page | MEDIUM | LOW | P1 |
| Per-domain note scope | MEDIUM | MEDIUM | P2 |
| Auto-render notes in browse on load | MEDIUM | LOW | P2 |
| DOM-element / fuzzy anchoring | HIGH | HIGH | P3 |
| Cross-page dashboard | MEDIUM | MEDIUM | P3 |
| Export (PNG/SVG/.excalidraw) | MEDIUM | LOW–MEDIUM | P3 |
| Search across notes | MEDIUM | MEDIUM | P3 |
| Cloud sync / accounts | MEDIUM | HIGH | P3 |
| Text-highlight mode | LOW | HIGH | P3 |
| PDF annotation | MEDIUM | HIGH | P3 |

**Priority key:**
- P1: Must have for v1 launch (table stakes)
- P2: Should have, add when core is validated (v1.x)
- P3: Future consideration (v2+)

---

## Competitor Feature Analysis

| Feature | Web Paint / Draw-on-Page extensions | Hypothesis | Sticky-note extensions (WebNotes, Browser Sticky Notes) | Scrawl (Excalidraw-on-page) | Our Approach |
|---------|-------------------------------------|-----------|--------------------------------------------------------|-----------------------------|--------------|
| Sketch/freehand tools | Yes (crude painter: pencil, shapes, spray, blur) | No (text highlight + notes) | No (typed sticky notes) | Yes (full Excalidraw) | **Full Excalidraw toolset** |
| Hand-drawn aesthetic | No | No | No | Yes | **Yes (core differentiator)** |
| Browse/click-through ("pause") mode | Some ("pause mode") | N/A (sidebar UI) | N/A (notes are widgets) | Partial | **First-class annotate⇄browse toggle** |
| Anchored to content (scrolls with page) | Mostly fixed-viewport | Yes (DOM/text anchoring) | Per x,y coordinate | Document coords | **Document-coordinate anchoring (v1); DOM anchoring v2** |
| Per-URL auto-save & restore | Some autosave | Yes (server-backed) | Yes (per URL, local) | Local | **Per-URL IndexedDB auto-save/restore** |
| Local-first / no account | Mostly local | No (account + server) | Mostly local | Local | **Local-first IndexedDB, no backend** |
| Screenshot/export | Yes (primary feature) | Limited | No | Export | **Deferred to v2 (anti-feature as primary mode)** |
| Cross-page dashboard / search | Rare | Yes (account dashboard) | Some (notes list) | No | **v2** |
| Collaboration | No | Yes (headline) | No | No | **Out of scope (single-user)** |

**Read of the landscape:** No shipping tool combines (a) the full Excalidraw engine + aesthetic, (b) a clean annotate⇄browse click-through toggle, and (c) document-anchored, per-URL local auto-persistence. Web Paint tools have the drawing but float on the viewport and pivot to screenshots; Hypothesis has robust anchoring + persistence but is text-highlight + social + server-backed (no freehand sketch); sticky-note tools persist per-URL locally but only offer typed notes. `scrawl` is the closest prior art (Excalidraw on any page) and validates technical feasibility, but does not emphasize per-URL persistence/restore or a polished mode toggle. **That intersection is the v1 wedge.**

---

## Sources

- Web Paint Tool — Chrome Web Store / chrome-stats (pencil, shapes, arrow, text, emoji, blur, hotkeys, autosave, screenshot): https://chrome-stats.com/d/iklgljbighkgbjoecoddejooldolenbj
- Draw on Page / Draw on Screen extensions (brushing vs drawing mode, undo/redo, "pause mode" click-through): https://chrome-stats.com/d/ngmfehckdahhmlbabjemcepfhgnoddlo , https://chrome-stats.com/d/hjafaofnkfblcpkppadbneegaepffjfd
- Web Marker — Draw on Websites ("scroll and stylus friendly" while drawing): https://addons.mozilla.org/en-US/firefox/addon/web-marker-draw-on-websites/
- Scrawl — Chrome extension to draw on any page with Excalidraw (direct prior art / feasibility): https://github.com/lukesmurray/scrawl
- Hypothesis — web & PDF annotation (highlight, page-level notes, anchoring, social/groups, account-backed): https://web.hypothes.is/ , https://chromewebstore.google.com/detail/hypothesis-web-pdf-annota/bjfhmglciegochdpefhhlphglcehbmek
- Hypothesis anchoring & orphaned-annotation behavior (fuzzy anchoring, 27% orphan rate, reflow): https://web.hypothes.is/blog/showing-orphaned-annotations/ , https://www.researchgate.net/publication/283646490_Quantifying_Orphaned_Annotations_in_Hypothesis
- Excalidraw toolset & shortcuts (rect R, ellipse O, arrow A, text T, eraser E, undo/redo, ~15 colors, stroke width/roughness): https://csswolf.com/excalidraw-keyboard-shortcuts-pdf/ , https://www.hackdesign.org/toolkit/excalidraw/
- Sticky-note extensions (per-URL local save & auto-reappear on revisit, per-URL vs per-domain scope): https://chromewebstore.google.com/detail/webnotes-%E2%80%93-sticky-notes-f/pfceilhahflalhdgnjpodhbhjadkncif , https://github.com/Sumitdhiman/Browser-Sticky-Notes/ , https://addons.mozilla.org/en-US/firefox/addon/ourstickys/

---
*Feature research for: browser-extension on-page Excalidraw-style annotation overlay (study tool)*
*Researched: 2026-06-25*
