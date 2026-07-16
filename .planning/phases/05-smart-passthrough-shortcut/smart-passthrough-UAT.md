---
status: testing
phase: 05-smart-passthrough-shortcut
source: [05-02-PLAN.md, 05-RESEARCH.md]
started: 2026-06-29T00:00:00Z
updated: 2026-06-29T00:00:00Z
---

## Current Test

number: 1
name: MV3 popup non-misreport during idle-passthrough (O7)
expected: |
  With the overlay in annotate idle-passthrough (Selection tool active, nothing
  selected, clicks reaching the page), open the extension action popup. It must
  still report "annotate" (not a phantom sub-state) and the toolbar badge must be
  unchanged — the popup models only annotate/browse, which stays correct.
awaiting: user response

## Tests

These four rows are **human-verify by nature** — they are NOT failures and are NOT
Playwright-addressable (per project memory: the MV3 action popup and the main-world
`history.pushState` re-key are not reliably drivable from a headed automation page
context; the macOS glyph and the re-grab "feel" are subjective UX judgments). The
**automated** Phase-5 rows (idle-passthrough, capture-on-tool, capture-on-selection,
no-flip-mid-drag, first-frame-grab, regrab-from-idle, browse-unchanged, shortcut-hint)
are covered by `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs`
— run `node smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all` and read its
PASS/FAIL matrix for those.

### 1. MV3 popup non-misreport during idle-passthrough (O7)
steps: |
  1. Load the unpacked `.output/chrome-mv3` build and turn the overlay on (annotate).
  2. Draw a rectangle, then press Escape so the Selection tool is active with nothing
     selected — the toolbar should read "Annotate · click-through" and clicks should
     reach the page (idle-passthrough).
  3. Click the extension's toolbar action icon to open the popup.
expected: The popup reports the mode as **annotate** (it does not invent a third
  "passthrough" state), and the per-tab badge is unchanged. The popup/`TabStateView`
  model only annotate/browse, so it stays correct during idle-passthrough.
why_human: The MV3 action popup DOM is not reliably drivable from the page context in
  headed Playwright (project memory); confirming the popup does not misreport is a
  manual check.
result: [pending]

### 2. SPA re-key intent re-derivation (Pitfall 5)
steps: |
  1. On a real `history.pushState` SPA (e.g. a GitHub repo file tree, or any in-app
     navigation that does NOT do a full document load), turn the overlay on and draw.
  2. Navigate in-app (a pushState route change) so the overlay re-keys to the new URL.
  3. After navigation, exercise the canvas: leave it idle (Selection + empty), then
     pick a tool / select an element.
expected: After the re-key the overlay's click-through state matches the LIVE
  tool/selection — idle (Selection + nothing) → clicks pass through (`'none'`);
  a tool active or an element selected → captures (`'auto'`). No stuck capture and no
  stuck passthrough carried over from the pre-navigation page.
why_human: The main-world pushState re-key path is the known not-Playwright-addressable
  item (project memory); the intent re-derivation across a real SPA re-key must be
  confirmed live.
result: [pending]

### 3. macOS shortcut glyph (D4 / MODE-05)
steps: |
  1. On **macOS**, look at the toolbar button.
  2. (If available) repeat on a non-mac platform (Windows/Linux).
  3. With a screen reader active, focus the toolbar button.
expected: On macOS the hint renders **⌥⇧E**; on non-mac it renders **Alt+Shift+E**.
  The button's `aria-keyshortcuts` is announced as **Alt+Shift+E** regardless of the
  displayed glyph.
why_human: Emulating a foreign platform UA in headed automation is unreliable, so the
  per-platform glyph rendering is a manual check (the harness only asserts the hint is
  one of the two and that aria-keyshortcuts is the canonical combo).
result: [pending]

### 4. Re-grab UX feel + indicator legibility (A4 / O5)
steps: |
  1. Open a fresh overlay on a study page — confirm it starts captured (you can pick a
     tool from the Excalidraw palette) until your first engagement, which then feels
     natural rather than surprising.
  2. Go idle (Selection + nothing) so it enters "Annotate · click-through"; confirm the
     muted/outlined-green state + the "click to grab" micro-hint read clearly as "why
     are my clicks reaching the page, and how do I get back".
  3. From idle-passthrough, re-grab an existing drawing two ways: (a) click the toolbar
     button, then click the drawing to select it; (b) press Alt+Shift+E, then click the
     drawing. Both must restore canvas control (no dead-end where a visible sketch is
     un-selectable).
expected: The fresh-overlay-captured-until-first-engagement behavior feels right; the
  "Annotate · click-through" + "click to grab" indicator is legible; and both the
  toolbar button and Alt+Shift+E re-grab an existing drawing with no dead-end.
why_human: "Least-surprising" re-grab UX and indicator legibility (A4 / O5) are
  subjective quality judgments; the harness proves the mechanics (regrab-from-idle PASS)
  but not the feel.
result: [pending]

## Summary

total: 4
passed: 0
issues: 0
pending: 4
skipped: 0
blocked: 0

## Gaps

None — the automated Playwright-addressable rows are covered by
`smart-passthrough-validate.cjs`; these four rows are the deliberate human-verify
complement (popup non-misreport, SPA re-key, macOS glyph, re-grab UX), not failures.
