# Overlay Notes

## What This Is

A Chrome extension (Manifest V3) that overlays a transparent, Excalidraw-style sketch canvas on any website you visit — freehand pen, shapes, arrows, and hand-drawn text — so you can mark up and annotate pages as you study. Sketches are pinned to the page content (they scroll with it) and saved per page locally, so they reappear whenever you return to that URL. It is a personal active-reading tool: a place to think on top of the web while you digest information.

## Core Value

Sketch freehand, Excalidraw-style notes over any webpage that stay anchored to the content as you scroll and reappear when you come back — turning passive reading into active annotation.

## Current State (v1.0 — shipped 2026-07-06)

The full annotate → anchor → persist → restore loop is live as a Chrome MV3 extension: toggle the overlay on any page, sketch with the complete Excalidraw toolset, click away and keep using the page (always-on click-through annotate, no mode toggle), scroll freely (canvas locked to page scroll), and notes auto-save per normalized URL and auto-restore on revisit — with badge, popup toggle, and clear-page management. ~3.6k LOC TS/TSX, validated by 3 headed-Playwright harnesses against real sites (GitHub, Gmail, Notion, arXiv, MDN, Wikipedia). Known residuals: MV3-popup/SPA-badge human-verify rows (not automatable) and 06-UAT's 3 manual checks.

## Next Milestone Goals

To be defined via `/gsd-new-milestone`. Leading v2 candidates from REQUIREMENTS (archived): cross-page dashboard (DASH-01), export (EXPORT-01), DOM-element/fuzzy anchoring (ANCHOR-V2-01), cloud sync on the v1 sync-ready schema (SYNC-01).

## Requirements

### Validated

<!-- Shipped and confirmed valuable. -->

- [x] Transparent overlay canvas can be toggled on over any website via the extension — *Validated in Phase 1 (OVL-01, OVL-02): off by default, toggled via toolbar icon + Ctrl/Cmd+Shift+Y; proven isolated on permissive + strict-CSP GitHub, online + offline (chrome-extension:// iframe, NOT Shadow DOM — RESEARCH A3 settled).*
- [x] Excalidraw-style sketch tools: freehand pen, shapes, arrows, and text, with the hand-drawn aesthetic — *Validated in Phase 1 (SKETCH-01, SKETCH-02): full default Excalidraw 0.18.1 toolset mounted in the overlay iframe with self-hosted fonts; keyboard shortcuts scoped to the overlay.*
- [x] Annotate and browse coexist with zero mode management — *Superseded then validated in Phase 6 (MODE-06): the original annotate/browse mode toggle was replaced by a single always-on click-through annotate mode; capture is derived from tool/selection state, with tool hotkeys, double-click re-grab, and double-click-to-text (UAT-approved 2026-07-06).*
- [x] Drawings are pinned to the page document and scroll with the content — *Validated in Phase 3 (document-coordinate anchoring) and hardened in Phase 6 (ANCH-03): the Excalidraw canvas can no longer pan or zoom independently of the page (viewport lock + wheel forwarding).*

- [x] Notes are saved automatically per page, locally (IndexedDB), with no account or backend — *Validated in Phase 2 (PERSIST-01, PERSIST-05): iframe-owned hash-gated autosave into an extension-origin Dexie DB; survives host-site data clears and service-worker termination.*
- [x] Saved notes reappear automatically when you revisit the same page (keyed off a normalized URL) — *Validated in Phase 2 (PERSIST-02): shared normalizer across save/restore, including SPA navigations.*
- [x] Persistence data model is designed so cloud sync can be added later without a rewrite — *Validated in Phase 2 (PERSIST-06): stable element IDs, normalized URL key, timestamps, schema version.*
- [x] Saved notes are discoverable and manageable — *Validated in Phase 4 (PERSIST-03, PERSIST-04): action badge on pages with notes; popup with per-tab toggle and race-safe clear-page-with-confirm; full loop proven on 5 real study sites.*

### Active

<!-- Current scope. Building toward these. All are hypotheses until shipped and validated. -->

- (None — v1.0 shipped. Define the next milestone's scope via `/gsd-new-milestone`.)

### Out of Scope

<!-- Explicit boundaries. Includes reasoning to prevent re-adding. -->

- Dashboard / list of all annotated pages — deferred to v2; v1 is on-page only to ship the core fast
- Export to PNG / SVG / `.excalidraw` file — deferred to v2
- Search across notes — deferred to v2
- Cloud sync, accounts, and any backend server — deferred; v1 is local-first (data model leaves room for it later)
- Firefox / Safari / other browsers — Chrome-first (Chromium MV3); revisit after v1
- Collaboration / sharing notes with others — personal single-user tool for now

## Context

- **Who it's for:** the author (Kaleb), as a personal study tool for digesting and annotating information found on websites. Single user, no multi-tenant concerns in v1.
- **Inspiration:** Excalidraw (https://github.com/excalidraw/excalidraw) — an open-source (MIT) virtual whiteboard with a hand-drawn look. This project reuses its canvas engine but replaces the standalone whiteboard with a transparent per-page overlay.
- **Excalidraw availability:** `@excalidraw/excalidraw` ships as an embeddable React component; feasibility of mounting it inside a content-script overlay (bundle size, Shadow DOM isolation, pointer routing) is the key thing research must confirm.
- **Hardest technical problem:** anchoring drawings to page content so they survive scrolling (and ideally page reflow). Pinning to document coordinates is the v1 approach; DOM-element anchoring is a possible robustness upgrade.
- **Dev environment:** Apple M4 Max, macOS, 128GB RAM. Build tooling uses **Bun** (not npm) per the author's standing preference.
- **v1.0 shipped state:** ~3.6k LOC TS/TSX across content script, overlay/toolbar/popup entrypoints, and service worker; 201 commits over 12 days; regression safety via 3 headed-Playwright harnesses that drive the real built extension.

## Constraints

- **Tech stack**: Chrome Extension Manifest V3 (content scripts + service worker) — required target platform.
- **Tech stack**: Reuse `@excalidraw/excalidraw` for the canvas/aesthetic rather than rebuilding a drawing engine — fastest path to the Excalidraw feel and toolset.
- **Build tooling**: Use Bun for install/build/bundling — author preference; no npm.
- **Storage**: Local-first via IndexedDB; no backend in v1 — must work offline with no account.
- **Compatibility**: Chrome / Chromium first — other browsers explicitly deferred.
- **Performance**: The overlay must not noticeably degrade page scrolling/interaction; content-anchored drawings must track scroll smoothly.
- **Isolation**: Overlay must not be broken by or break the host page's CSS/JS (Shadow DOM or equivalent isolation expected).

## Key Decisions

<!-- Decisions that constrain future work. Add throughout project lifecycle. -->

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Reuse the Excalidraw engine (`@excalidraw/excalidraw`) instead of building a custom canvas | Fastest route to the exact Excalidraw toolset + hand-drawn aesthetic the author asked to "clone" | ✓ Validated in Phase 1 — Excalidraw 0.18.1 mounts in a transparent `chrome-extension://` iframe (NOT Shadow DOM); proven on permissive + strict-CSP GitHub, online + offline |
| Anchor drawings to the page document so they scroll with content | Core study value — annotations must stay next to the thing they annotate | ✓ Validated in Phase 3 (document-coordinate SCROLL_SYNC) and hardened in Phase 6 (canvas viewport lock + wheel forwarding) |
| Mode toggle: annotate (capture input) vs browse (click-through) | Keep the underlying page fully usable while notes remain visible | ⚠ Revisited — shipped in Phase 3, refined in Phase 5 (smart passthrough), then removed in Phase 6: a single always-on click-through annotate mode with derived capture replaced the toggle (MODE-06) |
| Local-first persistence in IndexedDB, keyed by normalized URL | No backend needed, works offline, reliable page matching, leaves room for future sync | ✓ Validated in Phase 2 — extension-origin Dexie DB, SPA re-key, sync-ready schema |
| v1 is on-page only; dashboard / export / search deferred to v2 | Ship the core annotate-and-persist loop fast before adding management UI | ✓ Held — v1.0 shipped on-page only in 12 days; dashboard/export/search remain v2 candidates |
| Build with Bun, Chrome MV3 only | Author tooling preference; single well-defined target platform | ✓ Validated — Bun + WXT toolchain held through all 6 phases with no escape hatches needed |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-07-06 after v1.0 milestone*
