---
phase: 05-smart-passthrough-shortcut
verified: 2026-06-29T00:00:00Z
status: passed
score: 1/5 must-haves verified
behavior_unverified: 4
overrides_applied: 0
behavior_unverified_items:
  - truth: "In annotate mode with the Selection tool active and nothing selected, clicking/scrolling/selecting text act on the underlying page while saved drawings stay visible."
    test: "Run the smart-passthrough-validate.cjs idle-passthrough scenario: draw a rect, press Escape to enter Selection+empty, then assert pointerEventsOf(overlay) === 'none' while inkBox is non-null AND a host click, wheel-scroll, and text-selection pass through to the page."
    expected: "pointerEvents on the overlay iframe is 'none', the drawn rectangle stays visible, and host clicks/scroll/text-selection reach the underlying page."
    why_human: "CSS pointer-events pass-through behavior and drawing visibility are runtime browser behaviors. The engine code (deriveWantsCapture returns false when idle, effectivePointerEvents returns 'none', applyEffective sets the iframe style) is present and wired, but the actual click-through behavior cannot be confirmed by static analysis. Harness scenario: idle-passthrough."
  - truth: "In annotate mode, the overlay captures input whenever a drawing tool is active OR at least one element is selected — drawing/moving/resizing behave as before."
    test: "Run smart-passthrough-validate.cjs capture-on-tool and capture-on-selection scenarios: from idle-passthrough, re-grab then pick 'r' -> assert pointerEvents 'auto'; click an existing rect to select it -> assert 'auto' until deselect."
    expected: "Overlay pointerEvents is 'auto' whenever a non-selection tool is active OR an element is selected; canvas captures input so drawing/moving/resizing work as before."
    why_human: "State transitions from wantsCapture=false to wantsCapture=true driven by Excalidraw appState changes are runtime events. The predicate (deriveWantsCapture) and the CAPTURE_INTENT message path are statically correct, but whether the actual Excalidraw appState fields fire correctly for each tool/selection interaction requires a headed browser. Harness scenarios: capture-on-tool, capture-on-selection, no-flip-mid-drag, first-frame-grab."
  - truth: "After idle-passthrough, the user can re-grab the canvas to select/edit existing drawings via a clear, discoverable affordance (no dead-end where existing drawings become uneditable)."
    test: "Run smart-passthrough-validate.cjs regrab-from-idle scenario: reach idle-passthrough, click the toolbar button, assert pointerEvents 'auto', then click an existing drawing to select it. Also verify Alt+Shift+E from idle-passthrough triggers re-grab."
    expected: "Toolbar button and Alt+Shift+E re-grab the canvas (forceCapture=true, pointerEvents='auto'); existing drawings become selectable/editable; no state exists where drawings are visible but permanently uneditable."
    why_human: "The re-grab UX flow (toolbar click -> postMessage -> handleToggleRequest -> forceCapture=true -> applyEffective -> iframe pointerEvents='auto' -> user can click drawing) is a multi-step runtime path through postMessage and DOM mutations. The state machine logic is statically correct but the end-to-end UX flow and the 'existing drawing selectable after re-grab' outcome require a headed browser. Harness scenario: regrab-from-idle."
  - truth: "Browse mode is unchanged (always fully click-through), and both toggles — toolbar button and Alt+Shift+E — keep working from every state."
    test: "Run smart-passthrough-validate.cjs browse-unchanged scenario: from annotate sub-states toggle to browse -> assert 'none'; toggle back -> assert round-trips to annotate. Also confirm Alt+Shift+E fires and is handled from every state."
    expected: "Browse mode pointerEvents is always 'none'; toolbar button and Alt+Shift+E cycle correctly through browse->annotate, idle-passthrough->force-capture, capturing->browse with no dead-end."
    why_human: "The end-to-end toggle paths involve postMessage from the toolbar/overlay iframe to the content script, keyboard event capture from the host document, and the resulting DOM mutations. The handleToggleRequest state machine is statically correct for all three states, but 'keeps working from every state' requires runtime exercising of each transition path. Harness scenario: browse-unchanged."
human_verification:
  - test: "Run smart-passthrough-validate.cjs idle-passthrough scenario against .output/chrome-mv3"
    expected: "pointerEvents of overlay iframe is 'none', ink stays painted (inkBox non-null), and a host link click navigates the page, wheel scroll scrolls the page, and text-select selects host text — while the drawn rectangle remains visible."
    why_human: "Headed browser required; CSS pointer-events pass-through and drawing visibility are runtime browser behaviors not verifiable by static analysis."
  - test: "Run smart-passthrough-validate.cjs capture-on-tool, capture-on-selection, no-flip-mid-drag, and first-frame-grab scenarios"
    expected: "Each scenario PASS: 'auto' on tool activation, 'auto' on element selection, 'auto' mid-drag (no flip while mouse.down), and 'auto' on fresh overlay before any engagement."
    why_human: "Excalidraw appState field transitions under actual user interaction require a headed browser. The deriveWantsCapture predicate reads undocumented internal fields whose live values are not greppable."
  - test: "Run smart-passthrough-validate.cjs regrab-from-idle scenario"
    expected: "From idle-passthrough, toolbar button click sets pointerEvents to 'auto' and a subsequent canvas click selects an existing drawing — no dead-end."
    why_human: "Re-grab UX is a multi-step postMessage + DOM mutation sequence requiring a live browser context."
  - test: "Run smart-passthrough-validate.cjs browse-unchanged scenario"
    expected: "Toggle to browse from any annotate sub-state yields pointerEvents 'none'; toggle back round-trips to annotate sub-state correctly."
    why_human: "Browse round-trip requires exercising the actual postMessage/keyboard-event paths end-to-end."
  - test: "MV3 popup non-misreport during idle-passthrough (UAT row 1)"
    expected: "With overlay in annotate idle-passthrough, the extension action popup still reports 'annotate', not a phantom sub-state. Badge is unchanged."
    why_human: "MV3 action popup DOM is not reliably drivable from a Playwright page context (project memory)."
  - test: "SPA re-key intent re-derivation on a real history.pushState SPA (UAT row 2)"
    expected: "After an in-app navigation, the overlay click-through state matches the live tool/selection — idle => 'none', tool/selection => 'auto'. No stuck state."
    why_human: "Main-world pushState re-key is the known not-Playwright-addressable path (project memory). The code handles it (handleKeyChange finally block re-normalizes CAPTURE_INTENT), but live SPA verification is required."
  - test: "macOS shortcut glyph rendering (UAT row 3)"
    expected: "On macOS the toolbar shows ⌥⇧E; on non-mac it shows Alt+Shift+E. aria-keyshortcuts is announced as 'Alt+Shift+E' by assistive technology regardless of glyph."
    why_human: "Platform UA emulation in headed Playwright is unreliable; macOS glyph requires a real macOS browser. aria-keyshortcuts announcement requires a screen reader."
  - test: "Re-grab UX feel and indicator legibility (UAT row 4)"
    expected: "Fresh overlay starts captured until first engagement (feels natural). 'Annotate · click-through' + 'click to grab' is legible as 'why are clicks reaching the page and how do I get back'. Toolbar button and Alt+Shift+E both re-grab existing drawings with no dead-end."
    why_human: "Subjective UX quality judgment and the 'feel' of the first-engagement transition cannot be verified programmatically."
---

# Phase 5: Smart-Passthrough + Shortcut Discoverability Verification Report

**Phase Goal:** In annotate mode the overlay stays out of the user's way — when they are not drawing or editing a selected element, clicks/scroll/text-selection reach the underlying page (the canvas does not capture the click or pan) — and the annotate/browse keyboard shortcut is discoverable from the toolbar.

**Verified:** 2026-06-29T00:00:00Z
**Status:** human_needed
**Re-verification:** No — initial verification

## Goal Achievement

### Observable Truths

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| 1 | In annotate mode with Selection tool active and nothing selected, clicking/scrolling/selecting text act on the underlying page while drawings stay visible. | PRESENT_BEHAVIOR_UNVERIFIED | `deriveWantsCapture` returns false when idle (tool==='selection', no selection, no mid-interaction). `effectivePointerEvents()` returns 'none' when !forceCapture && !wantsCapture. `applyEffective()` sets `currentIframe.style.pointerEvents`. All code wired. Runtime click-through behavior unexercised — harness scenario: idle-passthrough. |
| 2 | In annotate mode, the overlay captures input whenever a drawing tool is active OR at least one element is selected — drawing/moving/resizing behave as before. | PRESENT_BEHAVIOR_UNVERIFIED | `deriveWantsCapture` returns true for any non-selection tool, any selection, or any verified mid-interaction field (newElement, selectionElement, multiElement, editingTextElement, editingLinearElement, resizingElement, selectedElementsAreBeingDragged, isResizing, isRotating, cursorButton==='down'). Change-gated CAPTURE_INTENT post routes to applyEffective. State transitions require runtime. Harness scenarios: capture-on-tool, capture-on-selection, no-flip-mid-drag, first-frame-grab. |
| 3 | After idle-passthrough, the user can re-grab the canvas to select/edit existing drawings via a clear, discoverable affordance — no dead-end. | PRESENT_BEHAVIOR_UNVERIFIED | `handleToggleRequest()` handles all three states: browse→annotate (setMode), idle-passthrough→forceCapture=true (re-grab), capturing→browse. Toolbar button and Alt+Shift+E both route to handleToggleRequest. No code path leads to a dead-end. Re-grab UX flow requires a headed browser. Harness scenario: regrab-from-idle. |
| 4 | Browse mode is unchanged (always fully click-through), and both toggles — toolbar button and Alt+Shift+E — keep working from every state. | PRESENT_BEHAVIOR_UNVERIFIED | `effectivePointerEvents()` unconditionally returns 'none' when mode === 'browse'. handleToggleRequest state machine handles all three states. Both triggers (onModeKeydown line 311, REQUEST_MODE_TOGGLE branch line 410) route to handleToggleRequest. End-to-end toggle paths require runtime. Harness scenario: browse-unchanged. |
| 5 | The mode-toggle shortcut (Alt+Shift+E, rendered platform-aware, e.g. ⌥⇧E on macOS) is shown next to the Annotate/Browse control. | VERIFIED | ToolbarApp.tsx lines 82-85: platform detection via `navigator.userAgentData?.platform ?? navigator.platform`; `shortcutHint = isMac ? '⌥⇧E' : 'Alt+Shift+E'`. Lines 160-177: `<kbd>{shortcutHint}</kbd>` rendered inside the button. Line 129: `aria-keyshortcuts="Alt+Shift+E"` on the button. Shortcut is structurally always present next to the label. macOS glyph requires runtime (UAT row 3). |

**Score:** 1/5 truths verified (4 present, behavior-unverified — route to harness + UAT)

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `components/messages.ts` | Exports CAPTURE_INTENT const, CaptureIntentMessage, payload-validating isCaptureIntent; optional passthrough on SetModeMessage | VERIFIED | Lines 299-319: CAPTURE_INTENT, CaptureIntentMessage, isCaptureIntent with `typeof wantsCapture === 'boolean'` guard. Line 141: `passthrough?: boolean`. isSetMode unchanged (lines 150-158). |
| `components/OverlayApp.tsx` | Derives wantsCapture from live appState; posts change-gated CAPTURE_INTENT before isRestoringRef return; re-normalizes after SPA re-key | VERIFIED | Lines 57-73: deriveWantsCapture reads activeTool.type, selectedElementIds, and all 10 verified in-progress fields + cursorButton. Line 163: lastWantsCaptureRef. Lines 255-259: CAPTURE_INTENT post BEFORE isRestoringRef check (line 267). Lines 357-366: re-normalization in handleKeyChange finally block. |
| `entrypoints/content.ts` | forceCapture latch, effectivePointerEvents, applyEffective, broadcastSubState, overlay-source-gated CAPTURE_INTENT consumer, overloaded handleToggleRequest, overlay-off reset, toolbar 250px | VERIFIED | Lines 114-115: wantsCapture=false, forceCapture=true. Lines 224-227: effectivePointerEvents (browse='none', annotate=forceCapture||wantsCapture). Lines 233-250: broadcastSubState/applyEffective. Lines 281-294: handleToggleRequest (3-state). Lines 311/410: wired to onModeKeydown and REQUEST_MODE_TOGGLE. Lines 411-426: CAPTURE_INTENT consumer overlay-source-gated. Lines 373-374: overlay-off reset. Line 511: width 250px. |
| `components/ToolbarApp.tsx` | Consumes SetModeMessage.passthrough; renders three sub-states + platform-aware shortcut; aria-keyshortcuts; handleClick unchanged | VERIFIED | Line 39: passthrough state. Line 51: setPassthrough gated on mode==='annotate'. Lines 70-72: isBrowse/isAnnotatePassthrough/isAnnotateCapturing. Lines 82-85: isMac + shortcutHint. Lines 107-115: muted/outlined green for passthrough. Lines 153-157: "click to grab" micro-hint. Line 129: aria-keyshortcuts="Alt+Shift+E". Line 100: handleClick unchanged (REQUEST_MODE_TOGGLE). |
| `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` | Exists; mirrors anchor-mode-validate.cjs; 8 scenario rows; no production source modified | VERIFIED | File exists. `node --check` PASSES. Header documents all 8 scenarios: idle-passthrough, capture-on-tool, capture-on-selection, no-flip-mid-drag, first-frame-grab, regrab-from-idle, browse-unchanged, shortcut-hint. Non-addressable rows flagged human-verify. |
| `.planning/phases/05-smart-passthrough-shortcut/smart-passthrough-UAT.md` | Exists; 4 human-verify rows (popup non-misreport, SPA re-key, macOS glyph, re-grab UX) | VERIFIED | File exists. 4 rows present with concrete steps and expected outcomes. References automated harness for Playwright-addressable rows. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| OverlayApp CAPTURE_INTENT post | content.ts CAPTURE_INTENT consumer | window.parent.postMessage -> onIframeMessage branch | WIRED | OverlayApp line 258 posts `{ type: CAPTURE_INTENT, wantsCapture }` to window.parent. content.ts lines 411-426: isCaptureIntent(event.data) && event.source === currentIframe?.contentWindow gates the consumer; it calls applyEffective(). |
| content.ts CAPTURE_INTENT consumer | currentIframe.style.pointerEvents flip | applyEffective() | WIRED | Lines 424-426: wantsCapture set, latch released, applyEffective() called. Line 247: applyEffective sets iframe.style.pointerEvents = effectivePointerEvents(). |
| setMode('annotate') | forceCapture re-arm | setMode body | WIRED | Lines 261-264: on annotate, forceCapture=true, wantsCapture=false. Route through applyEffective(). |
| content.ts broadcastSubState | ToolbarApp passthrough rendering | SET_MODE{passthrough} -> isSetMode consumer | WIRED | Lines 233-238: broadcastSubState calls postModeToIframes(mode, effectivePointerEvents()==='none' && mode==='annotate'). Lines 213-216: postModeToIframes sends to both iframes with passthrough bool. ToolbarApp lines 46-52: isSetMode consumer sets passthrough state. |
| ToolbarApp handleClick | content.ts handleToggleRequest | REQUEST_MODE_TOGGLE -> onIframeMessage | WIRED | Line 100: handleClick posts REQUEST_MODE_TOGGLE. content.ts lines 407-410: isRequestModeToggle branch calls handleToggleRequest(). |
| host Alt+Shift+E keydown | handleToggleRequest | onModeKeydown -> handleToggleRequest | WIRED | Lines 303-313: onModeKeydown detects altKey+shiftKey+code=KeyE, calls handleToggleRequest(). |
| handleToggleRequest (browse state) | setMode('annotate') | direct call | WIRED | Lines 282-285: if mode === 'browse' -> setMode('annotate'). |
| handleToggleRequest (idle-passthrough) | forceCapture=true + applyEffective | direct mutation | WIRED | Lines 286-291: if effectivePointerEvents()==='none' -> forceCapture=true, applyEffective(). |
| handleToggleRequest (capturing) | setMode('browse') | direct call | WIRED | Lines 292-294: setMode('browse'). |

### Behavioral Spot-Checks

| Behavior | Command | Result | Status |
|----------|---------|--------|--------|
| Validation harness syntax | `node --check .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` | Exit 0 | PASS |
| idle-passthrough scenario run | Requires headed browser + display | Not runnable headlessly | SKIP (headed browser required per project constraint) |
| browse-unchanged scenario run | Requires headed browser + display | Not runnable headlessly | SKIP (headed browser required per project constraint) |

### Probe Execution

No phase-declared probes (smart-passthrough-validate.cjs is the harness; it requires a headed browser and is not invokable as a headless probe per project constraint).

### Requirements Coverage

| Requirement | Source Plan | Description | Status | Evidence |
|-------------|------------|-------------|--------|---------|
| MODE-04 | 05-01-PLAN.md, 05-02-PLAN.md | In annotate mode, when Selection tool active and no element selected, overlay is click-through; capture resumes on tool/selection; user can re-grab canvas | IMPLEMENTED (behavior-unverified) | Full engine in content.ts + OverlayApp: forceCapture latch, effectivePointerEvents, applyEffective, CAPTURE_INTENT consumer, handleToggleRequest. Behavioral proof deferred to smart-passthrough-validate.cjs harness run. |
| MODE-05 | 05-02-PLAN.md | The annotate/browse keyboard shortcut is discoverable from the toolbar — shown alongside the label, rendered platform-aware | IMPLEMENTED (statically verified) | ToolbarApp renders platform-aware shortcutHint (⌥⇧E/Alt+Shift+E) as `<kbd>` next to the label. aria-keyshortcuts="Alt+Shift+E" on button. |

### Anti-Patterns Found

| File | Line | Pattern | Severity | Impact |
|------|------|---------|----------|--------|
| `components/ToolbarApp.tsx` | 72 | `const isAnnotateCapturing = isAnnotate && !passthrough;` — computed but never referenced | Info | Dead code; flagged by code reviewer (IN-01). Not a blocker: the rendering correctly uses `isAnnotatePassthrough` and `isBrowse` for all styling decisions. The unused variable does not affect correctness. |
| `entrypoints/content.ts` | 559 | Always-on history monkeypatch wraps `reportState` without a try/catch — a post-invalidation `browser.runtime.sendMessage` throw propagates into the host page's pushState caller | Warning (pre-existing) | Pre-existing from Phase 4 (code reviewer WR-01). Not introduced by Phase 5. Risk: extension context invalidation could break host-page SPA navigation. No blocker for Phase 5 goal, but recommended fix is to add try/catch around reportState. |
| `components/OverlayApp.tsx` | 57-73 | deriveWantsCapture reads undocumented internal appState fields; a rename silently evaluates to false with no type error | Warning | Flagged by code reviewer (WR-02). Fields pinned to @excalidraw/excalidraw@0.18.1. Silent degradation risk on version bump. Not a Phase 5 blocker. |

No TBD/FIXME/XXX debt markers found in any modified file.

### Human Verification Required

#### 1. Idle-passthrough end-to-end (SC1)

**Test:** Run `PLAYWRIGHT_PATH=~/.claude/node_modules/playwright node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" idle-passthrough`
**Expected:** PASS — overlay pointerEvents is 'none', inkBox is non-null (drawing visible), host click navigates the page, wheel-scroll scrolls the page, text-selection selects host text.
**Why human:** Headed browser required. CSS pointer-events pass-through and visual drawing persistence are runtime browser behaviors.

#### 2. Capture-on-tool/selection + no-flip-mid-drag + first-frame-grab (SC2)

**Test:** Run `smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" capture-on-tool` (and capture-on-selection, no-flip-mid-drag, first-frame-grab)
**Expected:** All PASS — 'auto' on non-selection tool, 'auto' on element selected, 'auto' mid-drag, 'auto' on fresh overlay-on before any engagement.
**Why human:** Excalidraw appState transitions under real user input require a headed browser.

#### 3. Regrab-from-idle end-to-end (SC3)

**Test:** Run `smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" regrab-from-idle`
**Expected:** PASS — from idle-passthrough, toolbar button click restores pointerEvents 'auto' and a canvas click selects an existing drawing.
**Why human:** Multi-step postMessage and DOM mutation flow requires a headed browser.

#### 4. Browse-unchanged round-trip (SC4)

**Test:** Run `smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" browse-unchanged`
**Expected:** PASS — browse is always 'none'; toggle back round-trips to annotate; both toolbar button and Alt+Shift+E work from every state.
**Why human:** End-to-end toggle paths through postMessage/keyboard events require a headed browser.

#### 5. MV3 popup non-misreport during idle-passthrough (UAT row 1)

**Test:** With overlay in annotate idle-passthrough ("Annotate · click-through" shown), open the extension action popup.
**Expected:** Popup reports "annotate" (not a phantom passthrough state). Badge unchanged. `TabStateView` models only annotate/browse.
**Why human:** MV3 action popup DOM not reliably drivable from a Playwright page context (project memory).

#### 6. SPA re-key intent re-derivation (UAT row 2)

**Test:** On a real history.pushState SPA (e.g. GitHub file tree), draw + navigate in-app, then exercise idle/tool/selection states.
**Expected:** After re-key, click-through state matches live tool/selection — idle => 'none', tool/selection => 'auto'. No stuck state from the pre-navigation page.
**Why human:** Main-world pushState re-key is not reliably Playwright-addressable (project memory).

#### 7. macOS shortcut glyph (UAT row 3)

**Test:** On macOS, observe the toolbar button. On non-mac, repeat. With screen reader, focus the button and listen to aria-keyshortcuts announcement.
**Expected:** macOS shows ⌥⇧E; non-mac shows Alt+Shift+E. Screen reader announces Alt+Shift+E regardless of glyph.
**Why human:** Real macOS browser required for platform detection; screen reader required for aria-keyshortcuts announcement verification.

#### 8. Re-grab UX feel + indicator legibility (UAT row 4)

**Test:** Fresh overlay starts captured. Go idle → "Annotate · click-through" + "click to grab" shows. Re-grab via toolbar button and Alt+Shift+E; click existing drawing to select it.
**Expected:** First-engagement behavior feels natural; indicator is legible; both re-grab paths restore canvas control with no dead-end.
**Why human:** Subjective UX quality and feel cannot be verified programmatically.

### Gaps Summary

No gaps found. All phase artifacts exist, are substantive, and are fully wired. No FAILED truths. No BLOCKER anti-patterns. The 4 behavior-unverified truths (SC1-SC4) are present and wired in the code — their deferral to human/harness verification is per the phase plan's explicit design (the behavioral proof requires a headed browser with a display, per project constraint documented in both plan summaries).

**Recommended verification order:**
1. Run the full harness: `node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all`
2. Walk through `smart-passthrough-UAT.md` rows 1-4 on a real browser.

---

_Verified: 2026-06-29T00:00:00Z_
_Verifier: Claude (gsd-verifier)_

## Acknowledged Gaps

User approved Phase 5 on 2026-07-05 with the following acknowledged gaps, deferred to a future phase (see 05-UAT.md Gaps and todo "smart-passthrough UX modifications"):

1. **idle-passthrough (SC1)** — harness FAIL: overlay pointerEvents does not settle to 'none' when idle (auto/none flapping observed; click+text-selection passed through but probe read 'auto' and wheel was captured).
2. **capture-on-tool / capture-on-selection (SC2, partial)** — harness FAIL: idle-passthrough precondition never established (reachedIdle=false). no-flip-mid-drag and first-frame-grab PASS.
3. **regrab-from-idle (SC3)** — harness FAIL: engine believed it was capturing, so the toolbar toggle switched to browse instead of re-grabbing (dead-end reproduced under harness conditions).

browse-unchanged (SC4) and shortcut-hint (SC5) PASS. Human rows 5-8 approved by user.
