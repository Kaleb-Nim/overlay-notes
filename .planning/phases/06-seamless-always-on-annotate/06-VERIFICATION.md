---
phase: 06-seamless-always-on-annotate
verified: 2026-07-06T20:00:00Z
status: passed
resolution: "Developer opted to FIX BOTH residuals (WR-04 + WR-07) rather than accept as tracked debt; fix landed as d79bd47 and the full headed matrix re-passed 15/15 (WR-04 no-flicker guard folded into capture-on-selection). Item 3 folded-todo deletion committed as 615c531. All three human_verification items resolved."
score: 5/5 must-haves verified
behavior_unverified: 0
overrides_applied: 0
human_verification:
  - test: "TOOL_HOTKEY-while-selected capture flicker (code review WR-04, phase-6-introduced)"
    expected: "Decide whether the same-tick auto->none->auto pointerEvents flicker (confirmed via MutationObserver trace) needs hardening now or can ship as-is."
    why_human: "Behaviorally confirmed non-blocking (self-corrects within the same tick, no dead-end, no dropped click) but is a real logic bug in the derived-capture enactor (lastWantsCaptureRef forced from the hotkey tool name instead of live appState) that could regress under different Excalidraw internal timing. Severity/priority judgment, not a pass/fail fact."
    resolution: "RESOLVED (fix commit d79bd47). Developer chose to harden now. OverlayApp TOOL_HOTKEY enactor now derives lastWantsCaptureRef from live Excalidraw appState (deriveWantsCapture(getAppState())) after setActiveTool, ORed with the freshly-armed tool — the posted intent always matches reality, no wrong CAPTURE_INTENT{false}. Regression guard folded into the capture-on-selection harness scenario (MutationObserver on the overlay iframe style attribute asserts no transient pointerEvents 'none' when a selection hotkey is pressed while an element is dblclick-selected): RED against the reverted build, GREEN post-fix (wr04Seen=[]), stable across repeated runs. Full matrix 15/15."
  - test: "ToolbarApp initial `capturing` state (code review WR-07, phase-6-introduced)"
    expected: "Decide whether to flip `useState(true)` to `useState(false)` in components/ToolbarApp.tsx (one-line fix) now or defer."
    why_human: "Confirmed by code reading: a fresh overlay is actually click-through (pointerEvents:'none', verified true) but the pill's initial React state defaults to `capturing=true`, so it first paints solid-green 'Annotate' until the OVERLAY_READY -> CAPTURE_STATE round trip lands. Purely cosmetic/transient (did not reproduce a visible mis-paint window with 15ms sampling starting ~1s post-toggle, consistent with a very a brief mismatch), but it is a real state-vs-reality contradiction at the exact moment (fresh overlay) the roadmap's 'always visually obvious' intent cares about most."
    resolution: "RESOLVED (fix commit d79bd47). Developer chose to fix now. ToolbarApp initial state flipped useState(true) -> useState(false) to match the D2 click-through-at-mount default; comment corrected. No wrong solid-green 'Annotate' flash before the first CAPTURE_STATE lands."
  - test: "Folded todo cleanup (.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md)"
    expected: "Plan 06-05's own <done> criterion says: 'on approval the folded todo is deleted.' 06-UAT.md records developer approval (2026-07-06) but the file still exists on disk uncommitted-for-deletion."
    why_human: "Bookkeeping only — the SC1/SC2/SC3 items the todo tracked are independently verified closed by the automated matrix + human UAT above. Not a functional gap; flagging so the phase-close cleanup step isn't silently skipped."
    resolution: "RESOLVED. Folded-todo deletion committed separately by the orchestrator as 615c531 (docs(06-05): commit folded SC1/SC2/SC3 todo deletion — UAT-approved closure)."
---

# Phase 6: Seamless Always-On Annotate — Verification Report

**Phase Goal:** The overlay has exactly one interaction mode — always-on click-through annotate — so the user can draw, click away, use and scroll the page, and draw again with zero mode toggling, and drawings never move independently of the page because the Excalidraw canvas can no longer pan or zoom on its own.
**Verified:** 2026-07-06T20:00:00Z
**Status:** passed (residuals resolved 2026-07-06 — see Resolution below)
**Re-verification:** No — initial verification

> **Resolution (2026-07-06):** The developer opted to **fix both** phase-6-introduced residuals
> (WR-04 + WR-07) rather than accept them as tracked debt. Both fixes landed in commit `d79bd47`,
> the full headed validation matrix re-passed **15/15** (the WR-04 no-flicker guard is now folded
> into the `capture-on-selection` scenario — RED against the reverted build, GREEN post-fix), and
> `bun run compile` + `bun run build` are green. The administrative item 3 (folded-todo deletion)
> was committed separately as `615c531`. All three `human_verification` items are resolved; status
> flips `human_needed` → `passed`.

## Methodology note

This verification did not stop at reading SUMMARY.md claims. For every must-have I: (1) grepped/read the actual source to confirm presence and wiring, (2) independently re-ran the phase's own Playwright validation harness (`smart-passthrough-validate.cjs`) in my own process against a build I produced myself (`bunx wxt prepare && bun run compile && bun run build`), reproducing **15/15 PASS** with the raw `<RESULT_JSON>` evidence below, and (3) for the two Critical/Warning findings in `06-REVIEW.md` that are plausibly phase-6-introduced (WR-04, WR-07), wrote throwaway Playwright repro scripts and drove the real built extension to observe the actual runtime behavior rather than accepting the review's static-analysis prediction at face value. That behavioral tracing downgraded WR-04 from what a naive code-trace would suggest ("desync persists," a potential SC3 dead-end) to a confirmed same-tick self-correcting flicker (traced via a MutationObserver on the overlay iframe's `style` attribute, mirroring the phase's own Plan-01 flap-diagnosis technique) — a real but non-blocking bug.

## Goal Achievement

### Observable Truths (mapped to ROADMAP Success Criteria)

| # | Truth (ROADMAP SC) | Status | Evidence |
|---|------|--------|----------|
| 1 | SC1 — scrolling (wheel/trackpad/keyboard/scrollbar) always scrolls the host page, never pans the canvas, in every overlay state | VERIFIED | `entrypoints/content.ts` WHEEL_FORWARD->rAF-accumulated `window.scrollBy({behavior:'instant'})`; `components/OverlayApp.tsx` capture-phase `onWheelCapture` always `preventDefault()`+`stopPropagation()`. Independently re-ran harness: `wheel-forward` (ink tracks scroll 1:1, pin error 0px), `midstroke-freeze`, `scroll-fidelity` (fidelity 1.0 on a forced `scroll-behavior:smooth` page) all PASS in my own process (see Probe Execution below). |
| 2 | SC2 — Excalidraw's own viewport controls fully disabled (no wheel/trackpad pan, no space-drag/hand-tool pan, no pinch/Ctrl+wheel zoom); scene offset driven only by content-script scroll sync, zoom locked | VERIFIED | Layer 1 (`onWheelCapture`, capture-phase, always intercepts before Excalidraw's bubble handler) + Layer 2 (`onChange` reassert guard, snaps scrollX/scrollY/zoom back via `updateScene(...NEVER)` within one rAF) + Layer 3 (`entrypoints/overlay/index.html` CSS `display:none` on `[data-testid="toolbar-hand"]`, `.zoom-actions`, `.scroll-back-to-content`, all confirmed present). `canvas-lock` scenario PASS in my own harness run (ink bbox size unchanged under Ctrl+wheel and keyboard zoom). |
| 3 | SC3 — mode toggle no longer exists anywhere (toolbar/popup/hotkey); overlay is always click-through annotate at rest; captures automatically exactly while a tool is active or an element is selected/edited | VERIFIED (1 non-blocking residual noted — see human-verify #1) | `grep -c SET_MODE/REQUEST_MODE_TOGGLE` = 0 across `messages.ts`, `content.ts`, `ToolbarApp.tsx`, `PopupApp.tsx`, `background.ts`. `fresh-clickthrough`, `capture-on-tool`, `capture-on-selection`, `hotkey-from-idle`, `hotkey-after-release-cycle`, `hotkey-while-capturing` all PASS in my own re-run. My own targeted repro of the TOOL_HOTKEY-while-selected path found a real same-tick `auto->none->auto` flicker (MutationObserver trace: `t=2348 none`, `t=2348 auto`) — self-correcting, no dropped click, no persistent dead-end observed across repeated runs. |
| 4 | SC4 — the seamless loop is dead-end free (draw -> click away/Escape -> use page -> scroll -> draw again, repeatedly); existing drawings always re-grabbable via a discoverable affordance; closes Phase-5's SC1/SC2/SC3 gaps | VERIFIED | `regrab-from-idle`, `dblclick-text` PASS in my own re-run (no dead-end: idle -> grab -> select -> release round-trips). Human UAT (`06-UAT.md`) explicitly exercised the full loop across 4 fix-cycles (scroll fidelity, idle hotkeys, hotkey-after-release, hotkey-while-capturing) with developer sign-off 2026-07-06 covering the exact "no visible-but-uneditable state" acceptance sentence. |
| 5 | SC5 — badge, popup, persistence, and overlay on/off keep working under the single-mode model | VERIFIED (1 cosmetic residual noted — see human-verify #2) | `components/PopupApp.tsx` renders exactly two controls (`st.mode`/`modeLabel` grep = 0); `entrypoints/background.ts` mode field fully removed (`mode:` grep = 0), badge/`hasNotes`/`overlayOn`/trust-gate logic unchanged (confirmed present via grep). Human UAT item 1 (MV3 popup) PASS. `ToolbarApp.tsx`'s initial `capturing` state defaults to `true` (contradicts the actual click-through-at-mount reality) — confirmed by reading the source; did not reproduce a visible mismatch window with 15ms sampling starting ~1s post-toggle, so real-world visibility is likely sub-100ms, but it is a genuine defect. |

**Score:** 5/5 truths verified (0 present-but-behavior-unverified). Two of the five carry a non-blocking, phase-6-introduced residual finding routed to human judgment below — they do not fail the truth.

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `components/messages.ts` | Single-mode message contract (CAPTURE_STATE, GRAB_TOGGLE, RELEASE_GRAB, FORCE_IDLE, WHEEL_FORWARD, SELECT_ELEMENT, ELEMENT_BOUNDS) | VERIFIED | All 7 constants + guards present; `SET_MODE`/`REQUEST_MODE_TOGGLE`/mode-union grep = 0; `ELEMENT_BOUNDS_MAX=5000` cap enforced in `isElementBounds`. |
| `entrypoints/content.ts` | Derived-capture machine (`wantsCapture`/`grabLatch`/`capturing()`/`applyCapture()`), wheel forwarding, dblclick-to-grab | VERIFIED | All symbols present and wired; `forceCapture`/`effectivePointerEvents`/`'annotate'`/`'browse'` grep = 0; `onMount` sets `pointerEvents='none'`. |
| `components/OverlayApp.tsx` | Three-layer viewport lock, ELEMENT_BOUNDS producer, SELECT_ELEMENT/FORCE_IDLE enactors | VERIFIED | `onWheelCapture`, `pointerDownRef`, `reassertPendingRef`, `getCommonBounds`, `isSelectElement`, `isForceIdle` all present and wired. |
| `entrypoints/overlay/index.html` | CSS-hidden pan/zoom affordances | VERIFIED | `[data-testid='toolbar-hand']`, `.zoom-actions`, `.scroll-back-to-content` all present with `display:none`. |
| `components/ToolbarApp.tsx` | 2-state green capture pill | VERIFIED (WR-07 noted) | `isCaptureState`, `GRAB_TOGGLE`, `Click-through` label, `aria-keyshortcuts` present; browse-grey/eye-glyph grep = 0. Initial `useState(true)` mismatches D2's actual mount-time reality — cosmetic, non-blocking, flagged for human decision. |
| `components/PopupApp.tsx` | Two controls only (overlay toggle + clear-with-confirm) | VERIFIED | `st.mode`/`modeLabel` grep = 0. |
| `entrypoints/background.ts` | Mode-free per-tab snapshot | VERIFIED | `mode:` grep = 0; badge/trust-gate calls unchanged. |
| `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` | Single-mode + canvas-lock validation matrix | VERIFIED | Independently re-executed by this verifier: **15/15 PASS**, `<RESULT_JSON>` present, `browse-unchanged` absent. |
| `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-diagnose.cjs` | Wave-0 flap diagnostic | VERIFIED | Present; produced `06-FLAP-DIAGNOSIS.md`. |
| `.planning/phases/06-seamless-always-on-annotate/06-FLAP-DIAGNOSIS.md` | Pre-demolition flap timeline | VERIFIED | Non-empty, documents mechanism-2 stuck-`'auto'` timeline and the SC1 regression reference. |
| `.planning/phases/06-seamless-always-on-annotate/06-UAT.md` | Human-verify record | VERIFIED | 3/3 human-verify rows PASS with explicit developer sign-off 2026-07-06, across 4 documented fix-cycles. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|-----|-----|--------|---------|
| `content.ts` | `messages.ts` contract | imports CAPTURE_INTENT/GRAB_TOGGLE/RELEASE_GRAB/WHEEL_FORWARD/ELEMENT_BOUNDS, posts CAPTURE_STATE/SELECT_ELEMENT/FORCE_IDLE | WIRED | Confirmed via grep + probe (all message round-trips exercised by the 15/15 matrix). |
| `content.ts` dblclick hit-test | `OverlayApp.tsx` ELEMENT_BOUNDS producer | `boundsCache` populated from `ELEMENT_BOUNDS` messages | WIRED | Confirmed: `capture-on-selection`/`regrab-from-idle`/`dblclick-text` scenarios all depend on and pass through this link. |
| `ToolbarApp.tsx` | `content.ts` | consumes CAPTURE_STATE, posts GRAB_TOGGLE | WIRED | Confirmed via grep + `hotkey-after-release-cycle`/`hotkey-while-capturing` scenarios which exercise the pill round-trip. |
| `PopupApp.tsx`/`background.ts` | `messages.ts` (mode field removed) | `TabStateView`/`ReportStateMessage` no longer carry `mode` | WIRED | Confirmed: `bun run compile` exits 0 project-wide (the Plan-01 deleted-symbol tripwire is resolved). |

### Data-Flow Trace (Level 4)

Not applicable in the traditional sense (no dashboard/list rendering real backend data) — the phase's "data flow" is the postMessage capture-derivation pipeline, which is covered above under Key Link Verification and confirmed behaviorally via the probe re-run (pointerEvents genuinely flips in response to real appState changes, not a hardcoded value).

### Probe Execution

Independently re-ran (not merely re-read) the phase's validation harness from a clean build produced in this verification session:

```
bunx wxt prepare && bun run compile && bun run build   # all exit 0
PLAYWRIGHT_PATH=$HOME/.claude/node_modules/playwright \
  node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all
```

| Probe / Scenario | Result |
|---|---|
| `fresh-clickthrough` (D2) | PASS |
| `idle-passthrough` (SC1) | PASS |
| `capture-on-tool` (SC2) | PASS |
| `capture-on-selection` (SC2/SC3) | PASS |
| `no-flip-mid-drag` | PASS |
| `regrab-from-idle` (SC3) | PASS |
| `shortcut-hint` | PASS |
| `wheel-forward` (ANCH-03/D1b) | PASS |
| `midstroke-freeze` (D1b) | PASS |
| `canvas-lock` (ANCH-03) | PASS |
| `scroll-fidelity` | PASS |
| `hotkey-from-idle` | PASS |
| `dblclick-text` | PASS |
| `hotkey-after-release-cycle` | PASS |
| `hotkey-while-capturing` | PASS |

**15/15 PASS** — `<RESULT_JSON>` and markdown matrix reproduced identically to `06-05-SUMMARY.md`'s claim (this verifier ran it independently, not trusting the SUMMARY).

Additionally ran two throwaway (not committed) repro scripts to behaviorally test the two review findings judged plausibly phase-6-introduced:
- **WR-04 repro** (dblclick-grab an existing drawing, then press `1`/selection-hotkey without touching anything else): confirmed a real `pointerEvents: auto -> none -> auto` transition via a live MutationObserver trace, occurring within the same millisecond — self-correcting, no dropped click, no persistent uneditable state observed across the run.
- **WR-07 repro** (sample the toolbar pill label + overlay pointerEvents at 15ms intervals starting ~1s after toggling the overlay on): did not catch a mismatch window at this sampling rate/start time — consistent with the mismatch being a sub-~100ms transient at mount, not an easily reproduced steady-state bug. The underlying code defect (`useState(true)` in `ToolbarApp.tsx`) is confirmed by direct reading regardless.

### Requirements Coverage

| Requirement | Source Plans | Description | Status | Evidence |
|---|---|---|---|---|
| MODE-06 | 01, 02, 03, 04, 05 | Single always-on annotate mode, no toggle, auto-capture, no dead-end | SATISFIED | Declared in all 5 plans; verified via code + 15/15 probe + human UAT sign-off. Two non-blocking residual findings (WR-04, WR-07) routed to human decision, do not block satisfaction. |
| ANCH-03 | 01, 02, 03, 05 (04 is UI-only, correctly omits it) | Canvas cannot pan/zoom independently; scroll/zoom driven only by host sync | SATISFIED | Three-layer lock verified in code + `wheel-forward`/`midstroke-freeze`/`canvas-lock`/`scroll-fidelity` all PASS. No residual findings in this specific domain. |

No orphaned requirements: `REQUIREMENTS.md`'s traceability table maps only MODE-06 and ANCH-03 to Phase 6, and both are declared across the phase's plans.

### Anti-Patterns Found

Scanned all 9 phase-modified files for `TBD|FIXME|XXX|TODO|HACK|PLACEHOLDER` and placeholder/stub phrasing: **none found.** No `console.log`-only implementations, no empty-return stubs.

Two logic defects were found (via `06-REVIEW.md` + this verifier's own behavioral confirmation), both **phase-6-introduced** (confirmed via `git log -S` blame — everything else in `06-REVIEW.md`'s Critical/Warning list, including CR-01 the SPA pushState isolated-world defect and WR-01/02/03/05/06, pre-dates Phase 6 by `git blame`: CR-01/WR-01/WR-02 are Phase 2, WR-03 is Phase 5, WR-05/WR-06 are Phase 4 — none touched by any of Plans 01-05):

| File | Issue | Severity | Impact |
|---|---|---|---|
| `components/OverlayApp.tsx:729-751` | TOOL_HOTKEY enactor forces `lastWantsCaptureRef` from the tool name alone, ignoring live `selectedElementIds`; produces a same-tick self-correcting `auto->none->auto` flicker when a hotkey mapping to `'selection'` is pressed while an element is already selected via the non-focus-stealing dblclick-grab path | Warning (behaviorally confirmed non-blocking) | No dropped clicks or persistent dead-end observed; still a latent fragility (relies on a following onChange firing to self-correct) — reviewer's fix (derive from live appState instead of the tool name) is a sound hardening, routed to human decision on priority. |
| `components/ToolbarApp.tsx:38` | `useState(true)` initial `capturing` state contradicts the actual D2 click-through-at-mount default | Warning (cosmetic) | Pill briefly shows "Annotate" solid-green on fresh overlay before the CAPTURE_STATE round-trip lands; did not reproduce a visible window at 15ms/1s-post-toggle sampling, likely sub-100ms; one-line fix (`useState(false)`) available. |

Pre-existing/out-of-scope note (not a phase-6 gap, surfaced for completeness): `06-REVIEW.md`'s CR-01 (isolated-world `history.pushState` monkeypatch cannot see main-world SPA navigations) is real and independently confirmed by this verifier (`entrypoints/content.ts` has no `world: 'main'` on `defineContentScript`, and the monkeypatch traces to Phase-2 commit `1a2befb`). It predates Phase 6 entirely and is already tracked in `.planning/STATE.md` as an open Phase-4 UAT item ("real-SPA badge re-key"). It is unrelated to MODE-06/ANCH-03 and is not counted as a Phase-6 gap, though the human UAT's item-2 PASS ("real-SPA re-key... reappears, no leak") may be a false-positive given the platform-semantics argument in `06-REVIEW.md` — worth a note to the developer, not a re-verification blocker for this phase.

### Human Verification Required

#### 1. TOOL_HOTKEY-while-selected capture flicker (WR-04, phase-6-introduced) — RESOLVED (d79bd47)

**Test:** Grab an existing drawing via double-click (keeps keyboard focus on the host document), then press `1` or `v` (both map to the Selection tool) without clicking anywhere else.
**Expected:** Decide whether the confirmed same-tick `pointerEvents: auto->none->auto` flicker (traced via MutationObserver, not merely inferred) needs the reviewer's proposed hardening (derive `lastWantsCaptureRef` from live `appState.selectedElementIds` instead of the pressed tool's name) before shipping, or is acceptable as transient/self-correcting.
**Why human:** This verifier confirmed the flicker is real but self-corrects within the same tick with no observed dropped click or stuck state — a severity/priority call, not a pass/fail fact.
**Resolution (2026-07-06, developer chose to fix now):** `components/OverlayApp.tsx` TOOL_HOTKEY enactor now derives `lastWantsCaptureRef` from the live Excalidraw `appState` (`deriveWantsCapture(apiRef.current.getAppState())`) after `setActiveTool`, ORed with the freshly-armed tool — so a selection hotkey pressed while an element is selected posts the correct `CAPTURE_INTENT{true}`, not the wrong `{false}`. The flicker is now guarded automatically: the WR-04 assertion is folded into the `capture-on-selection` harness scenario (MutationObserver on the overlay iframe `style` attribute asserts NO transient `'none'`). Verified **RED** against a temporarily-reverted build (`wr04TransientNone=true`), **GREEN** post-fix (`wr04Seen=[]`, no style writes), stable across repeated runs. Full matrix **15/15 PASS**. Commit `d79bd47`.

#### 2. ToolbarApp initial `capturing` state (WR-07, phase-6-introduced) — RESOLVED (d79bd47)

**Test:** Load a fresh overlay and observe the toolbar pill's very first paint.
**Expected:** Decide whether to change `useState(true)` to `useState(false)` in `components/ToolbarApp.tsx` (matching the actual D2 click-through-at-mount default) now or defer as low-priority cosmetic debt.
**Why human:** Confirmed as a real code defect by direct reading; this verifier's 15ms-interval sampling (starting ~1s post-toggle) did not catch a visible mismatch window, so real-world impact is likely a sub-100ms flash — a priority call for the developer.
**Resolution (2026-07-06, developer chose to fix now):** `components/ToolbarApp.tsx` initial state flipped `useState(true)` → `useState(false)` to match the D2 click-through-at-mount default; the stale comment was corrected. The pill no longer first-paints a wrong solid-green "Annotate" before the `OVERLAY_READY → CAPTURE_STATE` round trip lands. Commit `d79bd47`.

#### 3. Folded todo cleanup — RESOLVED (615c531)

**Test:** Check whether `.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md` should be deleted now that `06-UAT.md` records developer approval (2026-07-06).
**Expected:** Per Plan 06-05's own `<done>` criterion, the folded todo is deleted on approval. It still exists on disk.
**Why human:** Pure bookkeeping — the SC1/SC2/SC3 items it tracked are independently verified closed above — but the deletion step wasn't executed, and per the write-guard for this verification session, this verifier must not modify files other than this report.
**Resolution (2026-07-06):** The folded-todo deletion was committed separately by the orchestrator as `615c531` (`docs(06-05): commit folded SC1/SC2/SC3 todo deletion — UAT-approved closure`).

### Gaps Summary

No must-have truth FAILED. All 5 ROADMAP success criteria for Phase 6 are observably true in the codebase, independently confirmed via direct source inspection, a from-scratch build + independent re-run of the phase's own 15-scenario Playwright validation matrix (15/15 PASS), and targeted behavioral repro scripts for the two review findings judged plausibly phase-6-introduced. Neither of those two findings (WR-04, WR-07) rises to a blocking defect under behavioral testing — both are confirmed non-blocking (self-correcting flicker; cosmetic mount-time mismatch) — but they are genuine, phase-6-introduced code defects that deserve an explicit human decision on whether to fix now or accept as tracked debt, which is why this report resolves to `human_needed` rather than a bare `passed`. A third, purely administrative item (folded-todo deletion) is also flagged.

---

_Verified: 2026-07-06T20:00:00Z_
_Verifier: Claude (gsd-verifier)_
