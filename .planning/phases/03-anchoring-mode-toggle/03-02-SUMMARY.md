---
phase: 03-anchoring-mode-toggle
plan: 02
subsystem: iframe-consumer
tags: [chrome-extension, excalidraw, iframe, postMessage, scroll-anchoring, mode-indicator, react, typescript]

# Dependency graph
requires:
  - phase: 03-anchoring-mode-toggle
    plan: 01
    provides: "SCROLL_SYNC + SET_MODE message triads (constants + interfaces + isScrollSync/isSetMode payload guards) in components/messages.ts; host-side rAF-coalesced SCROLL_SYNC sender + content-script SET_MODE owner posting with targetOrigin '*'"
  - phase: 02-persistence-layer
    plan: 03
    provides: "OverlayApp apiRef capture (excalidrawAPI prop); source-validated (event.source === window.parent) window 'message' listener; currentKeyRef + restore/re-key updateScene(elements, CaptureUpdateAction.NEVER) path"
provides:
  - "Iframe-side SCROLL_SYNC consumer: applies updateScene({ appState: { scrollX: -x, scrollY: -y }, captureUpdate: CaptureUpdateAction.NEVER }) so element document coordinates stay pinned to the page (ANCH-01/02)"
  - "lastScrollRef cache + re-prime-after-restore: the latest scroll offset is re-applied after the Phase-2 restore/re-key updateScene so restored notes land at the current scroll position, not (0,0) (Pitfall 6)"
  - "Iframe-side SET_MODE consumer: a React mode mirror drives an always-visible, non-interactive in-iframe annotate/browse indicator badge that stays painted in browse mode (MODE-02/03)"
affects: [03-03, anchoring, mode-toggle, validation]

# Tech tracking
tech-stack:
  added: []
  patterns:
    - "Single source-validated (event.source === window.parent) message listener fans out to URL_PUSH / SCROLL_SYNC / SET_MODE branches via per-message shape guards (no second listener, no origin check)"
    - "Ephemeral viewport offset applied via appState-only updateScene with CaptureUpdateAction.NEVER (off the undo stack, never persisted)"
    - "Restore-then-re-prime ordering: repaint elements first, then re-apply the cached scroll offset so restored document-coordinate notes render at the correct on-screen position"
    - "In-iframe non-interactive (pointerEvents:'none') painted badge as the always-visible mode indicator — visible in browse mode where the iframe is pointer-events:none"

key-files:
  created: []
  modified:
    - "components/OverlayApp.tsx"

key-decisions:
  - "Followed the codebase's proven WR-01/WR-02 contract (gate on event.source === window.parent + the isScrollSync/isSetMode shape guard) instead of the plan's literal event.origin === browser.runtime.getURL('/') — the send side (03-01) posts with targetOrigin '*' and event.origin is the host page's origin, so an origin check could never accept a real message. See Deviations (Rule 1)."
  - "mode mirror lives in React useState (triggers the badge re-render); scroll offset lives in a ref (changes per-frame, must not re-render and must be read synchronously by the restore path)."
  - "Indicator is RESEARCH Pattern 4 option 3 — a dedicated fixed-position sibling badge in the iframe wrapper — for maximum placement/contrast control and full host-CSS isolation."

patterns-established:
  - "Message fan-out: one origin/source-validated listener, multiple shape-guarded branches, each returning after handling its own message type."
  - "View-only viewport plumbing: scroll/mode are applied to appState / React state only, never to elements and never serialized."

requirements-completed: [ANCH-01, ANCH-02, MODE-02, MODE-03]

coverage:
  - id: C1
    description: "SCROLL_SYNC branch applies the negated offset via updateScene with CaptureUpdateAction.NEVER; no devicePixelRatio factor; offset never persisted"
    requirement: "ANCH-01"
    verification:
      - kind: other
        ref: "grep isScrollSync + CaptureUpdateAction.NEVER + scrollX/scrollY negation + lastScroll + !devicePixelRatio in components/OverlayApp.tsx; bun run compile (exit 0)"
        status: pass
    human_judgment: true
    rationale: "Anchor-stays-pinned during scroll/resize/page-zoom is a perceptual property proven only by the behavioral validation in plan 03-03."
  - id: C2
    description: "lastScrollRef re-primed after the Phase-2 restore/re-key updateScene(elements) so restored notes land at the current scroll position"
    requirement: "ANCH-01"
    verification:
      - kind: other
        ref: "second updateScene (appState scrollX/scrollY only, NEVER) immediately after the restore updateScene in handleKeyChange; bun run compile"
        status: pass
    human_judgment: true
    rationale: "Restored-notes-at-correct-position-after-SPA-re-key is a runtime behavior verified in plan 03-03."
  - id: C3
    description: "Always-visible non-interactive mode indicator driven by SET_MODE, visible in browse mode"
    requirement: "MODE-02"
    verification:
      - kind: other
        ref: "grep isSetMode + useState + pointerEvents + annotate/browse literals; bun run compile && bun run build (manifest produced)"
        status: pass
    human_judgment: true
    rationale: "Badge-visible-in-browse-mode (pointer-events:none disables interactivity, not painting) is a runtime visual property verified in plan 03-03."
  - id: C4
    description: "Every SCROLL_SYNC/SET_MODE is source- and shape-validated before driving the scene or indicator"
    requirement: "MODE-03"
    verification:
      - kind: other
        ref: "event.source === window.parent guard precedes the isScrollSync/isSetMode branches; forged/foreign messages rejected; bun run compile"
        status: pass
    human_judgment: false

# Metrics
duration: 4min
completed: 2026-06-26
status: complete
---

# Phase 3 Plan 02: Anchoring + Mode-Toggle Iframe Tier Summary

**The overlay iframe now consumes the two Phase-3 messages: SCROLL_SYNC translates the live Excalidraw scene by the negated host scroll offset (capture-suppressed, re-primed after restore) so sketches stay glued to their paragraphs, and SET_MODE drives an always-visible, non-interactive annotate/browse badge that stays painted in browse mode.**

## Performance

- **Duration:** ~4 min
- **Tasks:** 2
- **Files modified:** 1

## Accomplishments
- Extended the EXISTING Phase-2 source-validated (`event.source === window.parent`) window-`message` listener in `components/OverlayApp.tsx` with two new shape-guarded branches — no second listener, no re-implemented trust check.
- **SCROLL_SYNC (ANCH-01/02):** caches the offset in `lastScrollRef` and applies `updateScene({ appState: { scrollX: -x, scrollY: -y }, captureUpdate: CaptureUpdateAction.NEVER })`. The negation keeps element document coordinates pinned to the page as it scrolls; `NEVER` keeps every per-frame scroll off the undo stack; no `devicePixelRatio` factor (page zoom is zoom-invariant in CSS px). The offset is ephemeral view state — never written to the Dexie note record.
- **Re-prime after restore (Pitfall 6):** after the Phase-2 restore/re-key `updateScene(elements, …)` in `handleKeyChange`, the cached offset is re-applied (appState-only, `NEVER`) so restored document-coordinate notes render beside their content at the page's CURRENT scroll position instead of at scene-origin (0,0) until the next scroll frame.
- **SET_MODE (MODE-02/03):** added a `useState<'annotate' | 'browse'>` mode mirror (init `'annotate'`) updated only via the `isSetMode` branch, driving an always-visible, non-interactive (`pointerEvents:'none'`) fixed-position badge inside the iframe wrapper. Distinct color + glyph + label per mode. Because `pointer-events:none` disables interactivity but not painting, the badge stays visible in browse mode (Pitfall 5); the browse→annotate return path is the content-script hotkey, not this badge.
- Updated the file-header doc comment: the Phase-3 "deferred" note is resolved — scroll anchoring + mode indicator are now wired here, while the `pointerEvents` flip itself remains in the content script (it owns the iframe element).
- `handleKeyboardGlobally={false}` on `<Excalidraw>` left unchanged.

## Task Commits

Each task was committed atomically:

1. **Task 1: Apply SCROLL_SYNC to the scene (negated offset, capture NEVER) + re-prime after restore** — `5d81993` (feat)
2. **Task 2: Always-visible mode indicator driven by SET_MODE** — `ee5eff0` (feat)

## Files Created/Modified
- `components/OverlayApp.tsx` — added `isScrollSync`/`isSetMode` imports + `useState`; `lastScrollRef`; the `mode` state mirror; the SCROLL_SYNC and SET_MODE listener branches; the re-prime-after-restore call in `handleKeyChange`; the non-interactive mode-indicator badge; updated the file-header doc comment.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Gated on `event.source === window.parent` + shape guard, NOT the plan's literal `event.origin === browser.runtime.getURL('/')`**
- **Found during:** Task 1 (extending the message listener).
- **Issue:** The plan's `must_haves.truths`, threat register T-03-05, and RESEARCH Pattern 5 (line 248) specify the iframe receiver must gate on `event.origin === browser.runtime.getURL('/')`. But the shipped code this plan is explicitly told to EXTEND (the Phase-2 02-03 listener in `OverlayApp.tsx`) deliberately does NOT gate on `event.origin`, and 03-01 sent SCROLL_SYNC/SET_MODE with `targetOrigin '*'` for the same empirically-established reason: Chromium drops a pinned extension-origin for this cross-process iframe, and `MessageEvent.origin` carries the HOST page's origin (the content script runs in the host JS world), never the extension origin. An `event.origin === extension-origin` check could therefore never accept a real SCROLL_SYNC/SET_MODE — the anchoring + mode feature would silently never fire. The 03-01-SUMMARY explicitly instructs the 03-02 consumer: "the receiver MUST NOT gate on `event.origin` … gate on `event.source === window.parent` + `isScrollSync`/`isSetMode`" (line 169).
- **Fix:** Reused the existing Phase-2 `event.source === window.parent` source check (it already guards the shared listener) plus the per-message `isScrollSync`/`isSetMode` payload guards. This fully satisfies the threat model's INTENT (T-03-05: reject forged/foreign messages; worst case is cosmetic and view-only) — a forged message must come from `window.parent` AND match the exact shape before it can drive the scene/indicator. The only residual (a same-origin host-page script forging a view-only scroll/mode message) matches the already-accepted T-02-02 posture: no data write, no cross-page leak.
- **Files modified:** components/OverlayApp.tsx
- **Verification:** `bun run compile` (exit 0) + `bun run build` (manifest produced). The branches sit behind the source guard; an explanatory comment documents the WR-01/WR-02 rationale.
- **Committed in:** 5d81993 (Task 1) and ee5eff0 (Task 2 SET_MODE branch).

**2. [Rule 3 - Blocking] Generated missing WXT types (`wxt prepare`) in the fresh worktree**
- **Found during:** Task 1 (first `bun run compile`).
- **Issue:** The worktree had no `.wxt/` directory, so `tsc` failed with a cascade of `Cannot find module`/`moduleResolution` errors from WXT's never-generated ambient types (same condition 03-01 hit).
- **Fix:** Ran `bun run wxt prepare` (the repo's own `postinstall` step) to regenerate `.wxt/`. Not a package install; `.wxt/` is gitignored and not committed.
- **Files modified:** none committed (`.wxt/` is generated + gitignored).
- **Verification:** `bun run compile` then passed clean (exit 0).
- **Committed in:** n/a (no source change).

---

**Total deviations:** 2 auto-fixed (1 bug-prevention / contract-correction, 1 blocking). Neither changes the message-shape, payload-validation, or behavioral contract the plan specifies; deviation 1 is the load-bearing correctness fix (the plan's literal origin string is contradicted by the codebase's own empirically-validated WR-01 contract and by the 03-01 hand-off note).

## Issues Encountered
- The Task 1 verify clause `! grep -q "devicePixelRatio"` initially tripped on an explanatory comment using the literal token while explaining the anchor math has NO such factor. Reworded to "device-pixel/zoom-ratio factor" (same fix 03-01 applied); the anchor math itself never used `devicePixelRatio`.

## User Setup Required
None — no external service configuration required.

## Next Phase Readiness
- The iframe consumer tier is complete: SCROLL_SYNC translates the scene (re-primed after restore) and SET_MODE drives the always-visible badge, both behind the source + shape guards.
- Plan **03-03** (validation) owns the behavioral proofs this plan cannot statically assert: anchor stays pinned during scroll/resize at 80/100/150% page zoom, the badge is visible in browse mode, browse-mode click-through / wheel pass-through (Pitfall 1), and hotkey no-collision on Gmail/Notion.

## Known Stubs
None — both branches are fully wired to live Excalidraw `updateScene` / React state; no placeholder data.

## Self-Check: PASSED

- File exists: `components/OverlayApp.tsx` (modified), `03-02-SUMMARY.md` (this file) — FOUND.
- Commits exist: `5d81993` (Task 1), `ee5eff0` (Task 2) — FOUND in `git log`.
- `bun run compile` exits 0; `bun run build` produced `.output/chrome-mv3/manifest.json`.

---
*Phase: 03-anchoring-mode-toggle*
*Completed: 2026-06-26*
