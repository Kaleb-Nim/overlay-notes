---
phase: 04-v1-loop-closure-hardening
verified: 2026-06-28T00:00:00Z
status: human_needed
score: 3/4 must-haves verified
behavior_unverified: 1
overrides_applied: 0
re_verification: false
behavior_unverified_items:
  - truth: "The complete annotate-save-close-reopen-restore loop works on 5+ real study sites (arXiv, MDN, Wikipedia, Notion, GitHub), with the badge appearing and disappearing correctly (SC-4 / PERSIST-03)"
    test: "Build (`bun run build`), load `.output/chrome-mv3` unpacked, then run the headed harness `node .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs \"$(pwd)/.output/chrome-mv3\" all` (or per-site), and/or eyeball 2-3 real sites."
    expected: "Per site: draw -> record saved + badge '●' appears; reload + re-summon -> same element count restores + badge still '●'; clear -> record deleted + badge disappears and STAYS gone. Unreachable sites SKIP, never FAIL."
    why_human: "loop-validate.cjs is statically complete (559 lines, all 5 sites, getBadgeText per-tab reads, popup + double-wait clear-race assertions) and node --check clean, but it is headless:false by design and requires a loaded unpacked extension + live network to five external sites. That end-to-end run is the designated human-verify gate; no headless automation can close it."
human_verification:
  - test: "Badge discoverability appear/disappear (PERSIST-03 / criterion 1)"
    expected: "On a fresh page with no notes the toolbar icon shows NO badge. Toggle the overlay on and draw — within ~1s the toolbar shows the brand-indigo '●' badge. Clear the page (popup) — the badge disappears and does NOT return after a few seconds."
    why_human: "background.ts sets/clears the per-tab badge via chrome.action.setBadgeText on every REPORT_STATE/NOTES_CHANGED/tab-activate (statically verified); the live appear-within-~1s and stays-gone timing is a real-browser observation."
  - test: "Popup management surface (criterion 3)"
    expected: "Clicking the toolbar icon opens the popup showing: an overlay on/off toggle, a read-only Mode indicator (Annotate / Browse (read-only)), and a Clear-page-notes button. Clear is DISABLED on a page with no notes and ENABLED after drawing."
    why_human: "PopupApp.tsx renders all three controls and gates Clear on st.hasNotes (statically verified); confirm the rendered popup + enabled/disabled transition in a real Chrome session."
  - test: "Clear-all with two-step confirm (PERSIST-04 / criterion 2)"
    expected: "Click 'Clear page notes' -> an inline two-step Confirm/Cancel appears (NOT a one-click delete, NOT window.confirm). Cancel restores the single Clear button and keeps the notes. Confirm deletes all notes for the page; the drawings vanish and the badge disappears."
    why_human: "Two-step inline confirm + race-safe CLEAR_PAGE routing is statically verified (PopupApp.tsx + background.ts); confirm the no-accidental-loss UX and the actual deletion on a real page."
  - test: "Per-tab state survives navigation + tab switching (criterion 3)"
    expected: "With notes on tab A and none on tab B, switching tabs shows the badge only on A. On a SPA (e.g. Notion), navigating A->B->A clears the badge on the un-noted B and restores it on A. A section-anchor/hash change (e.g. Wikipedia) keeps the same badge (hash is ignored in the URL key)."
    why_human: "The SW per-tab Map + self-heal on every REPORT_STATE and the normalizeUrl hash-drop are statically verified; per-tab/SPA correctness is a live multi-tab observation."
  - test: "Full real-site loop across 5 sites (SC-4 / criterion 4) — the harness gate"
    expected: "Run `bun run build` then `node .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs \"$(pwd)/.output/chrome-mv3\" all` headed. The emitted matrix shows each reachable site PASS for save (record+badge), restore (count+badge), the site-specific stress, and the overlay-ON clear-race (record stays deleted, badge stays empty). The popup row PASSes on the GitHub (strict-CSP) context."
    why_human: "Headed Chromium + loaded unpacked extension + live network to arXiv/MDN/Wikipedia/Notion/GitHub cannot run in this headless orchestrator; this is the executable proof of the closed loop, run by a human."
---

# Phase 4: V1 Loop Closure & Hardening — Verification Report

**Phase Goal:** The full annotate-save-close-reopen-restore loop is discoverable and manageable, and works reliably across real study sites.
**Verified:** 2026-06-28
**Status:** human_needed (3/4 success criteria code-verified; SC-4 real-site loop is the designated headed human-verify gate)
**Requirements:** PERSIST-03, PERSIST-04

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC-1 | The extension icon shows a badge/indicator when the current page has saved notes, so restored notes are discoverable (PERSIST-03) | VERIFIED | `entrypoints/background.ts`: badge background set once to brand indigo `#6741d9` on `onInstalled` (line 77); per-tab `chrome.action.setBadgeText({ tabId, text: has ? '●' : '' })` recomputed (set OR clear) on every `REPORT_STATE` (line 96), on relayed `NOTES_CHANGED` (lines 106-109), and re-asserted on `tabs.onActivated` (line 173). Self-heals from a cold SW via live `db.notes.get` (lines 89, 120, 166). `tabs.onRemoved` housekeeps the Map (line 178). `tsc --noEmit` + `wxt build` clean. |
| SC-2 | User can clear all annotations for the current page from the popup, with a confirmation step that prevents accidental loss (PERSIST-04) | VERIFIED | `components/PopupApp.tsx`: "Clear page notes" button (line 90) opens an INLINE two-step Confirm/Cancel (lines 92-111) — never `window.confirm`; disabled when `!st.hasNotes` (line 87). Confirm dispatches `CLEAR_PAGE` (line 58). `background.ts` CLEAR_PAGE handler is popup-origin-gated (`!sender.tab`, T-04-02) and race-safe: overlay LIVE -> relay `CLEAR_PAGE` to the iframe (iframe owns the scene-clear + delete, Pitfall 3); overlay OFF -> direct `deleteNote` (lines 148-160), then clears the badge. |
| SC-3 | The popup exposes the per-tab overlay toggle, the current mode indicator, and the clear-page action, with per-tab state that survives navigation (PERSIST-03/04) | VERIFIED | `PopupApp.tsx` exposes all three: toggle -> `TOGGLE_OVERLAY_FROM_POPUP` (lines 50-55, OD-4 distinct from the keyboard path), a DISPLAY-ONLY mode indicator (lines 78-81, OD-5), and the clear action (lines 83-112). Per-tab state: `background.ts` keeps an in-memory `Map<tabId, TabState>` (no `storage` permission, OD-3) that self-heals because the content script reports its URL on inject + every route change; `GET_TAB_STATE` does a live `hasNotes` read (Pitfall 4, lines 118-126) and returns a neutral default for a cold SW (lines 129-134). Badge never sticks across SPA nav (Pitfall 5). |
| SC-4 | The complete annotate-save-close-reopen-restore loop works on 5+ real study sites (arXiv, MDN, Wikipedia, Notion, GitHub), with the badge appearing and disappearing correctly | PRESENT_BEHAVIOR_UNVERIFIED | The executable proof — `.claude/skills/chrome-extension-dev/scripts/loop-validate.cjs` (559 lines, CommonJS, `node --check` clean) — is statically complete: per-site LOOP save/restore with `readExtDbRecord` + `readBadge` (`chrome.action.getBadgeText` per tabId), site-specific stress (Wikipedia hash, Notion `pushState` re-key, GitHub strict-CSP), the overlay-ON double-wait clear-race row, and the popup render/toggle/two-step-clear row on the GitHub context. The headed multi-site run is the designated human-verify gate (see Human Verification #5). |

**Score:** 3/4 truths verified (1 present — behavior unverified pending the headed real-site run; 0 failed)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `components/messages.ts` | 5 new Phase-4 message triads + `TabStateView` (REPORT_STATE, NOTES_CHANGED, GET_TAB_STATE, TOGGLE_OVERLAY_FROM_POPUP, CLEAR_PAGE) with runtime guards | VERIFIED | 04-01 foundation; 6 prior triads + `version(1)` schema untouched. Imported by background.ts (lines 2-11), PopupApp.tsx (lines 2-7), content.ts, OverlayApp.tsx. |
| `lib/db.ts` | `hasNotes` + `deleteNote` SW-safe helpers | VERIFIED | 04-01; `deleteNote` consumed by background.ts (line 1, 155). `db.notes.get` live reads used for badge self-heal. |
| `entrypoints/background.ts` | SW = per-tab authority + badge driver; `onClicked` removed (popup suppresses it, Pitfall 1) | VERIFIED | `defineBackground`; single onMessage router with trust-boundary gating (content-origin requires `sender.tab?.id`; popup-origin requires `!sender.tab`); keyboard `toggle-overlay` command retained as the direct toggle path. |
| `components/OverlayApp.tsx` | iframe emits NOTES_CHANGED at the 0<->>0 boundary; race-safe CLEAR_PAGE handler | VERIFIED | Wired to the new contracts (import at top); `tsc` + `wxt build` clean after merge. |
| `entrypoints/popup/index.html` + `main.tsx` + `components/PopupApp.tsx` | WXT popup entrypoint + React popup | VERIFIED | `action.default_popup=popup.html` asserted by the executor at build; popup.html correctly ABSENT from web_accessible_resources (directly-navigable extension page). |
| `wxt.config.ts` | popup registered as the action default_popup; `activeTab` permission; `toolbar.html` preserved in WAR | VERIFIED | Executor build assertion: `permissions=["activeTab"]`, `toolbar.html` retained in WAR, `popup.html` absent from WAR. |
| `.claude/skills/chrome-extension-dev/scripts/loop-validate.cjs` | real-site loop + badge + popup + clear-race harness mirroring persist-validate.cjs | VERIFIED (static) | 559 lines, CommonJS, `node --check` clean; all required symbols present (`loadChromium`, `launch`, `runSiteLoop`, `popupAssertions`, `clearViaSw`, `getBadgeText`, `popup.html`, `results.clearRace`, `RESULT_JSON`, `process.exit(0)`). Headed run = human gate. |

### Requirements Coverage

| Requirement | Plans | Description | Status | Evidence |
|-------------|-------|-------------|--------|----------|
| PERSIST-03 | 04-01, 04-02, 04-03 | Extension shows a badge/indicator when the page has saved notes | VERIFIED (code) | SC-1 badge driver in background.ts; loop-validate.cjs proves it per-tab across 5 sites at the headed gate. |
| PERSIST-04 | 04-01, 04-02, 04-03 | User can clear all annotations for the page, with a confirmation step | VERIFIED (code) | SC-2 two-step popup confirm + race-safe CLEAR_PAGE; loop-validate.cjs clear-race row proves the cleared record stays deleted. |

Both Phase-4 requirements appear in all three plans' `requirements` fields. None orphaned.

### Integration / Build Gate

| Gate | Result |
|------|--------|
| `tsc --noEmit` (whole project, all phases) after each wave merge | PASS (exit 0) |
| `wxt build` (production MV3 bundle) after Wave 2 | PASS — full `.output/chrome-mv3` incl. popup.html |
| `node --check` loop-validate.cjs | PASS |
| Cross-plan dependency chain (04-01 -> 04-02 -> 04-03) | Each wave forked from the prior wave's merged HEAD (baseRef=head); foundation present before consumers built. |

Note: an early post-merge `tsc` failure on `entrypoints/content.ts:357` (`/toolbar.html` not assignable) was a STALE gitignored `.wxt/` generated-types artifact (the toolbar entrypoint landed in Phase 3, the main checkout's `.wxt` predated it) — resolved by `bunx wxt prepare`; not a Phase-4 regression. LSP "Cannot find module '@/...'" / "Cannot find name 'browser'" diagnostics are the same stale-`.wxt` class and are contradicted by the clean `tsc`/`wxt build`.

### Anti-Patterns

No new permissions (only `activeTab`), no `storage` grant (in-memory Map by design), no stubs, no debt markers, no new production attack surface (04-03 adds test tooling only under `.claude/skills/`). The `loop-validate.cjs` `★ extId` editor hint is a false positive — `results.__meta.extId` is dynamically attached (line 115) before it is read (line 506); valid JS in an un-typechecked `.cjs`.

---

## Human Verification Required

Load the unpacked extension: `bun run build`, then `chrome://extensions` -> Developer mode -> Load unpacked -> `.output/chrome-mv3`. Then run the items in the `human_verification` frontmatter (and the harness gate). These are persisted to `04-UAT.md`; run them via `/gsd-verify-work 4`.

_Verified: 2026-06-28_
_Verifier: Claude (orchestrator, in-place per repo convention) — code criteria 1-3 verified; SC-4 real-site loop deferred to the headed human-verify gate_
