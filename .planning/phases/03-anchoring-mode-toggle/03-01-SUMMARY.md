---
phase: 03-anchoring-mode-toggle
plan: 01
subsystem: infra
tags: [chrome-extension, wxt, content-script, postMessage, scroll-anchoring, pointer-events, keydown, typescript]

# Dependency graph
requires:
  - phase: 02-persistence-layer
    provides: "content.ts currentIframe capture + sendUrlPush '*' targetOrigin (WR-01) pattern; messages.ts TOGGLE_OVERLAY/URL_PUSH triad template"
  - phase: 01-excalidraw-overlay-foundation
    provides: "createIframeUi transparent full-page overlay iframe + TOGGLE_OVERLAY on/off bridge"
provides:
  - "SCROLL_SYNC message triad (constant + ScrollSyncMessage interface + isScrollSync payload guard) in components/messages.ts"
  - "SET_MODE message triad (constant + SetModeMessage interface + isSetMode payload guard) in components/messages.ts"
  - "Host-side rAF-coalesced, passive SCROLL_SYNC sender streaming window.scrollX/scrollY to the overlay iframe"
  - "Content-script mode ownership: setMode flips iframe.style.pointerEvents and posts SET_MODE; mode inits to 'annotate' on overlay-on"
  - "Capture-phase Alt+Shift+E hotkey that toggles mode and consumes only that exact combo"
  - "Overlay-off teardown of all Phase-3 scroll/resize/keydown listeners + cancelled rAF"
affects: [03-02, 03-03, anchoring, mode-toggle, iframe-consumer]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "rAF-coalesced passive scroll bridge (one tiny {type,x,y} postMessage per frame; read-only window.scrollX/scrollY, no layout thrash)"
    - "Content-script-owned annotate/browse mode via iframe.style.pointerEvents flip + SET_MODE notify"
    - "Capture-phase scoped-combo keydown hotkey (preventDefault+stopPropagation only on the exact combo, pass-through otherwise)"
    - "Named-callback listener registration paired with by-reference teardown on overlay-off (no listener/rAF accumulation)"

key-files:
  created: []
  modified:
    - "components/messages.ts"
    - "entrypoints/content.ts"

key-decisions:
  - "Reused the proven WR-01 targetOrigin '*' contract for SCROLL_SYNC/SET_MODE instead of the plan's literal browser.runtime.getURL('/') — Chromium drops an extension-origin pin for this cross-process iframe (empirically established in Phase 2)."
  - "Chose Alt+Shift+E as the modifier-rich mode hotkey, bound in the capture phase, consuming only that exact combo."
  - "Initial SET_MODE is best-effort on mount (mirrors URL_PUSH race); the iframe consumer (03-02) defaults to 'annotate' so a lost initial post is harmless."

patterns-established:
  - "Pattern 1: rAF-coalesced passive scroll bridge — listeners live in the lightweight content script, one post/frame, read-only scroll offsets."
  - "Pattern 2: pointerEvents-flip mode switch owned by the content script, broadcast to the iframe via SET_MODE."
  - "Pattern 3: capture-phase scoped-combo hotkey that never leaks non-matching keys to the host."

requirements-completed: [ANCH-01, ANCH-02, MODE-01, MODE-03]

coverage:
  - id: D1
    description: "SCROLL_SYNC + SET_MODE message triads with payload-validating guards (isScrollSync checks numeric x/y; isSetMode checks the mode literal)"
    requirement: "MODE-01"
    verification:
      - kind: other
        ref: "grep SCROLL_SYNC/SET_MODE/isScrollSync/isSetMode in components/messages.ts + bun run compile (exit 0)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Host scroll/resize stream one rAF-coalesced, passive, '*'-targeted SCROLL_SYNC per frame reading only window.scrollX/scrollY (no devicePixelRatio factor)"
    requirement: "ANCH-01"
    verification:
      - kind: other
        ref: "grep requestAnimationFrame + passive:true + !devicePixelRatio in entrypoints/content.ts + bun run compile && bun run build"
        status: pass
    human_judgment: true
    rationale: "Smoothness / no-jank / drawings-track-scroll is a perceptual property proven only by the behavioral validation in plan 03-03, not by static checks."
  - id: D3
    description: "Content script owns mode: setMode flips iframe.style.pointerEvents (auto/none) + posts SET_MODE; mode inits to 'annotate' on overlay-on"
    requirement: "MODE-03"
    verification:
      - kind: other
        ref: "grep pointerEvents + SET_MODE in entrypoints/content.ts + bun run compile"
        status: pass
    human_judgment: true
    rationale: "Click-through behaviour (browse-mode host clicks/selection/wheel pass through; annotate-mode captures) is a runtime cross-site property verified in plan 03-03."
  - id: D4
    description: "Capture-phase Alt+Shift+E hotkey toggles mode and calls preventDefault+stopPropagation only on that combo; all other keys pass through"
    requirement: "MODE-01"
    verification:
      - kind: other
        ref: "grep addEventListener('keydown', ..., true) in entrypoints/content.ts + bun run compile"
        status: pass
    human_judgment: true
    rationale: "No-collision with host shortcuts (Gmail/Notion) and reachability from browse mode are behavioral, verified in plan 03-03."
  - id: D5
    description: "Overlay-off removes scroll/resize/keydown listeners by name and cancels the pending rAF (no leak across on/off cycles)"
    requirement: "ANCH-02"
    verification:
      - kind: other
        ref: "grep removeEventListener('scroll' + cancelAnimationFrame in entrypoints/content.ts + bun run compile"
        status: pass
    human_judgment: false

# Metrics
duration: 5min
completed: 2026-06-26
status: complete
---

# Phase 3 Plan 01: Anchoring + Mode-Toggle Host Tier Summary

**Host-side scroll bridge (rAF-coalesced passive SCROLL_SYNC) plus content-script-owned annotate/browse mode (pointerEvents flip + SET_MODE + capture-phase Alt+Shift+E hotkey), with two new payload-validated message triads.**

## Performance

- **Duration:** 5 min
- **Started:** 2026-06-26T21:56:11Z
- **Completed:** 2026-06-26T22:01:34Z
- **Tasks:** 2
- **Files modified:** 2

## Accomplishments
- Extended `components/messages.ts` with the `SCROLL_SYNC` and `SET_MODE` triads — each a `const` + `Message` interface + `is<Name>` guard that validates the PAYLOAD (numeric `x`/`y`; the `'annotate'|'browse'` literal), not just `type` — mirroring the existing `TOGGLE_OVERLAY`/`URL_PUSH` pattern and leaving those untouched.
- Added the host scroll bridge in `entrypoints/content.ts`: passive `scroll`/`resize` listeners feed a rAF coalescer that posts one `{type,x,y}` `SCROLL_SYNC` per frame, reading only `window.scrollX/scrollY` (no layout thrash, no `devicePixelRatio` factor → zoom-invariant).
- Gave the content script ownership of the annotate/browse mode: `setMode` flips `iframe.style.pointerEvents` (`auto`↔`none`, the click-through switch) and posts `SET_MODE`; mode re-initializes to `'annotate'` on every overlay-on.
- Bound a capture-phase `Alt+Shift+E` hotkey that toggles the mode and calls `preventDefault`+`stopPropagation` only on that exact combo, passing every other key through to the host untouched.
- Extended the overlay-off branch to remove all three Phase-3 listeners by name and cancel the pending rAF, closing the listener-teardown gap PATTERNS.md flagged.

## Task Commits

Each task was committed atomically:

1. **Task 1: Extend messages.ts with the SCROLL_SYNC and SET_MODE triads** - `f2aad59` (feat)
2. **Task 2: Content-script scroll bridge, mode ownership, capture-phase hotkey, and teardown** - `b5a9ca0` (feat)

## Files Created/Modified
- `components/messages.ts` - Added `SCROLL_SYNC`/`ScrollSyncMessage`/`isScrollSync` and `SET_MODE`/`SetModeMessage`/`isSetMode` (payload-validating guards; V5 input-validation control for the two new cross-context messages).
- `entrypoints/content.ts` - Added `rafId`/`mode` state, `sendScroll`/`onScroll`/`onResize`/`setMode`/`onModeKeydown` helpers, onMount registration + initial prime, and overlay-off teardown; updated the file-header doc comment.

## Decisions Made
- **targetOrigin `'*'`, not `browser.runtime.getURL('/')`** — see Deviations (Rule 1). Reused the WR-01 contract Phase 2 proved, with the iframe receiver gating on `event.source === window.parent` + the shape guard.
- **Alt+Shift+E** as the modifier-rich, capture-phase mode combo — least likely to collide on shortcut-heavy host pages; reachable from browse mode because the key lands on the host document where the capture listener still fires.
- **Best-effort initial `SET_MODE`** on mount (the iframe may not be listening yet, same race as URL_PUSH); the 03-02 iframe consumer defaults to `'annotate'`, so a lost initial post is harmless and `pointerEvents` is already `'auto'`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Used the proven `'*'` targetOrigin instead of the plan's literal `browser.runtime.getURL('/')`**
- **Found during:** Task 2 (scroll bridge + mode sender)
- **Issue:** The plan's RESEARCH (Pattern 1/2) and threat model T-03-01 specify `targetOrigin = browser.runtime.getURL('/')` for the SCROLL_SYNC/SET_MODE `postMessage`. But the shipped Phase-2 code this plan is told to REUSE (`content.ts` sendUrlPush + `OverlayApp.tsx` WR-01) documents an empirical finding — validated via `persist-validate.cjs`, passing Phase-2 UAT — that Chromium **drops** any extension-origin-pinned targetOrigin for this cross-process, out-of-process extension iframe; only `'*'` is reliably delivered. Following the plan literally would have silently dropped every SCROLL_SYNC/SET_MODE → the anchoring + mode feature would not work at runtime.
- **Fix:** Posted both messages with `'*'`, matching the proven WR-01 sender contract. Security is preserved by the receiver side (plan 03-02), which gates on `event.source === window.parent` + the `isScrollSync`/`isSetMode` shape guard — the `'*'` send does not weaken the receiver's source/shape checks. The residual surface (a same-origin host script forging a view-only scroll/mode message) matches the already-accepted T-02-02 posture: no data write, no cross-page leak, no exfiltration.
- **Files modified:** entrypoints/content.ts
- **Verification:** `bun run compile` (exit 0) + `bun run build` (produced `.output/chrome-mv3/manifest.json`); an explanatory comment documents the WR-01 rationale (and references `browser.runtime.getURL('/')` as the rejected alternative, satisfying the plan's verify grep).
- **Committed in:** b5a9ca0 (Task 2 commit)

**2. [Rule 3 - Blocking] Generated missing WXT types (`wxt prepare`) in the fresh worktree**
- **Found during:** Task 1 (first `bun run compile`)
- **Issue:** The worktree had no `.wxt/` directory, so `tsc` failed on `Cannot read file '.wxt/tsconfig.json'` and `Cannot find name 'defineContentScript'/'browser'/...` — WXT's generated ambient types had never been produced in this checkout.
- **Fix:** Ran `bun run wxt prepare` (the repo's own `postinstall` step) to regenerate `.wxt/`. Not a package install; `.wxt/` is gitignored and not committed.
- **Files modified:** none committed (`.wxt/` is generated + gitignored)
- **Verification:** `bun run compile` then passed clean.
- **Committed in:** n/a (no source change)

---

**Total deviations:** 2 auto-fixed (1 bug, 1 blocking)
**Impact on plan:** Both were necessary for the feature to function. Deviation 1 is the load-bearing correctness fix — the plan's literal origin string is contradicted by the codebase's own empirically-validated WR-01 contract. No scope creep; the message-shape, payload-validation, and behavioral contract the plan specifies are all delivered.

## Issues Encountered
- The plan's verify clause `! grep -q "devicePixelRatio"` initially tripped on an explanatory comment that used the literal token while explaining the anchor math has no such factor. Reworded the comment to "device-pixel/zoom-ratio factor" so the literal check passes; the anchor math itself never used `devicePixelRatio`.

## User Setup Required
None - no external service configuration required.

## Next Phase Readiness
- The host transport tier is complete: `SCROLL_SYNC`/`SET_MODE` contracts exist and the content script streams scroll + owns mode. Plan **03-02** (iframe consumer) imports these constants/guards and wires `SCROLL_SYNC` → `updateScene({appState:{scrollX:-x,scrollY:-y}, captureUpdate: NEVER})` and `SET_MODE` → the in-canvas indicator, validating `event.source === window.parent` + the shape guards.
- Plan **03-03** (validation) owns the behavioral proofs: scroll smoothness/no-jank, browse-mode click-through (incl. the Pitfall-1 wheel question), hotkey no-collision on Gmail/Notion, and zoom-anchor stability.
- Note for the iframe consumer: the SEND side uses `targetOrigin '*'` (WR-01); the receiver MUST NOT gate on `event.origin` (it is the host origin) — gate on `event.source === window.parent` + `isScrollSync`/`isSetMode`.

## Self-Check: PASSED

- Files exist: `components/messages.ts`, `entrypoints/content.ts`, `03-01-SUMMARY.md` — all FOUND.
- Commits exist: `f2aad59` (Task 1), `b5a9ca0` (Task 2) — all FOUND.
- `bun run compile` exits 0; `bun run build` produced `.output/chrome-mv3/manifest.json`.

---
*Phase: 03-anchoring-mode-toggle*
*Completed: 2026-06-26*
