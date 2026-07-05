---
phase: 06-seamless-always-on-annotate
plan: 01
subsystem: api
tags: [chrome-extension, messaging, postMessage, type-guards, playwright, mv3, diagnostics]

# Dependency graph
requires:
  - phase: 05
    provides: "Phase-5 smart-passthrough build (SET_MODE/REQUEST_MODE_TOGGLE contract + CAPTURE_INTENT + smart-passthrough-validate.cjs scaffolding)"
provides:
  - "06-FLAP-DIAGNOSIS.md: live Phase-5 SC1 pointerEvents flap timeline (auto,none,auto,none,auto — stuck 'auto'), naming RESEARCH Pitfall-1 mechanism 2 (unrepairable change-gate desync) and the Phase-6 SC1 regression reference"
  - "smart-passthrough-diagnose.cjs: temporary observational MV3 diagnostic harness (MutationObserver on the overlay iframe style attribute)"
  - "components/messages.ts single-mode contract: CAPTURE_STATE, GRAB_TOGGLE, RELEASE_GRAB, FORCE_IDLE, WHEEL_FORWARD, SELECT_ELEMENT, ELEMENT_BOUNDS (+ ELEMENT_BOUNDS_MAX=5000) with payload-validating/shape-only guards; mode vocabulary deleted"
affects: [06-02, 06-03, 06-04, 06-05, content.ts, OverlayApp.tsx, ToolbarApp.tsx, PopupApp.tsx, background.ts]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Message triad idiom (constant + interface + guard) extended: shape-only guards (GRAB_TOGGLE/RELEASE_GRAB/FORCE_IDLE) vs payload-validating guards (CAPTURE_STATE/WHEEL_FORWARD/SELECT_ELEMENT/ELEMENT_BOUNDS)"
    - "Array-cap + per-item validation guard (isElementBounds, ELEMENT_BOUNDS_MAX) as the V5/DoS control at a trust boundary"
    - "Observational (non-gating) validation harness: asserts nothing, always exits 0, records evidence via host-page MutationObserver"

key-files:
  created:
    - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs
    - .planning/phases/06-seamless-always-on-annotate/06-FLAP-DIAGNOSIS.md
  modified:
    - components/messages.ts

key-decisions:
  - "Diagnosis harness takes the built EXT path as argv[2] and does NOT self-build (mirrors sibling validate harnesses); the verify command owns the `bun run build` step"
  - "Artifact path resolved relative to __dirname (not CWD) so the harness is CWD-independent"
  - "Doc comments avoid literally naming the deleted SET_MODE/REQUEST_MODE_TOGGLE tokens so their grep count in messages.ts is 0 (acceptance criterion)"

patterns-established:
  - "Single-mode message contract: 'capturing' boolean replaces the annotate/browse mode union across the messaging layer"
  - "Deterministic-reassert framing: FORCE_IDLE/SELECT_ELEMENT documented as inbound sync-points that heal a desynced derived signal within one interaction (Pitfall 1)"

requirements-completed: [MODE-06, ANCH-03]

coverage:
  - id: D1
    description: "Wave-0 observational flap diagnosis capturing the live Phase-5 SC1 pointerEvents timeline before demolition, naming the RESEARCH Pitfall-1 mechanism and the Phase-6 SC1 regression reference"
    requirement: "MODE-06"
    verification:
      - kind: e2e
        ref: "PLAYWRIGHT_PATH=~/.claude/node_modules/playwright node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs <EXT> (RESULT_JSON emitted; timeline [auto,none,auto,none,auto]; mechanism 2; 06-FLAP-DIAGNOSIS.md non-empty)"
        status: pass
    human_judgment: false
  - id: D2
    description: "components/messages.ts rewritten to the single-mode contract (CAPTURE_STATE/GRAB_TOGGLE renames + RELEASE_GRAB/FORCE_IDLE/WHEEL_FORWARD/SELECT_ELEMENT/ELEMENT_BOUNDS new triads; mode vocabulary + passthrough field deleted)"
    requirement: "MODE-06"
    verification:
      - kind: other
        ref: "structural greps (CONTRACT_PRESENT; SET_MODE=0; REQUEST_MODE_TOGGLE=0; mode-union=0; ELEMENT_BOUNDS_MAX x4; bounds.length cap enforced)"
        status: pass
      - kind: unit
        ref: "bunx tsc --noEmit --strict --skipLibCheck --isolatedModules components/messages.ts (exit 0 — file typechecks clean standalone)"
        status: pass
    human_judgment: false

# Metrics
duration: 21min
completed: 2026-07-05
status: complete
---

# Phase 6 Plan 01: Phase Foundation — Flap Diagnosis + Single-Mode Message Contract Summary

**Captured the live Phase-5 SC1 pointerEvents flap as a stuck-'auto' timeline (RESEARCH Pitfall-1 mechanism 2) via a non-gating diagnostic harness, and rewrote `components/messages.ts` into the single-mode contract (CAPTURE_STATE/GRAB_TOGGLE + RELEASE_GRAB/FORCE_IDLE/WHEEL_FORWARD/SELECT_ELEMENT/ELEMENT_BOUNDS) with the mode/browse vocabulary deleted.**

## Performance

- **Duration:** ~21 min
- **Started:** 2026-07-05T13:36Z (worktree base)
- **Completed:** 2026-07-05T13:57Z
- **Tasks:** 2
- **Files modified:** 3 (2 created, 1 modified)

## Accomplishments
- Ran an instrumented, observational diagnosis against the UNMODIFIED Phase-5 build BEFORE any demolition. A host-page `MutationObserver` on the overlay iframe's `style` attribute recorded the transition timeline `[auto, none, auto, none, auto]` — it never settled to `'none'` in either idle→interact→idle round, the signature of RESEARCH Pitfall-1 **mechanism 2 (unrepairable one-shot change-gate desync)**. Written to `06-FLAP-DIAGNOSIS.md` with the SC1 regression reference.
- The diagnostic run is purely observational (asserts nothing, always exits 0) and touched no file under `components/` or `entrypoints/` — it can never wedge the phase.
- Rewrote `components/messages.ts` to the single-mode contract: renamed SET_MODE→`CAPTURE_STATE` (`{capturing:boolean}`) and REQUEST_MODE_TOGGLE→`GRAB_TOGGLE`; added `RELEASE_GRAB`, `FORCE_IDLE` (shape-only), `WHEEL_FORWARD` (`{dx,dy}`), `SELECT_ELEMENT` (`{id}`), and `ELEMENT_BOUNDS` (`{bounds[]}` with `ELEMENT_BOUNDS_MAX=5000` cap + per-item validation); deleted the `'annotate'|'browse'` union from `ReportStateMessage`, `isReportState`, and `TabStateView`.

## Task Commits

Each task was committed atomically:

1. **Task 1: Wave-0 instrumented flap diagnosis (non-blocking)** - `e5e2d46` (test)
2. **Task 2: Rewrite components/messages.ts into the single-mode contract** - `490c395` (feat)

_Plan metadata (SUMMARY) committed separately after this file._

## Files Created/Modified
- `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs` - Temporary observational MV3 diagnostic harness mirroring the validate scaffolding; MutationObserver-based pointerEvents timeline capture.
- `.planning/phases/06-seamless-always-on-annotate/06-FLAP-DIAGNOSIS.md` - The captured Phase-5 flap timeline, mechanism reading, and Phase-6 SC1 regression reference.
- `components/messages.ts` - Rewritten to the single-mode message contract every Wave-2 plan builds against.

## Decisions Made
- **Harness does not self-build.** It accepts the built `.output/chrome-mv3` path as `argv[2]` (matching the sibling `*-validate.cjs` harnesses); the plan's verify command owns the `bun run build` step. Cleaner mirror, avoids double-build.
- **Artifact path is `__dirname`-relative**, not CWD-relative, so the harness writes to the correct phase directory regardless of invocation CWD.
- **Doc comments do not literally spell the deleted tokens** (`SET_MODE`, `REQUEST_MODE_TOGGLE`) — worded as "the renamed capture-state broadcast" / "the renamed grab/release request" — so their `grep -c` in `messages.ts` is exactly 0 per the acceptance criteria. (The PLAN itself carries `planner-discipline-allow` markers for those tokens; the source file must not.)

## Deviations from Plan

None - plan executed exactly as written. (The diagnosis confirmed mechanism 2 live, matching the RESEARCH A1 assumption; no rebuild decision was gated on it per the plan's non-blocking design.)

## Issues Encountered
- After the first `messages.ts` pass, `grep -c "SET_MODE"` and `grep -c "REQUEST_MODE_TOGGLE"` each returned 1 (from my own explanatory doc comments referencing the deleted names). Reworded both comments to reach the required 0 count. Resolved before the Task 2 commit.

## Threat Model
- **T-06-01 (ELEMENT_BOUNDS payload flood, mitigate):** implemented — `ELEMENT_BOUNDS_MAX=5000` enforced in `isElementBounds` (`bounds.length > ELEMENT_BOUNDS_MAX` rejects) before any content-side caching.
- **T-06-02 / T-06-03 (spoofed/malformed WHEEL_FORWARD/ELEMENT_BOUNDS/SELECT_ELEMENT, mitigate):** the payload-validating guards land here; the `event.source === currentIframe.contentWindow` source gate is a Wave-2 (Plan 02) consumer responsibility, as specified.
- No new security surface beyond the plan's threat register. No packages installed (T-06-SC accept — no install surface).

## Next Phase Readiness
- The message contract is stable: all four Wave-2 plans (content.ts, OverlayApp.tsx, ToolbarApp.tsx/PopupApp.tsx, background.ts) can import the renamed/new constants and guards.
- **Expected/known:** whole-project `bun run compile` is intentionally RED until Wave-2 consumers migrate off the deleted `SET_MODE`/`REQUEST_MODE_TOGGLE`/`mode` names — this is the Wave-2/Wave-3 gate, not a regression. `messages.ts` typechecks clean standalone.
- `06-FLAP-DIAGNOSIS.md` is the SC1 before-state the Wave-2/3 validation must beat (idle must settle to `'none'` with no oscillation).

## Self-Check: PASSED

All created/modified files exist on disk and all task commits are present in git history:
- Files: `smart-passthrough-diagnose.cjs`, `06-FLAP-DIAGNOSIS.md`, `components/messages.ts`, `06-01-SUMMARY.md` — all FOUND.
- Commits: `e5e2d46` (Task 1), `490c395` (Task 2), `59e8943` (SUMMARY) — all FOUND.

---
*Phase: 06-seamless-always-on-annotate*
*Completed: 2026-07-05*
