---
phase: quick
plan: 260705-sna
type: execute
wave: 1
depends_on: []
files_modified:
  - entrypoints/overlay/overlay-ui.css
  - entrypoints/overlay/main.tsx
  - components/messages.ts
  - components/OverlayApp.tsx
  - components/ToolbarApp.tsx
  - entrypoints/content.ts
autonomous: true
requirements: [QUICK-260705-SNA]

must_haves:
  truths:
    - "With the overlay on and idle (click-through), clicking an Excalidraw toolbar tool button arms that tool — it does NOT activate the site nav link underneath"
    - "The Excalidraw top toolbar island and left style panel render with a translucent background so host nav links stay readable beneath them"
    - "A control on the always-interactive pill moves the Excalidraw toolbar row between top and bottom of the viewport, and the choice persists across page loads and browser restarts"
    - "Host-page clicks on areas OUTSIDE Excalidraw UI chrome still pass through when idle (smart-passthrough is not regressed)"
  artifacts:
    - "entrypoints/overlay/overlay-ui.css"
    - "components/messages.ts (UI_RECTS + UI_HOVER guards)"
    - "entrypoints/content.ts (hoverUI input + host pointermove hit-test)"
  key_links:
    - "OverlayApp postUiRects -> content.ts uiRects cache -> host pointermove hit-test -> iframe pointerEvents 'auto' on chrome hover"
    - "OverlayApp pointermove UI_HOVER{overUI:false} -> content.ts hoverUI=false -> pointerEvents back to 'none'"
    - "ToolbarApp storage.local toolbarPosition -> OverlayApp storage.onChanged -> html.toolbar-bottom class + postUiRects re-measure"
---

<objective>
Fix the reported bug: the Excalidraw top toolbar overlaps site nav links, and clicking a toolbar tool while the overlay is idle actually clicks the nav link beneath it. Three fixes: (1) make the top toolbar + left style panel slightly translucent, (2) make Excalidraw UI chrome actually receive clicks while the overlay is click-through (the real click-routing bug), (3) add a persisted option to move the toolbar to the bottom of the viewport.

Purpose: users currently cannot pick a tool by clicking the toolbar unless the overlay already captures input — the visible toolbar is a lie in idle state, and it visually blocks site navigation.
Output: translucent, repositionable, always-clickable Excalidraw UI chrome over any site, with smart-passthrough behavior preserved everywhere else.
</objective>

<context>

**Root cause (verified in code):** `entrypoints/content.ts` sets the overlay iframe's `pointerEvents` to `'none'` whenever `capturing()` (`wantsCapture || grabLatch`) is false. The Excalidraw toolbar renders INSIDE that iframe, so in idle/click-through state the toolbar is visible but unclickable — clicks pass to the host page (the nav links). The fix is per-region hover hit-testing: the content script flips the iframe to `'auto'` while the host pointer is inside a cached Excalidraw-UI-chrome rect; the overlay iframe reports when the pointer leaves UI chrome so the flip reverses. This adds a third pointer-events input (`hoverUI`) WITHOUT touching the derived-capture model (`wantsCapture`/`grabLatch` semantics, pill state, and the one-shot latch spend are unchanged).

**Verified facts about @excalidraw/excalidraw 0.18.1 (inspected in `node_modules/@excalidraw/excalidraw/dist/prod/index.css`):**
- Island backgrounds (top toolbar island, left style panel, dropdown menu, zoom/undo footer) all consume `var(--island-bg-color)`; defaults are `#ffffff` (light) and `#232329` (`.theme--dark`). One variable override makes ALL chrome translucent.
- The top UI row lives in `.FixedSideContainer.FixedSideContainer_side_top` (absolute, all four insets = `--editor-container-padding`, i.e. full height) containing the `.App-menu_top` grid (`grid-template-columns: 1fr 2fr 1fr; align-items: flex-start; pointer-events: none !important`, children get `pointer-events: var(--ui-pointerEvents)`).
- The left style panel is `.App-menu__left` (`position: absolute; width: 12.5rem; overflow-y: auto`).
- UI chrome class names that exist in the bundle and can be measured/hit-tested: `.Island`, `.App-toolbar-container`, `.dropdown-menu-button`, `.undo-redo-buttons`, `.zoom-actions`, `.footer-center`, `.Modal`, `.Dialog`.

**Existing patterns to follow (do not invent new ones):**
- Cross-frame messages: constant + interface + runtime type guard in `components/messages.ts` (see `ELEMENT_BOUNDS` with its `ELEMENT_BOUNDS_MAX` length cap — mirror it for UI_RECTS).
- All posts use targetOrigin `'*'` (WR-01) and receivers gate on `event.source` (WR-02) plus a shape guard.
- Overlay iframe is `fixed; inset: 0` full-viewport, so iframe client coords ARE host client coords 1:1 — no scroll conversion for UI rects (unlike document-space ELEMENT_BOUNDS).
- Both `overlay.html` and `toolbar.html` are chrome-extension:// extension pages: `browser.storage.local` and `browser.storage.onChanged` are directly available in BOTH — the toolbar-position setting needs NO new postMessage channel and NO content-script forwarding.
- Listener hygiene: every listener added in the overlay-on path must be removed in the toggle-off branch of `entrypoints/content.ts`, and mutable state reset (see the existing `boundsCache`/`wheelAcc` teardown).

@components/OverlayApp.tsx
@entrypoints/content.ts
@components/ToolbarApp.tsx
@components/messages.ts
@entrypoints/overlay/main.tsx
</context>

<tasks>

<task type="auto">
  <name>Task 1: Translucent Excalidraw UI chrome + toolbar-bottom CSS (overlay iframe stylesheet)</name>
  <files>entrypoints/overlay/overlay-ui.css, entrypoints/overlay/main.tsx</files>
  <action>
Create `entrypoints/overlay/overlay-ui.css` and import it in `entrypoints/overlay/main.tsx` AFTER the `@excalidraw/excalidraw/index.css` import so the overrides win the cascade at equal specificity.

Translucency: override the island background variable at the `.excalidraw` scope — `--island-bg-color: rgba(255, 255, 255, 0.72)` — and at `.excalidraw.theme--dark` scope — `--island-bg-color: rgba(35, 35, 41, 0.72)` (translucent forms of the verified defaults). This single variable covers the top toolbar island, the left style panel, dropdown menus, and the zoom/undo footer at once. Do NOT use `opacity` on the islands (it fades icons/labels and wrecks contrast) and do NOT use `backdrop-filter` (the iframe's backdrop root is its own transparent document — it cannot sample the host page behind the iframe, so blur silently does nothing; this was already a known constraint of the iframe isolation model). If tool icons appear washed out over busy pages, nudge alpha up (0.72-0.85 range) rather than adding filters.

Toolbar-bottom positioning: add rules keyed on an `html.toolbar-bottom` class (applied by Task 3) that move the top UI row to the bottom of the viewport. Primary candidate (verified layout: `.FixedSideContainer_side_top` spans full height): `html.toolbar-bottom .FixedSideContainer_side_top { display: flex; flex-direction: column; justify-content: flex-end; }` with `.App-menu_top { width: 100%; }` preserved. Fallback candidate if the flex change disturbs the grid: `html.toolbar-bottom .App-menu_top { height: 100%; align-items: flex-end; }`. In bottom position the left style panel (`.App-menu__left`, absolutely positioned, normally hangs DOWNWARD below its column) must be re-anchored to open UPWARD — e.g. `html.toolbar-bottom .App-menu__left { top: auto; bottom: calc(100% + 0.75rem); }` — and must not overflow the viewport (its existing `overflow-y: auto` handles tall content; add a `max-height` guard such as `60vh` under the bottom class). Verify the chosen candidate visually in a real browser (`bun run dev` or the headed harness) on a page with a top navbar; tune offsets so the bottom toolbar clears the bottom-left zoom/undo footer (`.footer-center` / `.zoom-actions` area) — if they collide, offset the toolbar row with a bottom margin rather than moving the footer.
  </action>
  <verify>
    <automated>bun run compile && bun run build && grep -rq "toolbar-bottom" .output/chrome-mv3/</automated>
  </verify>
  <done>Build succeeds; the built overlay CSS contains the `toolbar-bottom` rules and the `--island-bg-color` rgba override; visually the top toolbar and left style panel show the host page through their background while icons/text remain fully opaque.</done>
</task>

<task type="auto">
  <name>Task 2: UI-chrome hover hit-test — toolbar/panel clicks land on Excalidraw while idle</name>
  <files>components/messages.ts, components/OverlayApp.tsx, entrypoints/content.ts</files>
  <action>
This is the click-routing bug fix. Add two new cross-frame messages and a third pointer-events input, following the existing ELEMENT_BOUNDS / CAPTURE_INTENT patterns exactly.

**components/messages.ts:** Add `UI_RECTS` (`{ type, rects: Array<{ x, y, w, h }> }`, viewport/client coordinates) with guard `isUiRects` enforcing a `UI_RECTS_MAX = 12` length cap and per-item numeric field validation — mirror `isElementBounds` / `ELEMENT_BOUNDS_MAX` verbatim in style. Add `UI_HOVER` (`{ type, overUI: boolean }`) with guard `isUiHover` validating the boolean payload. Document both with the same WR-01/WR-02 trust-posture comments the existing messages carry.

**components/OverlayApp.tsx (producer + leave-detection):**
1. Add a `postUiRects()` helper: query the visible UI chrome elements — use the selector list `.excalidraw .Island, .excalidraw .App-toolbar-container, .excalidraw .dropdown-menu-button, .excalidraw .undo-redo-buttons, .excalidraw .zoom-actions, .excalidraw .footer-center` (all verified present in the 0.18.1 bundle) — `getBoundingClientRect()` each, skip zero-area rects, skip elements whose ancestor already produced a rect (dedupe nested Islands), cap at `UI_RECTS_MAX`, and post `UI_RECTS` to `window.parent` with targetOrigin `'*'`. Change-gate: keep the last posted array in a ref and skip the post when rects are unchanged (compare rounded values). Because the overlay iframe is fixed full-viewport, these client rects map 1:1 onto host client coords — post them raw, no scroll math.
2. Trigger cadence: call `postUiRects` (a) once after first mount via a `requestAnimationFrame` from the mount effect, (b) on iframe `window` `resize`, and (c) `requestAnimationFrame`-deferred from `onChange` (tool changes / panel open-close / menu open all flow through onChange; the rAF lands post-paint so rects are fresh). Reuse the `reassertPendingRef`-style single-frame guard pattern so a busy onChange stream schedules at most one measure per frame.
3. Leave-detection: add a capture-phase `pointermove` listener on `window` (registered alongside the existing pointerdown/up listeners, removed in the same cleanup with matching capture flags). Compute `overUI` = the event target is an Element AND `target.closest('.Island, .App-toolbar-container, .dropdown-menu-button, .dropdown-menu, .undo-redo-buttons, .zoom-actions, .footer-center, .Modal, .Dialog')` is non-null (pointer over chrome) — over the transparent canvas the target is the `.excalidraw__canvas` element, which matches none of these. Post `UI_HOVER { overUI }` to the parent change-gated on a ref (post only when the boolean flips), mirroring the `lastWantsCaptureRef` pattern.

**entrypoints/content.ts (consumer + hit-test):**
1. Add state: `let hoverUI = false;` and `let uiRects: Array<{x,y,w,h}> = [];`.
2. In `applyCapture()`, change ONLY the pointerEvents expression to `(capturing() || hoverUI) ? 'auto' : 'none'`. The CAPTURE_STATE payload posted to the toolbar pill MUST remain `capturing()` — a mere hover must never repaint the pill to "Annotate".
3. Add a host `pointermove` listener (registered in the overlay `onMount` block with `{ capture: true, passive: true }`): early-return when `!ui`; if `capturing()` return (iframe already auto); hit-test `e.clientX/clientY` against `uiRects` with a ~4px pad; when it enters a rect and `hoverUI` is false, set `hoverUI = true; applyCapture()`. (Note: once the iframe goes `'auto'` the host stops receiving pointermove — the EXIT path is the overlay's `UI_HOVER{false}`, not this listener.)
4. In `onIframeMessage`, add two overlay-source-gated branches (same `event.source === currentIframe?.contentWindow` gate as ELEMENT_BOUNDS): `isUiRects` replaces `uiRects`; `isUiHover` sets `hoverUI = event.data.overUI` then `applyCapture()`.
5. Teardown in the toggle-off branch: remove the pointermove listener by named ref with the matching capture flag, reset `hoverUI = false` and `uiRects = []` (extend the existing reset block that clears `boundsCache`).

Do not modify `deriveWantsCapture`, the grab-latch spend logic, FORCE_IDLE, or the dblclick hit-test — `hoverUI` is a parallel input that only widens when the iframe is interactive; the derived-capture model stays the single source of truth for drawing capture.
  </action>
  <verify>
    <automated>bun run compile && bun run build && grep -rq "UI_RECTS" .output/chrome-mv3/ && grep -rq "UI_HOVER" .output/chrome-mv3/</automated>
  </verify>
  <done>Typecheck + build pass with the new messages present in the bundle. Behavior: overlay on, idle (pill shows Click-through) — moving the pointer over the Excalidraw toolbar and clicking the rectangle tool arms the rectangle tool (pill flips to Annotate via the existing CAPTURE_INTENT path) instead of clicking the page; moving the pointer off the toolbar onto empty page area and clicking a host nav link navigates normally.</done>
</task>

<task type="auto">
  <name>Task 3: Move-toolbar option — persisted top/bottom toggle on the always-interactive pill</name>
  <files>components/ToolbarApp.tsx, components/OverlayApp.tsx, entrypoints/content.ts</files>
  <action>
Wire the `html.toolbar-bottom` class (CSS from Task 1) to a persisted setting, using `browser.storage.local` directly from both extension-page iframes — no new postMessage types.

**components/ToolbarApp.tsx:** Add a second compact icon button next to the grab/release pill (glyph `⇅`, `aria-label` "Move Excalidraw toolbar to bottom" / "...to top" depending on current state, same visual language as the existing pill: rounded, subtle background). On mount read `browser.storage.local.get('toolbarPosition')` into local state (default `'top'`); on click write the toggled value with `browser.storage.local.set({ toolbarPosition })`; subscribe to `browser.storage.onChanged` (local area) to keep the label in sync, and remove the listener on unmount.

**components/OverlayApp.tsx:** In the existing mount effect, read `toolbarPosition` from `browser.storage.local` and apply `document.documentElement.classList.toggle('toolbar-bottom', pos === 'bottom')`; subscribe to `browser.storage.onChanged` and on a `toolbarPosition` change re-apply the class AND call the Task 2 `postUiRects()` helper via a `requestAnimationFrame` (the hover hit-test rects must follow the repositioned toolbar — a class flip does not fire Excalidraw `onChange`, so this is the only re-measure trigger for the move). Unsubscribe in the effect cleanup.

**entrypoints/content.ts:** Widen the toolbar pill iframe to fit the new button — bump the mounted toolbar iframe `width` from `'250px'` to approximately `'300px'` (adjust to actual rendered width so nothing clips; the iframe background stays transparent so unused width is invisible but note it is `pointerEvents:'auto'`, so keep the width as tight as the content allows to avoid a dead click-blocking strip).

Persistence contract: `toolbarPosition` is a small settings flag — `chrome.storage.local` is the mandated store for tiny config (CLAUDE.md storage constraint); it must survive page reloads, new tabs, and browser restarts, and apply on every page where the overlay mounts.
  </action>
  <verify>
    <automated>bun run compile && bun run build && grep -rq "toolbarPosition" .output/chrome-mv3/</automated>
  </verify>
  <done>Clicking the new pill button flips the Excalidraw toolbar row to the bottom of the viewport (style panel opens upward, nothing clipped, zoom/undo footer not overlapped); clicking again returns it to top; the position persists after a page reload; hovering + clicking toolbar tools still works in BOTH positions (Task 2 rects re-measure on move).</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| host page -> content script | host pointer events feed the hover hit-test |
| overlay iframe -> content script | new UI_RECTS / UI_HOVER postMessages cross here |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-Q-01 | Spoofing/Tampering | UI_RECTS / UI_HOVER receivers in content.ts | low | mitigate | `event.source === currentIframe.contentWindow` gate + `isUiRects`/`isUiHover` shape guards + `UI_RECTS_MAX` length cap (same accepted posture as ELEMENT_BOUNDS/CAPTURE_INTENT: worst case a compromised overlay iframe widens its OWN iframe's clickable region on this page — view-state only, no cross-page access) |
| T-Q-02 | Denial of Service | host pointermove hit-test | low | mitigate | rect array capped at 12; hit-test is a simple bounds loop on a passive listener; no layout reads in the pointermove path |
</threat_model>

<verification>
1. `bun run compile` and `bun run build` pass (all three tasks).
2. Regression matrix: `bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh "$(pwd)/.output/chrome-mv3"` — all previously passing scenarios (permissive, github, offline, shortcut) still PASS; no new console errors.
3. Human visual check (headed browser, a site with a top navbar such as github.com):
   - Toolbar + left style panel are translucent; nav links readable beneath.
   - Idle overlay: clicking a toolbar tool arms the tool (does not click the nav link); clicking empty page area away from chrome still passes through to the host.
   - The move button flips the toolbar to the bottom; the style panel opens upward; the setting survives reload; toolbar clicks work in both positions.
</verification>

<success_criteria>
- All four must_have truths hold in a headed browser on a real site with a top navbar.
- No regression in smart-passthrough (idle host clicks pass through), grab/release pill semantics, dblclick re-grab, scroll anchoring, or persistence.
- `bun run compile`, `bun run build`, and the validation matrix all pass.
</success_criteria>

<output>
On completion create `.planning/quick/260705-sna-make-the-excalidraw-top-toolbar-and-side/260705-sna-SUMMARY.md` documenting: chosen CSS candidate for toolbar-bottom, final alpha value for `--island-bg-color`, the UI_RECTS selector list actually used, and any deviations.
</output>
