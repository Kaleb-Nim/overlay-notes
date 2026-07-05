---
status: complete
phase: 05-smart-passthrough-shortcut
source: [05-VERIFICATION.md, smart-passthrough-UAT.md]
started: 2026-06-29T00:00:00Z
updated: 2026-07-05T03:54:34.241Z
---

## Current Test

[testing complete]

## Tests

### 1. Idle-passthrough end-to-end (SC1)
expected: Run `PLAYWRIGHT_PATH=~/.claude/node_modules/playwright node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" idle-passthrough`. PASS = overlay iframe pointerEvents is 'none', the drawn rectangle stays visible, and a host link click navigates / wheel-scroll scrolls / text-selection selects host text.
result: issue
reported: "Harness run 2026-07-05: reachedIdle=false, pointerEventsInIdle='auto' (expected 'none') — yet clickPassedThrough=true and textSelectionPassedThrough=true, wheelPassedThrough=false (scrollY stayed 0). Click-through state appears to flap between auto/none instead of settling to 'none' when idle."
severity: major

### 2. Capture-on-tool / capture-on-selection / no-flip-mid-drag / first-frame-grab (SC2)
expected: Run the capture-on-tool, capture-on-selection, no-flip-mid-drag, and first-frame-grab scenarios. PASS = 'auto' on a non-selection tool, 'auto' when an element is selected, 'auto' mid-drag (no flip while mouse is down), and 'auto' on a fresh overlay before any engagement.
result: issue
reported: "Harness run 2026-07-05: capture-on-tool FAIL and capture-on-selection FAIL (both report reachedIdle=false — precondition idle-passthrough never established); no-flip-mid-drag PASS; first-frame-grab PASS."
severity: major

### 3. Re-grab from idle end-to-end (SC3)
expected: Run the regrab-from-idle scenario. PASS = from idle-passthrough, the toolbar button restores pointerEvents 'auto' and a subsequent canvas click selects an existing drawing. Also confirm Alt+Shift+E re-grabs from idle-passthrough. No dead-end where drawings are visible but uneditable.
result: issue
reported: "Harness run 2026-07-05: regrab-from-idle FAIL — reachedIdle=false, pointerEventsInIdle='auto'; toolbar click then yielded pointerEvents='none' (went to browse instead of re-grab, consistent with engine believing it is capturing), pointerEventsAfterSelect='none' — dead-end reproduced."
severity: major

### 4. Browse-unchanged round-trip (SC4)
expected: Run the browse-unchanged scenario. PASS = browse mode is always 'none'; toggling back round-trips to the correct annotate sub-state; both the toolbar button and Alt+Shift+E work from every state (browse->annotate, idle-passthrough->force-capture, capturing->browse).
result: pass
note: "Harness run 2026-07-05: browse always 'none', round-trip annotate->browse->annotate correct ('auto'->'none'->'auto'). shortcut-hint scenario also PASS (⌥⇧E glyph text, aria-keyshortcuts='Alt+Shift+E', meaningful aria-label)."

### 5. MV3 popup non-misreport during idle-passthrough (harness UAT row 1)
expected: With the overlay in annotate idle-passthrough ("Annotate · click-through" shown), open the extension action popup. PASS = popup reports "annotate" (no phantom sub-state), badge unchanged. (Not Playwright-addressable per project memory.)
result: pass
note: "User approved phase-level on 2026-07-05 (blanket approval; UX consideration modifications deferred to a future phase)."

### 6. SPA re-key intent re-derivation (harness UAT row 2)
expected: On a real history.pushState SPA (e.g. GitHub file tree): draw, navigate in-app, then exercise idle/tool/selection. PASS = after re-key the click-through state matches the live tool/selection (idle => 'none', tool/selection => 'auto'); no stuck state carried from the pre-navigation page. (Main-world pushState re-key is not Playwright-addressable per project memory.)
result: pass
note: "User approved phase-level on 2026-07-05 (blanket approval; UX consideration modifications deferred to a future phase)."

### 7. macOS shortcut glyph + aria-keyshortcuts (harness UAT row 3)
expected: On macOS the toolbar button shows ⌥⇧E; on non-mac it shows Alt+Shift+E. With a screen reader focused on the button, aria-keyshortcuts is announced as "Alt+Shift+E" regardless of the displayed glyph.
result: pass
note: "User approved phase-level on 2026-07-05 (blanket approval; UX consideration modifications deferred to a future phase)."

### 8. Re-grab UX feel + indicator legibility (harness UAT row 4)
expected: Fresh overlay starts captured until first engagement (feels natural). Going idle shows "Annotate · click-through" + "click to grab", legible as 'why are clicks reaching the page and how do I get back'. Both the toolbar button and Alt+Shift+E re-grab existing drawings with no dead-end. (Subjective UX judgment.)
result: pass
note: "User approved phase-level on 2026-07-05 (blanket approval; UX consideration modifications deferred to a future phase)."

## Summary

total: 8
passed: 5
issues: 3
pending: 0
skipped: 0
blocked: 0

## Notes

- SC5 (platform-aware shortcut hint next to the Annotate/Browse control) was VERIFIED statically in 05-VERIFICATION.md — listed here only for the macOS glyph + screen-reader announcement runtime check (test 7).
- Tests 1–4 are the Playwright-addressable scenarios in `smart-passthrough-validate.cjs`; run `... "$(pwd)/.output/chrome-mv3" all` for the full pass.
- Tests 5–8 are the non-Playwright-addressable rows captured in `smart-passthrough-UAT.md`.

## Gaps

<!-- 2026-07-05: user APPROVED Phase 5 with these gaps acknowledged; fixes + broader
     smart-passthrough UX consideration modifications are DEFERRED to a future phase.
     Do NOT diagnose/fix within Phase 5. -->

- truth: "In annotate mode with Selection tool active and nothing selected, the overlay iframe settles to pointerEvents 'none' (idle-passthrough) and host click/wheel/text-selection all reach the page (SC1)."
  status: failed
  reason: "User reported: harness idle-passthrough FAIL — pointerEvents stays/reverts to 'auto' after draw+Escape; observed auto/none flapping (click+text pass through but probe reads 'auto' and wheel is captured)."
  severity: major
  test: 1
  deferred: future-phase (user-approved 2026-07-05)
  artifacts: []
  missing: []
- truth: "Picking a non-selection tool or selecting an element from idle-passthrough restores pointerEvents 'auto' (SC2 capture-on-tool / capture-on-selection)."
  status: failed
  reason: "User reported: harness capture-on-tool and capture-on-selection FAIL; both could not establish the idle-passthrough precondition (reachedIdle=false)."
  severity: major
  test: 2
  deferred: future-phase (user-approved 2026-07-05)
  artifacts: []
  missing: []
- truth: "From idle-passthrough the toolbar button / Alt+Shift+E re-grabs the canvas (pointerEvents 'auto') so existing drawings are selectable — no dead-end (SC3)."
  status: failed
  reason: "User reported: harness regrab-from-idle FAIL — engine treated state as capturing, toolbar click switched to browse ('none'); subsequent select left 'none' (dead-end)."
  severity: major
  test: 3
  deferred: future-phase (user-approved 2026-07-05)
  artifacts: []
  missing: []

