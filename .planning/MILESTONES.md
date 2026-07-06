# Milestones

## v1.0 MVP (Shipped: 2026-07-06)

**Phases completed:** 6 phases, 23 plans, 36 tasks

**Delivered:** A Chrome MV3 extension that overlays a transparent Excalidraw canvas on any webpage — always-on click-through annotate with sketches pinned to page content and auto-saved/restored per URL, proven on real sites (GitHub strict-CSP, Gmail, Notion, arXiv, MDN, Wikipedia) via headed-Playwright harnesses.

**Key accomplishments:**

1. De-risked and shipped the core architecture: Excalidraw 0.18.1 in a transparent `chrome-extension://` iframe overlay (not Shadow DOM), with self-hosted fonts — renders correctly on permissive and strict-CSP sites, online and offline, above all host chrome, with shortcuts scoped to the overlay.
2. Extension-origin persistence: Dexie/IndexedDB keyed by normalized URL with a sync-ready schema; drawings auto-save as you draw and auto-restore on revisit, surviving host-site data clears, service-worker termination, and SPA navigations.
3. Document-coordinate anchoring: a rAF-coalesced host scroll bridge keeps sketches glued to their paragraphs through scrolling, window resize, and browser zoom, with no perceptible jank on Gmail/Notion.
4. Closed the v1 loop: action-badge for pages with notes, popup with per-tab overlay toggle and race-safe clear-page-with-confirm, validated end-to-end (annotate → save → close → reopen → restore) across 5 real study sites.
5. Smart passthrough (Phase 5): idle annotate mode auto-passes clicks/scroll/text-selection to the page and auto-recaptures on tool/selection — the overlay stays out of the way without a mode switch.
6. Seamless always-on annotate (Phase 6): removed the annotate/browse toggle entirely — click-through is the resting state, capture is derived from Excalidraw tool/selection state, and the canvas viewport is fully locked to page scroll (wheel forwarding + pan/zoom lock) so notes can never drift; 10/10 automated scenarios pass.

**Stats:**

- Timeline: 2026-06-25 → 2026-07-06 (12 days)
- 201 commits, 379 files changed, ~26.9k insertions; ~3.6k LOC TypeScript/TSX source
- 3 headed-Playwright validation harnesses driving the real built extension (persist / anchor-mode / smart-passthrough)

**Closeout:** override_closeout — known verification overrides: 2 (Phase 03 + Phase 04 VERIFICATION status `human_needed`: MV3 popup UAT and real-SPA badge re-key are not Playwright-addressable). Acknowledged deferred items: 6 (see STATE.md Deferred Items).

### Known Gaps

- Phase 03/04 human-verify rows (MV3 action popup behavior, real-SPA badge re-key) remain open manual checks — documented in 03/04-VERIFICATION.md and 06-UAT.md.
- Phase 05 UAT rows were superseded by the Phase 6 single-mode overhaul; Phase 06 ships its own 3-row human-verify checklist (06-UAT.md).

---
