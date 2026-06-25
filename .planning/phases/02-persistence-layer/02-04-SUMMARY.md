---
phase: 02-persistence-layer
plan: 04
subsystem: testing
tags: [playwright, chrome-extension, mv3, indexeddb, persistence, postmessage, validation]

requires:
  - phase: 02-01
    provides: "lib/db.ts (overlay-notes DB, notes store), normalizeUrl key"
  - phase: 02-02
    provides: "entrypoints/content.ts URL_PUSH sender (host->iframe)"
  - phase: 02-03
    provides: "components/OverlayApp.tsx autosave/restore + URL_PUSH receiver"
provides:
  - ".claude/skills/chrome-extension-dev/scripts/persist-validate.cjs: headed-Chromium Playwright harness that drives the built MV3 extension and asserts save->restore, extension-origin DB (host-clear + SW-restart survival), and SPA re-key, emitting a <RESULT_JSON> matrix"
  - "BLOCKING runtime finding: the content-script -> iframe URL_PUSH bridge cannot deliver under the shipped origin contract; persistence never engages at runtime"
affects:
  - "02-02 (entrypoints/content.ts URL_PUSH sender origin)"
  - "02-03 (components/OverlayApp.tsx URL_PUSH receiver origin guard)"

tech-stack:
  added: []
  patterns:
    - "Persistence proof via the autosaved IndexedDB record read from INSIDE the overlay.html iframe (the chrome-extension origin that owns the DB), contrasted against the host page's own IndexedDB namespace"
    - "Single persistent extension context across reloads (vs overlay-validate's fresh-context-per-row) so the persisted record can be observed surviving a reload"
    - "Controlled permissive host served via Playwright page.route over a real https origin so reload + history.pushState behave like a real SPA and the host origin has its own IndexedDB namespace"

key-files:
  created:
    - .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs
  modified: []

key-decisions:
  - "Measure save/restore via the persisted overlay-notes record (the app's actual source of truth) rather than the in-memory React scene, since no Excalidraw imperative API is exposed to the harness."
  - "Serve a controlled https host via page.route (two in-app routes /page-a, /page-b) so the SPA pushState navigation produces a genuinely different normalized key and reloads are deterministic."
  - "Escalate the runtime defect as a Rule-4 architectural checkpoint rather than silently editing production source — the plan explicitly forbids production-source changes ('no production-source changes', 'Do not modify any production source')."

patterns-established:
  - "Read extension-origin IndexedDB from within the overlay.html iframe via frame.evaluate(indexedDB.open('overlay-notes'))"
  - "Assert absence of overlay-notes in the host page's indexedDB.databases() to prove cross-origin note isolation (V4 / PERSIST-05)"

requirements-completed: []  # PERSIST-01, PERSIST-02, PERSIST-05 NOT validated as passing — see Blocking Defect.

duration: ~28min
completed: 2026-06-25
---

# Phase 2 Plan 04: End-to-End Persistence Validation Summary

**Playwright headed-Chromium harness (`persist-validate.cjs`) that drives the real built MV3 extension and proves the Phase-2 persistence matrix — which, on first execution, surfaced a BLOCKING runtime defect: the content-script -> iframe `URL_PUSH` bridge cannot deliver a message the iframe's origin guard will accept, so autosave/restore never engages at runtime.**

## Performance

- **Duration:** ~28 min
- **Started:** 2026-06-25
- **Completed:** 2026-06-25
- **Tasks:** 1 (validation harness authored, committed, and run)
- **Files modified:** 1 created

## Accomplishments

- Authored `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs` — a complete, working persistence validation harness mirroring `overlay-validate.cjs` conventions (persistent context with `--load-extension`, reach the background SW to send `{ type: 'TOGGLE_OVERLAY' }`, target `iframe[src*="overlay.html"]` + `.excalidraw`, emit `<RESULT_JSON>`). It encodes all four required assertions: save->restore, extension-origin DB, SW-restart survival, SPA re-key.
- Ran the harness against `.output/chrome-mv3` in **headed Chromium** (browser launched successfully — this is NOT environment-blocked: extension loaded, ext id resolved, `overlay-notes` DB created under the extension origin, zero console errors).
- The harness did its job: it surfaced a real, previously-undetected runtime defect that the wiring plans' compile-time/source greps could not catch.

## Task Commits

1. **Task 1: Persistence validation harness** - `7140549` (test)

**Plan metadata:** pending (this SUMMARY) — see Next Phase Readiness; STATE/ROADMAP writes deferred to orchestrator per the execution objective.

## Files Created/Modified

- `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs` - Headed-Chromium Playwright harness that loads the built MV3 extension, draws on the overlay, and asserts the Phase-2 persistence matrix with a machine-readable `<RESULT_JSON>` evidence block.

## Validation Run Result

Browser launched headed and loaded the extension cleanly. All four rows currently **FAIL** — not because of the harness or the environment, but because of the runtime defect below. This is an **assertion failure (real defect)**, explicitly distinguished from a "browser could not launch" environment limitation (the browser launched fine).

| Row | Result | Evidence |
|-----|--------|----------|
| saveRestore | FAIL | `savedFound:false` — no `notes` record was ever written for `page-a` after drawing + waiting past the 600 ms debounce |
| extensionOriginDb | FAIL | `overlay-notes` DB IS created under the extension origin (`extOriginDatabases:["overlay-notes"]`) and is correctly **absent from the host** (`hostHadOverlayDb:false`), but it holds **no record** (the write never happens) |
| swSurvival | FAIL | downstream of saveRestore — no record to survive |
| spaReKey | FAIL | downstream — no `page-a` record exists, so "page A intact" cannot be asserted |

Positive signals proving the harness and infra are correct: extension id resolved, `overlay-notes` DB present under the chrome-extension origin, host IndexedDB correctly free of `overlay-notes`, zero console errors.

## Blocking Defect (root cause)

The content-script -> iframe `URL_PUSH` bridge is broken at runtime by a **mutually-incompatible origin contract** between plan 02-02 (sender) and plan 02-03 (receiver):

- **02-02 sender** (`entrypoints/content.ts` `sendUrlPush`) posts to `currentIframe.contentWindow` with `targetOrigin = browser.runtime.getURL('/')` (the extension origin).
- **02-03 receiver** (`components/OverlayApp.tsx`) accepts a message only if `event.origin === browser.runtime.getURL('/')` (the extension origin).

Observed via three diagnostic runs against the built extension:

1. With the shipped pinned targetOrigin, Chromium **drops the message entirely**: `Failed to execute 'postMessage' on 'DOMWindow': The target origin provided ('chrome-extension://<id>') does not match the recipient window's origin ('https://overlay-notes.test')`.
2. Forcing delivery with `targetOrigin: '*'` from the host page **does** deliver, but the message arrives at the iframe with **`event.origin === 'https://overlay-notes.test'`** (the host page origin), NOT the extension origin.
3. The receiver's `event.origin !== extensionOrigin` guard therefore **rejects** even a delivered message.

**Why this is fundamental:** the content script runs in the host page's JS world, so every `postMessage` it sends is stamped with the **host page's** origin — never the extension origin. A receiver that requires `event.origin === chrome-extension://<id>` can never accept a message from the content script. The two halves cannot both be satisfied as written. Net effect: `currentKeyRef` in `OverlayApp` stays `null` forever, so `onChange` autosave is gated off and `initialData`/re-key restore have no key — persistence never engages. No compile check or source grep (which is all 02-02/02-03 verified) could catch this; only the live harness does.

## Deviations from Plan

### Architectural finding escalated (Rule 4) — production source intentionally NOT modified

**1. [Rule 4 - Architectural] content<->iframe URL_PUSH origin contract is unsatisfiable at runtime**
- **Found during:** Task 1 (running the validation harness)
- **Issue:** The 02-02 sender pins `targetOrigin` to the extension origin and the 02-03 receiver requires `event.origin === extension origin`; because the content script's `postMessage` is always stamped with the host page origin, the message is either dropped (pinned targetOrigin) or rejected (origin guard). Persistence never runs.
- **Why NOT auto-fixed:** This plan's objective explicitly states "no production-source changes" / "Do not modify any production source"; the fix requires changing the cross-context trust-boundary/messaging design in `entrypoints/content.ts` and/or `components/OverlayApp.tsx` — an architectural change (Rule 4), not a localized bug-fix within this plan's file scope.
- **Action:** Authored + committed the harness that proves the defect (the plan's actual deliverable), documented the root cause with reproduction evidence, and escalated as a checkpoint for a decision on the fix.
- **Files modified:** none (production source untouched, as mandated)
- **Committed in:** harness in `7140549`; no source change.

---

**Total deviations:** 1 escalated (Rule 4, no auto-fix).
**Impact on plan:** The validation artifact is delivered and correct. The persistence success criteria (PERSIST-01/02/05) are **not met at runtime** due to the upstream wiring defect; requirements are NOT marked complete.

## Proposed Fix Options (for the checkpoint decision)

The host->iframe handshake must authenticate without relying on `event.origin === extension origin`. Candidate approaches (a follow-up plan should pick one):

- **Option A (recommended): drop the unsatisfiable origin equality; authenticate by frame identity + shape.** Keep `targetOrigin: '*'` on the send (or the iframe's known src), and in the receiver validate `event.source === <the content script's window>`... but the iframe cannot see the content-script window. More practically: validate `isUrlPush(event.data)` and that `event.origin` equals the **host page origin** (which the iframe can learn from the first push / its referrer) rather than the extension origin. Trade-off: a same-origin host script could forge a push; impact is limited to that page's own key (no cross-page leak), matching the already-accepted T-02-02T posture.
- **Option B: route URL_PUSH through `chrome.runtime` messaging via the service worker** (content script -> SW -> iframe through an extension-origin channel), so the message genuinely carries the extension origin. Heavier; reintroduces the SW into the hot path the architecture deliberately kept it out of.
- **Option C: have the iframe pull the key** — on mount the iframe asks the content script (via a `'*'` ready ping the content script answers) for the current normalized URL, with the iframe validating shape only. Inverts the push to a pull but has the same origin-stamping reality to handle.

All three require editing production source in `entrypoints/content.ts` and/or `components/OverlayApp.tsx`, which is out of scope for this validation-only plan.

## Issues Encountered

- Initial harness run reported all-FAIL; investigated with three targeted diagnostic scripts to isolate the cause to the postMessage origin contract (above) rather than a harness/timing bug. Confirmed the DB is created under the extension origin and the host namespace is clean, so the failure is precisely "the key never reaches the iframe," not a storage or isolation problem.

## User Setup Required

None - no external service configuration required. (Re-running the harness needs a machine with a display / headed Chromium; it launched successfully in this environment.)

## Next Phase Readiness

- **Blocker:** A follow-up fix plan (touching `entrypoints/content.ts` and/or `components/OverlayApp.tsx`) is required before Phase-2 persistence can be marked done. After the fix, re-run `node .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs "$(pwd)/.output/chrome-mv3"` — all four rows must turn PASS.
- The validation harness is committed and ready; it will immediately re-confirm the fix.
- PERSIST-01 / PERSIST-02 / PERSIST-05 are **not** complete at runtime; do not check them off until the harness is green.

## Self-Check: PASSED

- FOUND: .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs
- FOUND commit 7140549 (Task 1) in git log.
- Harness executes end-to-end and emits `<RESULT_JSON>` (verified; browser launched headed, extension loaded, zero console errors).
- No production source modified (git diff scope = the single harness file).

---
*Phase: 02-persistence-layer*
*Completed: 2026-06-25*
