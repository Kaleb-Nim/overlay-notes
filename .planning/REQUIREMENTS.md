# Requirements: Overlay Notes

**Defined:** 2026-06-25
**Core Value:** Sketch freehand, Excalidraw-style notes over any webpage that stay anchored to the content as you scroll and reappear when you come back.

## v1 Requirements

Requirements for the initial release. v1 is the **annotate → anchor → persist → restore** loop on a single page, on-page only. Each maps to a roadmap phase.

### Overlay

- [x] **OVL-01**: User can toggle the annotation overlay on/off for the current tab via the extension icon and a keyboard shortcut (off by default on a fresh page)
- [x] **OVL-02**: The overlay renders isolated from the host page's CSS/JS so neither visually breaks the other across diverse real-world sites

### Modes

- [x] **MODE-01**: User can switch between annotate mode (overlay captures pen/clicks) and browse mode (overlay is click-through) via a toolbar control and a keyboard shortcut *(superseded by MODE-06 in Phase 6 — the mode toggle is removed in favor of a single always-on click-through annotate mode)*
- [x] **MODE-02**: The current mode (annotate vs browse) is always visually obvious to the user *(delivered in Phase 3; obsolete after Phase 6 removed the mode concept — replaced by the single capture-state pill)*
- [x] **MODE-03**: In browse mode, saved drawings stay visible while all clicks, scrolling, and text selection pass through to the underlying page *(delivered in Phase 3; superseded in Phase 6 — click-through is now the always-on resting state)*
- [x] **MODE-04**: In annotate mode, when the Selection tool is active and no element is selected, the overlay is click-through so the user can use the page normally; capture resumes automatically when a drawing tool is active or an element is selected, and the user can re-grab the canvas to edit existing drawings (post-v1.0)
- [x] **MODE-05**: The annotate↔browse keyboard shortcut is discoverable from the toolbar control — shown alongside the Annotate/Browse label, rendered platform-aware (post-v1.0)
- [x] **MODE-06**: The overlay has a single always-on annotate experience — no annotate/browse mode toggle anywhere; click-through is the resting state, the overlay captures input automatically exactly while a drawing tool is active or an element is selected/being edited, and existing drawings can always be re-grabbed for editing with no dead-end (supersedes the MODE-01 toggle) (post-v1.0)

### Sketch tools

- [x] **SKETCH-01**: User can sketch with the full Excalidraw toolset — freehand pen, shapes (rectangle/ellipse/diamond), lines, arrows, and text — in the hand-drawn aesthetic
- [x] **SKETCH-02**: User can edit annotations — select, move, resize, erase/delete, change stroke color and width, and undo/redo — with these shortcuts scoped to the overlay rather than the host page

### Anchoring

- [x] **ANCH-01**: Drawings are anchored to the page document so they scroll with the content (a sketch beside a paragraph stays beside that paragraph) *(delivered in Phase 3; hardened by ANCH-03 canvas lock in Phase 6)*
- [x] **ANCH-02**: Anchoring tracks scrolling smoothly without noticeable jank or degrading the host page's performance *(delivered in Phase 3; validated on Gmail/Notion incl. 80/100/150% zoom)*
- [x] **ANCH-03**: The Excalidraw canvas cannot be panned or zoomed independently of the page — wheel/trackpad/keyboard scrolling always scrolls the host page, the scene offset is driven exclusively by host-page scroll sync, and canvas zoom stays locked, so notes never drift from the content they annotate (post-v1.0)

### Persistence

- [x] **PERSIST-01**: A page's annotations are auto-saved locally (IndexedDB) as the user draws, with no explicit save action
- [x] **PERSIST-02**: Saved annotations are automatically restored when the user revisits the same page, keyed off a normalized URL shared by save and restore (and tracking the correct page across single-page-app navigations)
- [x] **PERSIST-03**: The extension shows a badge/indicator when the current page has saved notes, so restored notes are discoverable
- [x] **PERSIST-04**: User can clear all annotations for the current page, with a confirmation step to prevent accidental loss
- [x] **PERSIST-05**: Notes are stored in the extension's own storage (not the host page's), so clearing a website's data does not delete the user's notes
- [x] **PERSIST-06**: The persistence data model includes sync-ready fields (stable element IDs, normalized URL key, timestamps, schema version) so cloud sync can be added later without a rewrite

## v2 Requirements

Deferred to a future release. Tracked but not in the current roadmap.

### Review & Output

- **DASH-01**: Cross-page dashboard listing all annotated pages, with click-to-jump-back
- **EXPORT-01**: Export a page's notes as PNG / SVG / `.excalidraw`
- **SEARCH-01**: Search across notes by text content

### Robustness & Reach

- **ANCHOR-V2-01**: DOM-element / fuzzy text anchoring that survives page reflow (Hypothesis-style)
- **SCOPE-01**: Per-domain (vs per-URL) note scope option
- **RESTORE-01**: Auto-render saved notes in browse mode on load (show without arming annotate)
- **SYNC-01**: Cloud sync / multi-device (built on the v1 sync-ready schema)
- **HIGHLIGHT-01**: Text-highlight annotation mode
- **PDF-01**: PDF annotation (Chrome viewer / arXiv)
- **BROWSER-01**: Firefox / Safari support

## Out of Scope

Explicitly excluded. Documented to prevent scope creep.

| Feature | Reason |
|---------|--------|
| Screenshot capture-and-markup as the primary mode | A different product (markup of a frozen image); kills the scroll-anchoring value and confuses the data model |
| Fixed-viewport overlay (notes float, don't scroll with content) | Directly contradicts the Core Value; document-coordinate anchoring is required from day one |
| Hypothesis-grade fuzzy DOM anchoring in v1 | Massive complexity (Hypothesis still orphans 27%+); would block v1 shipping — ship document-coordinate pinning, upgrade in v2 |
| Accounts / login / backend server in v1 | Biggest scope multiplier; contradicts local-first. v1 is IndexedDB-only with a sync-ready schema |
| Collaboration / shared annotations | Single-user tool; requires backend, identity, and conflict resolution |
| Text-highlight mode in v1 | A separate text-range anchoring system that doubles the surface area; sketch-first for v1 |
| "Always on" overlay auto-capturing input on every page | Breaks normal browsing; overlay is off by default and explicitly summoned |
| Non-Excalidraw gimmick tools (emoji, stamps, blur, spray-brush) | Bloat that dilutes the focused Excalidraw aesthetic |
| Multi-browser (Firefox/Safari) in v1 | Per-engine MV3 / content-script QA cost; Chrome/Chromium first |

## Traceability

Which phases cover which requirements. Populated during roadmap creation.

| Requirement | Phase | Status |
|-------------|-------|--------|
| OVL-01 | Phase 1 | Complete |
| OVL-02 | Phase 1 | Complete |
| SKETCH-01 | Phase 1 | Complete |
| SKETCH-02 | Phase 1 | Complete |
| PERSIST-01 | Phase 2 | Complete |
| PERSIST-02 | Phase 2 | Complete |
| PERSIST-05 | Phase 2 | Complete |
| PERSIST-06 | Phase 2 | Complete |
| ANCH-01 | Phase 3 | Complete |
| ANCH-02 | Phase 3 | Complete |
| MODE-01 | Phase 3 | Complete — superseded by MODE-06 |
| MODE-02 | Phase 3 | Complete — superseded by MODE-06 |
| MODE-03 | Phase 3 | Complete — superseded by MODE-06 |
| PERSIST-03 | Phase 4 | Complete (popup/badge human-verify deferred) |
| PERSIST-04 | Phase 4 | Complete |
| MODE-04 | Phase 5 | Complete — evolved into Phase 6 derived capture |
| MODE-05 | Phase 5 | Complete — evolved into Phase 6 grab-toggle hint |
| MODE-06 | Phase 6 | Complete |
| ANCH-03 | Phase 6 | Complete |

**Coverage:**

- v1 requirements: 18 total (14 original + MODE-04/05 post-v1.0 UX polish + MODE-06/ANCH-03 post-v1.0 seamless-annotate overhaul)
- Mapped to phases: 18 ✓
- Unmapped: 0 ✓

---
*Requirements defined: 2026-06-25*
*Last updated: 2026-07-06 at v1.0 milestone close — all 18 v1 requirements delivered (MODE-01/02/03 superseded by MODE-06; MODE-04/05 evolved into the Phase 6 single-mode model)*
