---
status: testing
phase: 03-anchoring-mode-toggle
source: [03-VERIFICATION.md]
started: 2026-06-28T00:00:00Z
updated: 2026-06-28T00:00:00Z
---

## Current Test

number: 1
name: Perceptual scroll smoothness (ANCH-02)
expected: |
  Scroll a content-heavy page with annotations at various speeds (slow, medium, fast).
  Overlay on should feel indistinguishable from (or at most marginally different from)
  overlay off. No visible stuttering or frame drops.
awaiting: user response

## Tests

### 1. Perceptual scroll smoothness (ANCH-02)
expected: Scroll a content-heavy page with annotations at slow/medium/fast speeds. Overlay-on feels indistinguishable from (or marginally different than) overlay-off; no visible stuttering or frame drops.
why_human: longTaskCount === 0 is a coarse automated proxy; "no noticeable jank" is perceptual. The 03-03 coverage entry marks ANCH-02 human_judgment:true.
result: [pending]

### 2. CR-01 hotkey after drawing — visual/UX confirmation (MODE-01)
expected: Draw a sketch with the overlay on (canvas takes focus). Press Alt+Shift+E — mode switches annotate→browse (toolbar pill changes green/Annotate → grey/Browse; clicks pass through, text selectable). Press again to return to annotate. The hotkey works even after the canvas has focus.
why_human: Code + harness verified (toggledAfterCanvasFocus:true); confirms the experience on real hardware in a real Chrome session.
result: [pending]

### 3. Bidirectional toolbar click — visual/UX confirmation (MODE-01)
expected: Click the top-right toolbar button in annotate mode → enters browse mode (grey Browse pill). While in browse mode, click the same button → returns to annotate (green Annotate pill). The button is reachable in both modes without a keyboard shortcut.
why_human: Code + harness verified (bidirectional:true); confirms the control is usable without keyboard access.
result: [pending]

### 4. Mode indicator unmistakable in BOTH modes (MODE-02 visual quality)
expected: The toolbar button is visually distinct and immediately obvious — green pill + pencil glyph + "Annotate" in annotate mode; grey pill + eye glyph + "Browse" in browse mode. No ambiguity about the current mode.
why_human: Harness asserts distinct:true; "unmistakable" is a UX quality judgment requiring human confirmation.
result: [pending]

### 5. Browse mode pass-through and drawings visible (MODE-03 visual confirmation)
expected: In browse mode — saved drawings remain visible; clicking links works; text is selectable; scrolling passes through; the top-right toolbar button is still clickable; the overlay is invisibly click-through. Confirm on a real study page (arXiv / MDN / Wikipedia).
why_human: Harness verified on Gmail/Notion; this is visual UX quality confirmation on a real study page.
result: [pending]

### 6. Phase-2 persistence regression glance (visual sanity)
expected: Toggle the overlay off and on (or close/reopen the tab) — annotations restore correctly. On a SPA, navigate away and back — notes restore per URL.
why_human: Phase-3 gap closure modified content.ts (second-iframe lifecycle) and OverlayApp.tsx (badge removal). Already verified programmatically (persist-validate.cjs: saveRestore/extensionOriginDb/swSurvival/spaReKey all PASS, 0 console errors); this is a quick live glance.
result: [pending]

## Summary

total: 6
passed: 0
issues: 0
pending: 6
skipped: 0
blocked: 0

## Gaps
