---
phase: 02-persistence-layer
verified: 2026-06-25T00:00:00Z
status: human_needed
score: 4/4
overrides_applied: 0
human_verification:
  - test: "Draw on the overlay, reload the page, toggle the overlay back on, and confirm the sketch reappears"
    expected: "The drawn elements are visible on the canvas after reload — on-canvas repaint confirmed visually"
    why_human: "The Playwright harness validates the persisted IndexedDB record survives reload (record-level proof). It does not independently verify the live canvas repainted those elements. The harness reads element counts from the stored record both before and after reload (same DB read), so it cannot distinguish 'record exists and was painted' from 'record exists but initialData/updateScene silently failed to repaint.' Visual confirmation closes this gap (IN-01 from the code review)."
  - test: "In Chrome DevTools → Application → IndexedDB, confirm the 'overlay-notes' database appears under the chrome-extension://<id> origin — NOT under the site's origin"
    expected: "'overlay-notes' is listed under the extension origin, absent from the host site's storage tree"
    why_human: "Confirms the DevTools-visible storage path matches the architectural intent (PERSIST-05). The harness proves cross-origin isolation programmatically but a developer reviewing storage in DevTools is the acceptance signal for human readability of the data model."
---

# Phase 2: Persistence Layer — Verification Report

**Phase Goal:** Notes the user draws are automatically saved to the extension's own storage and reappear when the user returns to the same page, with a data model ready for future cloud sync.
**Verified:** 2026-06-25
**Status:** human_needed
**Re-verification:** No — initial verification

---

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | As the user draws, annotations auto-save locally with no explicit save action (PERSIST-01) | VERIFIED | `components/OverlayApp.tsx` wires `onChange` with a `hashElementsVersion` gate and a 600 ms trailing debounce calling `db.notes.put` inside a Dexie `'rw'` transaction. No save button or user action is required. The harness `saveRestore` row PASSes (draw then reload restores the record). |
| 2 | Saved annotations are automatically restored when the user revisits the same page, matched by a normalized URL shared by save and restore, including across SPA navigations (PERSIST-02) | VERIFIED | `lib/normalizeUrl.ts` is the single source used by both `entrypoints/content.ts` (sender) and `components/OverlayApp.tsx` (receiver). First-paint restore via async `initialData`; SPA re-key via `updateScene` with `CaptureUpdateAction.NEVER`. Content script detects `pushState`/`replaceState`/`popstate`/`hashchange` without `webNavigation` permission. Harness `saveRestore` and `spaReKey` rows both PASS. |
| 3 | Notes live in the extension's own IndexedDB (chrome-extension origin), so clearing the website's site data does not delete them, and they survive service-worker termination (PERSIST-05) | VERIFIED | `db` is instantiated only in the iframe overlay document (chrome-extension origin). `entrypoints/background.ts` has no import of `@/lib/db`. Harness `extensionOriginDb` row PASSes (`recordUnderExtensionOrigin:true`, `hostHadOverlayDb:false`, `survivesHostDataClear:true`) and `swSurvival` row PASSes (record restored after SW stop + page reload). |
| 4 | The stored data model includes sync-ready fields (stable element IDs, normalized URL key, timestamps, schema version) so cloud sync can be added later without a rewrite (PERSIST-06) | VERIFIED | `NoteRecord` in `lib/db.ts` carries `normalizedUrl` (primary key), `schemaVersion: number`, `createdAt: number`, `updatedAt: number`. `createdAt` is preserved on subsequent autosaves via a read-modify-write Dexie `'rw'` transaction (CR-02 fix in commit `4bd35e1`). A commented `version(2).stores(...).upgrade(...)` example in `lib/db.ts` demonstrates forward-compatible migration. |

**Score:** 4/4 truths verified

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `lib/db.ts` | Dexie NotesDB + NoteRecord + db singleton | VERIFIED | Exports `db`, `NoteRecord`, `NotesDB`. Schema string `'&normalizedUrl, updatedAt'`. Header records DB-in-iframe architectural decision. All four sync-ready fields present. |
| `lib/normalizeUrl.ts` | Pure single-source key function | VERIFIED | Exports `normalizeUrl(href)`. Lowercases protocol+hostname, drops default ports, strips trailing slashes, prunes tracking params, sorts remaining params, drops hash. ADOPTED DEFAULTS A1 and A2 documented in-file. |
| `lib/serialize.ts` | serialize/restore wrappers with try/catch and transparency | VERIFIED | `serializeScene` uses `serializeAsJSON(..., 'database')`. `sceneToInitialData` uses `restore(..., { repairBindings: true })` inside try/catch; forces `viewBackgroundColor: 'transparent'` on all paths including error fallback. |
| `components/messages.ts` | URL_PUSH triad + OVERLAY_READY handshake | VERIFIED | Exports `URL_PUSH`, `UrlPushMessage`, `isUrlPush` (validates `typeof normalizedUrl === 'string'`). Also exports `OVERLAY_READY`/`OverlayReadyMessage`/`isOverlayReady` for the mount-race handshake. Original `TOGGLE_OVERLAY` triad unchanged. |
| `entrypoints/content.ts` | URL normalization + SPA detection + URL_PUSH sender | VERIFIED | Imports `normalizeUrl` from `@/lib/normalizeUrl`, `URL_PUSH` from `@/components/messages`. Sends key via `contentWindow.postMessage(... , '*')`. Monkeypatches `pushState`/`replaceState`, listens for `popstate`/`hashchange`. OVERLAY_READY handshake closes the iframe-mount race. `webNavigation` permission absent from both this file and `wxt.config.ts`. |
| `components/OverlayApp.tsx` | onChange autosave + initialData restore + updateScene re-key + URL_PUSH receiver | VERIFIED | All wired: `onChange` (hash gate + debounce + `db.notes.put`), async `initialData` loader, `handleKeyChange` with epoch guard (CR-01 fix), `CaptureUpdateAction.NEVER` on `updateScene`, `event.source !== window.parent` guard (WR-02 fix), `isUrlPush` shape validation. DB never imported in `background.ts`. |
| `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs` | Playwright headed-Chromium validation harness | VERIFIED | Exists, runs, emits `<RESULT_JSON>`. All four assertion rows PASS per SUMMARY evidence: `saveRestore`, `extensionOriginDb`, `swSurvival`, `spaReKey`. |

---

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `entrypoints/content.ts` | `lib/normalizeUrl.ts` | `import { normalizeUrl }` + call on `location.href` | WIRED | Line 7: `import { normalizeUrl } from '@/lib/normalizeUrl'`; line 81: `normalizeUrl(location.href)` |
| `entrypoints/content.ts` | iframe (URL_PUSH send) | `contentWindow?.postMessage(... , '*')` | WIRED | Line 83: `win.postMessage({ type: URL_PUSH, normalizedUrl } satisfies UrlPushMessage, '*')`. targetOrigin is `'*'` — empirically required for cross-process extension iframes; delivery limitation documented inline with accepted T-02-02 posture. |
| `components/OverlayApp.tsx` | `lib/db.ts` | `db.notes.put` (write) + `db.notes.get` (read) | WIRED | Line 141: `await db.notes.put(record)` inside Dexie `'rw'` transaction; line 199: `db.notes.get(nextKey)` in `handleKeyChange`; line 314: `db.notes.get(key)` in `initialData`. |
| `components/OverlayApp.tsx` | `@excalidraw/excalidraw` | `hashElementsVersion` change gate + `CaptureUpdateAction.NEVER` | WIRED | Line 5: imported. Line 156: `hashElementsVersion(elements)`. Line 219: `captureUpdate: CaptureUpdateAction.NEVER`. |
| `components/OverlayApp.tsx` | URL_PUSH origin validation | `event.source !== window.parent` + `isUrlPush(event.data)` | WIRED | Line 262: `if (event.source !== window.parent) return;`. Line 263: `if (!isUrlPush(event.data)) return;`. Note: origin check is on `event.source`, NOT `event.origin` (the latter would be the host-page origin, which can never equal the extension origin for content-script postMessage — this is the documented WR-01/WR-02 resolution). |
| `lib/db.ts` | `dexie` | `class NotesDB extends Dexie` | WIRED | Line 20: `import Dexie, { type Table } from 'dexie'`. Line 37: `extends Dexie`. Schema `'&normalizedUrl, updatedAt'` at line 43. |

---

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|---------------|--------|--------------------|--------|
| `components/OverlayApp.tsx` — `initialData` | `rec` from `db.notes.get(key)` | Dexie IndexedDB via `overlay-notes/notes` store | Yes — real DB query keyed by normalized URL; returns actual serialized scene string or `undefined` | FLOWING |
| `components/OverlayApp.tsx` — `onChange` autosave | `elements`, `appState`, `files` from Excalidraw `onChange` callback | Live Excalidraw canvas scene | Yes — `serializeScene(elements, appState, files)` → `db.notes.put(record)` | FLOWING |
| `components/OverlayApp.tsx` — `handleKeyChange` | `rec` from `db.notes.get(nextKey)` | Dexie IndexedDB via `overlay-notes/notes` store | Yes — real DB query for new key; feeds `sceneToInitialData` → `updateScene` | FLOWING |
| `entrypoints/content.ts` — `sendUrlPush` | `normalizedUrl` from `normalizeUrl(location.href)` | Host page `location.href` (real URL) | Yes — pure transformation, no hardcoded values | FLOWING |

---

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| `bun run compile` exits 0 | `bun run compile` | Exit 0 (no tsc errors) | PASS |
| Build output exists | `test -f .output/chrome-mv3/manifest.json` | File present | PASS |
| `background.ts` does not import `lib/db` | `grep -n "lib/db" entrypoints/background.ts` | No match | PASS |
| `webNavigation` permission absent | `grep -q "webNavigation" entrypoints/content.ts wxt.config.ts` | No match | PASS |
| `dexie` in package.json | `grep '"dexie"' package.json` | `"dexie": "^4.4.4"` | PASS |

---

### Probe Execution

No conventional probe scripts at `scripts/*/tests/probe-*.sh`. The phase declared a Playwright validation harness at `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs`. That harness requires a headed display and a pre-built extension; it cannot be run in the current non-interactive environment. The harness evidence is taken from the SUMMARY (committed, documented green run post-fix at commit `4bd35e1`), cross-checked against the code-level implementation that enables each assertion. See the note in Human Verification about the one gap the harness does not close (IN-01).

---

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|----------|
| PERSIST-01 | 02-03, 02-04 | Annotations auto-saved locally as user draws, no explicit save action | SATISFIED | `onChange` + `hashElementsVersion` gate + 600 ms debounce + `db.notes.put`. Harness `saveRestore` PASS. |
| PERSIST-02 | 02-02, 02-03, 02-04 | Saved annotations restored on revisit, normalized URL key, SPA navigation covered | SATISFIED | Single-source `normalizeUrl`, content-script sends on mount + SPA events, OverlayApp restores via `initialData` and `updateScene`. Harness `saveRestore` + `spaReKey` PASS. |
| PERSIST-05 | 02-03, 02-04 | Notes in extension's own storage, not host page storage; survive host-data-clear + SW termination | SATISFIED | `db` instantiated only in iframe (chrome-extension origin). `background.ts` has no `db` import. Harness `extensionOriginDb` + `swSurvival` PASS. |
| PERSIST-06 | 02-01 | Sync-ready data model (stable element IDs, normalized URL key, timestamps, schema version) | SATISFIED | `NoteRecord` carries `normalizedUrl`, `schemaVersion`, `createdAt` (preserved via CR-02 fix), `updatedAt`. Version(2) migration demo in `lib/db.ts`. |

**Orphaned requirements check:** REQUIREMENTS.md maps PERSIST-03 and PERSIST-04 to Phase 4. No requirement mapped to Phase 2 in REQUIREMENTS.md is unaccounted for.

---

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `components/OverlayApp.tsx` | ~294 | Unmount cleanup calls `writePendingSave` which ends in `void db.notes.put(...)` (fire-and-forget) | Info | The very last sub-600ms stroke before toggle-off may not commit before the iframe is torn down. Code comment acknowledges this. Does not defeat PERSIST-01 (steady-state debounce covers normal usage). WR-03 from review — open, not a phase-goal blocker. |
| `components/messages.ts` | 82 | `isUrlPush` accepts empty string as valid `normalizedUrl` | Info | A forged push with `normalizedUrl: ''` would create a junk DB record. `normalizeUrl` never produces `''` for a valid href. WR-04 from review — open, not a phase-goal blocker. |
| `entrypoints/content.ts` | 81 | `normalizeUrl(location.href)` called with no try/catch inside the monkeypatched `pushState` wrapper | Info | Throws on invalid/opaque hrefs (e.g. `about:blank`). Would propagate into host page's `pushState` call site. WR-05 from review — open, not a phase-goal blocker for normal http(s) pages. |
| `entrypoints/content.ts` | 108–111 | History monkeypatch teardown restores the captured function unconditionally | Info | If a third party patched `history.pushState` while the overlay was active, teardown clobbers their patch. WR-06 from review — open, accepted for v1. |

No blockers. No `TBD`, `FIXME`, or `XXX` markers found in any phase file.

---

### Human Verification Required

#### 1. On-Canvas Repaint After Reload

**Test:** Build the extension (`bun run build`), load it unpacked in Chrome, navigate to any page, toggle the overlay, draw one or more shapes, wait ~1 second, reload the page, toggle the overlay back on, and observe the canvas.
**Expected:** The shapes drawn before reload are visible on the canvas immediately after toggling on — not just present in the IndexedDB record, but visually rendered.
**Why human:** The Playwright harness (`persist-validate.cjs`) proves the IndexedDB record survives reload by reading the stored record from inside the overlay iframe both before and after reload. It does NOT independently verify that `initialData` / `handleKeyChange` successfully repainted the canvas — the harness has no access to the live React scene (no API exposed). A visual check closes IN-01 from the code review.

#### 2. DevTools Storage Visibility

**Test:** While using the extension, open Chrome DevTools → Application → Storage → IndexedDB and inspect what is listed.
**Expected:** The `overlay-notes` database (with a `notes` object store containing records keyed by the normalized page URL) appears under the `chrome-extension://<id>` origin, NOT under the host page's origin.
**Why human:** Confirms the DevTools-visible manifestation of the PERSIST-05 architectural decision. The harness proves this programmatically but a human review of the DevTools tree validates that the storage is interpretable by a developer (not just readable by a script).

---

### Gaps Summary

No gaps blocking goal achievement. All four success criteria are verified in the codebase with substantive, wired, data-flowing implementations. The two critical defects found in the code review (CR-01 re-key save race, CR-02 `createdAt` destruction) were fixed in commit `4bd35e1` and are confirmed resolved in the current code. The four open warnings (WR-03 through WR-06) are edge-case robustness concerns that do not defeat any success criterion under normal usage — they are logged for the developer's triage but are not phase blockers.

The two human verification items above are standard visual/DevTools acceptance checks; all automated signals are green.

---

_Verified: 2026-06-25_
_Verifier: Claude (gsd-verifier)_
