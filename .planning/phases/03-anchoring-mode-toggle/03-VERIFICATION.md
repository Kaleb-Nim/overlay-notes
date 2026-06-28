---
phase: 03-anchoring-mode-toggle
verified: 2026-06-28T00:00:00Z
status: human_needed
score: 3/4 must-haves verified
behavior_unverified: 1
overrides_applied: 0
re_verification:
  previous_status: gaps_found
  previous_score: 2/4
  gaps_closed:
    - "MODE-01 toolbar control (prior BLOCKER): separate always-interactive toolbar iframe built as own WXT entrypoint (entrypoints/toolbar/ + components/ToolbarApp.tsx); native <button> posts REQUEST_MODE_TOGGLE on click; content.ts mounts it as second createIframeUi with pointerEvents:'auto' set once and never toggled; SET_MODE fans to both iframes; harness toolbar-toggle row PASS (bidirectional:true, auto->none->auto)"
    - "CR-01 hotkey dead after canvas focus (prior critical finding): OverlayApp.tsx capture-phase onModeHotkey forwarder registered with addEventListener('keydown', onModeHotkey, true) posts REQUEST_MODE_TOGGLE to window.parent on Alt+Shift+E; content.ts unified onIframeMessage handler enacts setMode on receipt from either iframe; harness keyboard-after-draw row PASS (activeElementWasOverlayIframe:true, toggledAfterCanvasFocus:true, auto->none)"
  gaps_remaining: []
  regressions: []
behavior_unverified_items:
  - truth: "Scrolling with notes present stays smooth with no noticeable jank and does not degrade the host page's performance (SC-2 / ANCH-02)"
    test: "Load unpacked .output/chrome-mv3 in Chrome on a content-heavy page. Draw annotations. Scroll at various speeds with the overlay on and off."
    expected: "Scrolling feels native and smooth at all speeds; indistinguishable from (or at most marginally different from) scrolling with overlay off; no visible stuttering or frame drops."
    why_human: "longTaskCount:0 in the harness is a coarse proxy. The mechanism (passive listeners, rAF coalescer, CaptureUpdateAction.NEVER) is statically correct and the harness corroborates it. 'No noticeable jank' is a perceptual property that automated counts cannot capture. The 03-03 coverage entry marks this human_judgment:true."
human_verification:
  - test: "Perceptual scroll smoothness (ANCH-02)"
    expected: "Scroll a content-heavy page with annotations at various speeds (slow, medium, fast). Overlay on should feel indistinguishable from (or at most marginally different from) overlay off. No visible stuttering or frame drops."
    why_human: "longTaskCount === 0 is a coarse automated proxy. The 03-03 coverage entry marks ANCH-02 human_judgment:true; no automated tool can fully capture 'no noticeable jank'."
  - test: "CR-01 hotkey after drawing: visual/UX confirmation (MODE-01)"
    expected: "Draw a sketch with the overlay on (canvas takes focus). Then press Alt+Shift+E. The mode should switch annotate->browse (toolbar button changes green/Annotate to grey/Browse; clicks pass through, text selectable). Press again to return to annotate. The hotkey works even after the canvas has focus."
    why_human: "Code and harness verified (toggledAfterCanvasFocus:true); this confirms the experience on real hardware in a real Chrome session."
  - test: "Bidirectional toolbar click: visual/UX confirmation (MODE-01)"
    expected: "Click the top-right toolbar button in annotate mode — enters browse mode (toolbar shows grey Browse pill). While in browse mode, click the same button — returns to annotate (toolbar shows green Annotate pill). The button is reachable in both modes without a keyboard shortcut."
    why_human: "Code and harness verified (bidirectional:true); confirms the control is accessible to users without keyboard access."
  - test: "Mode indicator unmistakable in BOTH modes (MODE-02 visual quality)"
    expected: "The toolbar button is visually distinct and immediately obvious: green pill with pencil glyph and 'Annotate' label in annotate mode; grey pill with eye glyph and 'Browse' label in browse mode. No ambiguity about the current mode."
    why_human: "Harness asserts distinct:true (text and aria-label). 'Unmistakable' is a UX quality judgment; human confirmation required."
  - test: "Browse mode pass-through and drawings visible (MODE-03 visual confirmation)"
    expected: "In browse mode: saved drawings remain visible on the page; clicking links works; text is selectable; scrolling passes through. The toolbar button (top-right) is still clickable. The overlay is invisibly click-through."
    why_human: "Harness verified on Gmail/Notion. Visual UX quality confirmation on a real study page (e.g. arXiv, MDN, Wikipedia)."
  - test: "Phase-2 persistence regression glance (visual sanity)"
    expected: "Toggle the overlay off and on (or close/reopen the tab) — annotations restore correctly. On a SPA, navigate away and back — notes restore per URL."
    why_human: "Phase-3 gap-closure modified content.ts (second iframe lifecycle) and OverlayApp.tsx (badge removal). Static analysis and the prior orchestrator persist-validate.cjs run (PASS) show the persistence path is intact; this is a quick live regression glance. NOTE: already verified programmatically by the orchestrator in the prior verification session (saveRestore/extensionOriginDb/swSurvival/spaReKey all PASS, 0 console errors)."
---

# Phase 3: Anchoring & Mode Toggle — Re-Verification Report

**Phase Goal:** Drawings stay pinned to the page content as it scrolls, and the user can cleanly switch between annotating the page and browsing through it.
**Verified:** 2026-06-28
**Status:** human_needed
**Re-verification:** Yes — after gap closure (plans 03-04/03-05/03-06); previous status was gaps_found (2/4)

## Gap Closure Summary

Two gaps from the prior verification are now closed:

| Gap | Prior Status | Resolution | Evidence |
|-----|-------------|-----------|---------|
| MODE-01 toolbar control missing (BLOCKER) | FAILED | `components/ToolbarApp.tsx` renders a real `<button>` in its own `entrypoints/toolbar/` iframe; content.ts mounts it as a second always-`pointerEvents:auto` iframe | harness `toolbar-toggle` PASS — `bidirectional:true`, `auto->none->auto` |
| CR-01 hotkey dead after canvas focus (critical) | FAILED (code defect) | `OverlayApp.tsx` registers capture-phase `onModeHotkey`; content.ts handles inbound `REQUEST_MODE_TOGGLE` from either iframe | harness `keyboard-after-draw` PASS — `activeElementWasOverlayIframe:true`, `toggledAfterCanvasFocus:true` |

---

## Goal Achievement

### Observable Truths (ROADMAP Success Criteria)

| # | Truth | Status | Evidence |
|---|-------|--------|----------|
| SC-1 | A sketch placed next to a paragraph stays beside that paragraph as the user scrolls, resizes the window, or zooms the browser (ANCH-01) | VERIFIED | Static: SCROLL_SYNC branch in OverlayApp.tsx (lines 327-334) — updateScene negated offset with CaptureUpdateAction.NEVER; lastScrollRef re-prime after restore. Regression: harness `anchor` PASS (pinnedToContent:true, actualViewportDeltaY:-236 == expected -236, longTaskCount:0); `zoom-anchor` PASS (allZoomsPinned:true at 80/100/150%). No change to this path in 03-04/05/06. |
| SC-2 | Scrolling with notes present stays smooth with no noticeable jank and does not degrade the host page's performance (ANCH-02) | PRESENT_BEHAVIOR_UNVERIFIED | Mechanism correct: passive listeners (content.ts lines 329-330), rAF coalescer (sendScroll), CaptureUpdateAction.NEVER. Harness longTaskCount:0 (coarse proxy). Perceptual smoothness is a human judgment — see Human Verification. |
| SC-3 | User can switch between annotate mode (overlay captures pen/clicks) and browse mode (overlay is click-through) via a toolbar control AND a keyboard shortcut, and the current mode is always visually obvious (MODE-01 + MODE-02) | VERIFIED | Toolbar control: `ToolbarApp.tsx` button onclick posts `REQUEST_MODE_TOGGLE`; content.ts `onIframeMessage` handles it -> `setMode`; toolbar iframe always `pointerEvents:'auto'` (reachable in browse). Keyboard after canvas focus (CR-01 fix): `OverlayApp.tsx` `onModeHotkey` forwarder (capture-phase, `addEventListener('keydown', onModeHotkey, true)`) -> `window.parent.postMessage({ type: REQUEST_MODE_TOGGLE })` -> content.ts `setMode`. Host keyboard (browse mode, host focused): `onModeKeydown` retained in content.ts. SET_MODE fans to BOTH iframes via `postModeToIframes`. Indicator: toolbar button shows annotate-green (rgba(34,139,84,0.95) / ✏️ / Annotate) and browse-grey (rgba(71,85,105,0.95) / 👁️ / Browse). In-overlay badge REMOVED (isAnnotate: 0 occurrences in OverlayApp.tsx). Harness: `keyboard-after-draw` PASS (toggledAfterCanvasFocus:true); `toolbar-toggle` PASS (bidirectional:true); `mode-indicator` PASS (distinct:true, reads from toolbar.html button). |
| SC-4 | In browse mode, saved drawings stay visible while all clicks, scrolling, and text selection pass through to the underlying page, including on shortcut-heavy sites (MODE-03) | VERIFIED | `setMode` flips `pointerEvents` on ONLY `currentIframe` (content.ts lines 190-196); toolbar iframe `pointerEvents` never touched by `setMode`. Static confirms unchanged: overlay iframe goes 'none' in browse, toolbar stays 'auto'. Harness regression (03-06): `browse-gmail` PASS (clickPassedThrough:true, wheelPassedThrough:true, textSelectionPassedThrough:true, drawingsStillVisible:true); `browse-notion` PASS (same four); `wheel-passthrough / Landmine-1` PASS (landmine1_wheelPassThroughFAILED:false on both sites). |

**Score:** 3/4 truths verified (1 present — behavior unverified; 0 failed)

---

### Deferred Items

None. All five Phase-3 requirements (ANCH-01/02, MODE-01/02/03) are addressed in Phase 3. Phase 4 covers PERSIST-03/04.

---

### Required Artifacts

| Artifact | Expected | Status | Details |
|----------|----------|--------|---------|
| `components/messages.ts` | REQUEST_MODE_TOGGLE const + interface + shape-only guard (6th triad) | VERIFIED | Lines 170-190: `export const REQUEST_MODE_TOGGLE = 'REQUEST_MODE_TOGGLE' as const`; `RequestModeToggleMessage` (type-only, no payload); `isRequestModeToggle` (shape-only, mirrors isOverlayReady). Five prior triads unchanged. |
| `entrypoints/toolbar/index.html` | Transparent toolbar iframe document with #root inline-block | VERIFIED | File exists; transparent html/body, overflow:hidden, `#root { display:inline-block }`, `<script type="module" src="./main.tsx">`. |
| `entrypoints/toolbar/main.tsx` | createRoot bootstrap; NO EXCALIDRAW_ASSET_PATH, NO Excalidraw CSS, NO window.focus/rootEl.focus | VERIFIED | `createRoot(rootEl).render(<ToolbarApp />)`. No EXCALIDRAW_ASSET_PATH assignment, no `@excalidraw/excalidraw/index.css` import, no focus calls. |
| `components/ToolbarApp.tsx` | Single <button> that is BOTH indicator + control; aria-label; REQUEST_MODE_TOGGLE on click; SET_MODE listener; OVERLAY_READY handshake | VERIFIED | Button onClick posts `{ type: REQUEST_MODE_TOGGLE }` to `window.parent` ('*'). useEffect: listener gated on `event.source === window.parent` + `isSetMode`; posts `{ type: OVERLAY_READY }` before returning. Dynamic aria-label ("Switch to browse mode (currently annotate)" / inverse). Emoji in `<span aria-hidden="true">`. Button itself NOT aria-hidden. Annotate-green / browse-grey colors from removed OverlayApp badge. |
| `wxt.config.ts` | toolbar.html in web_accessible_resources | VERIFIED | Line 37: `resources: ['overlay.html', 'toolbar.html', 'fonts/*', '*.woff2']`. Comment explains toolbar.html must be listed manually. |
| `entrypoints/content.ts` | toolbar lifecycle; unified onIframeMessage (OVERLAY_READY + REQUEST_MODE_TOGGLE); postModeToIframes; parallel teardown; isRequestModeToggle import | VERIFIED | `toolbarUi` + `toolbarIframe` refs at lines 83-84. `postModeToIframes` at lines 178-182 (posts to both). `onIframeMessage` at lines 282-294 (validates `event.source` vs BOTH iframes, dispatches OVERLAY_READY -> sendUrlPush+postModeToIframes, REQUEST_MODE_TOGGLE -> setMode toggle). Listener registered at line 296 BEFORE either iframe mounts (line 301 overlay, line 356 toolbar). Teardown at lines 250-258 removes both iframes and the unified listener. `isRequestModeToggle` imported at line 3. |
| `components/OverlayApp.tsx` | Capture-phase Alt+Shift+E forwarder; in-overlay badge REMOVED; SCROLL_SYNC branch intact | VERIFIED | `onModeHotkey` at lines 368-374: `e.altKey && e.shiftKey && e.code === 'KeyE'` -> preventDefault+stopPropagation -> `window.parent?.postMessage({ type: REQUEST_MODE_TOGGLE }, '*')`. Registered `addEventListener('keydown', onModeHotkey, true)` at line 375 (capture phase). Removed from cleanup at line 388. `isAnnotate`: 0 occurrences (badge JSX, mode useState, SET_MODE branch all deleted). `isScrollSync` branch intact at lines 327-334. |
| `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` | keyboard-after-draw + toolbar-toggle scenarios; toolbarFrame helper; indicatorRow reads toolbar; no host-input focus / no synthetic dispatch in new scenario | VERIFIED | `TOOLBAR_SEL = 'iframe[src*="toolbar.html"]'` at line 93. `toolbarFrame` at line 130. `postDrawKeyboardToggleRow` at lines 431-473: no `ensureMode`, no `__am_input`, no `document.dispatchEvent`; uses `page.keyboard.press(MODE_COMBO_PRESS)` with canvas focused. `toolbarClickToggleRow` at lines 480-515: clicks real `<button>` in toolbar content frame, asserts both directions. `indicatorRow` at lines 568-607: reads toolbar button text. `node -c` PASSES. |
| `.output/chrome-mv3/toolbar.html` | Build emits toolbar.html | VERIFIED | File exists; 1.2 KB; built 2026-06-28. |

### Key Link Verification

| From | To | Via | Status | Details |
|------|----|-----|--------|---------|
| `components/ToolbarApp.tsx` | content script (`window.parent`) | `window.parent.postMessage({ type: REQUEST_MODE_TOGGLE }, '*')` on click | VERIFIED | Line 67 in ToolbarApp.tsx |
| `components/ToolbarApp.tsx` | content script (`window.parent`) | `window.parent.postMessage({ type: OVERLAY_READY }, '*')` on mount | VERIFIED | Line 50 in ToolbarApp.tsx |
| `components/OverlayApp.tsx` | content script (`window.parent`) | capture-phase `onModeHotkey` -> `window.parent?.postMessage({ type: REQUEST_MODE_TOGGLE }, '*')` | VERIFIED | Lines 368-373 in OverlayApp.tsx |
| `entrypoints/content.ts` | `setMode()` | `onIframeMessage`: `isRequestModeToggle` branch | VERIFIED | Lines 291-293 in content.ts |
| `entrypoints/content.ts` | both iframes | `postModeToIframes(m)` posts SET_MODE to `currentIframe?.contentWindow` AND `toolbarIframe?.contentWindow` | VERIFIED | Lines 178-182 in content.ts |
| `entrypoints/content.ts` | toolbar iframe element | `createIframeUi(ctx, { page: '/toolbar.html', ... })` with `pointerEvents:'auto'` in onMount (NEVER toggled by `setMode`) | VERIFIED | Lines 356-378 in content.ts; `setMode` at 190-196 only touches `currentIframe.style.pointerEvents` |
| `wxt.config.ts` | `toolbar.html` | `web_accessible_resources[0].resources` includes `'toolbar.html'` | VERIFIED | Line 37 in wxt.config.ts |
| `components/ToolbarApp.tsx` | `components/messages.ts` | imports `REQUEST_MODE_TOGGLE`, `OVERLAY_READY`, `isSetMode` | VERIFIED | Lines 1-6 in ToolbarApp.tsx |
| `entrypoints/content.ts` | `components/messages.ts` | imports `isRequestModeToggle` | VERIFIED | Line 3 in content.ts |
| `entrypoints/content.ts` | `components/messages.ts` | existing SCROLL_SYNC / SET_MODE / isOverlayReady imports intact | VERIFIED | Lines 1-11 in content.ts |
| Existing (from 03-01/02): `entrypoints/content.ts` | overlay iframe | SCROLL_SYNC via rAF-coalesced postMessage | VERIFIED | Lines 148-160 in content.ts (unchanged) |
| Existing: `components/OverlayApp.tsx` | `@excalidraw/excalidraw` | SCROLL_SYNC -> updateScene with CaptureUpdateAction.NEVER | VERIFIED | Lines 327-334 in OverlayApp.tsx (unchanged) |

### Data-Flow Trace (Level 4)

| Artifact | Data Variable | Source | Produces Real Data | Status |
|----------|--------------|--------|-------------------|--------|
| `ToolbarApp.tsx` button appearance | `mode` state | `setMode(event.data.mode)` on validated SET_MODE from `window.parent` | Yes — live postModeToIframes from content script on every toggle | FLOWING |
| `OverlayApp.tsx` scene scroll | `scrollX/scrollY` appState | `updateScene({ scrollX:-x, scrollY:-y })` on SCROLL_SYNC from content script | Yes — real `window.scrollX/scrollY` from host | FLOWING |
| `OverlayApp.tsx` re-prime | `lastScrollRef.current` | Updated on every SCROLL_SYNC; re-applied in `handleKeyChange` after restore | Yes — latest real scroll offset | FLOWING |

### Behavioral Spot-Checks (03-06 Harness Matrix — All 11 Rows)

| Behavior | Path | Result | Status |
|----------|------|--------|--------|
| anchor (ANCH-01 pin) | harness `anchorRow` on example.com | pinnedToContent:true; actualViewportDeltaY:-236 == -236; longTaskCount:0 | PASS |
| anchor no-jank (coarse proxy) | same harness run | longTaskCount:0 | PASS (human still needed for perceptual) |
| browse-gmail passthrough (MODE-03) | harness `browseRow` on gmail.com | click+wheel+text-selection all true; drawingsStillVisible:true | PASS |
| browse-notion passthrough (MODE-03) | harness `browseRow` on notion.so | click+wheel+text-selection all true; drawingsStillVisible:true | PASS |
| wheel-passthrough / Landmine-1 | combined browse rows | landmine1_wheelPassThroughFAILED:false on both sites | PASS |
| mode-hotkey gmail no-collision (MODE-01) | harness `hotkeyRow` (host `<input>` focus — legitimate for no-collision proof) | modeFlipped:true; hostBubbleSawCombo:0; noHostCollision:true | PASS |
| mode-hotkey notion no-collision (MODE-01) | harness `hotkeyRow` | modeFlipped:true; hostBubbleSawCombo:0; noHostCollision:true | PASS |
| **keyboard-after-draw (CR-01 / MODE-01)** | harness `postDrawKeyboardToggleRow` — real canvas-focused path, no host-input focus, no synthetic dispatch | drewInk:true; activeElementWasOverlayIframe:true; pointerEventsBefore:auto; pointerEventsAfter:none; **toggledAfterCanvasFocus:true** | **PASS** |
| **toolbar-toggle bidirectional (MODE-01)** | harness `toolbarClickToggleRow` — clicks real `<button>` in toolbar.html content frame | reachedToolbar:true; pe0:auto -> peAfterClick1:none -> peAfterClick2:auto; **bidirectional:true** | **PASS** |
| zoom-anchor 80/100/150% (ANCH-01) | harness `zoomAnchorRow` | allZoomsPinned:true (each zoom level pinned:true) | PASS |
| mode-indicator distinct (MODE-02, toolbar) | harness `indicatorRow` — reads toolbar.html button | annotate: ✏️ Annotate; browse: 👁️ Browse; aria-labels match; **distinct:true** | **PASS** |

### Prohibition Checks

| Prohibition | Check | Result |
|-------------|-------|--------|
| Toolbar NOT inside click-through overlay iframe | `components/ToolbarApp.tsx` exists; control NOT added to `components/OverlayApp.tsx` | HOLDS — separate entrypoints/toolbar entrypoint; OverlayApp renders only the Excalidraw `<div>` |
| Toolbar NOT a host-DOM element | `! grep -q "createElement('button')" entrypoints/content.ts` | HOLDS — grep returns 0 |
| Old aria-hidden display-only badge GONE | `! grep -q 'isAnnotate' components/OverlayApp.tsx` | HOLDS — grep returns 0; mode useState, SET_MODE branch, badge JSX all removed |
| keyboard-after-draw does NOT use host `<input>` focus or synthetic `document.dispatchEvent` | Scan `postDrawKeyboardToggleRow` for `__am_input`, `inp.focus`, `document.dispatchEvent` | HOLDS — none present; uses `page.keyboard.press` with canvas focused |
| toolbar iframe `pointerEvents` NEVER toggled by `setMode` | `setMode()` only touches `currentIframe.style.pointerEvents`; toolbar's `pointerEvents:'auto'` set once in `onMount` | HOLDS — lines 190-196 in content.ts |

### Requirements Coverage

| Requirement | Plans | Description | Status | Evidence |
|-------------|-------|-------------|--------|---------|
| ANCH-01 | 03-01, 03-02, 03-03, 03-06 | Drawings anchored to document coordinates | VERIFIED | SCROLL_SYNC bridge unchanged; harness anchor + zoom-anchor PASS in 03-06 regression |
| ANCH-02 | 03-01, 03-02, 03-03, 03-06 | Smooth anchoring; no jank | PRESENT_BEHAVIOR_UNVERIFIED | Mechanism correct; harness longTaskCount:0; perceptual smoothness requires human judgment |
| MODE-01 | 03-01, 03-03, 03-04, 03-05, 03-06 | Switch modes via toolbar control AND keyboard shortcut | VERIFIED | Toolbar: ToolbarApp button -> REQUEST_MODE_TOGGLE -> content.ts setMode; harness toolbar-toggle bidirectional:true. Keyboard after canvas focus (CR-01): OverlayApp forwarder -> REQUEST_MODE_TOGGLE -> content.ts setMode; harness keyboard-after-draw toggledAfterCanvasFocus:true. Host keyboard: onModeKeydown retained. |
| MODE-02 | 03-02, 03-03, 03-04, 03-05, 03-06 | Mode always visually obvious | VERIFIED | Toolbar button: annotate-green (rgba(34,139,84,0.95) / ✏️ / Annotate) / browse-grey (rgba(71,85,105,0.95) / 👁️ / Browse); dynamic aria-label; distinct:true in harness. In-overlay badge removed (isAnnotate: 0 occurrences). |
| MODE-03 | 03-01, 03-02, 03-03, 03-05, 03-06 | Browse mode: drawings visible, all input passes through | VERIFIED | setMode only flips currentIframe.style.pointerEvents (toolbar stays auto); harness browse-gmail + browse-notion PASS (regression) |

All five Phase-3 requirements appear in at least one plan's `requirements` field. None orphaned.

### Anti-Patterns Found (gap-closure files)

| File | Pattern | Severity | Notes |
|------|---------|----------|-------|
| `components/ToolbarApp.tsx` | No TBD/FIXME/XXX/TODO markers | None | Clean |
| `entrypoints/toolbar/index.html` | No markers | None | Clean |
| `entrypoints/toolbar/main.tsx` | No markers | None | Clean |
| `entrypoints/content.ts` | No new debt markers | None | Gap-closure additions follow existing patterns |
| `components/OverlayApp.tsx` | No markers | None | Badge removal is clean; no stubs |
| `components/messages.ts` | No markers | None | REQUEST_MODE_TOGGLE triad is complete (not a placeholder) |
| All modified files | `targetOrigin:'*'` on postMessage | WARNING (accepted) | Documented WR-01 empirical deviation: Chromium drops pinned extension-origin for cross-process extension iframes. Receiver guards on `event.source` + shape/payload guards in all consumers. Documented in 03-01, 03-02, 03-04, 03-05. Unchanged from prior verification. |

No stub patterns. No hardcoded empty data in render paths. No unreferenced debt markers.

---

### Human Verification Required

The following items require human testing in a real Chrome session with the unpacked `.output/chrome-mv3` loaded. Load the unpacked extension via `chrome://extensions` → Developer mode → Load unpacked, pointing at `.output/chrome-mv3`.

#### 1. Perceptual Scroll Smoothness (ANCH-02)

**Test:** Navigate to a content-heavy page (e.g. a long Wikipedia article or arXiv paper). Toggle the overlay on. Draw a few annotations. Scroll at various speeds — slow, medium, fast. Then toggle the overlay off and scroll again for comparison.

**Expected:** Scrolling with the overlay on is indistinguishable from (or at most marginally different from) scrolling without it. No visible stuttering, frame drops, or hitching at any speed. The anchored drawings track the page content smoothly.

**Why human:** `longTaskCount === 0` in the harness is a coarse automated proxy; it fires only for tasks over 50 ms and does not capture minor animation jank. The 03-03 coverage entry marks ANCH-02 `human_judgment:true` and no subsequent automation can improve on this.

#### 2. CR-01 Hotkey After Drawing: Visual Confirmation (MODE-01)

**Test:** Toggle the overlay on. Draw a few strokes with freehand or rectangle tool (this focuses the Excalidraw canvas). Then press Alt+Shift+E.

**Expected:** The mode switches annotate→browse: the toolbar button in the top-right changes from green/✏️/Annotate to grey/👁️/Browse; clicking on the page now works (links open, text is selectable, scrolling passes through); drawings remain visible. Press Alt+Shift+E again to confirm the return to annotate. The hotkey works even though the canvas had focus.

**Why human:** Code and harness verified (`toggledAfterCanvasFocus:true`). Visual/UX quality confirmation on real hardware confirms the CR-01 fix feels correct to the user.

#### 3. Bidirectional Toolbar Click: Visual Confirmation (MODE-01)

**Test:** Toggle the overlay on. Click the top-right toolbar button (it shows green/✏️/Annotate). Observe the mode change. Then, while in browse mode (grey/👁️/Browse), click the same toolbar button again.

**Expected:** First click: enters browse mode (toolbar changes to grey/Browse, overlay becomes click-through, drawings visible). Second click (from browse mode): returns to annotate (toolbar changes back to green/Annotate, overlay captures input again). The button is reachable by clicking in BOTH modes — no keyboard required.

**Why human:** Code and harness verified (`bidirectional:true`). Confirms the control is accessible to users without keyboard shortcuts, which was the MODE-01 blocker.

#### 4. Mode Indicator Unmistakable in Both Modes (MODE-02 Quality)

**Test:** Switch between annotate and browse modes several times using both the toolbar button and the keyboard shortcut.

**Expected:** The toolbar button is immediately visually distinct in both modes — green pill with pencil and "Annotate" label vs. grey pill with eye and "Browse" label. No ambiguity about the current mode at a glance. The transition is immediate.

**Why human:** Harness asserts `distinct:true` (text and aria-label content). "Unmistakable" is a UX quality judgment requiring human assessment.

#### 5. Browse Mode Pass-Through on a Real Study Site (MODE-03 Quality)

**Test:** Navigate to a real study site (arXiv, MDN, Wikipedia, Notion). Toggle overlay on, draw annotations, enter browse mode via toolbar or keyboard.

**Expected:** In browse mode: drawings stay visible; clicking links navigates correctly; text is selectable; scrolling works; the toolbar button remains clickable. The overlay is transparent to user input while preserving drawings.

**Why human:** Harness verified on Gmail and Notion. UX quality check on a real study site the user would actually annotate.

#### 6. Phase-2 Persistence Regression Glance (Visual Sanity)

**Test:** Draw annotations on a page. Toggle the overlay off and on again (or close and reopen the tab). On a SPA, navigate to another URL and back.

**Expected:** Annotations restore correctly after toggle and after tab reopen. On SPAs, notes restore per URL (page A's notes on page A, page B's notes on page B).

**Why human:** Phase 3 modified `OverlayApp.tsx` (badge removal, REQUEST_MODE_TOGGLE import) and `content.ts` (second toolbar iframe lifecycle). Static analysis confirms the persistence path is untouched; the orchestrator's prior `persist-validate.cjs` run already returned PASS (saveRestore/extensionOriginDb/swSurvival/spaReKey — 0 console errors). This is a quick visual sanity check.

---

## Re-Verification Status vs. Prior

| Item | Prior Status | Current Status | Change |
|------|-------------|---------------|--------|
| SC-1 / ANCH-01 (anchor pin) | VERIFIED | VERIFIED | No change — regression confirmed |
| SC-2 / ANCH-02 (smoothness) | PRESENT_BEHAVIOR_UNVERIFIED | PRESENT_BEHAVIOR_UNVERIFIED | No change — mechanism correct, perceptual check still needed |
| SC-3 / MODE-01+02 (toolbar + keyboard + indicator) | FAILED (BLOCKER) | **VERIFIED** | Gap closed: toolbar control built, wired, harness-verified; CR-01 closed; indicator migrated to toolbar |
| SC-4 / MODE-03 (browse pass-through) | VERIFIED | VERIFIED | No change — regression confirmed |

**Score:** 3/4 (was 2/4). The single remaining PRESENT_BEHAVIOR_UNVERIFIED (ANCH-02) is unchanged from the prior verification — it is a mechanical correctness / perceptual judgment gap, not a code defect.

---

_Verified: 2026-06-28_
_Verifier: Claude (gsd-verifier) — re-verification after gap-closure plans 03-04/03-05/03-06_
