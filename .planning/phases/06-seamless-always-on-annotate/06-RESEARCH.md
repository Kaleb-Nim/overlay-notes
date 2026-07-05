# Phase 6: Seamless Always-On Annotate - Research

**Researched:** 2026-07-05
**Domain:** Excalidraw 0.18.1 viewport lock (wheel/pan/zoom interception), derived-capture state machine, cross-frame wheel forwarding, element-bounds hit-testing, MV3 mode-plumbing demolition
**Confidence:** HIGH on Excalidraw API mechanics (all claims verified against the installed `node_modules/@excalidraw/excalidraw@0.18.1` type defs and minified runtime); MEDIUM on the exact SC1 flap trigger (structural candidates identified; a Wave-0 instrumented run must confirm which fires)

## Summary

Phase 6 collapses the overlay to a single click-through annotate mode and locks the Excalidraw viewport to the page. The research verified every load-bearing API against the installed package and produced one **critical finding on wheel handling**: Excalidraw 0.18.1 binds its `handleWheel` to the component container element (`excalidrawContainerRef`, `{passive:false}`, bubble phase) — NOT to `window` — and that handler `preventDefault()`s and pans/zooms the canvas whenever the event target is the canvas. This means (a) while capturing, every wheel over the overlay today pans the canvas away from the page (the exact drift the user described), and (b) a **capture-phase `wheel` listener on the iframe's `window`** is guaranteed to fire before Excalidraw's bubble-phase container listener regardless of registration order — `preventDefault()` + `stopPropagation()` there fully and deterministically disables wheel pan AND Ctrl/pinch-trackpad zoom, and gives us the delta to forward to the host page (D1b). This is the primary lock mechanism; a cheap `onChange`-based scroll/zoom reassert guard (comparing against the already-cached `lastScrollRef`) is the catch-all backstop for the residual pan/zoom surfaces (space-drag, hand tool, `scroll-back-to-content` button, keyboard zoom, GestureEvent pinch), and CSS-hiding three verified selectors (`[data-testid="toolbar-hand"]`, `.zoom-actions`, `.scroll-back-to-content`) removes the invocation surface cosmetically.

On the Phase-5 SC1 flapping: static analysis of `entrypoints/content.ts` + `components/OverlayApp.tsx` + the harness rules OUT the "wrong iframe probed" suspect (the harness selects `iframe[src*="overlay.html"]` explicitly) and rules IN two structural mechanisms: (1) **by-design transient pulses** — `deriveWantsCapture` includes `cursorButton === 'down'`, so every click/drag on the captured canvas emits a `{true}` then `{false}` CAPTURE_INTENT pair across an async postMessage hop, making transient `'auto'` reads expected; and (2) **an unrepairable one-shot change gate** — `lastWantsCaptureRef` lives only in the iframe, so if a single CAPTURE_INTENT post is lost or processed out of order, the content script's `wantsCapture` disagrees with the iframe's derived truth *forever* (the gate suppresses re-posting the same value, and nothing ever reasserts). The Phase-5 harness evidence (probe reads `'auto'`, click/text-selection pass through, wheel captured, toolbar click goes to browse) is exactly the signature of the content script being stuck at `wantsCapture=true` while the real derived state is false. The Phase-6 machine must therefore add **deterministic reassert points** (not just a change gate), and the phase should open with an instrumented diagnostic run (per the folded todo) to capture the live flap timeline before demolition.

The demolition map is fully enumerable: `SET_MODE`, `REQUEST_MODE_TOGGLE`, the `mode` variable/branches in content.ts, the browse styling in ToolbarApp, the popup Mode row, and the `mode` field in `REPORT_STATE`/`TabStateView`/`TabState` all die; `CAPTURE_INTENT`, `SCROLL_SYNC`, and the toolbar/hotkey plumbing are repurposed into the single capture-state signal. Three new message triads are needed (capture-state to toolbar, wheel-forward, element-bounds + select-element). Zero new packages.

**Primary recommendation:** Lock the viewport with capture-phase window wheel interception in the iframe (primary) + `onChange` scroll/zoom reassert against `lastScrollRef` (backstop) + CSS-hide of the three verified pan/zoom affordances; rebuild capture as `capturing = wantsCapture || grabLatch` with reassert-on-sync-points; diagnose the flap with an instrumented harness FIRST.

<user_constraints>
## User Constraints (from 06-CONTEXT.md)

### Locked Decisions

- **D1 — Canvas viewport locked to the page; Excalidraw never scrolls itself.** No wheel/trackpad canvas pan; no space-drag or hand-tool pan; no pinch-zoom or Ctrl+wheel zoom; canvas zoom stays locked (zoom = 1; browser zoom remains the only zoom). `scrollX/scrollY` remain owned by the SCROLL_SYNC bridge exactly as Phase 3 built it — this phase removes every *other* writer of scroll/zoom state. Applies in every overlay state including mid-tool, mid-selection, mid-text-edit. User phrasing is absolute ("completely disable that feature") — prefer hard interception over soft discouragement.
- **D1b — Wheel over the overlay while capturing scrolls the PAGE.** Forwarded to the host (rAF-batched delta relay following the Phase-3 scroll-bridge pattern); drawings stay pinned via SCROLL_SYNC. **Mid-stroke exception:** while the pointer is down mid-stroke/drag, wheel input is ignored (frozen) — resuming the moment the pointer lifts.
- **D2 — One mode: click-through annotate. Browse mode and the toggle are DELETED** — no browse state in code or UI, not even hidden. Resting = click-through (`pointerEvents:'none'`); capture (`'auto'`) engages automatically while a drawing tool is active OR an element is selected/being edited. No annotate↔browse toggle anywhere; pill + `Alt+Shift+E` repurposed as grab/release; popup mode row removed (06-UI-SPEC.md). A freshly-summoned overlay starts **click-through immediately** (replaces the Phase-5 captured-until-first-engagement grace state). Acceptance bar: draw → click away → use the page → draw again, zero mode management.
- **D3 — Three grab paths, one-shot latch, derived capture.** (1) Toolbar pill (grab/release + indicator); (2) `Alt+Shift+E` (grab/release, ⌥⇧E hint stays); (3) double-click on an existing drawing while click-through (content-script dblclick hit-test against cached element bounds → auto-grab + select that element; accepted caveat: the first click still reaches the page). Capture is purely derived (`tool !== 'selection' || hasSelection || editingText`) plus a one-shot grab latch set by pill/hotkey/double-click, cleared by the first empty-canvas click, Escape, or pill-release. Drawing tools stay armed for multi-stroke (eraser same rule). A click outside an in-progress text commits it AND releases in one gesture. No state may leave drawings visible but uneditable.
- **D4 — Phase-5 gap closure is part of definition of done.** SC1 (idle settles to `'none'`, no flapping, host click/wheel/text-selection pass), SC2 (capture restores from idle on tool/selection), SC3 (re-grab always yields an editable canvas). `smart-passthrough-validate.cjs` updated for the single-mode model and passing.

### Claude's Discretion (research resolves)

- Root-cause the SC1 flapping before rebuilding (suspects: CAPTURE_INTENT{false} late / swallowed by `lastWantsCaptureRef` change gate / wrong iframe probed; SCROLL_SYNC → onChange intent-recompute feedback; the now-deleted grace state).
- Which Excalidraw lock mechanism(s) hold in 0.18.1 (capture-phase wheel interception vs UIOptions/props vs onScrollChange-revert vs zoom clamp) without fighting SCROLL_SYNC or re-triggering the flap loop.
- Wheel-forwarding mechanics (mechanism + mid-stroke freeze detection).
- Double-click hit-test mechanics (bounds representation, push cadence, dblclick handling, programmatic element selection).
- State-machine demolition depth (prefer deletion over vestigial complexity; per-tab overlay on/off from Phase 4 untouched).
- Message/protocol changes follow the established constant + interface + payload-validating guard pattern; teardown discipline in `content.ts.toggle()` applies to new listeners.

### Deferred Ideas (OUT OF SCOPE)

- Per-pixel hit-test passthrough (clicks captured only over drawing pixels) — still deferred; D3's re-grab affordance is the interim.
- A vestigial "hard browse" escape hatch — needs its own phase + UX story if ever revived.
- RESTORE-01 (auto-render saved notes without arming the overlay) — v2.
- Phase 4 open UAT rows (MV3 popup human-verify, real-SPA badge re-key) — tracked in STATE.md.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| MODE-06 | Single always-on annotate experience — no mode toggle anywhere; click-through is the resting state; capture engages automatically exactly while a drawing tool is active or an element is selected/being edited; existing drawings can always be re-grabbed with no dead-end | Pattern 2 (derived-capture machine with reassert points), Pattern 4 (three grab paths incl. dblclick hit-test + programmatic selection via `updateScene appState.selectedElementIds` — verified), Demolition Map (what dies vs is repurposed), Pitfalls 1–3 (why Phase 5 flapped and how the new machine avoids it) |
| ANCH-03 | Canvas cannot be panned/zoomed independently of the page — wheel/trackpad/keyboard scrolling always scrolls the host page; scene offset driven exclusively by scroll sync; zoom locked at 1 | Pattern 1 (three-layer viewport lock: capture-phase wheel interception [verified against Excalidraw's own listener topology], onChange reassert guard vs `lastScrollRef`, CSS-hide of verified selectors), Pattern 3 (wheel forwarding + mid-stroke freeze), Code Examples |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

- Bun-only tooling (`bun install`, `bun run dev/build`) — no npm/npx/node commands in tasks; the harness runs under `node` via `PLAYWRIGHT_PATH` per project memory (established exception for the validation scripts).
- Stack is locked: WXT 0.20.27 + `@excalidraw/excalidraw@0.18.1` + React 19 + Dexie 4; iframe overlay architecture (NOT Shadow DOM); overlay must not degrade host scrolling; `postMessage` bridge with `'*'` targetOrigin + `event.source` gating (WR-01/WR-02 contract — established empirically, do not "fix" to a pinned origin).
- LSP tools preferred for TS navigation; Playwright via CLI/SDK only (bundled Chromium), not MCP.
- GSD workflow enforcement: implementation happens via `/gsd-execute-phase`.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Wheel interception + delta capture | Overlay iframe (capture-phase `window` wheel listener) | — | Wheel over a `pointerEvents:'auto'` iframe lands IN the iframe; only code in the iframe document can intercept before Excalidraw's container handler. |
| Host page scrolling (`scrollBy`) | Content script | — | Only the content script runs in the host frame; receives WHEEL_FORWARD, rAF-batches, scrolls. |
| Scroll/zoom reassert guard | Overlay iframe (`onChange` in OverlayApp) | — | The canonical value (`lastScrollRef`) and `updateScene` both live there; zero extra messaging. |
| Capture-state derivation | Overlay iframe (`deriveWantsCapture` from live appState) | — | Only the iframe sees Excalidraw appState (unchanged from Phase 5). |
| `pointerEvents` flip + grab latch | Content script | — | Owns the iframe element; single writer of effective pointerEvents (unchanged ownership). |
| dblclick hit-test + grab | Content script (capture-phase `dblclick` on host document) | Overlay iframe (bounds producer + selection enactor) | While click-through the dblclick lands on the HOST document; only the content script can see it. The iframe owns the scene, so it computes bounds and enacts selection. |
| Element bounds cache | Content script (consumer) ← overlay iframe (producer) | — | Bounds are pushed on scene change (hash-gated); content script hit-tests locally with zero round-trip at dblclick time. |
| Capture-state indicator | Toolbar iframe (pill, 2-state) | — | Always-interactive surface; per 06-UI-SPEC.md the pill is the sole visual feedback channel. |
| Per-tab badge/popup state | Background SW | — | Unchanged Phase 4 authority; only the `mode` field is deleted from its snapshot. |

## Standard Stack

**No new runtime dependencies.** Everything is built from already-installed, already-audited packages plus built-in browser APIs.

### Core (installed, verified)

| Library | Version | Purpose in Phase 6 | Source |
|---------|---------|--------------------|--------|
| `@excalidraw/excalidraw` | 0.18.1 | `updateScene` (scroll reassert, programmatic selection), `onChange` (derive + guard), `getCommonBounds`/`getElementBounds` (AABB extraction), `CaptureUpdateAction.NEVER` | `[VERIFIED: installed package.json + dist/types]` |
| `wxt` | 0.20.27 | existing `createIframeUi` overlay/toolbar mounts (unchanged) | `[VERIFIED: entrypoints/content.ts]` |
| `react` / `react-dom` | 19.2.7 | iframe apps (unchanged) | `[VERIFIED: package.json]` |

### Supporting (built-in browser APIs)

| API | Purpose | Notes |
|-----|---------|-------|
| `window.addEventListener('wheel', fn, { capture: true, passive: false })` in the iframe document | THE wheel lock + delta source (D1/D1b) | Capture phase beats Excalidraw's bubble-phase container listener deterministically — see Critical Finding. |
| `window.addEventListener('pointerdown'/'pointerup', fn, true)` in the iframe | Mid-stroke wheel-freeze tracking (D1b exception) | Local capture listeners; no Excalidraw API needed. |
| `document.addEventListener('dblclick', fn, true)` in the content script | Double-click-to-grab path (D3 §3) | Capture phase on the HOST document; fires only while overlay is click-through (else the iframe swallows the event). |
| `window.scrollBy(dx, dy)` in the content script | Enact forwarded wheel deltas | rAF-batched accumulator, mirroring `sendScroll`. |
| Injected `<style>` in the iframe document | Hide `[data-testid="toolbar-hand"]`, `.zoom-actions`, `.scroll-back-to-content` | Selectors verified in the installed dist bundle (see Code Examples). Iframe-scoped — zero host CSS risk. |

### Alternatives Considered

| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| Capture-phase window wheel interception (iframe) | `onScrollChange`-revert only | `onScrollChange?: (scrollX, scrollY, zoom) => void` exists and is verified `[VERIFIED: types.d.ts:456]`, but revert-after-the-fact means every wheel tick visibly pans-then-snaps (jitter), and it provides no delta to forward to the host (D1b needs the delta). Use it (or the equivalent `onChange` check) only as the backstop, never the primary. |
| Capture-phase window wheel interception | `UIOptions` / props | **No prop disables wheel pan or zoom in 0.18.1.** `UIOptions` is only `dockedSidebarBreakpoint`, `canvasActions` (background/clear/export/load/save/theme/saveAsImage), and `tools.image` `[VERIFIED: types.d.ts:475-492]`. `viewModeEnabled`/`zenModeEnabled` do NOT lock the viewport (view mode still pans/zooms). There is no supported-props path — interception is required. |
| `onChange`-based reassert guard | subscribing via `excalidrawAPI.onScrollChange(cb)` | Both exist (`[VERIFIED: types.d.ts:634]`). The `onChange` prop path is preferred because OverlayApp already centralizes onChange (derive + autosave) and `onChange` also fires on zoom-only changes; one guard covers scroll AND zoom. Either works — planner may use the imperative subscription if it reduces churn. |
| `getElementBounds(element, elementsMap)` per element | Hand-rolled AABB from `x,y,width,height,angle` | `getElementBounds` is exported and rotation-aware `[VERIFIED: element/bounds.d.ts:48 + index.d.ts:40 exports getCommonBounds]`; hand-rolling rotation math invites sign errors. Requires an `ElementsMap` (constructible as `new Map(elements.map(e => [e.id, e]))` with a cast). Fallback: `getCommonBounds([el])` also accepts a one-element array `[VERIFIED: bounds.d.ts:49]`. |
| New `GRAB_TOGGLE` message name | Keep `REQUEST_MODE_TOGGLE` string | CONTEXT prefers deletion over vestigial naming; a mode-named message in a mode-less codebase is a landmine for future readers. Rename (same shape-only guard pattern). |

**Installation:** none — `bun install` already provides everything. No `bun add` in this phase.

## Package Legitimacy Audit

> **Not applicable — Phase 6 installs no external packages.** All capabilities use the already-installed and previously-audited `@excalidraw/excalidraw@0.18.1` / `wxt@0.20.27` / `react@19.2.7` plus built-in browser/extension APIs. No new dependency, no registry lookup surface.

**Packages removed due to [SLOP] verdict:** none
**Packages flagged as suspicious [SUS]:** none

## Critical Finding: Excalidraw 0.18.1 wheel/pan/zoom topology (verified in the installed bundle)

Read directly from `node_modules/@excalidraw/excalidraw/dist/prod/index.js` (minified) and `dist/types`:

1. **`handleWheel` is bound to the component container element, not window:** `Ae(this.excalidrawContainerRef.current, "wheel", this.handleWheel, {passive:!1})` — an element-level, bubble-phase, non-passive listener (plus a React `onWheel` on the interactive canvas routing to the same handler). `[VERIFIED: dist/prod/index.js]`
2. **`handleWheel` behavior:** if the event target is a canvas/textarea/iframe inside the container it calls `t.preventDefault()`, then: Ctrl/Cmd+wheel → **zoom** (`translateCanvas` with a new zoom value); Shift+wheel → horizontal **pan**; plain wheel → **pan** (`scrollX/scrollY` delta). `[VERIFIED: dist/prod/index.js handleWheel body]`
3. **Consequence for today's build:** while the overlay is capturing (`'auto'`), wheel over the page pans the CANVAS — drawings drift off their content. This is the precise defect ANCH-03 exists to kill, confirmed at the code level.
4. **The lock:** a `wheel` listener on the iframe's `window` with `{capture:true, passive:false}` runs in the capture phase, which **always precedes** the container's bubble-phase listener regardless of registration order. `preventDefault()` + `stopPropagation()` there guarantees Excalidraw never sees the event → no pan, no Ctrl+wheel zoom, no pinch-trackpad zoom (Chromium synthesizes trackpad pinch as ctrl+wheel). And the intercepted event carries `deltaX/deltaY` — exactly what D1b forwards to the host.
5. **Residual pan/zoom writers (each needs the backstop, not interception):**
   - **Space-drag pan:** keydown SPACE sets a pan flag + grab cursor (`t.key===y.SPACE && fe.pointers.size===0 && (Mn=!0, ...)`) `[VERIFIED: dist/prod/index.js]`. Intercepting Space is NOT safe (breaks typing spaces in text elements); the reassert guard neutralizes the drag instead.
   - **Hand tool:** `"hand"` is in the `ToolType` union `[VERIFIED: types.d.ts:89]`; toolbar button carries `data-testid":"toolbar-hand"` `[VERIFIED: dist/prod/index.js]` → CSS-hide; the `h` hotkey still arms it, but panning with it is reverted by the guard (and `tool !== 'selection'` keeps capture engaged, so no state confusion).
   - **`scroll-back-to-content` button:** appears when `scrolledOutside` (appState field verified at types.d.ts:248); class `.scroll-back-to-content` `[VERIFIED: dist/prod/index.js + CSS]` → CSS-hide (with the lock the scene can never be scrolled outside anyway, so this is belt-and-suspenders).
   - **Zoom UI (bottom-left `.zoom-actions`, actions `zoomIn`/`zoomOut`/`zoomCanvas`/`zoomToFit`, keyboard Ctrl+=/Ctrl+-/Shift+1):** `.zoom-actions` class verified in dist CSS → CSS-hide the cluster; keyboard zoom actions are caught by the reassert guard (zoom !== 1 → snap back).
   - **GestureEvent pinch (Safari-style `onGestureChange` → zoom):** present in the bundle `[VERIFIED]` but macOS Chromium delivers trackpad pinch as ctrl+wheel (intercepted); touch-screen multi-touch is explicitly bypassed in `onGestureChange` (`isTouchScreenMultiTouchGesture` returns early) and flows through pointer events — the reassert guard covers whatever residue reaches zoom.

## Architecture Patterns

### System Architecture Diagram

```
        HOST PAGE (content script)                          │        OVERLAY IFRAME (overlay.html)
                                                            │
  host scroll/resize ──rAF──► SCROLL_SYNC{x,y} ─────────────┼──► updateScene({scrollX:-x, scrollY:-y}, NEVER)
                                                            │        │ (lastScrollRef = canonical)
  WHEEL_FORWARD{dx,dy} ◄────────────────────────────────────┼── capture-phase window wheel listener
        │ rAF-accumulate → window.scrollBy(dx,dy)           │     preventDefault + stopPropagation
        │  (host scrolls → SCROLL_SYNC loops the scene)     │     • pointer down (mid-stroke)? swallow, don't forward
        │                                                   │     • ctrlKey (zoom gesture)? swallow, don't forward
        ▼                                                   │
  ┌── CAPTURE MACHINE (content script owns) ──┐             │   onChange(elements, appState):
  │ capturing = wantsCapture || grabLatch     │◄─CAPTURE_INTENT{bool}─ deriveWantsCapture(appState)
  │ iframe.style.pointerEvents =              │             │     (change-gated + reasserted at sync points)
  │   capturing ? 'auto' : 'none'             │             │   GUARD: scrollX/Y ≠ -lastScrollRef or zoom ≠ 1?
  │ grabLatch set: pill / Alt+Shift+E /       │             │     → deferred updateScene(canonical, NEVER)
  │   dblclick-hit; cleared: first            │             │   BOUNDS: hashElementsVersion change →
  │   CAPTURE_INTENT{true} after set,         │             │     ELEMENT_BOUNDS[{id,x,y,w,h}] → parent
  │   Escape-release, pill-release            │             │   SELECT_ELEMENT{id} ─► updateScene(
  └──────────────┬───────────────────────────┘              │     {appState:{selectedElementIds:{[id]:true}}}, NEVER)
                 │ CAPTURE_STATE{capturing} ────────────────┼──► TOOLBAR IFRAME: 2-state pill
                 │                                          │     (solid green ✏️ Annotate / dashed ⤓ Click-through)
  capture-phase dblclick (host doc, only while 'none'):     │
    client+scroll → doc coords → hit-test cached AABBs      │
    hit → grabLatch=true, apply 'auto', SELECT_ELEMENT{id}  │
                                                            │
  REPORT_STATE{url, overlayOn}  (mode field DELETED) ──► SW badge/popup (Phase 4, otherwise untouched)
```

### Pattern 1: Three-layer viewport lock (ANCH-03 / D1)

**Layer 1 — capture-phase wheel interception (primary, load-bearing).** In OverlayApp's mount effect (same `[]`-deps effect that owns `onMessage`):

```typescript
// components/OverlayApp.tsx — THE canvas lock + D1b delta source.
// Capture phase on the iframe's own window: fires BEFORE Excalidraw's
// bubble-phase container listener (verified topology), every time.
const pointerDownRef = { current: false }; // module/ref scope
function onWheelCapture(e: WheelEvent) {
  e.preventDefault();        // Excalidraw never pans/zooms; browser never zooms
  e.stopPropagation();       // never reaches excalidrawContainer's handleWheel
  if (pointerDownRef.current) return;   // D1b mid-stroke freeze: swallow
  if (e.ctrlKey || e.metaKey) return;   // pinch/ctrl-zoom gesture: swallow, don't scroll
  window.parent?.postMessage(
    { type: WHEEL_FORWARD, dx: e.deltaX, dy: e.deltaY }, '*',
  );
}
window.addEventListener('wheel', onWheelCapture, { capture: true, passive: false });
// mid-stroke tracking (capture so Excalidraw's own handlers can't hide it):
const onPD = () => { pointerDownRef.current = true; };
const onPU = () => { pointerDownRef.current = false; };
window.addEventListener('pointerdown', onPD, true);
window.addEventListener('pointerup', onPU, true);
window.addEventListener('pointercancel', onPU, true);
// ...remove all four in the cleanup, alongside onMessage/onModeHotkey.
```

**Layer 2 — reassert guard in `onChange` (backstop for space-drag / hand tool / keyboard zoom / gesture pinch).** The canonical scroll is already cached (`lastScrollRef`); zoom's canonical value is 1:

```typescript
// inside the existing onChange, BEFORE the isRestoringRef return (read-only + guard):
const wantX = -lastScrollRef.current.x, wantY = -lastScrollRef.current.y;
if (
  (appState.scrollX !== wantX || appState.scrollY !== wantY || appState.zoom.value !== 1) &&
  !reassertPendingRef.current
) {
  reassertPendingRef.current = true;
  requestAnimationFrame(() => {          // NEVER updateScene synchronously inside onChange
    reassertPendingRef.current = false;
    apiRef.current?.updateScene({
      appState: {
        scrollX: -lastScrollRef.current.x,   // re-read: a newer SCROLL_SYNC may have landed
        scrollY: -lastScrollRef.current.y,
        zoom: { value: 1 as NormalizedZoomValue },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
  });
}
```

Loop-safety analysis (this was the CONTEXT's explicit worry): SCROLL_SYNC writes `lastScrollRef` *then* `updateScene` — so an onChange fired between the two sees canonical values and does nothing. A reassert `updateScene` triggers one more onChange whose values now equal canonical → guard is silent → converges in exactly one extra frame. The `reassertPendingRef` flag prevents rAF pileup during a sustained space-drag. `captureUpdate: NEVER` keeps every reassert off the undo stack (same discipline as SCROLL_SYNC — 03-02-PLAN rule respected). The guard must run before (and independent of) the `isRestoringRef` early-return, mirroring how the Phase-5 intent post is placed.

**Layer 3 — CSS-hide the affordances (cosmetic, verified selectors):**

```css
/* injected <style> in the iframe document (entrypoints/overlay/) */
[data-testid="toolbar-hand"] { display: none !important; }  /* hand tool button */
.zoom-actions { display: none !important; }                 /* bottom-left zoom cluster */
.scroll-back-to-content { display: none !important; }       /* can't scroll outside anyway */
```

**What is deliberately NOT done:** intercepting Space/`h` keys (breaks text editing / adds fragile special cases — the guard neutralizes what they cause instead), and any `viewModeEnabled`/`UIOptions` approach (verified: no such knob exists — see Alternatives).

**Keyboard scroll keys (D1 wording):** Excalidraw does not bind PageUp/PageDown/Home/End to canvas pan (arrows nudge selected elements — that is *editing*, must keep working). So keyboard scroll keys already "never pan the canvas." Whether to additionally FORWARD PageDown/PageUp to host scroll while capturing is planner discretion (nice-to-have; not required by the locked decision — scrollbar drag and wheel cover the "scroll while capturing" need).

### Pattern 2: The derived-capture machine (MODE-06 / D2 / D3) — with the anti-flap fixes

Content-script state shrinks to two booleans and one derived value:

```typescript
let wantsCapture = false;   // last CAPTURE_INTENT from the overlay iframe
let grabLatch = false;      // one-shot; set by pill / Alt+Shift+E / dblclick-hit
const capturing = () => wantsCapture || grabLatch;
function applyCapture() {
  if (currentIframe) currentIframe.style.pointerEvents = capturing() ? 'auto' : 'none';
  toolbarIframe?.contentWindow?.postMessage(
    { type: CAPTURE_STATE, capturing: capturing() }, '*');
}
```

- **Fresh overlay:** `onMount` sets `iframe.style.pointerEvents = 'none'` (D2 — click-through immediately; the Phase-5 `forceCapture=true`-at-mount grace state is deleted). The Excalidraw palette is intentionally unreachable until a grab — locked decision; the pill's "click to grab" + hint is the affordance.
- **Latch lifecycle (one-shot, D3):** set by any grab path → `applyCapture()` → `'auto'`. Cleared on the **first `CAPTURE_INTENT{true}`** received while set (the latch's job — bridging idle → first engagement — is done; the derived signal now carries capture). This automatically implements "cleared by the first empty-canvas click": an empty click pulses `{true}` (cursorButton down) → latch clears → `{false}` (pointer up, still idle) → `'none'`. One click, snappy release, exactly D3's chosen semantics.
- **Escape release:** if the user grabs and presses Escape *without any interaction* (no pulse ever fires), the iframe's existing capture-phase keydown forwarder grows an Escape branch: when Escape is pressed AND the current derived intent is false (idle), post `RELEASE_GRAB` (shape-only guard) — **without** preventDefault, so Excalidraw still processes Escape normally (deselect/cancel paths produce their own `{false}` and need no forward). Content clears the latch + `applyCapture()`.
- **Pill/hotkey (grab/release toggle):** `capturing() ? (grabLatch=false, /* if wantsCapture is true, ALSO force-release */ …) : (grabLatch=true)`. Note the release-while-tool-armed case: pill-release while a pen is armed must actually release — the clean mechanism is: clear the latch AND post `FORCE_IDLE` to the iframe, which calls `api.setActiveTool({ type: 'selection' })` + clears selection, so the derived signal itself drops to false (single source of truth stays derived; content never overrides the derived signal, it *changes the inputs*). `setActiveTool` verified `[VERIFIED: App.d.ts:401 — accepts { type: Exclude<ToolType,'image'> }]`.
- **Text-edit release (D3 §"click outside commits + releases"):** needs no new code — a click outside the text while editing commits the text (Excalidraw behavior), `editingTextElement` goes null, selection empties → derived `{false}` → `'none'`. The committing click happens while `'auto'` so it lands on the canvas (does NOT reach the page); the NEXT click passes through. This matches "one motion ends writing and resumes browsing" as closely as the platform allows — flag in UAT wording so the verifier doesn't misread it.

**Anti-flap requirement (the structural fix — see Pitfall 1):** the change gate stays (onChange fires per pointermove; unconditional posting is too chatty), but the iframe **reasserts the current derived value at deterministic sync points**: (a) on receiving any inbound control message (`SELECT_ELEMENT`, `FORCE_IDLE`), (b) after every re-key restore (exists today), (c) on the OVERLAY_READY handshake, and (d) — the cheap catch-all — on every `pointerup`/`keyup` in the iframe (post only if the derived value differs from the last *acknowledged* value, or simply re-post the current value un-gated on these low-frequency boundary events). This guarantees a lost or reordered CAPTURE_INTENT heals within one user interaction instead of never.

### Pattern 3: Wheel forwarding, content side (D1b)

Mirror `sendScroll`'s rAF pattern with a delta accumulator (deltas are cumulative, unlike absolute scroll reads):

```typescript
// entrypoints/content.ts
let wheelAccX = 0, wheelAccY = 0, wheelRafId = 0;
function onWheelForward(dx: number, dy: number) {   // from validated WHEEL_FORWARD
  wheelAccX += dx; wheelAccY += dy;
  if (wheelRafId) return;
  wheelRafId = requestAnimationFrame(() => {
    wheelRafId = 0;
    const x = wheelAccX, y = wheelAccY;
    wheelAccX = 0; wheelAccY = 0;
    window.scrollBy(x, y);      // host scrolls → 'scroll' listener → SCROLL_SYNC → scene follows
  });
}
// teardown in toggle(): cancelAnimationFrame(wheelRafId); wheelRafId = 0; wheelAccX = wheelAccY = 0;
```

Notes: Chromium mouse/trackpad wheel events use `deltaMode === 0` (pixels) — pass deltas straight through; guard `deltaMode !== 0` by multiplying by ~16 for line-mode only if ever observed (defensive one-liner, `[ASSUMED]` that it never fires in Chromium). The forwarded scroll produces smooth native scrolling because `scrollBy` on the host participates in normal scroll behavior; drawings track via the existing SCROLL_SYNC loop. Wheel while click-through needs NO forwarding — the iframe never receives it (Phase 3 empirically validated native wheel pass-through for `pointerEvents:'none'`).

### Pattern 4: Double-click-to-grab (D3 §3)

**Bounds production (iframe):** piggyback on the existing hash gate in `onChange` — when `hashElementsVersion(elements)` changes (already computed for autosave), also recompute and push bounds. Element `x/y` are scene coordinates = document coordinates (scene origin is pinned to document origin by the lock — this phase makes that invariant *stronger*), so no coordinate conversion is needed on the iframe side:

```typescript
// components/OverlayApp.tsx — on hash change (and after restore/re-key/CLEAR_PAGE):
import { getCommonBounds } from '@excalidraw/excalidraw';
const bounds = elements
  .filter((el) => !el.isDeleted)
  .map((el) => {
    const [minX, minY, maxX, maxY] = getCommonBounds([el]);  // rotation-aware AABB
    return { id: el.id, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  });
window.parent?.postMessage({ type: ELEMENT_BOUNDS, bounds }, '*');
```

(`getCommonBounds(elements, elementsMap?)` verified — the map arg is optional `[VERIFIED: bounds.d.ts:49]`; it internally uses the rotation-aware per-element bounds. If per-element precision matters, `getElementBounds(el, new Map(elements.map(e => [e.id, e])) as ElementsMap)` is the direct call.)

**Hit-test + grab (content script):**

```typescript
// capture-phase dblclick on the host document; registered in the overlay-on branch,
// removed in toggle() like every other Phase-3+ listener.
const HIT_PAD = 6; // px slop for thin freedraw/lines
function onDblClick(e: MouseEvent) {
  if (capturing()) return;              // iframe would have received it anyway
  const docX = e.clientX + window.scrollX;
  const docY = e.clientY + window.scrollY;
  const hit = boundsCache.find((b) =>
    docX >= b.x - HIT_PAD && docX <= b.x + b.w + HIT_PAD &&
    docY >= b.y - HIT_PAD && docY <= b.y + b.h + HIT_PAD);
  if (!hit) return;
  grabLatch = true;
  applyCapture();                       // 'auto' immediately
  currentIframe?.contentWindow?.postMessage({ type: SELECT_ELEMENT, id: hit.id }, '*');
}
document.addEventListener('dblclick', onDblClick, true);
```

**Selection enactment (iframe):**

```typescript
// on validated SELECT_ELEMENT (source === window.parent + payload guard):
apiRef.current?.updateScene({
  appState: { selectedElementIds: { [msg.id]: true } },
  captureUpdate: CaptureUpdateAction.NEVER,
});
// → onChange fires → hasSelection → CAPTURE_INTENT{true} → latch clears (one-shot spent),
//   derived signal now sustains capture. Self-confirming.
```

`updateScene`'s `appState` is `Pick<AppState, K>` and `selectedElementIds: Readonly<{[id]: string}: true>` is an AppState field `[VERIFIED: App.d.ts:370-373 + types.d.ts:279]` — programmatic selection via `updateScene` is the supported 0.18.1 path (there is no dedicated `selectElements` API in this version). Validate the id exists in the current scene before applying (a stale bounds cache after a rapid delete could name a dead element — harmless, but skip cleanly).

**Accepted caveats (locked, do not "fix"):** the first click of the double-click reaches the page (may follow a link — inherent to click-through); a dblclick over host text also selects a word on the page. Bounds staleness window = the autosave-hash gate cadence (per real scene change, effectively immediate); after CLEAR_PAGE push an empty array.

### Pattern 5: Message triads (extend `components/messages.ts`, established pattern)

| Triad | Direction | Payload / guard | Replaces |
|-------|-----------|-----------------|----------|
| `CAPTURE_STATE` | content → toolbar iframe | `{ capturing: boolean }`, payload-validated | `SET_MODE` (deleted) |
| `GRAB_TOGGLE` | toolbar/overlay iframe → content | shape-only | `REQUEST_MODE_TOGGLE` (deleted) |
| `RELEASE_GRAB` | overlay iframe → content | shape-only | — (new: Escape-when-idle release) |
| `WHEEL_FORWARD` | overlay iframe → content | `{ dx: number, dy: number }`, numeric-validated | — (new) |
| `ELEMENT_BOUNDS` | overlay iframe → content | `{ bounds: Array<{id:string,x:number,y:number,w:number,h:number}> }`, per-item validated (cap array length, e.g. 5 000) | — (new) |
| `SELECT_ELEMENT` | content → overlay iframe | `{ id: string }`, string-validated | — (new) |
| `FORCE_IDLE` | content → overlay iframe | shape-only | — (new: pill-release while tool armed) |
| `CAPTURE_INTENT` | overlay iframe → content | unchanged | kept |
| `SCROLL_SYNC`, `URL_PUSH`, `OVERLAY_READY`, `NOTES_CHANGED`, `CLEAR_PAGE`, `TOGGLE_OVERLAY*`, `GET_TAB_STATE` | — | unchanged | kept |
| `REPORT_STATE` / `TabStateView` | content → SW / SW → popup | **`mode` field deleted** from interface, guard, and `TabState` | slimmed |

All new consumers keep the WR-01/WR-02 posture: `'*'` targetOrigin on send; `event.source` gate (`window.parent` in iframes; `currentIframe.contentWindow` / `toolbarIframe.contentWindow` in content) + payload guard before acting; never gate on `event.origin`.

### The Demolition Map (Claude's-discretion item 5 — resolved: delete, don't repurpose)

| Artifact | File | Fate |
|----------|------|------|
| `mode` variable, `'annotate'|'browse'` type, `setMode()`, `effectivePointerEvents()` mode branch, `broadcastSubState()`, `postModeToIframes()` | `entrypoints/content.ts` | **DELETE** — replaced by `wantsCapture`/`grabLatch`/`capturing()`/`applyCapture()` |
| `forceCapture` latch + t=0 re-arm + release-on-first-true | `entrypoints/content.ts` | **DELETE** — replaced by the one-shot `grabLatch` (set by explicit grab only, never at mount) |
| `handleToggleRequest()` 3-way branch | `entrypoints/content.ts` | **REWRITE** as 2-way grab/release |
| `onModeKeydown` (Alt+Shift+E host-capture) | `entrypoints/content.ts` | **KEEP**, routes to grab/release |
| `onMount` `pointerEvents:'auto'` + `setMode('annotate')` | `entrypoints/content.ts` | **CHANGE** to `'none'` + `applyCapture()` (fresh overlay is click-through, D2) |
| `SET_MODE` / `isSetMode` / `SetModeMessage` (+ `passthrough` field) | `components/messages.ts` | **DELETE** (→ `CAPTURE_STATE`) |
| `REQUEST_MODE_TOGGLE` / guard | `components/messages.ts` | **DELETE** (→ `GRAB_TOGGLE`); the overlay iframe's Alt+Shift+E forwarder posts the new name |
| `ReportStateMessage.mode` + guard clause; `TabStateView.mode` | `components/messages.ts` | **DELETE** field (guards updated) |
| 3-state pill (browse-grey, `👁️`, mode/passthrough pair) | `components/ToolbarApp.tsx` | **REWRITE** to 2-state single-boolean pill per 06-UI-SPEC (browse-grey + 👁️ removed from the file, not just unused; labels `Annotate` / `Click-through`) |
| Popup Mode row + `modeLabel` + `st.mode` read | `components/PopupApp.tsx` | **DELETE** (UI-SPEC default: remove the row) |
| `TabState.mode`, `mode` in REPORT_STATE branch + GET_TAB_STATE replies | `entrypoints/background.ts` | **DELETE** field (badge/overlayOn/hasNotes logic untouched — Phase 4 per-tab on/off stays) |
| Overlay iframe Alt+Shift+E forwarder (`onModeHotkey`) | `components/OverlayApp.tsx` | **KEEP**, renamed; posts `GRAB_TOGGLE`; grows the Escape → `RELEASE_GRAB` branch (no preventDefault on Escape) |
| `deriveWantsCapture` | `components/OverlayApp.tsx` | **KEEP** as-is (formula + mid-interaction guard fields are D3's derived signal; verified 0.18.1 field names) |

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Rotation-aware element AABBs | Manual `x,y,w,h,angle` trig | `getCommonBounds([el])` / `getElementBounds` | Exported, rotation-aware, battle-tested `[VERIFIED exports]` |
| Programmatic element selection | Synthetic click dispatch into the canvas | `updateScene({ appState: { selectedElementIds } }, NEVER)` | The supported imperative path in 0.18.1; synthetic events fight Excalidraw's pointer state machine |
| Wheel pan/zoom disable | Forking props / patching Excalidraw / `viewModeEnabled` | Capture-phase window wheel listener | No prop exists (verified); capture phase is a platform guarantee, not a library behavior |
| Scroll/zoom drift repair | A second scroll-state store | Reassert against the existing `lastScrollRef` + `zoom:1` | Single canonical source already exists; adding another store re-creates the two-writers problem D1 kills |
| Wheel delta batching | Timer throttle | rAF accumulator (mirror `sendScroll`) | Compositor-aligned, one `scrollBy` per frame, proven pattern in this codebase |
| Empty-canvas-click release detection | Content-side click sniffing over the iframe | The `cursorButton` pulse already in `deriveWantsCapture` | The iframe cannot be click-sniffed from outside while `'auto'`; the pulse is free and exact |

**Key insight:** every hard sub-problem in this phase already has a verified first-class hook (capture phase for wheel, `onChange` for the guard, `hashElementsVersion` gate for bounds cadence, `selectedElementIds` for selection). The only genuinely new machinery is ~4 small message triads and the latch — everything else is deletion.

## Common Pitfalls

### Pitfall 1: The SC1 flap — diagnosis (Claude's-discretion item 1)

**Evidence recap (05-UAT):** probe reads `pointerEvents='auto'` persistently (`reachedIdle=false`), yet host click AND text-selection pass through; wheel is captured; toolbar click transitions to `'none'` (engine took the "capturing → browse" branch).

**Suspects eliminated by static analysis:**
- *Wrong iframe probed* — ruled out: the harness selects `iframe[src*="overlay.html"]` (`OVERLAY_SEL`, line 70) and the toolbar is `toolbar.html`; `pointerEventsOf` reads that exact element's inline style.
- *SCROLL_SYNC → onChange feedback spam* — ruled out as a flap SOURCE: the recompute is change-gated in the iframe, and a scroll-only `updateScene` doesn't alter any field `deriveWantsCapture` reads. (It IS however the reason a *desynced* state never heals — see below.)

**Surviving mechanisms (both real, verified in the code):**
1. **By-design pulses:** `cursorButton === 'down'` makes every click/drag on the `'auto'` canvas emit `{true}` then `{false}` across an async postMessage hop. Transient `'auto'` probe reads are *expected*; a poll that samples during a pulse mis-reports. This explains flicker, not a stuck state.
2. **The unrepairable change gate (the load-bearing bug class):** `lastWantsCaptureRef` (iframe) and `wantsCapture` (content) are two copies of one boolean synchronized by single unacknowledged posts. If ONE `{false}` post is lost, delayed past a subsequent probe, or processed after teardown/re-registration of the content listener, content stays `wantsCapture=true` → `'auto'` → and because the iframe's gate believes it already sent `{false}`, **no future idle onChange ever re-posts it**. The engine is then permanently "capturing" — which reproduces SC1 (stuck `'auto'`, wheel captured by Excalidraw's pan handler) *and* SC3 (toolbar click takes the capturing→browse branch) in one stroke. The pass-through click/text observations fit the pulse mechanism (momentary `'none'` windows during the harness's own interactions) layered on top.

**What the Phase-6 machine changes structurally:** the mode×intent×latch matrix (browse always-none, forceCapture, grace state) collapses to `wantsCapture || grabLatch`; the mount grace state (which guaranteed a mandatory `'auto'`→`'none'` transition on every fresh overlay, i.e. a mandatory flap window) is deleted; and the reassert-at-sync-points rule (Pattern 2) bounds any desync to one user interaction instead of forever.

**How to avoid re-introducing it:** never treat a single postMessage as a reliable state transfer; the derived signal must be re-observable. **Warning signs:** harness `waitPointerEvents` needing retries; pill state disagreeing with actual pass-through behavior.

**Mandatory first step (per CONTEXT + folded todo):** run the instrumented diagnosis against the *Phase-5* build before demolition — MutationObserver on the overlay iframe's `style` attribute + a page-context CAPTURE_INTENT log (`page.exposeFunction` or console relay from an injected content-world listener) — to capture the live flap timeline and confirm which mechanism fires. This is a small Wave-0 task; its output de-risks every later wave and becomes the SC1 regression fixture.

### Pitfall 2: Reasserting scroll/zoom synchronously inside `onChange`

**What goes wrong:** calling `updateScene` synchronously from `onChange` can re-enter Excalidraw's update cycle (onChange fires from the component's update path) — risk of update-depth warnings or dropped frames during sustained space-drag.
**How to avoid:** defer the reassert one rAF with a pending flag (Pattern 1 Layer 2); re-read `lastScrollRef` inside the callback so a newer SCROLL_SYNC isn't stomped with a stale value.
**Warning signs:** React max-update-depth warnings in the iframe console; scroll jitter during drag.

### Pitfall 3: The wheel listener and the mid-stroke freeze must be in the SAME context

**What goes wrong:** tracking pointer-down in the content script (host) to freeze wheel handled in the iframe — the two contexts race over postMessage and the freeze arrives late; a wheel tick mid-stroke warps the line.
**How to avoid:** both the wheel interception AND the pointerdown/up tracking live in the iframe (capture phase). The freeze decision is then synchronous with the event. The content script only ever receives already-filtered deltas.
**Warning signs:** occasional line warp when wheel-scrolling immediately after pen-down.

### Pitfall 4: Deleting the mount-time `'auto'` breaks the harness's draw helper

**What goes wrong:** every existing scenario begins by clicking/drawing on a fresh overlay, which relied on Phase 5's captured-at-mount grace state. Under D2 a fresh overlay is `'none'` — clicks land on the page, `drawRect` silently draws nothing, and every scenario "fails" for a scaffolding reason.
**How to avoid:** the harness's setup path must grab first (toolbar click or dispatch Alt+Shift+E) before drawing. Treat as a harness rewrite, not a patch (see Harness Impact).
**Warning signs:** `drewInk=false` across all scenarios after the flip.

### Pitfall 5: Toolbar release while a tool is armed must change the INPUTS, not override the output

**What goes wrong:** if pill-release just sets a content-side "ignore wantsCapture" flag, you've rebuilt forceCapture's evil twin and the state matrix returns (and CAPTURE_INTENT{true} from the still-armed pen immediately re-captures).
**How to avoid:** release = clear latch + `FORCE_IDLE` → iframe `setActiveTool({type:'selection'})` + clear selection → derived signal itself drops. Content never contradicts the derived signal.
**Warning signs:** pill shows Click-through while the pen still draws, or release "doesn't stick."

### Pitfall 6: Escape swallowed from Excalidraw

**What goes wrong:** adding Escape to the capture-phase forwarder WITH `preventDefault/stopPropagation` (copying the Alt+Shift+E branch) breaks in-canvas Escape (deselect, cancel text edit, close dialogs).
**How to avoid:** the Escape branch observes and conditionally posts `RELEASE_GRAB`; it never preventDefaults. Only Alt+Shift+E is swallowed.
**Warning signs:** Escape stops deselecting / text edit can't be cancelled.

### Pitfall 7: Bounds pushed in viewport coordinates

**What goes wrong:** converting element coords through the current scroll offset before pushing makes the cache stale the moment the page scrolls; dblclick hit-tests miss.
**How to avoid:** push raw element/document coordinates (they're identical under the lock — that's the invariant D1 guarantees); convert the *dblclick point* to document coords at event time (`clientX + scrollX`). The cache is then scroll-invariant and only invalidates on real scene changes.
**Warning signs:** dblclick-grab works at scroll-top but misses after scrolling.

## Code Examples

All load-bearing snippets appear inline in Patterns 1–4 above. Verified API facts they rest on:

- `ExcalidrawProps.onScrollChange?: (scrollX, scrollY, zoom: Zoom) => void` and `excalidrawAPI.onScrollChange(cb): UnsubscribeCallback` both exist. `[VERIFIED: types.d.ts:456, 634]`
- `updateScene<K extends keyof AppState>({ elements?, appState?: Pick<AppState,K>, captureUpdate? })` — accepts `scrollX`, `scrollY`, `zoom: Zoom` (`{value: NormalizedZoomValue}`), `selectedElementIds`. `[VERIFIED: App.d.ts:370-386; types.d.ts:245-252, 279, 361-363]`
- `setActiveTool({ type: Exclude<ToolType,'image'> , locked? })` on the imperative API. `[VERIFIED: App.d.ts:401-411, types.d.ts:534/621]`
- `getCommonBounds(elements, elementsMap?) => Bounds` (`readonly [minX,minY,maxX,maxY]`), `getElementBounds(element, elementsMap)`, both exported from the package root (`getCommonBounds` via index.d.ts:40). `[VERIFIED: element/bounds.d.ts:15,48-49; index.d.ts:40]`
- `UIOptions` contains NO pan/zoom/hand knobs (`dockedSidebarBreakpoint`, `canvasActions`, `tools.image` only). `[VERIFIED: types.d.ts:475-492]`
- Wheel topology + `handleWheel` semantics + space-pan flag + `data-testid="toolbar-hand"` + `.zoom-actions` + `.scroll-back-to-content`. `[VERIFIED: dist/prod/index.js + index.css greps, quoted in Critical Finding]`
- `deriveWantsCapture`'s 0.18.1 field set (`newElement`, `selectionElement`, `multiElement`, `editingTextElement`, `editingLinearElement`, `selectedElementsAreBeingDragged`, `cursorButton`) was verified in Phase 5 and is unchanged.

## Harness Impact (research question 6)

`smart-passthrough-validate.cjs` (587 lines, 8 scenarios) under the single-mode model:

| Scenario | Fate | Why / new shape |
|----------|------|-----------------|
| `idle-passthrough` | **REWRITE** | Fresh overlay is ALREADY idle (`'none'` at mount — new first assertion). Then: grab → draw → Escape → assert settles back to `'none'` (SC1) → click/text/wheel pass-through sentinels unchanged. |
| `capture-on-tool` | **REWRITE** | Precondition changes: grab via toolbar first (palette unreachable from idle), pick tool, assert `'auto'` sustained (SC2). |
| `capture-on-selection` | **REWRITE** | Grab → draw → release → **dblclick the ink bbox center** → assert `'auto'` + element selected (doubles as the new dblclick-grab test) — or keep a pill-grab+click-select variant; both cover SC2/SC3. |
| `no-flip-mid-drag` | **KEEP** (setup adjusted) | Must now grab before drawing; mid-drag `'auto'` assertion unchanged. |
| `first-frame-grab` | **INVERT** | Fresh overlay must read `'none'` immediately (D2) — the old `'auto'` expectation is now a FAILURE. Rename (e.g. `fresh-clickthrough`). |
| `regrab-from-idle` | **REWRITE** | From idle: toolbar click → `'auto'`; canvas click on existing drawing selects it (SC3); toolbar click again → release → `'none'` (no browse branch to fall into — the dead-end is structurally gone). |
| `browse-unchanged` | **DELETE** | Browse no longer exists. |
| `shortcut-hint` | **KEEP** (copy assertions updated) | Pill copy per UI-SPEC: `Annotate` / `Click-through`, no `Browse`, no grey, `⌥⇧E` hint stays. Add a negative assertion: browse-grey `rgba(71,85,105…)` must NOT appear. |
| **NEW `wheel-forward`** | ADD | Grab + arm a tool; `page.mouse.wheel` over the overlay → host `scrollY` increases AND ink stays pinned to its document position (inkBox y-shift ≈ −scroll delta) AND canvas did not pan independently. |
| **NEW `midstroke-freeze`** | ADD | Pen down mid-drag → wheel → host `scrollY` unchanged; pointer up → wheel → scrolls. |
| **NEW `canvas-lock`** | ADD | While capturing: Ctrl+wheel → zoom stays 1 (probe `getAppState().zoom.value` via an injected page hook or assert ink bbox size unchanged); keyboard zoom shortcut → reverted. |
| **NEW (Wave-0) instrumented diagnosis** | ADD (temporary) | Phase-5 build + MutationObserver on iframe style + CAPTURE_INTENT log → flap timeline artifact (per the folded todo). |

Not Playwright-addressable (project memory — human-verify rows, not harness bugs): MV3 action popup contents (popup Mode-row removal), real-SPA pushState re-key behavior, and subjective seamless-loop feel.

## Runtime State Inventory

> This is a refactor/demolition phase — the inventory is required. All five categories checked explicitly:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | Dexie `notes` records contain NO mode/scroll/zoom state (Phase-3 verified: `clearAppStateForDatabase` strips them; `TabState` is in-memory only) | **None** — no migration; existing notes restore unchanged under the new machine |
| Live service config | None — no external services (offline-first, no backend) | None |
| OS-registered state | `toggle-overlay` manifest command (Ctrl/Cmd+Shift+Y) unchanged; Alt+Shift+E is an in-page listener (not OS-registered), repurposed in place | None |
| Secrets/env vars | None in project. Harness env `PLAYWRIGHT_PATH=~/.claude/node_modules/playwright` unchanged | None |
| Build artifacts | `.output/chrome-mv3` and `.wxt/` are stale after the message-triad changes; project memory: run `bunx wxt prepare` after merges before trusting `tsc` | Rebuild via `bun run build`; no persisted artifact carries mode state |

**Nothing found requiring data migration** — verified by reading `lib/db.ts` usage in OverlayApp/background (records carry `normalizedUrl/schemaVersion/scene/elementCount/createdAt/updatedAt` only).

## State of the Art

| Old Approach (Phase 3/5) | Phase 6 Approach | Impact |
|--------------|------------------|--------|
| mode ∈ {annotate, browse} × forceCapture × wantsCapture (8-state matrix) | `capturing = wantsCapture || grabLatch` (one derived boolean + one one-shot latch) | The SC1/SC3 state-desync class loses its state space |
| Captured-at-mount grace state (forceCapture=true at overlay-on) | Fresh overlay click-through; explicit grab | Removes the mandatory mount-time auto→none flap window |
| Excalidraw wheel = canvas pan/zoom (default) | Capture-phase interception + host forwarding | Drawings can never drift; wheel is a page-scroll everywhere |
| One-shot change-gated CAPTURE_INTENT (no repair path) | Change gate + deterministic reassert points | A lost message heals within one interaction |
| SET_MODE/REQUEST_MODE_TOGGLE triads | CAPTURE_STATE/GRAB_TOGGLE (+4 new triads) | Message names match the mode-less model |

**Deprecated/outdated:** any use of `viewModeEnabled` for "locking" (it disables editing, not pan/zoom — wrong tool); `SetModeMessage.passthrough` sub-state field (dies with SET_MODE).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | The stuck-`'auto'` SC1 state is the change-gate desync (mechanism 2), with pulses (mechanism 1) explaining the intermittent pass-through reads | Pitfall 1 | LOW-MEDIUM — the Wave-0 instrumented run confirms/refutes before any rebuild; the redesign's reassert rule fixes the whole class either way `[ASSUMED — static analysis, not yet observed live]` |
| A2 | Chromium delivers all wheel/trackpad input to the iframe with `deltaMode === 0` (pixels) | Pattern 3 | LOW — defensive line-mode multiplier is a one-liner `[ASSUMED]` |
| A3 | `getCommonBounds([el])` accounts for element rotation (internally uses rotation-aware per-element bounds) | Pattern 4 | LOW — signature verified; rotation behavior inferred from Excalidraw's selection-box usage. If wrong, D3 explicitly accepts approximated rotated bounds `[ASSUMED behavior, VERIFIED signature]` |
| A4 | CSS selectors `[data-testid="toolbar-hand"]`, `.zoom-actions`, `.scroll-back-to-content` are stable within 0.18.1 (strings verified in the installed bundle; they change only if the dependency is bumped) | Pattern 1 L3 | LOW — cosmetic layer only; Layers 1-2 carry the requirement `[VERIFIED in installed dist; ASSUMED stable]` |
| A5 | `updateScene({appState:{selectedElementIds}})` fully activates selection UI (handles, highlight) in 0.18.1, not just the state field | Pattern 4 | MEDIUM — type-verified; behavior should be smoke-checked early (it's the standard community pattern). Fallback: also set `selectedGroupIds: {}` or use two-step select `[ASSUMED behavior]` |
| A6 | Alt+Shift+E as grab/release doesn't collide on target sites (carried from Phase 3 validation of the same combo) | Pattern 2 | LOW — already shipped and validated for the toggle role |
| A7 | `window.scrollBy` with accumulated wheel deltas feels equivalent to native wheel scrolling (no smooth-scroll interference on pages with `scroll-behavior: smooth`) | Pattern 3 | LOW-MEDIUM — if a site's CSS smooth-scroll makes forwarded deltas rubbery, pass `{behavior:'instant'}` via `scrollBy(options)` `[ASSUMED]` |

## Open Questions

1. **Which flap mechanism fires live?** Known: both candidates exist in the code. Unclear: which one the harness actually tripped. Recommendation: the Wave-0 instrumented run settles it empirically; the plan should not gate the redesign on the answer (the redesign fixes both), only the regression-test wording.
2. **Escape-release scope:** should Escape while capturing-with-armed-tool ALSO release (tool → selection), or only cancel Excalidraw's in-canvas state first (current text/selection cancel) and release on a second press? D3 lists Escape as a disengage path for armed tools; recommendation: Escape releases only from the *idle-latched* state (via `RELEASE_GRAB`) and otherwise lets Excalidraw consume it — the pill/empty-click remain the armed-tool exits. Planner may tighten in UAT wording.
3. **PageUp/PageDown forwarding while capturing** (D1's "keyboard scroll keys" phrasing): not required for the lock (Excalidraw doesn't pan on them); forwarding them to host scroll is an optional polish task. Recommendation: skip in v1 of this phase unless UAT flags it.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Bun | build/scripts | ✓ | 1.3.x | — |
| `@excalidraw/excalidraw` 0.18.1 (installed) | all lock/selection APIs | ✓ | 0.18.1 | — |
| Playwright (headed) at `~/.claude/node_modules/playwright` | harness runs | ✓ (Phase 3-5 runs) | — | manual DevTools verification |
| Chromium (bundled) | MV3 harness | ✓ | — | — |

**Missing dependencies with no fallback:** none.

## Security Domain

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Least privilege | yes | No new permissions; all new channels ride existing postMessage bridges |
| V4 Access Control | partial | Content-script world owns the latch/bounds cache (host page cannot read isolated-world state) |
| V5 Input Validation | yes | Every new triad gets a payload-validating guard (numeric dx/dy; string id; per-item bounds validation with an array-length cap); consumers keep `event.source` gates |
| V6 Cryptography | no | — |

### Known Threat Patterns

| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| Host page forges `SELECT_ELEMENT`/`FORCE_IDLE` to the iframe (host IS `window.parent`, so the source gate passes) | Spoofing | Same accepted T-02-02 posture as URL_PUSH: worst case is self-inflicted selection/idle on that page's own canvas — view-state only, no data write, no cross-page reach. Payload guards reject malformed ids. |
| Host page forges `WHEEL_FORWARD`/`ELEMENT_BOUNDS` to the content script | Spoofing | REJECTED structurally: content gates on `event.source === currentIframe.contentWindow`, which host scripts cannot satisfy. |
| Oversized `ELEMENT_BOUNDS` flood (DoS on the hit-test cache) | DoS | Length cap in the guard (e.g. 5 000 items) + hash-gated producer cadence. |
| Wheel-forward flood scrolling the page | DoS | rAF accumulator bounds enactment to one `scrollBy`/frame; source-gated so only the extension iframe can feed it. |
| dblclick capture listener interfering with host dblclick UX | Tampering (UX) | Listener acts ONLY on cache hits while click-through and never preventDefaults — host dblclick behavior (word-select etc.) proceeds regardless (accepted D3 caveat). |

## Sources

### Primary (HIGH confidence)
- **Installed `node_modules/@excalidraw/excalidraw@0.18.1`** — `dist/types/excalidraw/types.d.ts` (ExcalidrawProps incl. `onScrollChange`:456, `UIOptions`:475-492, AppState scroll/zoom/selectedElementIds:245-279, Zoom:361, ToolType:89), `dist/types/excalidraw/components/App.d.ts` (`updateScene`:370-386, `setActiveTool`:401), `dist/types/excalidraw/element/bounds.d.ts` (`getCommonBounds`:49, `getElementBounds`:48, `Bounds`:15), `dist/types/excalidraw/index.d.ts` (exports:11,23,25,40), **`dist/prod/index.js`** (handleWheel body + container-element binding, space-pan flag, `onGestureChange` zoom, `data-testid="toolbar-hand"`, `.scroll-back-to-content`), `dist/prod/index.css` (`.zoom-actions`, footer classes).
- **Live Phase-5 source** — `entrypoints/content.ts`, `components/OverlayApp.tsx`, `components/ToolbarApp.tsx`, `components/PopupApp.tsx`, `components/messages.ts`, `entrypoints/background.ts` (full reads; demolition map + flap analysis derived line-by-line).
- **`.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs`** — OVERLAY_SEL/TOOLBAR_SEL selectors, `drawRect`/`reachIdlePassthrough` sequencing, scenario inventory (harness-impact + wrong-iframe elimination).
- **05-UAT.md + folded todo (2026-07-05-smart-passthrough-ux-modifications.md)** — the observed failure signature the diagnosis must explain.
- **03-RESEARCH.md / 03-02-PLAN discipline** — SCROLL_SYNC architecture, wheel-passthrough landmine history (native pass-through validated for `'none'`), captureUpdate NEVER rule.

### Secondary (MEDIUM confidence)
- Community pattern: programmatic selection via `updateScene appState.selectedElementIds` (type-verified here; behavior smoke-check flagged as A5).

### Tertiary (LOW confidence)
- `deltaMode`/smooth-scroll interactions of forwarded `scrollBy` (A2/A7) — defensive guards specified.

## Metadata

**Confidence breakdown:**
- Viewport lock mechanics: HIGH — Excalidraw's wheel listener topology read from the shipped bundle; capture-phase precedence is a DOM guarantee.
- Demolition map: HIGH — derived from full reads of all six touched files.
- Capture machine + anti-flap design: HIGH on structure; MEDIUM on the specific live flap trigger (A1 — Wave-0 instrumented run confirms).
- dblclick-grab: HIGH on bounds/coords/hit-test; MEDIUM on selection-UI behavior of `selectedElementIds` (A5 — early smoke check).
- Harness impact: HIGH — scenario-by-scenario against the current script.

**Research date:** 2026-07-05
**Valid until:** ~2026-08-05 (stable pinned deps; re-verify only if `@excalidraw/excalidraw` is bumped)
