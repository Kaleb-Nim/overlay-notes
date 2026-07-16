# Project Retrospective

*A living document updated after each milestone. Lessons feed forward into future planning.*

## Milestone: v1.0 — MVP

**Shipped:** 2026-07-06
**Phases:** 6 | **Plans:** 23 | **Tasks:** 36 | **Commits:** 201 (12 days)

### What Was Built

- Transparent Excalidraw overlay for any webpage via a `chrome-extension://` iframe (not Shadow DOM), with full toolset, self-hosted fonts, strict-CSP/offline survival, and overlay-scoped shortcuts.
- Extension-origin persistence (Dexie/IndexedDB) keyed by normalized URL with a sync-ready schema — autosave/auto-restore incl. SPA navigations, surviving host data clears and SW termination.
- Document-coordinate anchoring: sketches stay glued to their paragraphs through scroll/resize/zoom, culminating in a fully locked canvas viewport (Phase 6) so notes can never drift.
- The v1 management loop: action badge, popup (per-tab toggle, clear-with-confirm), validated end-to-end on arXiv/MDN/Wikipedia/Notion/GitHub.
- A mode-less UX: annotate/browse toggle (Phase 3) → smart passthrough (Phase 5) → single always-on click-through annotate with derived capture (Phase 6).

### What Worked

- Front-loading the riskiest unknown: Phase 1 was a de-risking spike for the iframe-vs-Shadow-DOM decision (excalidraw#7322); it settled the architecture before anything was built on it.
- Headed-Playwright validation harnesses driving the *real built extension* (persist-validate, anchor-mode-validate, smart-passthrough-validate) caught a BLOCKING runtime defect (URL_PUSH origin-guard mismatch) that unit-level checks would have missed, and became permanent regression gates.
- Message-triad discipline (typed message + validator + guard per channel in `components/messages.ts`) kept the content-script ↔ iframe ↔ SW surface auditable through two full contract rewrites.
- Wave-based plans with explicit gap-closure waves (Phase 3) turned verification BLOCKERs into scoped, committed follow-up plans instead of ad-hoc patching.

### What Was Inefficient

- The annotate/browse mode system was built (Phase 3), polished (Phase 5), then deleted (Phase 6) — roughly two phases of mode-toggle UI/plumbing were superseded within two weeks. Earlier UX spiking on "how does it feel to use?" might have reached the single-mode insight sooner.
- UAT/human-verify rows accumulated across phases (03/04/05) without a scheduled owner-pass, so 6 items had to be acknowledged as deferred at milestone close.
- Stale gitignored `.wxt/` types repeatedly produced phantom compile/LSP errors after merges (`bunx wxt prepare` fixes) — cost several debugging detours before being captured as a known pattern.

### Patterns Established

- iframe overlay + postMessage bridge as the extension's structural backbone (content script owns host listeners; heavy React app lives in the iframe).
- Every cross-boundary message ships as a triad: type constant, payload validator, origin guard.
- End-of-phase validation = a `.cjs` headed-Playwright harness against the built extension, plus a human-verify UAT checklist for the non-automatable rows.
- Derived state over stored state: capture is computed from Excalidraw tool/selection (`wantsCapture || grabLatch`), not tracked as a mode flag.

### Key Lessons

1. When embedding a large third-party React app in an extension, isolate in an iframe and prove CSP/offline/z-index behavior on real hostile sites *first* — the spike phase paid for itself immediately.
2. UX primitives (like a mode toggle) deserve an experiential spike before deep plumbing: the "right" design (always-on click-through with derived capture) only emerged from using the tool.
3. Not-automatable verification rows should be triaged the day they appear (owner + deadline), or they pile up as milestone-close overrides.

### Cost Observations

- Model mix: not instrumented this milestone.
- Sessions: not instrumented; 201 commits across 12 calendar days.
- Notable: 3 reusable Playwright harnesses now cover the regression surface, so future milestones start with an automated safety net.

---

## Cross-Milestone Trends

### Process Evolution

| Milestone | Sessions | Phases | Key Change |
|-----------|----------|--------|------------|
| v1.0 | n/a | 6 | Established spike-first de-risking, message-triad contracts, and headed-Playwright end-of-phase validation |

### Cumulative Quality

| Milestone | Tests | Coverage | Zero-Dep Additions |
|-----------|-------|----------|-------------------|
| v1.0 | 3 Playwright harnesses (24+ scenario rows) | n/a | postMessage bridge, URL normalizer (no new runtime deps beyond Dexie/Excalidraw/React) |

### Top Lessons (Verified Across Milestones)

1. De-risk the architecture-defining unknown in a dedicated first phase. (v1.0)
2. Validate against the real built artifact, not a simulation — it finds the integration bugs. (v1.0)
