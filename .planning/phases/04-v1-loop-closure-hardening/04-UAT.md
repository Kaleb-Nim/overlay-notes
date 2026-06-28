---
status: testing
phase: 04-v1-loop-closure-hardening
source: [04-VERIFICATION.md]
started: 2026-06-28T00:00:00Z
updated: 2026-06-28T00:00:00Z
---

## Current Test

number: 2
name: Popup management surface (criterion 3 / PERSIST-04 UI)
expected: |
  Click the extension toolbar icon. The popup shows an overlay on/off toggle, a
  read-only Mode indicator (Annotate / Browse (read-only)), and a Clear-page-notes
  button (disabled with no notes, enabled after drawing). Click Clear -> inline
  two-step Confirm/Cancel (never one-click); Cancel keeps notes; Confirm deletes
  them and the badge disappears.
awaiting: user response

## Tests

### 1. Badge appear/disappear (PERSIST-03 / criterion 1)
expected: No notes -> no badge. Draw -> brand-indigo '●' badge appears (~1s). Clear -> badge disappears and stays gone.
result: pass
note: Automated headed Playwright (loop-validate.cjs all) — badgeShowsDot:true after save+restore and badgeCleared:true after clear on arXiv, MDN, Wikipedia, Notion, GitHub.

### 2. Popup management surface (criterion 3 / PERSIST-04 UI)
expected: Toolbar icon opens popup with toggle + read-only Mode indicator + Clear (disabled when empty, enabled after draw) + two-step Confirm/Cancel; Cancel keeps notes; Confirm deletes + badge disappears.
why_human: Playwright cannot address the MV3 toolbar action popup as a Page; popup.html-as-page sets sender.tab and correctly fails the popup-origin !sender.tab gate (popup stays on Loading). Controls + clear path verified by code review + the automated clear-race row; the live render/click-through is a quick human check.
result: [pending]

### 3. Full annotate-save-close-reopen-restore loop on real sites (SC-4 / criterion 4)
expected: On real study sites: draw -> note saved + badge '●'; reload + re-summon -> notes restore + badge '●'.
result: pass
note: Automated headed Playwright (loop-validate.cjs all) — arXiv PASS, MDN PASS, Wikipedia PASS (+ hash-nav badge persists), GitHub PASS (strict-CSP, 0 violations), Notion loop PASS. Re-run any time: `bun run build && node .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs "$(pwd)/.output/chrome-mv3" all`.

### 4. Real-SPA badge re-key on pushState navigation (criterion 3)
expected: On a real SPA (e.g. Notion) with notes on page A, use the app's own in-page nav to an un-noted page B -> badge clears on B; return to A -> badge returns.
why_human: The headed harness drives the re-key via page.evaluate(history.pushState) in the page MAIN world, but content.ts patches pushState in the content script's ISOLATED world, so the synthetic nav is never intercepted (badge simply stays — inconclusive). popstate/hashchange paths ARE covered (Wikipedia hash stress PASSED). A real in-app nav is the faithful test.
result: [pending]

### 5. Clear-all mechanics + autosave-race (PERSIST-04 / Pitfall 3 / T-04-05)
expected: With the overlay on, clear the page -> record deleted + badge empty; the autosave must NOT re-create the record after the debounce window.
result: pass
note: Automated headed Playwright (loop-validate.cjs all) — clearRace PASS on all 5 sites: recordDeleted:true, badgeCleared:true, staysDeletedAfterRaceWait:true.

## Summary

total: 5
passed: 3
issues: 0
pending: 2
skipped: 0
blocked: 0

## Gaps
