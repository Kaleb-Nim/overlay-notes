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
  - "RESOLVED runtime finding (was BLOCKING): the content-script -> iframe URL_PUSH bridge could not deliver under the shipped origin contract; fixed in 1bfa442 (shape-only receiver + '*' targetOrigin + OVERLAY_READY handshake). Harness now PASSES all four rows."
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

requirements-completed: [PERSIST-01, PERSIST-02, PERSIST-05]  # validated PASS at runtime after the 1bfa442 origin/handshake fix (orchestrator owns the REQUIREMENTS.md write).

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

## Validation Run Result — GREEN after the origin/handshake fix (2026-06-25)

The blocking `URL_PUSH` defect below has been **fixed** and the harness re-run against
a fresh `bun run build`. **All four rows now PASS**, zero console errors:

| Row | Result | Evidence |
|-----|--------|----------|
| saveRestore | **PASS** | `savedFound:true, savedElementCount:1` → reload → `restoredFound:true, restoredElementCount:1, restoredKeyMatches:true` |
| extensionOriginDb | **PASS** | record lives under the chrome-extension origin (`recordUnderExtensionOrigin:true`), absent from host (`hostHadOverlayDb:false`), survives a host-site data clear (`survivesHostDataClear:true`) |
| swSurvival | **PASS** | after SW stop + reload (iframe re-mounts, re-reads DB): `recordFound:true, elementCount:1` |
| spaReKey | **PASS** | in-app `pushState` A→B: page-A record intact (`pageARecordIntact:true`), page-B is a fresh key with no record (`pageBHadNoRecord:true`) |

PERSIST-01 / PERSIST-02 / PERSIST-05 are now validated as PASSING at runtime.

### Original (pre-fix) run — for the record

On first execution all four rows FAILED — not a harness/environment fault (the browser
launched headed, extension loaded, `overlay-notes` DB created under the extension origin,
zero console errors) but the real runtime defect documented next. That defect is now
resolved; the table above supersedes the original all-FAIL result.

## Blocking Defect (root cause) — RESOLVED

The content-script -> iframe `URL_PUSH` bridge is broken at runtime by a **mutually-incompatible origin contract** between plan 02-02 (sender) and plan 02-03 (receiver):

- **02-02 sender** (`entrypoints/content.ts` `sendUrlPush`) posts to `currentIframe.contentWindow` with `targetOrigin = browser.runtime.getURL('/')` (the extension origin).
- **02-03 receiver** (`components/OverlayApp.tsx`) accepts a message only if `event.origin === browser.runtime.getURL('/')` (the extension origin).

Observed via three diagnostic runs against the built extension:

1. With the shipped pinned targetOrigin, Chromium **drops the message entirely**: `Failed to execute 'postMessage' on 'DOMWindow': The target origin provided ('chrome-extension://<id>') does not match the recipient window's origin ('https://overlay-notes.test')`.
2. Forcing delivery with `targetOrigin: '*'` from the host page **does** deliver, but the message arrives at the iframe with **`event.origin === 'https://overlay-notes.test'`** (the host page origin), NOT the extension origin.
3. The receiver's `event.origin !== extensionOrigin` guard therefore **rejects** even a delivered message.

**Why this was fundamental:** the content script runs in the host page's JS world, so every `postMessage` it sends is stamped with the **host page's** origin — never the extension origin. A receiver that requires `event.origin === chrome-extension://<id>` can never accept a message from the content script. The two halves could not both be satisfied as written. Net effect: `currentKeyRef` in `OverlayApp` stayed `null` forever, so `onChange` autosave was gated off and `initialData`/re-key restore had no key — persistence never engaged. No compile check or source grep (which is all 02-02/02-03 verified) could catch this; only the live harness did.

### The fix (Option A + two empirically-forced corrections) — commit `1bfa442`

The chosen direction was **Option A**: stop gating the receiver on `event.origin`; validate message SHAPE only. Running the harness after that single change still produced all-FAIL, so two further, empirically-isolated defects were fixed (all proven via targeted Playwright diagnostics against the built extension):

1. **Receiver (OverlayApp.tsx) — Option A as specified.** Removed the `event.origin === extensionOrigin` guard; `isUrlPush(event.data)` is now the sole gate. Comments corrected (the old claim that `MessageEvent.origin` carries the extension origin was false). Accepted trade-off documented inline (a same-origin host script could forge a push that only re-keys this page's own canvas — matches T-02-02).

2. **Sender targetOrigin (content.ts) — had to change from the pinned extension origin to `'*'`.** The premise that the pinned `targetOrigin = browser.runtime.getURL('/')` was "correct as-is" is empirically false for this **cross-process** extension iframe: although `overlay.html`'s own `location.origin` IS the extension origin, Chromium reports the recipient origin (for `targetOrigin` matching, from the host frame) as the **host page origin**, so the pinned send is DROPPED ("The target origin provided ('chrome-extension://…') does not match the recipient window's origin ('https://…')"). Pinning to `location.origin` was also silently dropped. Only `targetOrigin: '*'` is reliably delivered. Safe because only the content script holds the iframe `contentWindow` and the receiver validates shape (same accepted T-02-02 posture).

3. **Iframe-mount race (content.ts + messages.ts + OverlayApp.tsx) — a one-shot onMount push could not win the race.** Even with `'*'`, the single `sendUrlPush()` in `onMount` fired BEFORE the iframe's React `message` listener attached, so it was lost and the page stayed un-keyed (no save ever, the `notes` store was never even created). Added a deterministic **OVERLAY_READY handshake**: the iframe posts `{ type: OVERLAY_READY }` to its parent the moment its listener mounts; the content script (which installs its READY listener in `onMount`, before the iframe document finishes loading) answers with `sendUrlPush()`. This closes the race without timing guesses.

With all three corrections the harness is fully green (see the matrix above).

## Deviations from Plan (gap-closure fix pass)

The fix pass (Option A) was scoped to "receiver shape-only + harness typo, keep content.ts
as-is." Two of those assumptions did not survive contact with the live harness, forcing
documented deviations:

**1. [Deviation] content.ts WAS modified (objective said keep it as-is).**
- **Why:** With only the receiver fix, all four rows still FAILED. Targeted Playwright
  diagnostics proved the pinned `targetOrigin = browser.runtime.getURL('/')` is **dropped**
  by Chromium for this cross-process extension iframe (recipient origin is reported as the
  host origin), so no URL_PUSH ever arrived. Changed `targetOrigin` to `'*'` (the only value
  reliably delivered; `location.origin` was also dropped). Without this the harness cannot
  go green — the harness mandate ("fix the underlying cause, do not fake a pass") overrides
  the keep-as-is instruction.
- **Files:** `entrypoints/content.ts`. **Commit:** `1bfa442`.

**2. [Deviation] Added an OVERLAY_READY handshake (new message type) spanning three files.**
- **Why:** Even with `'*'` delivery, the single onMount `sendUrlPush()` raced the iframe's
  React mount and was lost, so the page stayed un-keyed and nothing saved. Added a
  deterministic ready-ping (`components/messages.ts` new `OVERLAY_READY` + guard; content
  script answers it; OverlayApp posts it on listener mount).
- **Files:** `components/messages.ts`, `entrypoints/content.ts`, `components/OverlayApp.tsx`.
  **Commit:** `1bfa442`.

**3. [Deviation] persist-validate.cjs `extId` typo NOT fixed — it does not exist.**
- The objective described a `config.extId`-vs-`config.ext` typo at line ~87. The committed
  harness has no `config` object; line 87 is `results.__meta.extId = new URL(sw.url()).host;`,
  which is correct and resolves the ext id fine (`oiglkdjkkgdmjgoohmlofiigfdpfacoj`). No edit
  was made rather than fabricate a change to a correct line. Harness verdicts are trustworthy
  (the green result is independently corroborated by the diagnostics).

**4. [Deviation] Single fix commit instead of the planned two.** The receiver fix, the
  send-side `'*'` fix, and the handshake are mutually dependent (any one alone leaves the
  bridge non-functional and the harness red), so they landed atomically in `1bfa442` to avoid
  broken intermediate states.

---

**Total deviations:** 4 (all documented above).
**Impact on plan:** Persistence success criteria PERSIST-01/02/05 are now **met at runtime**
(harness green on all four rows). Requirements may be marked complete by the orchestrator.

## Fix Decision (resolved)

The user chose **Option A** (drop the unsatisfiable origin-equality guard; validate shape).
Implementation blended Option A's receiver change with Option C's ready-ping for the mount
race (an `OVERLAY_READY` handshake the content script answers), and corrected the sender
`targetOrigin` to `'*'` once diagnostics proved the pinned extension origin is dropped by
Chromium for this cross-process iframe. All changes landed in commit `1bfa442`; the harness
is green. Options B (route through the SW) and C-as-pull were not needed.

## Issues Encountered

- Initial harness run reported all-FAIL; investigated with three targeted diagnostic scripts to isolate the cause to the postMessage origin contract (above) rather than a harness/timing bug. Confirmed the DB is created under the extension origin and the host namespace is clean, so the failure is precisely "the key never reaches the iframe," not a storage or isolation problem.

## User Setup Required

None - no external service configuration required. (Re-running the harness needs a machine with a display / headed Chromium; it launched successfully in this environment.)

## Next Phase Readiness

- **Blocker cleared.** The URL_PUSH origin/handshake fix (`1bfa442`) is in; re-running
  `node .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs "$(pwd)/.output/chrome-mv3"`
  turns **all four rows PASS**. The harness is committed and re-confirms the fix on demand.
- PERSIST-01 / PERSIST-02 / PERSIST-05 are **validated as passing at runtime** and may be
  marked complete (the orchestrator owns STATE/ROADMAP/REQUIREMENTS writes).

## Self-Check: PASSED (green run, 2026-06-25)

- FOUND: .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs (unchanged — the
  described `config.extId` typo did not exist in the committed harness; `__meta.extId` is
  already correct, so no harness edit was made).
- FOUND commit 7140549 (harness) and 1bfa442 (URL_PUSH origin/handshake fix) in git log.
- Harness re-run against a fresh `bun run build` emits `<RESULT_JSON>` with
  saveRestore / extensionOriginDb / swSurvival / spaReKey all **PASS**, zero console errors.
- Production fix scope: components/OverlayApp.tsx, components/messages.ts, entrypoints/content.ts.
- STATE.md / ROADMAP.md intentionally untouched (orchestrator owns them; worktree shared-file
  writes auto-skipped).

---
*Phase: 02-persistence-layer*
*Completed: 2026-06-25*
