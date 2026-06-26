---
phase: 03-anchoring-mode-toggle
verified: 2026-06-27T00:00:00Z
status: gaps_found
score: 2/4 must-haves verified
behavior_unverified: 1
overrides_applied: 0
gaps:
  - truth: "User can switch between annotate mode and browse mode via a toolbar control AND a keyboard shortcut (ROADMAP SC-3 / MODE-01)"
    status: failed
    reason: "Only the keyboard shortcut (Alt+Shift+E) exists. The mode-indicator badge in OverlayApp.tsx has pointerEvents:'none', aria-hidden='true', and no onClick handler — it is explicitly non-interactive by design ('the badge is not the toggle button', per 03-02 plan). No clickable toolbar control exists anywhere in the codebase. The 'toolbar control' half of MODE-01 and ROADMAP SC-3 was never built. Phase 4 success criteria cover PERSIST-03/04 only — this gap is not deferred."
    artifacts:
      - path: "components/OverlayApp.tsx"
        issue: "The mode badge (lines 403-432) has pointerEvents:'none', aria-hidden='true', and no event handler. It is a display-only indicator, not a toggle control."
      - path: "entrypoints/content.ts"
        issue: "Mode switching is only wired to the capture-phase keydown onModeKeydown (Alt+Shift+E). No message path or programmatic surface exists for a toolbar button to call setMode()."
    missing:
      - "A clickable toolbar control inside the overlay iframe that lets the user switch modes without a keyboard shortcut (e.g. a button with onClick -> postMessage to parent -> setMode)"
      - "The badge must either become interactive (role=button, tabIndex, pointerEvents:auto on badge, onClick) or a separate toolbar button must be added alongside it"
behavior_unverified_items:
  - truth: "Scrolling with notes present stays smooth with no noticeable jank and does not degrade the host page's performance (ROADMAP SC-2 / ANCH-02)"
    test: "Load the unpacked .output/chrome-mv3 in Chrome on a real content-heavy page. Draw annotations. Scroll at normal speed with the overlay on."
    expected: "Scrolling feels native and smooth at all speeds; the host page scroll itself is not slowed by the overlay"
    why_human: "The harness measures longTaskCount === 0 during a scripted scroll (coarse proxy), and the mechanism (passive listeners + rAF coalescer + CaptureUpdateAction.NEVER) is statically correct. But 'no noticeable jank' is a perceptual property that automated test counts cannot fully capture. The 03-03 coverage entry marks this human_judgment:true and queued the human-check; it was not performed."
human_verification:
  - test: "End-of-phase visual confirmation (from 03-03 queued human-check)"
    expected: "1. Draw a sketch beside a paragraph, scroll — sketch stays beside that paragraph, no lag/jank, tracks at Ctrl+/Ctrl- zoom. 2. Press Alt+Shift+E: indicator changes annotate->browse, clicks/text/scroll pass through overlay, drawings stay visible. Alt+Shift+E returns to annotate. 3. Indicator is unmistakable in BOTH modes."
    why_human: "Runtime visual and UX quality confirmation. The E2E harness settles automated aspects; this confirms perceptual smoothness and overall UX."
  - test: "Phase-2 persistence regression check after Phase-3 OverlayApp.tsx modifications"
    expected: "Draw annotations, toggle overlay off and on (or close/reopen tab) — annotations restore correctly. On a SPA, navigating to a different URL and back restores the correct note per URL."
    why_human: "Phase 3 modified OverlayApp.tsx: added SCROLL_SYNC/SET_MODE branches to the onMessage listener and added lastScrollRef re-prime inside handleKeyChange. Static analysis shows the persistence path is intact. No dedicated live regression run has been performed since the Phase-3 changes."
  - test: "Perceptual scroll smoothness (ANCH-02 perceptual confirmation)"
    expected: "Scrolling with overlay on is indistinguishable from (or at most marginally different from) scrolling with overlay off. No visible stuttering or frame drops."
    why_human: "longTaskCount === 0 in the harness is a coarse proxy. The 03-03 plan's own coverage entry marks ANCH-02 human_judgment:true."
---

# Phase 3: Anchoring & Mode Toggle — Verification Report

**Phase Goal:** Drawings stay pinned to the page content as it scrolls, and the user can cleanly switch between annotating the page and browsing through it.
**Verified:** 2026-06-27
**Status:** gaps_found
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths (from ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC-1 | A sketch placed next to a paragraph stays beside that paragraph as the user scrolls, resizes the window, or zooms the browser (ANCH-01) | VERIFIED | Static: rAF-coalesced SCROLL_SYNC from content.ts; negated-offset updateScene with CaptureUpdateAction.NEVER in OverlayApp.tsx; lastScrollRef re-prime after restore in handleKeyChange. E2E: harness `pinnedToContent:true`, `actualViewportDeltaY ~= -scrollY` within 22px at 80/100/150% zoom (`allZoomsPinned:true`). |
| SC-2 | Scrolling with notes present stays smooth with no noticeable jank and does not degrade the host page's performance (ANCH-02) | PRESENT_BEHAVIOR_UNVERIFIED | Mechanism verified: passive listeners at content.ts:267-268; rAF coalescer at lines 131-142; read-only window.scrollX/Y; CaptureUpdateAction.NEVER. Harness shows `longTaskCount:0` (coarse proxy). Perceptual smoothness is a human judgment not yet exercised — see Human Verification. |
| SC-3 | User can switch between annotate mode and browse mode via a toolbar control AND a keyboard shortcut, and the current mode is always visually obvious (MODE-01 + MODE-02) | FAILED | Keyboard shortcut (Alt+Shift+E): VERIFIED — onModeKeydown at content.ts:180-186, capture-phase (true flag, line 269), E2E harness `modeFlipped:true`, `hostBubbleSawCombo:0`. Mode indicator (MODE-02): VERIFIED — badge at OverlayApp.tsx:403-432, distinct color/glyph/text, E2E `distinct:true`. TOOLBAR CONTROL: MISSING — badge has pointerEvents:'none', aria-hidden='true', no onClick. The 03-02 plan explicitly: "the badge is not the toggle button." |
| SC-4 | In browse mode, saved drawings stay visible while all clicks, scrolling, and text selection pass through to the underlying page, including on shortcut-heavy sites (MODE-03) | VERIFIED | E2E harness on Gmail + Notion: `clickPassedThrough:true`, `wheelPassedThrough:true` (scrollAfter:720), `textSelectionPassedThrough:true`, `drawingsStillVisible:true`, `landmine1_wheelPassThroughFAILED:false`. Landmine-1 settled PASS. |

**Score:** 2/4 truths verified (1 present-but-behavior-unverified, 1 FAILED — BLOCKER)

---

### Critical Finding: MODE-01 Toolbar Control Missing (BLOCKER)

ROADMAP Success Criterion 3 and REQUIREMENTS.md MODE-01 both state that mode switching requires **two mechanisms**: a toolbar control AND a keyboard shortcut. The conjunction is explicit and unambiguous.

What was built:
- **Alt+Shift+E keyboard shortcut**: VERIFIED in `entrypoints/content.ts` (`onModeKeydown`, capture-phase, toggles `mode`/`pointerEvents`/`SET_MODE`).
- **Mode indicator badge**: VERIFIED as a MODE-02 satisfier — always-visible, visually distinct 'Annotate'/'Browse' badge inside the overlay iframe.
- **Toolbar control (interactive button)**: NOT BUILT. The badge has `pointerEvents:'none'` and `aria-hidden="true"` with no event handler. The 03-02 plan's own task 2 explicitly says "The badge is not the toggle button" and "The browse->annotate return path is the content-script keyboard shortcut."

The 03-01 plan's must_have truths scope MODE-01 entirely to the keyboard shortcut, silently omitting the toolbar-control half of the requirement. The plan itself deviated from the requirement before the code was written. Phase 4 covers PERSIST-03/04 — the toolbar control is not deferred.

**Impact**: A user without access to keyboard shortcuts has no way to switch between annotate and browse mode.

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `components/messages.ts` | SCROLL_SYNC + SET_MODE triads with payload-validating guards | VERIFIED | SCROLL_SYNC: const + ScrollSyncMessage interface + isScrollSync (validates typeof x/y === 'number'). SET_MODE: const + SetModeMessage + isSetMode (validates mode literal). Existing TOGGLE_OVERLAY + URL_PUSH triads untouched. |
| `entrypoints/content.ts` | Passive scroll/resize listeners + rAF-coalesced SCROLL_SYNC sender; mode state + pointerEvents flip + SET_MODE sender; capture-phase hotkey; overlay-off teardown | VERIFIED | { passive: true } at lines 267-268; rAF coalescer at 131-142; setMode at 159-171; onModeKeydown at 180-186; teardown (removeEventListener x3 + cancelAnimationFrame) at 230-233. |
| `components/OverlayApp.tsx` | SCROLL_SYNC -> updateScene (negated offset, NEVER); SET_MODE -> mode indicator; re-prime after restore; source-validated message listener | VERIFIED | isScrollSync branch at line 331: scrollX:-x, scrollY:-y with CaptureUpdateAction.NEVER. isSetMode at line 344 drives useState mode mirror. lastScrollRef re-prime in handleKeyChange at lines 263-269. Guards on event.source === window.parent (WR-02). Documented deviation: uses source check not origin check — empirically necessary, security posture intact. |
| `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` | Playwright harness for anchor pin, browse pass-through, hotkey no-collision, zoom, indicator | VERIFIED | File exists; node -c passes; 7 scenario functions implemented; RESULT_JSON emitted; loads via --load-extension. All 9 matrix rows reported PASS in 03-03 run. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `entrypoints/content.ts` | iframe contentWindow | postMessage('*') of SCROLL_SYNC | VERIFIED | Line 138: `{ type: SCROLL_SYNC, x, y } satisfies ScrollSyncMessage, '*'` |
| `entrypoints/content.ts` | iframe.style.pointerEvents | setMode() | VERIFIED | Line 162: `pointerEvents = next === 'annotate' ? 'auto' : 'none'` |
| `entrypoints/content.ts` | components/messages.ts | import SCROLL_SYNC / SET_MODE constants | VERIFIED | Lines 3-9 imports |
| `components/OverlayApp.tsx` | @excalidraw/excalidraw | updateScene appState scrollX/scrollY with CaptureUpdateAction.NEVER | VERIFIED | Lines 331-337 SCROLL_SYNC branch; lines 263-269 re-prime |
| `components/OverlayApp.tsx` | components/messages.ts | isScrollSync / isSetMode guards | VERIFIED | Lines 331, 344 |
| `components/OverlayApp.tsx` | SET_MODE indicator | React useState mode mirror -> badge | VERIFIED | useState at line 91; badge at lines 403-432 |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|--------------|--------|-------------------|--------|
| `OverlayApp.tsx` badge | `mode` state | `setMode(event.data.mode)` on SET_MODE | Yes — real content-script postMessage | FLOWING |
| `OverlayApp.tsx` scene | scrollX/scrollY appState | `updateScene({ scrollX:-x, scrollY:-y })` on SCROLL_SYNC | Yes — real window.scrollX/scrollY from host | FLOWING |
| `OverlayApp.tsx` re-prime | `lastScrollRef.current` | Updated on SCROLL_SYNC; re-applied in handleKeyChange | Yes — latest real scroll offset | FLOWING |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Anchor pin-correctness | anchor scenario in harness (E2E run in 03-03) | pinnedToContent:true, actualViewportDeltaY within 22px of -scrollY | PASS |
| Anchor no-jank (long-task proxy) | anchor longTaskCount | longTaskCount:0 during scripted scroll | PASS (human verification for perceptual smoothness still needed) |
| Browse pass-through on Gmail | browse-gmail scenario | clickPassedThrough:true, wheelPassedThrough:true (scrollAfter:720), textSelectionPassedThrough:true, drawingsStillVisible:true | PASS |
| Browse pass-through on Notion | browse-notion scenario | All four pass-through assertions true; landmine1_wheelPassThroughFAILED:false | PASS |
| Mode-hotkey no-collision Gmail | mode-hotkey-gmail scenario | modeFlipped:true, hostBubbleSawCombo:0, noHostCollision:true | PASS |
| Mode-hotkey no-collision Notion | mode-hotkey-notion scenario | modeFlipped:true, hostBubbleSawCombo:0, noHostCollision:true | PASS |
| Zoom anchor 80/100/150% | zoom-anchor scenario | allZoomsPinned:true — all three zoom levels delta-match within tolerance | PASS |
| Mode indicator distinct | mode-indicator scenario | distinct:true — 'Annotate' only in annotate, 'Browse' only in browse | PASS |

### Requirements Coverage

| Requirement | Source Plans | Description | Status | Evidence |
|-------------|-------------|-------------|--------|----------|
| ANCH-01 | 03-01, 03-02, 03-03 | Drawings anchored to document coordinates | VERIFIED | Static + E2E harness pinnedToContent:true at 80/100/150% zoom |
| ANCH-02 | 03-01, 03-02, 03-03 | Smooth anchoring; no jank; no host perf degradation | PRESENT_BEHAVIOR_UNVERIFIED | Mechanism verified; longTaskCount:0 in harness; perceptual smoothness requires human |
| MODE-01 | 03-01, 03-03 | Switch modes via toolbar control AND keyboard shortcut | FAILED (BLOCKER) | Keyboard shortcut verified; toolbar control NOT BUILT |
| MODE-02 | 03-02, 03-03 | Mode always visually obvious | VERIFIED | Badge shows distinct text/color/glyph; E2E distinct:true |
| MODE-03 | 03-01, 03-02, 03-03 | Browse mode: drawings visible, all input passes through | VERIFIED | E2E harness on Gmail + Notion; all four assertions pass; Landmine-1 PASS |

All five Phase-3 requirements appear in at least one PLAN's requirements field. None orphaned.

### Anti-Patterns Found

| File | Pattern | Severity | Notes |
|------|---------|----------|-------|
| All three modified files | No TBD/FIXME/XXX markers | None | Clean |
| `entrypoints/content.ts` | targetOrigin:'*' on postMessage | WARNING (accepted) | Documented WR-01 empirical deviation: Chromium drops pinned extension-origin for this cross-process iframe. Receiver guards on event.source === window.parent + shape guards. Documented in 03-01 and 03-02 Deviations. |

No stub patterns, no hardcoded empty data in render paths, no unreferenced debt markers.

### Human Verification Required

#### 1. End-of-Phase Visual Confirmation (queued from 03-03 plan Task 2)

**Test:** Load the unpacked `.output/chrome-mv3` extension in Chrome on a real content-heavy page.

**Expected:**
1. Draw a sketch beside a paragraph, then scroll — the sketch stays beside that paragraph with no bothersome lag or jank, and tracks at Ctrl+/Ctrl- zoom.
2. Press Alt+Shift+E to enter browse mode: indicator changes from 'Annotate' (green, pencil) to 'Browse' (grey, eye); clicking links works, text is selectable, scrolling works through the overlay, drawings remain visible. Alt+Shift+E returns to annotate.
3. The mode indicator is unmistakable in BOTH modes.

**Why human:** Visual UX quality and perceptual smoothness cannot be verified programmatically. The E2E harness proves correctness; this confirms the experience.

#### 2. Perceptual Scroll Smoothness (ANCH-02)

**Test:** Scroll a content-heavy page with annotations present at various speeds. Toggle overlay off and compare.

**Expected:** Scroll with overlay on is indistinguishable from (or at most marginally different from) scroll with overlay off. No visible stuttering or frame drops.

**Why human:** `longTaskCount === 0` is a coarse automated proxy. The 03-03 coverage entry marks ANCH-02 `human_judgment:true`.

#### 3. Phase-2 Persistence Regression Check

**Test:** Draw annotations, wait ~1 second. Toggle overlay off and back on (or close/reopen tab). Verify annotations restore. On a SPA, navigate to a different URL and back; verify correct notes restore per URL.

**Expected:** All Phase-2 persistence behaviors intact after Phase-3 modifications to `OverlayApp.tsx`.

**Why human:** Phase 3 added SCROLL_SYNC/SET_MODE branches to the same onMessage listener and added lastScrollRef re-prime inside handleKeyChange. Static analysis shows persistence path intact (SCROLL_SYNC and SET_MODE branches return early; re-prime is appState-only with NEVER; scroll never written to DB). No dedicated live regression run has been performed post-Phase-3.

---

## Gaps Summary

**One BLOCKER gap preventing full goal achievement:**

**Toolbar control for mode switching (MODE-01, ROADMAP SC-3):**

ROADMAP Success Criterion 3 requires the user can switch modes "via a toolbar control and a keyboard shortcut." The keyboard shortcut is fully implemented and verified. The clickable toolbar control was never built.

The mode badge exists as a display-only indicator (correct for MODE-02) but is explicitly non-interactive. The 03-02 plan says "The badge is not the toggle button" and "The browse->annotate return path is the content-script keyboard shortcut." The 03-01 plan's must_have truths silently scope MODE-01 to just the hotkey. Phase 4 does not address this.

A user without keyboard access (or who does not know the shortcut) has no way to switch modes.

**To close this gap:** add a clickable mode-toggle control. Options:
- Make the badge interactive: add `role="button"`, `tabIndex={0}`, remove `aria-hidden`, set `pointerEvents:'auto'` on the badge div (not the full iframe), and on click post a toggle-mode message to `window.parent`; the content script registers a handler for it and calls `setMode()`.
- Add a small standalone toolbar button alongside the badge.

---

*Verified: 2026-06-27*
*Verifier: Claude (gsd-verifier)*

---

## Orchestrator Playwright Verification (post-verify, 2026-06-27)

Ran the project `chrome-extension-dev` Playwright harness + a focused A/B/C repro against the real built `.output/chrome-mv3` (extId `lomljflijhfjengbkgemfbfipkcbbpfd`) to resolve the queued human_verification items:

- **Phase-2 persistence regression — PASS.** `persist-validate.cjs`: saveRestore PASS, extensionOriginDb PASS, swSurvival PASS, spaReKey PASS, 0 console errors. Phase-3's `OverlayApp.tsx` restore-path change did NOT regress Phase-2 persistence. → resolves the persistence-regression human-check item.
- **Anchor (ANCH-01) — PASS.** Drawing moved exactly −236px against a +236px scroll (`pinnedToContent:true`); zoom 80/100/150% all pinned (wave-3 harness).
- **No-jank (ANCH-02) — `longTaskCount:0`** proxy; subjective smoothness still warrants a brief human glance.
- **Mode indicator (MODE-02) — PASS.** Distinct annotate/browse badge (wave-3 harness).
- **Browse pass-through (MODE-03) — PASS.** Gmail + Notion click/wheel/text-selection pass-through; Landmine-1 settled (wave-3 harness).
- **MODE-01 toggle — FAIL (empirically confirms the blocker AND code-review CR-01).** A/B/C repro: the real `Alt+Shift+E` flips mode with HOST focus (`auto→none`) but is DEAD once the Excalidraw canvas has focus after drawing (`auto→auto`, `activeElement:iframe`); a synthetic host `dispatchEvent` flips it (`auto→none`) — exactly how the harness masked it. With no clickable control, a user who has drawn is stuck in annotate mode. → CR-01 + MODE-01 must be closed together: forward the combo from inside the iframe (`REQUEST_MODE_TOGGLE` → content-script `setMode`), and expose a clickable control that posts the same message.
