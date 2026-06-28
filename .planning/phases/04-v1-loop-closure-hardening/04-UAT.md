---
status: testing
phase: 04-v1-loop-closure-hardening
source: [04-VERIFICATION.md]
started: 2026-06-28T00:00:00Z
updated: 2026-06-28T00:00:00Z
---

## Current Test

number: 1
name: Badge discoverability appear/disappear (PERSIST-03 / criterion 1)
expected: |
  On a fresh page with no notes the toolbar icon shows NO badge. Toggle the overlay
  on and draw — within ~1s the toolbar shows the brand-indigo '●' badge. Clear the
  page (popup) — the badge disappears and does NOT return after a few seconds.
awaiting: user response

## Tests

### 1. Badge discoverability appear/disappear (PERSIST-03 / criterion 1)
expected: Fresh page, no notes -> toolbar icon shows NO badge. Toggle overlay on + draw -> within ~1s a brand-indigo '●' badge appears. Clear the page -> badge disappears and stays gone after a few seconds.
why_human: background.ts sets/clears the per-tab badge on every REPORT_STATE/NOTES_CHANGED/tab-activate (statically verified); the live appear-within-~1s and stays-gone timing is a real-browser observation.
result: [pending]

### 2. Popup management surface (criterion 3)
expected: Clicking the toolbar icon opens a popup showing an overlay on/off toggle, a read-only Mode indicator (Annotate / Browse (read-only)), and a Clear-page-notes button. Clear is DISABLED on a page with no notes and ENABLED after drawing.
why_human: PopupApp.tsx renders all three controls and gates Clear on st.hasNotes (statically verified); confirm the rendered popup + enabled/disabled transition in a real Chrome session.
result: [pending]

### 3. Clear-all with two-step confirm (PERSIST-04 / criterion 2)
expected: Click 'Clear page notes' -> inline two-step Confirm/Cancel appears (NOT one-click, NOT window.confirm). Cancel restores the single Clear button and keeps notes. Confirm deletes all notes for the page; drawings vanish and the badge disappears.
why_human: Two-step inline confirm + race-safe CLEAR_PAGE routing is statically verified (PopupApp.tsx + background.ts); confirm the no-accidental-loss UX and actual deletion on a real page.
result: [pending]

### 4. Per-tab state survives navigation + tab switching (criterion 3)
expected: Notes on tab A and none on tab B -> switching tabs shows the badge only on A. On a SPA (Notion) navigating A->B->A clears the badge on un-noted B and restores it on A. A section-anchor/hash change (Wikipedia) keeps the same badge (hash ignored in the URL key).
why_human: The SW per-tab Map + self-heal on every REPORT_STATE and the normalizeUrl hash-drop are statically verified; per-tab/SPA correctness is a live multi-tab observation.
result: [pending]

### 5. Full real-site loop across 5 sites (SC-4 / criterion 4) — the harness gate
expected: Run `bun run build` then `node .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs "$(pwd)/.output/chrome-mv3" all` headed. The matrix shows each reachable site PASS for save (record+badge '●'), restore (count+badge), the site-specific stress, and the overlay-ON clear-race (record stays deleted, badge stays empty). The popup row PASSes on the GitHub strict-CSP context. Unreachable sites SKIP, never FAIL.
why_human: Headed Chromium + loaded unpacked extension + live network to arXiv/MDN/Wikipedia/Notion/GitHub cannot run in the headless orchestrator; this is the executable proof of the closed loop, run by a human.
result: [pending]

## Summary

total: 5
passed: 0
issues: 0
pending: 5
skipped: 0
blocked: 0

## Gaps
