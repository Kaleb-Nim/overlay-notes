# Phase 3: Anchoring & Mode Toggle - Research

**Researched:** 2026-06-25
**Domain:** Excalidraw viewport/scroll API (`updateScene` + `appState.scrollX/scrollY`), document-coordinate anchoring, MV3 content-script scroll bridge, CSS `pointer-events` click-through on a full-page iframe overlay, `chrome.commands` vs in-page keydown
**Confidence:** HIGH (Excalidraw scroll API + the Phase-2 coordinate-model verification); MEDIUM on the single behavior the phase exists to prove empirically (wheel-scroll pass-through through a `pointer-events:none` iframe — Landmine 1)

## Summary

Phase 3 makes drawings stay pinned to the page as it scrolls and adds a clean annotate/browse mode switch. Both halves are *render-time viewport mechanics layered onto the existing iframe overlay* — neither touches the persisted data model. The most consequential finding of this research, verified against the installed `@excalidraw/excalidraw@0.18.1` type defs, is that **Phase 2's `serializeAsJSON(..., "database")` does NOT persist `scrollX`/`scrollY`/`zoom`** — `clearAppStateForDatabase` keeps only `gridModeEnabled, viewBackgroundColor, gridSize, gridStep`. That means **element `x`/`y` coordinates ARE the document-coordinate source of truth**, scroll is pure ephemeral view state, and anchoring is simply: keep the canvas's `scrollX = -hostScrollX`, `scrollY = -hostScrollY` so scene origin (0,0) tracks the document origin. There is no Phase-2 schema collision to design around — the two phases are orthogonal by construction.

The anchoring loop: the content script (which already owns the host frame) adds a `passive` `scroll`/`resize` listener on the host, reads `window.scrollX/scrollY`, and `postMessage`s the offset to the iframe inside a `requestAnimationFrame` coalesce; the iframe applies it via `excalidrawAPI.updateScene({ appState: { scrollX: -x, scrollY: -y }, captureUpdate: CaptureUpdateAction.NEVER })`. Listeners stay in the lightweight content script (not the heavy iframe) to protect host scroll smoothness (ANCH-02). Browser **zoom** is handled because page zoom uniformly scales CSS pixels — `window.scrollX/Y` are already in the zoomed CSS-pixel space, so the same offset math holds; the one thing to watch is `devicePixelRatio`/`visualViewport` for pinch-zoom (a separate, deferrable concern). Window **resize** needs nothing recomputed for document-coordinate anchoring beyond re-reading the offset (the iframe is `100vw/vh` fixed and follows the viewport automatically).

The mode toggle is the CLAUDE.md-mandated `iframe.style.pointerEvents` flip: `'auto'` = annotate (iframe captures pen/clicks), `'none'` = browse (click-through). Clicks, hover, and text-selection pass through a `pointer-events:none` element reliably; **mouse-wheel/scroll pass-through through a `pointer-events:none` *iframe* is the one documented Chrome edge case** (interact.js#605, WebKit#18768) and is Landmine 1 — it must be empirically validated with the `chrome-extension-dev` skill on Gmail/Notion, with a documented fallback (toggle the iframe to `display:none`/detached, or re-dispatch wheel). The mode hotkey should be a **content-script `keydown` listener in the capture phase**, NOT a second `chrome.commands` entry (Chrome allows only 4 *suggested-key* bindings and the toggle-overlay one is already spent; an in-page listener also keeps the shortcut working when the iframe is click-through and the host has focus). The mode indicator renders **inside** the iframe (visible in both modes — `pointer-events:none` hides interactivity, not pixels) via Excalidraw's `renderTopRightUI`/`Footer` slot or a sibling overlay element.

**Primary recommendation:** Anchor by streaming `window.scrollX/scrollY` from the content script to the iframe (rAF-coalesced, passive listeners) and applying it as a *negated* `updateScene({ appState: { scrollX, scrollY }, captureUpdate: NEVER })`; do NOT persist scroll. Toggle mode by flipping `iframe.style.pointerEvents`; own the mode in the content script (it owns the iframe element), mirror it into the iframe over `postMessage` for the in-canvas indicator, and bind the mode hotkey via a capture-phase content-script `keydown` (not `chrome.commands`). Gate the whole phase on a `chrome-extension-dev` validation of scroll-anchor smoothness + click/scroll/text-selection pass-through on Gmail and Notion.

<user_constraints>
## User Constraints (from CLAUDE.md — no CONTEXT.md for this phase)

No CONTEXT.md exists for Phase 3 (`/gsd-discuss-phase` not run). The binding constraints below are the LOCKED architectural decisions from the project `CLAUDE.md` and STATE.md that the objective states must NOT be relitigated. Treat them with the same authority as locked CONTEXT.md decisions.

### Locked Decisions (do not re-litigate)
- **Embedding:** Excalidraw mounted inside a full-page transparent **iframe** overlay (`createIframeUi`), NOT Shadow DOM (excalidraw#7322). The iframe is its own document. (Shipped in Phase 1.)
- **Mode toggle / pointer routing:** Toggle `iframe.style.pointerEvents` between `'auto'` (annotate) and `'none'` (browse/click-through). This is the mandated pattern — do not invent an alternative.
- **Scroll anchoring:** The content script owns scroll/resize listeners on the HOST page and `postMessage`s the scroll offset to the iframe; the iframe translates the Excalidraw scene. Listeners stay in the lightweight content script (NOT the heavy iframe) to protect scroll performance.
- **Coordinate model:** **Document-coordinate anchoring is the v1 approach.** DOM-element / fuzzy text anchoring is explicitly DEFERRED (ANCHOR-V2-01) — do NOT research or build it.
- **Stack:** WXT 0.20.27, `@excalidraw/excalidraw@0.18.1`, React 19.2.7, Dexie 4 (Phase 2). Bun for tooling. No new runtime libraries needed for this phase.
- **Bridge:** content-script ↔ iframe via `postMessage`; background ↔ content-script via `chrome.runtime` messaging. No new messaging library; extend `components/messages.ts`.
- **Performance:** the overlay must not noticeably degrade host scrolling (ANCH-02, also a PROJECT.md hard constraint).

### Claude's Discretion (research recommends; planner/discuss confirms)
- Where the mode indicator renders (in-canvas Excalidraw UI slot vs sibling overlay element).
- Mode-hotkey key combination and whether it is content-script keydown vs a chrome.commands entry (research recommends content-script capture-phase keydown — see Landmine 2 / B section).
- rAF-coalesce vs throttle for the scroll bridge (research recommends rAF coalesce).
- Who is the source of truth for the current mode (research recommends content script; see B/State Ownership).

### Deferred Ideas (OUT OF SCOPE for Phase 3)
- DOM-element / fuzzy text anchoring that survives reflow (ANCHOR-V2-01) → v2. Document coordinates only.
- Auto-render saved notes in browse mode on load (RESTORE-01) → v2.
- Per-domain note scope (SCOPE-01) → v2.
- Badge / popup / clear-all (PERSIST-03/04) → Phase 4.
- Pinch-zoom (`visualViewport.scale`) fidelity → see Open Questions; page zoom (Ctrl +/-) IS in scope (success criterion 1).
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| ANCH-01 | Drawings anchored to the page document so they scroll with content (sketch beside a paragraph stays beside it) | A-section: element `x`/`y` are document coords (verified — scroll/zoom NOT persisted); content script streams `window.scrollX/Y`; iframe applies `updateScene({ appState:{ scrollX:-x, scrollY:-y }, captureUpdate:NEVER })`. Resize/zoom handling in A3. |
| ANCH-02 | Anchoring tracks scrolling smoothly without jank or degrading host performance | A4 (Performance): passive listeners + rAF coalesce in the content script; one `postMessage` per frame max; `updateScene` appState-only (no element churn); avoid layout thrash by reading `window.scrollX/Y` (no forced reflow). Validate with `chrome-extension-dev`. |
| MODE-01 | Switch annotate/browse via a toolbar control AND a keyboard shortcut | B-section: toolbar control via `renderTopRightUI`/`Footer` slot (in-canvas) or sibling element posting a mode-change message; hotkey via capture-phase content-script `keydown` (Landmine 2 — not a 2nd chrome.commands binding). |
| MODE-02 | Current mode always visually obvious | B/Indicator: render the indicator INSIDE the iframe (visible in both modes — `pointer-events:none` ≠ `visibility:hidden`); recommend an always-on in-canvas badge via `renderTopRightUI`/`Footer`. |
| MODE-03 | In browse mode, drawings stay visible while clicks, scrolling, text selection pass through — incl. Gmail/Notion | B + C: `iframe.style.pointerEvents='none'` (visible, non-interactive); clicks/hover/selection pass through reliably; **wheel-scroll pass-through is Landmine 1** — validate empirically + fallback. |
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Observe host scroll/resize, read `window.scrollX/Y` | Content script | — | Only the content script runs in the host frame; the iframe cannot read host scroll. Keeping listeners here (not the heavy iframe) protects host scroll smoothness (ANCH-02 / CLAUDE.md). |
| Coalesce + transport scroll offset | Content script → iframe bridge (`postMessage`, rAF) | — | One lightweight message per animation frame; the iframe is the consumer. |
| Translate the scene to the offset | Iframe (`excalidrawAPI.updateScene` appState scrollX/scrollY) | — | The Excalidraw instance and its viewport live only in the iframe. |
| Own + flip `iframe.style.pointerEvents` (mode) | Content script | — | The iframe *element* lives in the host DOM; only the content script can style it. This is the click-through switch. |
| Render the mode indicator | Iframe (in-canvas, e.g. `renderTopRightUI`) | Content script (sibling element) — alternative | Visible in both modes because the iframe is still painted when `pointer-events:none`. |
| Mode keyboard shortcut | Content script (capture-phase `keydown`) | — | Avoids the 4-binding `chrome.commands` cap; works when iframe is click-through / host has focus; scoped to capture phase + `preventDefault` to avoid host collisions. |
| Current-mode state of record | Content script | Iframe (mirror for indicator) | The content script owns the element it toggles; it pushes mode changes to the iframe for display. Survives the on/off TOGGLE_OVERLAY because content-script module state persists for the page lifetime. |
| Toggle relay (existing) | Background service worker | — | Unchanged from Phase 1; not in the anchoring/mode path. |

## Standard Stack

**No new runtime dependencies.** Phase 3 is built entirely from APIs already present:

### Core (already installed — versions verified in Phase 1/2)
| Library | Version | Purpose in Phase 3 | Source |
|---------|---------|--------------------|--------|
| `@excalidraw/excalidraw` | 0.18.1 | `excalidrawAPI.updateScene({appState:{scrollX,scrollY}})` to translate scene; `CaptureUpdateAction.NEVER`; optional `renderTopRightUI`/`Footer`/`viewModeEnabled` for the in-canvas mode UI | `[VERIFIED: installed .d.ts]` |
| `wxt` | 0.20.27 | `createIframeUi` iframe (existing); the `iframe` element handle from `onMount` is where `style.pointerEvents` is flipped | `[VERIFIED: entrypoints/content.ts]` |
| `react` / `react-dom` | 19.2.7 | the iframe app (existing) | `[VERIFIED: package.json]` |

### Supporting (built-in browser / extension APIs)
| API | Purpose | When |
|-----|---------|------|
| `window.addEventListener('scroll'/'resize', fn, { passive:true })` | Observe host scroll/resize in the content script | Anchoring. `passive:true` so the listener can never block scrolling (ANCH-02). |
| `requestAnimationFrame` | Coalesce scroll events → at most one `postMessage`/frame | Anchoring. |
| `iframe.contentWindow.postMessage(msg, runtime.getURL('/'))` | Stream the scroll offset + push mode to the iframe | Anchoring + indicator. Same bridge Phase 2 uses for `URL_PUSH`. |
| `iframe.style.pointerEvents = 'auto'｜'none'` | The mode switch (click-through) | MODE-01/03. CLAUDE.md-mandated. |
| `document.addEventListener('keydown', fn, true)` (capture phase) in the content script | Mode hotkey without a 2nd chrome.commands binding | MODE-01. See Landmine 2. |
| `window.visualViewport` (read-only) | Detect pinch-zoom if pinch fidelity is pursued | Open Question — page zoom does NOT need it. |

### Alternatives Considered
| Instead of | Could Use | Tradeoff |
|------------|-----------|----------|
| `updateScene({appState:{scrollX,scrollY}})` to follow scroll | CSS `transform: translate()` on the iframe / inner canvas | Rejected: moving the iframe breaks the `100vw/vh` fixed full-page model and pointer hit-testing; transforming the inner canvas fights Excalidraw's own renderer/pointer math. Driving `appState.scrollX/Y` is Excalidraw's first-class viewport mechanism and keeps element↔pointer coords consistent. `[VERIFIED: types.d.ts updateScene accepts appState scrollX/scrollY]` |
| `excalidrawAPI.scrollToContent()` | imperative `updateScene` appState | `scrollToContent` is for centering/fitting elements, not for matching an external scroll offset; it animates and clamps zoom. Wrong tool for per-frame anchoring. `[CITED: context7 /excalidraw/excalidraw scrollToContent]` |
| Content-script `keydown` for the mode hotkey | 2nd `chrome.commands` entry | chrome.commands allows only 4 suggested-key bindings; `toggle-overlay` already uses one, and a global command won't fire reliably when the click-through iframe/host has focus. Content-script capture-phase keydown is more robust here. `[VERIFIED: WebSearch developer.chrome.com commands]` |
| Mode state in content script | Mode state in iframe / service worker | The content script owns the iframe element it must style; per-tab SW state adds a round-trip and dies with the SW. Content-script module state is simplest and survives the page. |

**Installation:** none — `bun install` already provides everything. No `bun add` in this phase.

## Package Legitimacy Audit

> **Not applicable — Phase 3 installs no external packages.** All capabilities use already-installed `@excalidraw/excalidraw@0.18.1` / `wxt@0.20.27` / `react@19.2.7` (audited and Approved in Phase 1/2 RESEARCH) plus built-in browser/extension APIs. No `bun add`, no new dependency, no slopcheck surface.

## Architecture Patterns

### System Architecture Diagram

```
                 HOST PAGE CONTEXT                                  │   IFRAME OVERLAY (chrome-extension://…/overlay.html)
                                                                    │
  ┌──────────────────── content.ts ────────────────────────────┐   │   ┌───────────────── OverlayApp.tsx / main.tsx ──────────────────┐
  │                                                             │   │   │                                                              │
  │  window 'scroll'/'resize' (passive:true)                    │   │   │   excalidrawAPI captured (already in Phase 2)                 │
  │        │                                                    │   │   │      ▲                                                       │
  │        ▼                                                    │   │   │      │ applies                                              │
  │  requestAnimationFrame coalesce ──► read window.scrollX/Y   │   │   │   on SCROLL_SYNC(x,y):                                        │
  │        │  (no forced reflow — read-only)                    │   │   │     api.updateScene({                                        │
  │        ▼                                                    │   │   │        appState:{ scrollX:-x, scrollY:-y },                   │
  │  iframe.contentWindow.postMessage(                          │   │   │        captureUpdate: CaptureUpdateAction.NEVER })            │
  │     { type:SCROLL_SYNC, x, y },                             │───┼──►│   on SET_MODE(mode):  paint in-canvas indicator              │
  │     targetOrigin = runtime.getURL('/'))                     │   │   │      (renderTopRightUI / Footer badge)                       │
  │                                                             │   │   │                                                              │
  │  ── MODE SWITCH ────────────────────────────────────────   │   │   └──────────────────────────────────────────────────────────────┘
  │  source events:                                             │   │
  │   • toolbar control (in-canvas) → posts SET_MODE up         │◄──┼──  (iframe → content: REQUEST_MODE / SET_MODE echo)
  │   • capture-phase document keydown (e.g. Esc / Cmd+Shift+E) │   │
  │        │                                                    │   │
  │        ▼                                                    │   │
  │   mode = 'annotate' | 'browse'  (content-script state)      │   │
  │        │                                                    │   │
  │        ▼                                                    │   │
  │   iframe.style.pointerEvents = mode==='annotate'?'auto':'none'   │   ← THE click-through switch (MODE-03)
  │   + postMessage(SET_MODE) so the iframe repaints the badge  │   │
  └─────────────────────────────────────────────────────────────┘   │

  In browse mode (pointerEvents:'none'): clicks / hover / text-selection pass to host ✓ (reliable);
  wheel-scroll pass-through = LANDMINE 1 (validate on Gmail/Notion; fallback documented).
  background.ts (service worker): unchanged TOGGLE_OVERLAY relay — NOT in this path.
```

### Component Responsibilities (Phase 3 additions only)

| File | Phase 3 addition |
|------|------------------|
| `entrypoints/content.ts` | Add passive `scroll`/`resize` listeners + rAF-coalesced `SCROLL_SYNC` sender to the iframe. Own `mode` state; flip `iframe.style.pointerEvents`; add capture-phase `keydown` for the mode hotkey; post `SET_MODE` to the iframe. Capture the `iframe` element ref in `onMount` (already exposed) and the initial offset on mount. |
| `entrypoints/overlay/main.tsx` or `components/OverlayApp.tsx` | Receive `SCROLL_SYNC` (origin + shape validated) → `updateScene({ appState:{ scrollX:-x, scrollY:-y }, captureUpdate: NEVER })`. Receive `SET_MODE` → drive the in-canvas indicator (and optionally `viewModeEnabled`). |
| `components/messages.ts` | EXTEND with `SCROLL_SYNC` (carries `x,y:number`) + `SET_MODE` (carries `mode:'annotate'｜'browse'`) constants, interfaces, and `isScrollSync`/`isSetMode` guards — mirror the existing `TOGGLE_OVERLAY`/`URL_PUSH` triad pattern. |
| `components/OverlayApp.tsx` | If the toolbar control is in-canvas: add `renderTopRightUI`/`Footer` returning the mode button + badge; the button posts a mode-change request up to the content script. |

### Pattern 1: Document-coordinate anchoring (the scroll bridge)
**What:** Element `x`/`y` are document coordinates. To pin them, keep the canvas scrolled so scene-origin tracks document-origin: `scrollX = -hostScrollX`, `scrollY = -hostScrollY`.
**Why negated:** Excalidraw's `scrollX/scrollY` is the offset of the *scene* under the viewport. When the user scrolls the host down by `y`, the document content moves up by `y`; to keep a sketch glued to its paragraph, the scene must move up by `y` too, i.e. `appState.scrollY = -y`.
**Content script (sender):**
```typescript
// entrypoints/content.ts — listeners stay HERE (lightweight), not in the iframe.
// Source: passive listeners + rAF coalesce — ANCH-02 performance pattern.
let rafId = 0;
function sendScroll(iframe: HTMLIFrameElement) {
  if (rafId) return;                       // coalesce: one post per frame
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    const x = window.scrollX, y = window.scrollY;   // read-only, no layout thrash
    iframe.contentWindow?.postMessage(
      { type: SCROLL_SYNC, x, y },
      browser.runtime.getURL('/'),          // target the extension origin
    );
  });
}
// attach when the overlay mounts (inside createIframeUi onMount, iframe in scope):
window.addEventListener('scroll', () => sendScroll(iframe), { passive: true });
window.addEventListener('resize', () => sendScroll(iframe), { passive: true });
sendScroll(iframe);                          // prime the initial offset on mount
```
**Iframe (consumer):**
```typescript
// components/OverlayApp.tsx — apply the offset to the live canvas.
// Source: verified against installed types.d.ts (updateScene accepts appState scrollX/scrollY;
// CaptureUpdateAction.NEVER keeps it off the undo stack — same discipline Phase 2 uses for restore).
import { CaptureUpdateAction } from '@excalidraw/excalidraw';
function onScrollSync(x: number, y: number) {
  excalidrawApiRef.current?.updateScene({
    appState: { scrollX: -x, scrollY: -y },
    captureUpdate: CaptureUpdateAction.NEVER,   // never pollute undo history
  });
}
```
**Confidence:** HIGH — `updateScene` appState/scrollX/scrollY and `CaptureUpdateAction.NEVER` verified in installed `.d.ts`.

### Pattern 2: The mode toggle (`pointerEvents` flip + state)
**What:** Content script owns `mode`, flips the iframe element's `pointerEvents`, and notifies the iframe so it can repaint the indicator.
```typescript
// entrypoints/content.ts
type Mode = 'annotate' | 'browse';
let mode: Mode = 'annotate';                 // overlay starts in annotate when turned on
function setMode(next: Mode, iframe: HTMLIFrameElement) {
  mode = next;
  iframe.style.pointerEvents = next === 'annotate' ? 'auto' : 'none';   // THE switch (MODE-03)
  iframe.contentWindow?.postMessage(
    { type: SET_MODE, mode: next }, browser.runtime.getURL('/'),         // indicator (MODE-02)
  );
}
```
> Note: Phase 1 mounts the iframe with `pointerEvents:'auto'` (annotate). Phase 3 owns transitions from there; on overlay mount, initialize `mode='annotate'` and `pointerEvents:'auto'`.

### Pattern 3: Mode hotkey via capture-phase content-script keydown (NOT chrome.commands)
**What:** A `keydown` listener in the content script, capture phase, scoped to a chosen combo, that flips the mode and stops the host from also handling the key.
```typescript
// entrypoints/content.ts — capture phase so we see the key before the host page,
// and preventDefault/stopPropagation so Gmail/Notion don't also act on it.
document.addEventListener('keydown', (e) => {
  if (e.altKey && e.shiftKey && e.code === 'KeyE') {     // example combo — confirm in discuss
    e.preventDefault();
    e.stopPropagation();
    setMode(mode === 'annotate' ? 'browse' : 'annotate', iframe);
  }
}, true /* capture */);
```
> Choose a combo unlikely to collide on shortcut-heavy sites; prefer a modifier-rich combo (e.g. `Alt+Shift+E` / `Cmd+Shift+E`). When the iframe is `pointerEvents:'none'`, keystrokes go to the host page's document, so this content-script listener still fires — exactly why it beats `chrome.commands` here. When the iframe is `pointerEvents:'auto'` and focused, Excalidraw's own (iframe-scoped) handlers run; the content-script listener won't see those keys (separate browsing context), which is fine — the mode hotkey is most needed *in browse mode* to get back to annotate.

### Pattern 4: In-canvas mode indicator (visible in both modes)
**What:** Because `pointer-events:none` only disables interactivity (the iframe is still painted), an indicator rendered inside the iframe stays visible in browse mode.
**Options:**
1. **`renderTopRightUI`** (Excalidraw prop) → return a small always-on badge ("✏ Annotate" / "👁 Browse"). Lives in Excalidraw's own top-right slot. `[VERIFIED: types.d.ts renderTopRightUI?: (isMobile, appState) => JSX.Element｜null]`
2. **`Footer`** child component → a center/footer badge. `[VERIFIED: index.d.ts exports Footer]`
3. **Sibling overlay element** inside `overlay.html` (a fixed-position `<div>` outside `<Excalidraw>`) → most control over placement/contrast, independent of Excalidraw's UI; recommended if the badge must be unmissable and consistently placed.
**Recommendation:** Option 3 (a dedicated fixed badge element in the iframe document) for an "always visually obvious" indicator (MODE-02), styled with a clear annotate/browse color/icon difference; it updates on `SET_MODE`. Option 1 is acceptable and lighter if you want it inside Excalidraw's chrome.

### Pattern 5: Message contract triad (extend `components/messages.ts`)
Mirror the existing `TOGGLE_OVERLAY`/`URL_PUSH` guard pattern exactly:
```typescript
export const SCROLL_SYNC = 'SCROLL_SYNC' as const;
export interface ScrollSyncMessage { type: typeof SCROLL_SYNC; x: number; y: number; }
export function isScrollSync(m: unknown): m is ScrollSyncMessage {
  return typeof m === 'object' && m !== null
    && (m as { type?: unknown }).type === SCROLL_SYNC
    && typeof (m as { x?: unknown }).x === 'number'
    && typeof (m as { y?: unknown }).y === 'number';
}
export const SET_MODE = 'SET_MODE' as const;
export interface SetModeMessage { type: typeof SET_MODE; mode: 'annotate' | 'browse'; }
export function isSetMode(m: unknown): m is SetModeMessage {
  return typeof m === 'object' && m !== null
    && (m as { type?: unknown }).type === SET_MODE
    && ((m as { mode?: unknown }).mode === 'annotate' || (m as { mode?: unknown }).mode === 'browse');
}
```
The iframe-side `message` handler MUST validate `event.origin === browser.runtime.getURL('/')` AND the shape guard before acting (same V5 discipline Phase 2 established for `URL_PUSH`).

### Anti-Patterns to Avoid
- **Persisting scroll/zoom into the note record.** Unnecessary and wrong — `serializeAsJSON(...,"database")` already strips `scrollX/scrollY/zoom` (verified). Anchoring is view-only; never write the live offset into Dexie.
- **Putting scroll listeners in the iframe.** The iframe can't read host scroll, and adding heavy work to the iframe is exactly what CLAUDE.md forbids. Listeners belong in the content script.
- **`updateScene` without `captureUpdate: NEVER` for scroll.** Every scroll frame would land on the undo stack and thrash history — first Ctrl+Z would "undo a scroll."
- **Saving on scroll.** Scroll changes appState (`scrollX/Y`) but NOT elements; the Phase-2 autosave is hash-gated on `hashElementsVersion(elements)`, so scroll won't trigger a save — good. Do not add an `onChange`/save path that reacts to scroll.
- **A 2nd `chrome.commands` binding for the mode hotkey.** Hits the 4-suggested-key cap and won't fire reliably when the click-through iframe/host has focus. Use a capture-phase content-script keydown.
- **Rendering the mode indicator in the *content script* (host DOM).** That re-introduces host-CSS-collision risk (the whole reason for the iframe). Render it inside the iframe.
- **Reading layout-forcing properties (`offsetTop`, `getBoundingClientRect`) every scroll frame.** Causes layout thrash and jank (ANCH-02). Read only `window.scrollX/scrollY`.
- **Per-event `postMessage` (no coalesce).** Floods the bridge on fast scroll. Coalesce with rAF (one post/frame max).

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Translate the canvas to follow scroll | Custom CSS transform / manual element re-positioning | `updateScene({appState:{scrollX,scrollY}})` | Excalidraw's first-class viewport offset; keeps element↔pointer coords consistent, no renderer fights. |
| Keep scroll off the undo stack | Fork/disable history | `captureUpdate: CaptureUpdateAction.NEVER` | First-class Excalidraw option (same one Phase 2 uses for restore). |
| Click-through / browse mode | Manual event re-dispatch to host elements | `iframe.style.pointerEvents='none'` | CLAUDE.md-mandated; clicks/hover/selection pass through natively. (Wheel is the one caveat — Landmine 1.) |
| Coalescing scroll events | Hand-rolled timestamp throttle | `requestAnimationFrame` | Aligns to the compositor; at most one post/frame; cheaper than a timer throttle and never lags a frame. |
| Detect browser/page zoom for coord math | Manual zoom-ratio inference | nothing — `window.scrollX/Y` are already in zoomed CSS px | Page zoom uniformly scales CSS px; the offset math is zoom-invariant. (Only pinch-zoom needs `visualViewport`, and it's deferred.) |
| Mode indicator UI | A bespoke host-DOM badge | In-iframe element or `renderTopRightUI`/`Footer` | Stays isolated (no host CSS collision) and visible in both modes. |

**Key insight:** Phase 3 is *viewport plumbing*, not data work. Excalidraw already exposes the exact viewport offset knob (`appState.scrollX/Y`) and the undo-suppression knob (`captureUpdate:NEVER`). The original code is the rAF-coalesced scroll bridge + the `pointerEvents` mode switch + two new validated message types. Zero new dependencies, zero schema change.

## Common Pitfalls

### Pitfall 1: Wheel-scroll does not pass through the `pointer-events:none` iframe (LANDMINE 1)
**What goes wrong:** In browse mode the iframe is `pointer-events:none`; clicks/hover/text-selection pass through, but the mouse wheel may be swallowed (or behave inconsistently) over the iframe in Chrome, so the host page doesn't scroll while the cursor is over the overlay — directly failing MODE-03 / success criterion 4.
**Why it happens:** `pointer-events` is defined for *pointer* events (click/hover/drag); wheel/scroll are a separate event family the spec doesn't guarantee to pass through, and Chrome has documented quirks with iframes specifically (interact.js#605 on Chrome 63+/Mac; WebKit#18768; Firefox bug 1084121). For a *static* full-page transparent `pointer-events:none` overlay the wheel commonly DOES reach the page (the reported breakage centered on *toggling* pointer-events during resize with inline width/height), but this is exactly the kind of browser behavior that must be proven, not assumed.
**How to avoid / mitigate:**
- **Validate first** on Gmail and Notion with the `chrome-extension-dev` skill: in browse mode, assert the host scrolls via wheel/trackpad with the cursor over the overlay, AND clicks/links/text-selection work.
- If wheel pass-through fails, documented fallbacks (pick during planning based on the validation result):
  1. **Detach/hide the iframe in browse mode** instead of `pointer-events:none` — but then drawings disappear, which violates MODE-03 (drawings must stay visible). Rejected unless combined with re-rendering notes another way (out of scope).
  2. **Re-dispatch wheel to the host:** content script listens for `wheel` and calls `window.scrollBy()` — but the content script can't see wheel events that land on a `pointer-events:none` iframe either; this needs the iframe to forward them via `postMessage`, adding a `wheel`→`postMessage`→`scrollBy` path. Viable, more code.
  3. **Keep the iframe `pointer-events:none` and accept that the page scroll happens natively** — verify this is the actual behavior (most likely the default works).
**Warning signs:** In browse mode the page scrolls everywhere EXCEPT when the cursor hovers the overlay region.
**Confidence:** MEDIUM — the failure mode is documented but conditional; the spike must settle it. This is the single highest-risk item in the phase.

### Pitfall 2: Scroll anchoring lags / janks the host page (ANCH-02)
**What goes wrong:** Drawings visibly trail the content during fast scroll, or the host scroll itself stutters.
**Why it happens:** Non-passive scroll listeners can block scrolling; per-event `postMessage` floods the bridge; `updateScene` doing element work (not just appState) is expensive; reading layout-forcing properties each frame causes reflow.
**How to avoid:** `{ passive: true }` listeners; rAF coalesce (one post/frame); `updateScene` with appState-only + `captureUpdate:NEVER`; read only `window.scrollX/scrollY`. A one-frame lag between host scroll and canvas re-paint is expected and acceptable; validate "no noticeable jank" with the skill.
**Warning signs:** Host scroll FPS drops with the overlay on; drawings rubber-band behind the content.

### Pitfall 3: Browser page-zoom misaligns the anchor
**What goes wrong:** After Ctrl+`+`/Ctrl+`-`, sketches drift from their paragraphs.
**Why it happens:** Page zoom changes the CSS-pixel↔device-pixel ratio. BUT `window.scrollX/scrollY` and element layout are both expressed in (zoomed) CSS pixels, and the iframe is `100vw/vh` (it follows the zoomed viewport). So the offset math is zoom-invariant *as long as you don't mix in `devicePixelRatio`*. The drift bug appears only if code tries to "correct" for zoom using `devicePixelRatio` (which conflates zoom with Retina/DPI).
**How to avoid:** Do NOT multiply offsets by `devicePixelRatio`. Anchor purely on `window.scrollX/scrollY`. Validate at 80% / 100% / 150% page zoom that a sketch stays beside its paragraph. (Pinch-zoom / `visualViewport.scale` is a separate, deferred concern — see Open Questions.)
**Warning signs:** Anchor correct at 100% but drifts proportionally to the zoom level → someone introduced a `devicePixelRatio` factor.

### Pitfall 4: Mode hotkey collides with a host shortcut (Gmail/Notion)
**What goes wrong:** The mode key also triggers a Gmail/Notion action, or the host eats it first.
**Why it happens:** Listening in the bubble phase lets the host handle/stopPropagation first; not calling `preventDefault` lets the host's default fire too.
**How to avoid:** Listen in the **capture** phase (`addEventListener('keydown', fn, true)`), call `e.preventDefault()` + `e.stopPropagation()` when the combo matches, and pick a modifier-rich combo. Validate on Gmail and Notion that the combo toggles mode and does NOT trigger a host action.
**Warning signs:** Pressing the mode key archives an email / inserts a Notion block.

### Pitfall 5: Indicator invisible in browse mode
**What goes wrong:** The mode badge disappears exactly when the user most needs it (browse mode).
**Why it happens:** Rendering the indicator on a `pointer-events:none` *interactive* control, or conflating `pointer-events:none` with `visibility:hidden`. `pointer-events:none` keeps pixels painted — visibility is fine; only *clicking* it is disabled.
**How to avoid:** Render the indicator as a non-interactive painted element inside the iframe; it stays visible in both modes. If the indicator is also the toggle *button*, that button is unclickable in browse mode (the parent iframe is click-through) — so the keyboard shortcut is the way back to annotate from browse. Plan the "return to annotate" path around the hotkey, not an in-canvas button, for browse→annotate.
**Warning signs:** User stuck in browse mode with no obvious way back except the icon/keyboard.

### Pitfall 6: Scroll re-key race with Phase 2 SPA navigation
**What goes wrong:** A scroll arrives mid-`updateScene`-restore (Phase 2 SPA re-key) and stomps the freshly restored scene's intended offset, or vice versa.
**Why it happens:** Both Phase 2 restore and Phase 3 scroll-sync call `updateScene`; they touch different appState keys but interleave.
**How to avoid:** Scroll-sync writes ONLY `appState.scrollX/scrollY`; restore writes `elements`+`appState` (and on re-key the content script also re-primes the scroll offset for the new page). After a re-key, re-send the current `SCROLL_SYNC` so the restored scene gets the correct offset. Keep both on `captureUpdate:NEVER`. Order: restore elements, then apply current scroll offset.
**Warning signs:** After an in-app navigation, restored notes appear at the wrong scroll position until the user scrolls once.

## Code Examples

All snippets above (Patterns 1–5) are verified against the installed `@excalidraw/excalidraw@0.18.1` type defs and the existing Phase-1/2 source. Key verified facts:
- `ExcalidrawImperativeAPI.updateScene(sceneData)` where `sceneData.appState?: Pick<AppState,K>` — appState may contain `scrollX:number`, `scrollY:number`, `zoom:Zoom`. `[VERIFIED: types.d.ts:245-246, App.d.ts:370-386]`
- `CaptureUpdateAction.NEVER` is exported and is the "never undoable / scene-init/remote" mode. `[VERIFIED: index.d.ts:23, App.d.ts:378]`
- `renderTopRightUI?: (isMobile, appState) => JSX.Element｜null` and `Footer`/`MainMenu` are exported. `[VERIFIED: types.d.ts:434, index.d.ts:6-7,28-29]`
- `viewModeEnabled?: boolean` prop exists (optional — view mode also disables editing inside the canvas; NOT the same as the click-through mode, which is the iframe `pointerEvents`). `[VERIFIED: types.d.ts:436]`
- `viewportCoordsToSceneCoords` / `sceneCoordsToViewportCoords` exported (available if any future hit-test mapping is needed — not required for document-coord anchoring). `[VERIFIED: index.d.ts:25]`

## Runtime State Inventory

> Phase 3 is **additive view-layer code**, not a rename/refactor/migration. No stored data, OS state, secrets, or build artifacts change names. Included for completeness:

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None — anchoring is view-only; scroll/zoom are NOT persisted (`clearAppStateForDatabase` strips them). The Phase-2 `notes` record is untouched. | None. |
| Live service config | None — no external services. | None. |
| OS-registered state | None — the existing `toggle-overlay` command is unchanged; the mode hotkey is an in-page keydown (not an OS-registered command). | None. |
| Secrets/env vars | None. | None. |
| Build artifacts | New message types in `components/messages.ts`; edits to `content.ts` / `OverlayApp.tsx`. No new files strictly required (planner may add a `lib/anchor.ts` helper, optional). | `bun run build` re-emits; no migration. |

**Verified:** project is offline-first, IndexedDB-only, no backend (CLAUDE.md / REQUIREMENTS Out-of-Scope), and Phase 3 adds no persistent state.

## Phase 2 Compatibility (the coordinate-model landmine — RESOLVED)

> The objective asks to flag any mismatch between the anchoring approach and the already-planned Phase 2 schema. **There is no mismatch — and here is the verified proof.**

- **What anchoring must produce for Phase 2 to serialize/restore correctly:** element `x`/`y` in *document coordinates* (scene coords where scene-origin = document-origin). With the anchoring scheme `appState.scrollX = -window.scrollX` (origin tracks document origin), the canvas scene coordinate of a point equals its document coordinate. So when the user draws a sketch beside a paragraph at document position (Dx,Dy), Excalidraw records the element at `x=Dx, y=Dy`. That is exactly what Phase 2 persists (the `elements` array inside `serializeAsJSON`).
- **Why there is no collision:** Phase 2 uses `serializeAsJSON(elements, appState, files, "database")`, which routes appState through `clearAppStateForDatabase` — **keeping only `gridModeEnabled, viewBackgroundColor, gridSize, gridStep`** and dropping `scrollX/scrollY/zoom`. `[VERIFIED: installed appState.d.ts:75-80 clearAppStateForDatabase]` So the persisted record contains *no* scroll/zoom state to conflict with; on restore, the iframe re-applies the *current* page scroll offset via `SCROLL_SYNC`. Element coordinates are the single, stable source of truth across save→close→reopen.
- **Restore ordering (Pitfall 6):** on first paint Phase 2 `initialData` loads elements; the content script primes `SCROLL_SYNC` on mount, so the restored elements immediately render at the correct on-screen position for the current scroll. On a Phase-2 SPA re-key, after `updateScene(elements…)` the content script must re-send the current scroll offset.
- **The only thing to make explicit in the plan:** when the overlay mounts AND after every Phase-2 restore/re-key, prime the scroll offset (`SCROLL_SYNC`) so restored document-coordinate notes land beside their content at the page's current scroll position. This is a sequencing requirement, not a data-model change.

**Landmine status:** RESOLVED by verification. The two phases are orthogonal: Phase 2 owns element persistence; Phase 3 owns the ephemeral viewport offset. No schema field is shared or contested.

## Cross-Site Robustness (success criterion 4)

| Risk | Where | Mitigation | Validation |
|------|-------|------------|------------|
| Wheel-scroll swallowed by click-through iframe | Gmail/Notion browse mode | Pitfall 1 fallbacks | `chrome-extension-dev`: browse-mode wheel scrolls host with cursor over overlay |
| Mode hotkey collides with host shortcut | Gmail (`e`=archive, etc.), Notion | capture-phase keydown + `preventDefault`/`stopPropagation`; modifier-rich combo | `chrome-extension-dev`: combo toggles mode, no host action fires |
| Host steals focus / focus traps | SPA apps | mode switch lives in content script (host context), not dependent on iframe focus; the hotkey works regardless of iframe focus | manual + skill |
| Iframe captures keys when it shouldn't | annotate mode | Phase-1 already proved Excalidraw keys stay iframe-scoped (`handleKeyboardGlobally:false`); browse mode iframe is `pointer-events:none` so keys go to host | Phase-1 VALIDATION + re-check |
| Text-selection blocked in browse mode | any content site | `pointer-events:none` lets selection pass to host (verified behavior) | `chrome-extension-dev`: select host text through overlay |

**Validation harness:** the existing `.claude/skills/chrome-extension-dev` Playwright skill (loads the unpacked MV3 build, drives the overlay via the background SW). For Phase 3 it should be adapted (edit the constants at the top of `scripts/overlay-validate.cjs`, and add scenarios):
- **anchor-scroll:** draw an element, programmatically scroll the host, assert the element's *viewport* position moved by the same delta (i.e., it stayed pinned to content); measure host scroll smoothness (no long tasks / dropped frames).
- **browse-passthrough (Gmail/Notion):** enter browse mode (post a `SET_MODE`/flip pointerEvents), assert (a) a click reaches a host element under the overlay, (b) `window.scrollY` increases on wheel with the cursor over the overlay, (c) host text gets selected, (d) drawings remain in the DOM/visible.
- **mode-hotkey:** dispatch the combo, assert mode flips and no host handler fired (host sentinel unchanged) — on Gmail and Notion.
- **zoom-anchor:** set page zoom (CDP `Emulation.setPageScaleFactor` or `--force-device-scale-factor`), assert anchor holds at 80/100/150%.

> `nyquist_validation: false` in config → no formal Validation Architecture section. The above is how the phase's behaviors CAN be validated with the existing skill, for the planner's verification steps. Add a validation plan/task invoking the adapted skill after the core wiring lands.

## State of the Art

| Old Approach | Current Approach | When | Impact |
|--------------|------------------|------|--------|
| `commitToHistory`/`history` flags on `updateScene` | `captureUpdate: CaptureUpdateAction.{NEVER,IMMEDIATELY,EVENTUALLY}` | 0.17→0.18 store refactor | Scroll-sync uses `NEVER`. `[VERIFIED: App.d.ts]` |
| `ReactDOM.render` viewport sizing hacks | iframe is `100vw/vh` fixed; zoom/resize follow the viewport natively | n/a | No manual resize math for document-coord anchoring. |
| Window-zoom inference via `devicePixelRatio` | `window.scrollX/Y` already in zoomed CSS px (zoom-invariant); `visualViewport` only for pinch | ongoing | Don't mix `devicePixelRatio` into anchor math (Pitfall 3). |

**Deprecated/outdated:** `getSceneVersion` (use `hashElementsVersion` — Phase 2's autosave gate, relevant because scroll must NOT trigger a save).

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | A static full-page `pointer-events:none` iframe lets mouse-wheel scroll reach the host page in current Chrome | Pitfall 1 / C | HIGH if wrong — breaks MODE-03. The phase's spike must prove it; fallbacks documented. This is the one claim to validate before locking the plan. |
| A2 | Mode hotkey combo (`Alt/Cmd+Shift+E` suggested) doesn't collide on Gmail/Notion and isn't reserved | Pattern 3 / Pitfall 4 | LOW-MEDIUM — combo is configurable; validate on the two named sites; pick another if it collides. |
| A3 | Page zoom (Ctrl +/-) needs no `devicePixelRatio` correction for document-coord anchoring | Pitfall 3 | MEDIUM — strongly reasoned (CSS-px invariance) but should be visually confirmed at 80/100/150%. |
| A4 | rAF coalesce (one post/frame) is cheap enough that `postMessage`-per-frame doesn't itself cause jank | A4 / Pattern 1 | LOW — `postMessage` of a tiny `{type,x,y}` object once per frame is well within frame budget; validate scroll FPS anyway. |
| A5 | Pinch-zoom fidelity (`visualViewport.scale`) is out of scope for v1; success criterion "zooms the browser" means page zoom (Ctrl +/-) | User Constraints / Open Questions | MEDIUM — confirm with user in discuss; if pinch must be pixel-perfect, that's extra work. |
| A6 | Overlay starts in annotate mode when turned on (mode resets per overlay-on, not persisted) | Pattern 2 | LOW — reasonable default; confirm whether mode should persist across on/off or per-tab. |

**Flag for user confirmation in discuss-phase:** A1 (the spike result will settle it), A2 (combo), A5 (pinch vs page zoom scope), A6 (mode default/persistence).

## Open Questions

1. **Wheel-scroll pass-through (A1) — the spike question.**
   - Known: clicks/hover/text-selection pass through `pointer-events:none` reliably; wheel is the documented edge case for iframes in Chrome.
   - Unclear: whether the *static full-page* overlay (vs the interact.js *toggling-during-resize* scenario) actually breaks wheel pass-through in current Chrome.
   - Recommendation: make the FIRST Phase-3 validation task a `chrome-extension-dev` browse-mode wheel-scroll test on Gmail+Notion; choose the Pitfall-1 fallback only if it fails.

2. **"Zooms the browser" = page zoom or pinch-zoom? (A5)**
   - Recommendation: scope to page zoom (Ctrl +/-) for v1; document pinch-zoom as a known limitation. Confirm with user.

3. **Mode persistence (A6).**
   - Does the mode persist when the overlay is toggled off then on, or per tab across navigation (Phase 4 has per-tab state)?
   - Recommendation: reset to annotate on each overlay-on for v1; Phase 4 (popup/per-tab state) can persist it. Confirm.

4. **Toolbar control placement (Claude's discretion).**
   - In-canvas (`renderTopRightUI`/`Footer`) vs sibling overlay element.
   - Recommendation: a dedicated in-iframe fixed badge for the always-visible indicator (MODE-02) + the keyboard shortcut as the primary toggle; an in-canvas button works as the annotate→browse trigger but cannot be the browse→annotate trigger (iframe is click-through in browse). Confirm UX in discuss.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Bun | build/run | ✓ | 1.3.x | — |
| Chrome / Chromium | overlay runtime + validation | ✓ (dev machine) | — | — |
| Playwright + bundled Chromium | `chrome-extension-dev` validation | ✓ (added in Phase 1) | — | manual DevTools check |
| `@excalidraw/excalidraw` 0.18.1 / `wxt` 0.20.27 / React 19.2.7 | all Phase-3 APIs | ✓ installed | — | — |
| CDP page-zoom emulation (for zoom-anchor test) | zoom validation | via Playwright | — | manual Ctrl +/- check |

**Missing dependencies with no fallback:** none — Phase 3 adds no dependency.
**Missing with fallback:** none blocking.

## Security Domain

> `security_enforcement: true`, ASVS Level 1, block-on: high. Phase 3 adds two new cross-context message types and a host-page keydown listener — the surface is message validation and event-listener hygiene. No network, auth, or new persistence.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Architecture / least-privilege | yes | No new permissions. Mode hotkey via in-page keydown (no new `chrome.commands`/no `webNavigation`); scroll bridge via existing `postMessage`. |
| V2 Authentication | no | No accounts. |
| V3 Session Management | no | No sessions. |
| V4 Access Control | partial | Notes/overlay remain extension-origin; host cannot read the iframe (cross-context). Mode state is content-script-local. |
| V5 Input Validation | yes | The iframe's `message` handler MUST validate `event.origin === browser.runtime.getURL('/')` AND the shape guard (`isScrollSync`/`isSetMode`) before acting — same discipline as Phase-2 `URL_PUSH`. Reject malformed/foreign messages. |
| V6 Cryptography | no | None. |
| V14 Config (CSP) | yes (unchanged) | No remote code/assets introduced. |

### Known Threat Patterns
| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| Host page forges a `SCROLL_SYNC`/`SET_MODE` to the iframe (jitter the scene, force a mode) | Spoofing/Tampering | `event.origin` + shape guard before acting; ignore others. (Worst case is cosmetic — scroll/mode are view-only, no data write.) |
| Mode keydown leaks to host / host action triggered | Tampering | capture phase + `preventDefault`+`stopPropagation` on match; modifier-rich combo. |
| Scroll-sync flood as a DoS on the iframe | DoS | rAF coalesce bounds it to one message/frame; `updateScene` appState-only is cheap. |
| Content script `keydown` capturing ALL host keys | Tampering (UX) | Only `preventDefault`/`stopPropagation` on the exact mode combo; pass every other key through untouched. |

## Sources

### Primary (HIGH confidence)
- **Installed `node_modules/@excalidraw/excalidraw@0.18.1` type defs** — `ExcalidrawImperativeAPI.updateScene(sceneData)` with `appState?: Pick<AppState,K>` incl. `scrollX:number`/`scrollY:number`/`zoom:Zoom` (types.d.ts:245-246, App.d.ts:370-386); `CaptureUpdateAction.NEVER` (index.d.ts:23, App.d.ts:378); `renderTopRightUI`/`Footer`/`MainMenu`/`viewModeEnabled` (types.d.ts:434,436, index.d.ts:6-7,28-29); `viewportCoordsToSceneCoords`/`sceneCoordsToViewportCoords` (index.d.ts:25); **`clearAppStateForDatabase` keeps only `gridModeEnabled, viewBackgroundColor, gridSize, gridStep`** (appState.d.ts:75-80) — the load-bearing Phase-2-compat proof that scroll/zoom are NOT persisted.
- **Context7 `/excalidraw/excalidraw`** — `updateScene` API (elements/appState/captureUpdate), `scrollToContent` signature (centering/fit, not offset-matching — confirms it's the wrong tool), `viewportCoordsToSceneCoords`.
- **Phase-1 source** (`content.ts` iframe `onMount` exposing the `iframe` element + `pointerEvents:'auto'`; `OverlayApp.tsx` `handleKeyboardGlobally:false`; `main.tsx` asset-path-first + focus) — the exact insertion points.
- **Phase-2 RESEARCH/PATTERNS/PLAN 02-03** — `serializeAsJSON(...,"database")` usage, `URL_PUSH` origin+shape validation pattern to mirror, hash-gated autosave (so scroll won't trigger a save), `captureUpdate:NEVER` restore discipline.
- **Phase-1 VALIDATION + `chrome-extension-dev` SKILL.md** — the existing Playwright harness to adapt for Phase-3 scroll/click-through/zoom validation.
- **CLAUDE.md** — locked iframe model, mandated `iframe.style.pointerEvents` toggle, content-script-owned scroll listeners, document-coordinate anchoring (fuzzy deferred).

### Secondary (MEDIUM confidence)
- MDN `pointer-events` + CSS-Tricks almanac — clicks/hover/text-selection pass through `pointer-events:none`; spec does NOT cover wheel/scroll (the caveat).
- developer.chrome.com `chrome.commands` (via WebSearch) — only 4 suggested-key bindings; `_execute_action` reserved and doesn't dispatch `onCommand`; basis for using a content-script keydown instead.
- MDN VisualViewport / Chrome visualViewport blog / CSS-Tricks "detect zoom" — `devicePixelRatio` reflects page zoom AND DPI (don't use it for anchor math); pinch-zoom uses `visualViewport.scale`.

### Tertiary (LOW confidence — flagged for empirical validation)
- interact.js#605 (Chrome 63+/Mac iframe `pointer-events:none` wheel quirk), WebKit#18768, Firefox bug 1084121 — establish that wheel pass-through through a `pointer-events:none` iframe is a *documented but conditional* edge case → drives Pitfall 1 / A1 "validate in the spike," not a definitive "it's broken."

## Metadata

**Confidence breakdown:**
- Anchoring API (`updateScene` appState scrollX/scrollY, `captureUpdate:NEVER`): HIGH — read from installed `.d.ts`.
- Phase-2 compatibility (scroll/zoom NOT persisted): HIGH — `clearAppStateForDatabase` field list verified in installed `.d.ts`.
- Mode toggle (`pointerEvents` flip, in-canvas indicator, content-script keydown): HIGH on mechanics — CLAUDE.md-mandated + verified API exports + chrome.commands limit confirmed.
- Click/text-selection pass-through: HIGH (MDN + multiple sources).
- **Wheel-scroll pass-through through the iframe (Landmine 1 / A1): MEDIUM** — documented edge case, conditional; the spike must settle it. This is the one item not safe to assume.
- Performance (passive + rAF, no thrash): HIGH on the technique; the "no noticeable jank" verdict is empirical (validate with skill).

**Research date:** 2026-06-25
**Valid until:** ~2026-07-25 (stable libs; re-verify if Excalidraw or WXT minor-bumps before planning).

## RESEARCH COMPLETE

**Phase:** 3 - Anchoring & Mode Toggle
**Confidence:** HIGH (anchoring API + Phase-2 coordinate-model compatibility); MEDIUM on the single behavior the spike exists to prove (wheel-scroll pass-through through a `pointer-events:none` iframe — Landmine 1 / A1).

### Key Findings
- **Phase-2 compatibility landmine RESOLVED by verification:** `serializeAsJSON(...,"database")` → `clearAppStateForDatabase` keeps ONLY `gridModeEnabled, viewBackgroundColor, gridSize, gridStep` — scroll/zoom are NOT persisted. So element `x`/`y` ARE the document-coordinate source of truth, anchoring is pure ephemeral view state, and the two phases are orthogonal. (Verified in installed `appState.d.ts`.)
- **Anchoring = negated scroll offset via `updateScene`:** content script (passive listeners + rAF coalesce) streams `window.scrollX/Y` → iframe applies `updateScene({ appState:{ scrollX:-x, scrollY:-y }, captureUpdate: NEVER })`. Verified `updateScene` accepts appState scrollX/scrollY and `CaptureUpdateAction.NEVER` in the installed `.d.ts`. Page zoom is zoom-invariant (don't touch `devicePixelRatio`); resize needs nothing extra (iframe is `100vw/vh`).
- **Mode toggle = `iframe.style.pointerEvents` flip (CLAUDE.md-mandated):** content script owns mode + flips it; pushes `SET_MODE` to the iframe for an in-canvas indicator (visible in both modes since `pointer-events:none` ≠ hidden). Hotkey is a capture-phase content-script `keydown` (NOT a 2nd `chrome.commands` binding — 4-key cap + works under click-through).
- **THE landmine to spike (A1):** mouse-wheel pass-through through a `pointer-events:none` iframe is a documented Chrome edge case (interact.js#605). Clicks/hover/text-selection pass reliably; wheel must be empirically validated on Gmail/Notion via `chrome-extension-dev`, with fallbacks documented (Pitfall 1).
- **Zero new dependencies, zero schema change** — Phase 3 is viewport plumbing + two validated message types extending `components/messages.ts`.

### File Created
`.planning/phases/03-anchoring-mode-toggle/03-RESEARCH.md`

### Confidence Assessment
| Area | Level | Reason |
|------|-------|--------|
| Anchoring API + coordinate model | HIGH | `updateScene` appState scrollX/scrollY + `clearAppStateForDatabase` field list read from installed `.d.ts`. |
| Phase-2 compatibility | HIGH | Proven: scroll/zoom not persisted; no shared/contested field. |
| Mode toggle mechanics + indicator + hotkey | HIGH | CLAUDE.md-mandated + verified Excalidraw exports + confirmed chrome.commands limit. |
| Wheel-scroll pass-through (Landmine 1) | MEDIUM | Documented but conditional Chrome edge case; spike must settle it. |
| Performance (no jank) | HIGH technique / empirical verdict | passive + rAF + appState-only updateScene; validate FPS with skill. |

### Open Questions (for discuss-phase)
1. Wheel-scroll pass-through (A1) — settle via the first validation task.
2. "Zooms the browser" = page zoom (in scope) vs pinch-zoom (A5, recommend defer).
3. Mode persistence across overlay on/off (A6, recommend reset-to-annotate).
4. Mode-toolbar placement + combo (A2) — discuss UX; note browse→annotate must be the hotkey (in-canvas button is click-through-disabled in browse).

### Ready for Planning
Research complete. The planner can write executable tasks: extend `messages.ts` (`SCROLL_SYNC`/`SET_MODE` + guards) → content-script scroll bridge (passive + rAF) + mode state/`pointerEvents` flip + capture-phase keydown → iframe `updateScene` scroll-apply + `SET_MODE` indicator → re-prime scroll on mount/after Phase-2 restore → `chrome-extension-dev` validation (anchor-scroll smoothness, browse-mode click/scroll/text-selection pass-through on Gmail+Notion, mode-hotkey no-collision, zoom-anchor at 80/100/150%).
