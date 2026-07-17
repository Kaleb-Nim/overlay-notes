/**
 * Shared message types for the content-script <-> background bridge.
 *
 * Phase 1 has exactly one message: TOGGLE_OVERLAY. The background relays it to
 * the active tab's content script (on icon click or the keyboard command), and
 * the content script mounts/removes the overlay iframe in response.
 *
 * `isToggleOverlay` is a runtime type guard (V5 input-validation control): the
 * content script rejects any message that is not exactly `{ type: TOGGLE_OVERLAY }`.
 *
 * Phase 2 adds URL_PUSH: the content script computes the normalized page URL
 * (the single save/restore key) and posts it across the content-script -> iframe
 * boundary. `isUrlPush` is the V5 input-validation control for that new
 * cross-context message — the iframe must reject any postMessage whose
 * `normalizedUrl` payload is not a string before trusting it as a DB key.
 */

export const TOGGLE_OVERLAY = 'TOGGLE_OVERLAY' as const;

export interface ToggleOverlayMessage {
  type: typeof TOGGLE_OVERLAY;
}

/**
 * Type guard: returns true only when `msg` is an object whose `type` is exactly
 * the TOGGLE_OVERLAY constant. Unknown / malformed messages are rejected.
 */
export function isToggleOverlay(msg: unknown): msg is ToggleOverlayMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TOGGLE_OVERLAY
  );
}

export const URL_PUSH = 'URL_PUSH' as const;

export interface UrlPushMessage {
  type: typeof URL_PUSH;
  normalizedUrl: string;
}

/**
 * OVERLAY_READY: posted by the overlay iframe (components/OverlayApp.tsx) to its
 * parent window the moment its URL_PUSH message listener is mounted. The content
 * script answers a READY with an immediate `sendUrlPush()`, which deterministically
 * closes the iframe-mount race: the single onMount URL_PUSH would otherwise fire
 * BEFORE the React app inside the iframe attaches its listener and be lost, leaving
 * the page un-keyed (no save/restore ever). The handshake guarantees the iframe is
 * listening before the key is (re)sent.
 */
export const OVERLAY_READY = 'OVERLAY_READY' as const;

export interface OverlayReadyMessage {
  type: typeof OVERLAY_READY;
}

/**
 * Type guard for the iframe->content-script readiness ping. Shape-only check,
 * matching the postMessage trust posture (the content script reacts by re-sending
 * the page key it already owns; it never trusts payload data from this message).
 */
export function isOverlayReady(msg: unknown): msg is OverlayReadyMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === OVERLAY_READY
  );
}

/**
 * Type guard: returns true only when `msg` is an object whose `type` is exactly
 * the URL_PUSH constant AND whose `normalizedUrl` is a string. The extra payload
 * check (which the TOGGLE_OVERLAY guard does not need) is the V5 input-validation
 * control for the URL key crossing the content-script -> iframe boundary.
 */
export function isUrlPush(msg: unknown): msg is UrlPushMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === URL_PUSH &&
    typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string'
  );
}

/**
 * Phase 3 adds the content-script -> iframe SCROLL_SYNC message: the cross-context
 * transport for the scroll-anchor feature.
 *
 * SCROLL_SYNC carries the host page's current scroll offset (`x`/`y` in CSS px);
 * the content script streams one rAF-coalesced post per frame while the overlay
 * is on, and the iframe translates the Excalidraw scene so sketches stay glued to
 * their paragraph (ANCH-01/02).
 *
 * `isScrollSync` is the V5 input-validation control the iframe applies AFTER its
 * `event.source === window.parent` source check (the same trust posture Phase 2
 * established for URL_PUSH — see components/OverlayApp.tsx WR-01/WR-02). Unlike the
 * shape-only TOGGLE_OVERLAY guard, this guard also validates the PAYLOAD fields
 * (numeric x/y) so the iframe never trusts a malformed offset.
 */
export const SCROLL_SYNC = 'SCROLL_SYNC' as const;

export interface ScrollSyncMessage {
  type: typeof SCROLL_SYNC;
  x: number;
  y: number;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * SCROLL_SYNC AND whose `x` and `y` are both numbers. The numeric-payload check
 * (which TOGGLE_OVERLAY does not need) is the V5 control for the scroll offset
 * crossing the content-script -> iframe boundary.
 */
export function isScrollSync(msg: unknown): msg is ScrollSyncMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === SCROLL_SYNC &&
    typeof (msg as { x?: unknown }).x === 'number' &&
    typeof (msg as { y?: unknown }).y === 'number'
  );
}

/**
 * Phase 6 — CAPTURE_STATE (the renamed capture-state broadcast). Direction:
 * content-script -> TOOLBAR iframe. In the single-mode model (D2) there is no
 * `mode` — the overlay's only state is whether it is currently CAPTURING pointer
 * input (`pointerEvents:'auto'`) or click-through (`'none'`). The content script
 * owns the overlay iframe element (it flips `pointerEvents` via `applyCapture()`)
 * and posts CAPTURE_STATE so the toolbar repaints its 2-state pill (Annotate /
 * Click-through). It carries a single boolean `capturing`; the mode literal union
 * and the Phase-5 `passthrough` sub-state field are both deleted.
 *
 * `isCaptureState` is PAYLOAD-validating (checks `typeof capturing === 'boolean'`,
 * mirroring isCaptureIntent's boolean check, NOT the shape-only pattern): the V5
 * input-validation control applied AFTER the toolbar's `event.source === window.parent`
 * source check (WR-01/WR-02) so the toolbar never repaints on a malformed payload.
 */
export const CAPTURE_STATE = 'CAPTURE_STATE' as const;

export interface CaptureStateMessage {
  type: typeof CAPTURE_STATE;
  capturing: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * CAPTURE_STATE AND whose `capturing` is a boolean. The boolean-payload check is
 * the V5 input-validation control for the capture-state broadcast crossing the
 * content-script -> toolbar-iframe boundary.
 */
export function isCaptureState(msg: unknown): msg is CaptureStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CAPTURE_STATE &&
    typeof (msg as { capturing?: unknown }).capturing === 'boolean'
  );
}

/**
 * Phase 6 — GRAB_TOGGLE (the renamed grab/release request). Direction:
 * CHILD -> PARENT (toolbar/overlay iframe -> content-script). In the single-mode
 * model it is no longer a mode flip; it is the "grab / release" request that sets
 * or clears the content script's one-shot `grabLatch`. Two iframes post it: (1)
 * the overlay iframe forwards the Alt+Shift+E hotkey once the Excalidraw canvas
 * has focus and swallows the key, and (2) the always-interactive toolbar pill
 * posts it on click. The content script owns capture, so the iframe can only
 * REQUEST a grab/release, which the parent then enacts (`applyCapture()` +
 * re-broadcasts CAPTURE_STATE).
 *
 * It carries no payload — the request itself is the whole signal — so the guard
 * is SHAPE-ONLY (like isToggleOverlay / isOverlayReady). The content-script
 * consumer trusts it only after validating `event.source` is one of the extension
 * iframes' contentWindow PLUS this shape guard (WR-01/WR-02, same trust posture as
 * OVERLAY_READY).
 */
export const GRAB_TOGGLE = 'GRAB_TOGGLE' as const;

export interface GrabToggleMessage {
  type: typeof GRAB_TOGGLE;
}

/**
 * Type guard for the iframe->content-script grab/release request. Shape-only check
 * (no payload), matching the postMessage trust posture: the content script reacts
 * by toggling the grab latch it already owns; it never trusts payload data.
 */
export function isGrabToggle(msg: unknown): msg is GrabToggleMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === GRAB_TOGGLE
  );
}

/**
 * Phase 6 — RELEASE_GRAB. Direction: overlay iframe -> content-script. Posted by
 * the overlay iframe when the user presses Escape while already idle (Selection
 * tool, nothing selected): the iframe cannot own capture, so it REQUESTS an
 * explicit release, which the content script enacts by clearing `grabLatch` +
 * `applyCapture()`. Distinct from GRAB_TOGGLE (a flip) — RELEASE_GRAB is an
 * idempotent "ensure released" signal for the Escape-when-idle path.
 *
 * No payload — shape-only guard `isReleaseGrab` (mirrors isGrabToggle / isOverlayReady).
 * Consumed on the existing content-side iframe-message listener, gated on
 * `event.source === currentIframe.contentWindow` PLUS this shape guard (WR-01/WR-02).
 */
export const RELEASE_GRAB = 'RELEASE_GRAB' as const;

export interface ReleaseGrabMessage {
  type: typeof RELEASE_GRAB;
}

/**
 * Type guard for the overlay-iframe->content release request. Shape-only (no payload).
 */
export function isReleaseGrab(msg: unknown): msg is ReleaseGrabMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === RELEASE_GRAB
  );
}

/**
 * Phase 6 — FORCE_IDLE. Direction: content-script -> overlay iframe. Posted by the
 * content script when the user releases via the pill/hotkey WHILE a drawing tool is
 * armed. Because capture is a DERIVED signal (the content script never overrides it,
 * it changes the inputs — RESEARCH Pattern 2), the content script cannot simply set
 * `pointerEvents:'none'`; instead it asks the iframe to reset the active tool to
 * selection + clear selection, so `deriveWantsCapture` itself drops to false and the
 * derived CAPTURE_INTENT re-posts `{false}`. Single source of truth stays derived.
 *
 * No payload — shape-only guard `isForceIdle` (mirrors isOverlayReady). Consumed in
 * the overlay iframe AFTER its `event.source === window.parent` source check
 * (WR-01/WR-02); a FORCE_IDLE is also a deterministic reassert sync-point (Pitfall 1).
 */
export const FORCE_IDLE = 'FORCE_IDLE' as const;

export interface ForceIdleMessage {
  type: typeof FORCE_IDLE;
}

/**
 * Type guard for the content->overlay-iframe force-idle request. Shape-only (no payload).
 */
export function isForceIdle(msg: unknown): msg is ForceIdleMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === FORCE_IDLE
  );
}

/**
 * Phase 6 — WHEEL_FORWARD. Direction: overlay iframe -> content-script. While the
 * overlay is capturing, a capture-phase `wheel` listener in the iframe intercepts the
 * wheel event (preventing Excalidraw's container handler from panning/zooming the
 * canvas away from the page) and forwards the raw pixel deltas here; the content
 * script accumulates them and calls `window.scrollBy()` so the HOST page scrolls
 * natively and drawings track via the existing SCROLL_SYNC loop (D1b, RESEARCH
 * Pattern 3). Deltas are cumulative (unlike absolute scroll reads), so the content
 * side uses a delta accumulator + rAF coalescing.
 *
 * `isWheelForward` is PAYLOAD-validating (checks `dx` and `dy` are both numbers,
 * mirroring isScrollSync's numeric check): the V5 input-validation control for this
 * overlay-iframe -> content host-JS-world boundary. The consumer additionally gates on
 * `event.source === currentIframe.contentWindow` (the overlay iframe only) before
 * acting (WR-01/WR-02; mitigates a forged non-numeric wheel from the host page).
 */
export const WHEEL_FORWARD = 'WHEEL_FORWARD' as const;

export interface WheelForwardMessage {
  type: typeof WHEEL_FORWARD;
  dx: number;
  dy: number;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * WHEEL_FORWARD AND whose `dx` and `dy` are both numbers. The numeric-payload check
 * is the V5 input-validation control for the forwarded wheel delta crossing the
 * overlay-iframe -> content-script boundary.
 */
export function isWheelForward(msg: unknown): msg is WheelForwardMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === WHEEL_FORWARD &&
    typeof (msg as { dx?: unknown }).dx === 'number' &&
    typeof (msg as { dy?: unknown }).dy === 'number'
  );
}

/**
 * Phase 6 — SELECT_ELEMENT. Direction: content-script -> overlay iframe. Posted by the
 * content script's capture-phase dblclick hit-test (RESEARCH Pattern 4): when a
 * double-click while click-through lands inside a cached element's bounds, the content
 * script grabs (`grabLatch=true` + `applyCapture()`) and asks the iframe to
 * programmatically select that element by id (`updateScene({ appState:
 * { selectedElementIds } }, NEVER)`), which re-derives `hasSelection` and self-confirms
 * the capture. This lets existing drawings always be re-grabbed with no dead-end (SC3).
 *
 * `isSelectElement` is PAYLOAD-validating (checks `typeof id === 'string'`): the V5
 * input-validation control applied AFTER the iframe's `event.source === window.parent`
 * source check (WR-01/WR-02). The iframe additionally validates the id exists in the
 * current scene before applying (a stale bounds cache could name a dead element).
 */
export const SELECT_ELEMENT = 'SELECT_ELEMENT' as const;

export interface SelectElementMessage {
  type: typeof SELECT_ELEMENT;
  id: string;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * SELECT_ELEMENT AND whose `id` is a string. The string-payload check is the V5
 * input-validation control for the select request crossing the content-script ->
 * overlay-iframe boundary.
 */
export function isSelectElement(msg: unknown): msg is SelectElementMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === SELECT_ELEMENT &&
    typeof (msg as { id?: unknown }).id === 'string'
  );
}

/**
 * Upper bound on the number of element bounds accepted in a single ELEMENT_BOUNDS
 * message. This is the V5/DoS control (RESEARCH Security Domain, T-06-01): a hostile
 * host page sharing the content script's JS world could forge an ELEMENT_BOUNDS with a
 * huge `bounds` array to flood the content-side cache; `isElementBounds` rejects any
 * payload longer than this cap before the content script ever caches it.
 */
export const ELEMENT_BOUNDS_MAX = 5000;

/**
 * Phase 6 — ELEMENT_BOUNDS. Direction: overlay iframe -> content-script. The overlay
 * iframe is the only context that can see Excalidraw's elements, so on each scene-hash
 * change (and after restore/re-key/CLEAR_PAGE) it recomputes each non-deleted element's
 * rotation-aware document-space AABB (`getCommonBounds`) and pushes the array here; the
 * content script caches it for the dblclick hit-test (SELECT_ELEMENT). Element x/y are
 * scene coords = document coords (the viewport lock pins scene origin to document
 * origin), so no coordinate conversion is needed.
 *
 * `isElementBounds` is PAYLOAD-validating AND length-capped: it checks `type`,
 * `Array.isArray(bounds)`, `bounds.length <= ELEMENT_BOUNDS_MAX` (the T-06-01 DoS
 * control), and per-item that `id` is a string and `x/y/w/h` are numbers (built from
 * the same primitives as isScrollSync). Applied AFTER the content-side
 * `event.source === currentIframe.contentWindow` source check (WR-01/WR-02).
 */
export const ELEMENT_BOUNDS = 'ELEMENT_BOUNDS' as const;

export interface ElementBoundsMessage {
  type: typeof ELEMENT_BOUNDS;
  bounds: Array<{ id: string; x: number; y: number; w: number; h: number }>;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * ELEMENT_BOUNDS, whose `bounds` is an array no longer than ELEMENT_BOUNDS_MAX, and
 * each of whose items has a string `id` and numeric `x/y/w/h`. The length cap is the
 * V5/DoS control (T-06-01); the per-item checks are the V5 input-validation control
 * for the bounds cache crossing the overlay-iframe -> content-script boundary.
 */
export function isElementBounds(msg: unknown): msg is ElementBoundsMessage {
  if (
    typeof msg !== 'object' ||
    msg === null ||
    (msg as { type?: unknown }).type !== ELEMENT_BOUNDS
  ) {
    return false;
  }
  const bounds = (msg as { bounds?: unknown }).bounds;
  if (!Array.isArray(bounds) || bounds.length > ELEMENT_BOUNDS_MAX) {
    return false;
  }
  return bounds.every(
    (b) =>
      typeof b === 'object' &&
      b !== null &&
      typeof (b as { id?: unknown }).id === 'string' &&
      typeof (b as { x?: unknown }).x === 'number' &&
      typeof (b as { y?: unknown }).y === 'number' &&
      typeof (b as { w?: unknown }).w === 'number' &&
      typeof (b as { h?: unknown }).h === 'number',
  );
}

/**
 * Upper bound on the number of UI-chrome rects accepted in a single UI_RECTS
 * message. Mirrors ELEMENT_BOUNDS_MAX (the V5/DoS control, T-Q-01/T-Q-02): a
 * hostile host page sharing the content script's JS world could forge a UI_RECTS
 * with a huge `rects` array to flood the content-side hover hit-test cache;
 * `isUiRects` rejects any payload longer than this cap before the content script
 * ever caches it. 12 comfortably covers the real chrome surface (toolbar island,
 * style panel, hamburger button, undo/redo, zoom, footer, open dropdown/dialog).
 */
export const UI_RECTS_MAX = 12;

/**
 * Quick 260705-sna — UI_RECTS. Direction: overlay iframe -> content-script. The
 * overlay iframe is the only context that can measure Excalidraw's UI chrome
 * (toolbar island, left style panel, dropdown button, undo/redo, zoom, footer),
 * so it getBoundingClientRect()s each visible chrome element and pushes the
 * VIEWPORT/CLIENT-coordinate rects here; the content script caches them for the
 * host-side pointermove hover hit-test that flips the overlay iframe to
 * `pointerEvents:'auto'` while the pointer is over chrome — the fix for
 * "toolbar visible but unclickable while click-through". Because the overlay
 * iframe is a full-viewport `fixed inset:0` element, its client coords map 1:1
 * onto host client coords — no scroll conversion (unlike document-space
 * ELEMENT_BOUNDS).
 *
 * `isUiRects` is PAYLOAD-validating AND length-capped (mirrors isElementBounds
 * verbatim in style): it checks `type`, `Array.isArray(rects)`,
 * `rects.length <= UI_RECTS_MAX` (the T-Q-01/T-Q-02 DoS control), and per-item
 * numeric `x/y/w/h`. Applied AFTER the content-side `event.source ===
 * currentIframe.contentWindow` source check (WR-01/WR-02). Worst valid-shaped
 * forgery: a compromised overlay iframe widens its OWN iframe's clickable region
 * on this page — view-state only, no cross-page access (accepted posture).
 */
export const UI_RECTS = 'UI_RECTS' as const;

export interface UiRectsMessage {
  type: typeof UI_RECTS;
  rects: Array<{ x: number; y: number; w: number; h: number }>;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * UI_RECTS, whose `rects` is an array no longer than UI_RECTS_MAX, and each of
 * whose items has numeric `x/y/w/h`. The length cap is the V5/DoS control
 * (T-Q-01/T-Q-02); the per-item checks are the V5 input-validation control for
 * the hover hit-test cache crossing the overlay-iframe -> content-script boundary.
 */
export function isUiRects(msg: unknown): msg is UiRectsMessage {
  if (
    typeof msg !== 'object' ||
    msg === null ||
    (msg as { type?: unknown }).type !== UI_RECTS
  ) {
    return false;
  }
  const rects = (msg as { rects?: unknown }).rects;
  if (!Array.isArray(rects) || rects.length > UI_RECTS_MAX) {
    return false;
  }
  return rects.every(
    (r) =>
      typeof r === 'object' &&
      r !== null &&
      typeof (r as { x?: unknown }).x === 'number' &&
      typeof (r as { y?: unknown }).y === 'number' &&
      typeof (r as { w?: unknown }).w === 'number' &&
      typeof (r as { h?: unknown }).h === 'number',
  );
}

/**
 * Quick 260705-sna — UI_HOVER. Direction: overlay iframe -> content-script. The
 * EXIT half of the hover hit-test: once the content script flips the overlay
 * iframe to `pointerEvents:'auto'` (pointer entered a cached UI_RECTS rect), the
 * HOST stops receiving pointermove — only the iframe can now see where the
 * pointer is. The overlay's capture-phase pointermove computes whether the
 * pointer is over UI chrome (`target.closest(...)` on the chrome selector list)
 * and posts the flip here, change-gated on the boolean (one post per real
 * transition, mirroring lastWantsCaptureRef); `overUI:false` is what lets the
 * content script drop `hoverUI` and return the iframe to click-through.
 *
 * `isUiHover` is PAYLOAD-validating (checks `typeof overUI === 'boolean'`,
 * mirroring isCaptureIntent's boolean check): the V5 input-validation control
 * applied AFTER the content-side `event.source === currentIframe.contentWindow`
 * source check (WR-01/WR-02). Same accepted T-Q-01 posture as UI_RECTS.
 */
export const UI_HOVER = 'UI_HOVER' as const;

export interface UiHoverMessage {
  type: typeof UI_HOVER;
  overUI: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * UI_HOVER AND whose `overUI` is a boolean. The boolean-payload check is the V5
 * input-validation control for the hover flip crossing the overlay-iframe ->
 * content-script boundary.
 */
export function isUiHover(msg: unknown): msg is UiHoverMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === UI_HOVER &&
    typeof (msg as { overUI?: unknown }).overUI === 'boolean'
  );
}

/**
 * Phase 6 (fix-cycle 2) — TOOL_HOTKEY. Direction: content-script -> overlay iframe.
 * Fixes the UAT-reported "idle hotkeys dead" bug: while the overlay is click-through
 * (`pointerEvents:'none'`) keyboard focus lives on the HOST page, so Excalidraw's own
 * single-key tool hotkeys (r/o/a/l/p/t/e/v/digits) never reach the iframe — they only
 * worked after a grab put focus inside the canvas. The content script now runs a
 * capture-phase keydown forwarder that (while the overlay is ON and NOT capturing, no
 * ctrl/meta/alt modifier, non-editable target) maps a single-key Excalidraw tool hotkey
 * to its tool and posts it here; the iframe calls `excalidrawAPI.setActiveTool({type})`
 * (the existing onChange-derived `wantsCapture` then engages capture automatically) and
 * focuses the canvas so SUBSEQUENT keys work natively inside Excalidraw.
 *
 * `tool` is the resolved Excalidraw ToolType string (the host owns the verified 0.18.1
 * key->tool map, so the payload is already semantic, not a raw key). `isToolHotkey` is
 * PAYLOAD-validating (checks `typeof tool === 'string'`, mirroring isSelectElement's
 * string check): the V5 input-validation control applied AFTER the iframe's
 * `event.source === window.parent` source check (WR-01/WR-02). The iframe additionally
 * validates the tool against a known allowlist before calling setActiveTool (a forged
 * TOOL_HOTKEY could otherwise name an unknown tool — worst case, view-state only on this
 * page's own overlay, matching the accepted T-06 posture).
 */
export const TOOL_HOTKEY = 'TOOL_HOTKEY' as const;

export interface ToolHotkeyMessage {
  type: typeof TOOL_HOTKEY;
  tool: string;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * TOOL_HOTKEY AND whose `tool` is a string. The string-payload check is the V5
 * input-validation control for the forwarded tool hotkey crossing the content-script ->
 * overlay-iframe boundary.
 */
export function isToolHotkey(msg: unknown): msg is ToolHotkeyMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TOOL_HOTKEY &&
    typeof (msg as { tool?: unknown }).tool === 'string'
  );
}

/**
 * Phase 6 (fix-cycle 2) — CREATE_TEXT. Direction: content-script -> overlay iframe.
 * Adds the user-requested "double-click empty area -> create text" affordance (native
 * Excalidraw behavior). The content script's capture-phase dblclick handler already
 * hit-tests cached element bounds (SELECT_ELEMENT on a hit); this is the MISS branch:
 * when a click-through dblclick lands on empty, NON-INTERACTIVE host content (not a link,
 * button, form field, etc.), the content script grabs (grabLatch=true + applyCapture) and
 * posts CREATE_TEXT with the CLIENT (viewport) coords of the dblclick. Because the overlay
 * iframe is a full-viewport `fixed inset:0` element, those client coords map 1:1 into the
 * iframe's own canvas, so the iframe enacts Excalidraw's native double-click-to-create-text
 * by dispatching a synthetic `dblclick` on the interactive canvas at (x,y) — Excalidraw's
 * `handleCanvasDoubleClick` reads `clientX/clientY` and creates+opens a text editor when
 * the Selection tool is active (the idle state this path fires from). Dblclicks on
 * interactive host content still pass through untouched (the accepted click-through caveat).
 *
 * `isCreateText` is PAYLOAD-validating (checks `x` and `y` are both numbers, mirroring
 * isScrollSync/isWheelForward): the V5 input-validation control applied AFTER the iframe's
 * `event.source === window.parent` source check (WR-01/WR-02).
 */
export const CREATE_TEXT = 'CREATE_TEXT' as const;

export interface CreateTextMessage {
  type: typeof CREATE_TEXT;
  x: number;
  y: number;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * CREATE_TEXT AND whose `x` and `y` are both numbers. The numeric-payload check is the
 * V5 input-validation control for the create-text request crossing the content-script ->
 * overlay-iframe boundary.
 */
export function isCreateText(msg: unknown): msg is CreateTextMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CREATE_TEXT &&
    typeof (msg as { x?: unknown }).x === 'number' &&
    typeof (msg as { y?: unknown }).y === 'number'
  );
}

/**
 * Phase 4 adds the per-tab badge + popup loop. REPORT_STATE is the content
 * script -> service worker snapshot the SW folds into its per-tab state Map: the
 * normalized page URL (the badge/DB key) and whether the overlay is currently on.
 * It crosses the host-JS-world -> SW trust boundary, so a hostile host page sharing
 * the content script's world can attempt to forge it.
 *
 * Phase 6 (D2) removes the `mode` field: in the single-mode model there is no mode
 * for the SW to fold or the popup to read — the badge/overlayOn/hasNotes logic is
 * untouched (per-tab on/off stays).
 *
 * `isReportState` is PAYLOAD-validating (mirrors isUrlPush / isNotesChanged, not the
 * shape-only TOGGLE_OVERLAY guard): it checks the string URL AND the boolean overlay
 * flag. This is the V5 input-validation control that mitigates T-04-01 — a malformed
 * forged REPORT_STATE is rejected outright; the worst valid-shaped forgery is a
 * cosmetic wrong badge on the forging tab only.
 */
export const REPORT_STATE = 'REPORT_STATE' as const;

export interface ReportStateMessage {
  type: typeof REPORT_STATE;
  normalizedUrl: string;
  overlayOn: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * REPORT_STATE AND whose `normalizedUrl` is a string and `overlayOn` is a boolean.
 * The full payload check is the V5 input-validation control for the content-script
 * -> SW badge snapshot (mitigates T-04-01).
 */
export function isReportState(msg: unknown): msg is ReportStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === REPORT_STATE &&
    typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string' &&
    typeof (msg as { overlayOn?: unknown }).overlayOn === 'boolean'
  );
}

/**
 * NOTES_CHANGED: posted by the overlay iframe when the page's note count crosses
 * the 0 <-> >0 boundary, relayed by the content script to the service worker so
 * the SW can re-assert the badge dot. Like REPORT_STATE it ultimately crosses
 * into the SW, so the boolean payload is validated.
 *
 * `isNotesChanged` is PAYLOAD-validating (checks `typeof hasNotes === 'boolean'`):
 * the V5 input-validation control that mitigates T-04-01 for the badge-transition
 * signal — a malformed forged NOTES_CHANGED is rejected before it can flip a badge.
 */
export const NOTES_CHANGED = 'NOTES_CHANGED' as const;

export interface NotesChangedMessage {
  type: typeof NOTES_CHANGED;
  hasNotes: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * NOTES_CHANGED AND whose `hasNotes` is a boolean. The boolean-payload check is
 * the V5 input-validation control for the badge-transition signal crossing into
 * the service worker (mitigates T-04-01).
 */
export function isNotesChanged(msg: unknown): msg is NotesChangedMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === NOTES_CHANGED &&
    typeof (msg as { hasNotes?: unknown }).hasNotes === 'boolean'
  );
}

/**
 * Phase 5 — CAPTURE_INTENT: the overlay iframe -> content-script smart-passthrough
 * signal (MODE-04). The overlay iframe is the only context that can see
 * Excalidraw's live `appState`, so it DERIVES a `wantsCapture` boolean from the
 * active tool + selection + in-progress fields (components/OverlayApp.tsx) and
 * REQUESTS a capture/idle intent. It does NOT flip pointerEvents itself — the
 * content script owns the iframe element and ENACTS the flip (effective =
 * mode==='browse' ? 'none' : (forceCapture || wantsCapture ? 'auto' : 'none')).
 *
 * Change-gated on the OVERLAY side: posted only when the derived boolean flips
 * (a `lastWantsCaptureRef`, mirroring `hadNotesRef`), so the noisy per-pointer
 * `onChange` collapses to one post per real transition (Pitfall 4).
 *
 * Consumed on the EXISTING `onIframeMessage` listener in content.ts — NO new
 * window 'message' listener, NO new teardown. The consumer is gated on
 * `event.source === currentIframe.contentWindow` (the OVERLAY iframe only — the
 * toolbar never emits it, mirroring the isNotesChanged overlay-source gate) PLUS
 * `isCaptureIntent` BEFORE mutating state (WR-01/WR-02, mitigates T-05-01). It is
 * deliberately NOT gated on `event.origin` — the sender runs in the HOST page's
 * JS world, so `event.origin` is the host origin, never the extension's.
 *
 * `isCaptureIntent` is PAYLOAD-validating (checks `typeof wantsCapture ===
 * 'boolean'`, mirroring isReportState/isNotesChanged, NOT the shape-only pattern):
 * the V5 input-validation control for this overlay-iframe -> content host-JS-world
 * boundary.
 */
export const CAPTURE_INTENT = 'CAPTURE_INTENT' as const;

export interface CaptureIntentMessage {
  type: typeof CAPTURE_INTENT;
  wantsCapture: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * CAPTURE_INTENT AND whose `wantsCapture` is a boolean. The boolean-payload check
 * is the V5 input-validation control for the smart-passthrough intent crossing the
 * overlay-iframe -> content-script boundary (mitigates T-05-01).
 */
export function isCaptureIntent(msg: unknown): msg is CaptureIntentMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CAPTURE_INTENT &&
    typeof (msg as { wantsCapture?: unknown }).wantsCapture === 'boolean'
  );
}

/**
 * GET_TAB_STATE: the popup (extension origin) -> service worker request for the
 * active tab's current snapshot, answered with a `TabStateView`. It carries no
 * payload — the request itself is the whole signal — so the guard is SHAPE-ONLY
 * (mirrors isToggleOverlay / isOverlayReady). The SW additionally pairs it with a
 * popup-origin (`!sender.tab`) sender check in Wave 2.
 */
export const GET_TAB_STATE = 'GET_TAB_STATE' as const;

export interface GetTabStateMessage {
  type: typeof GET_TAB_STATE;
}

/**
 * Type guard for the popup->SW tab-state request. Shape-only check (no payload).
 */
export function isGetTabState(msg: unknown): msg is GetTabStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === GET_TAB_STATE
  );
}

/**
 * TOGGLE_OVERLAY_FROM_POPUP: the popup (extension origin) -> service worker
 * request to toggle the overlay on the active tab. Per OD-4 this is a DISTINCT
 * message from TOGGLE_OVERLAY (the SW->content relay) so the SW can audit the
 * popup origin separately from the icon/command path. It carries no payload, so
 * the guard is SHAPE-ONLY (mirrors isToggleOverlay / isOverlayReady); the SW
 * pairs it with a popup-origin (`!sender.tab`) sender check in Wave 2.
 */
export const TOGGLE_OVERLAY_FROM_POPUP = 'TOGGLE_OVERLAY_FROM_POPUP' as const;

export interface ToggleOverlayFromPopupMessage {
  type: typeof TOGGLE_OVERLAY_FROM_POPUP;
}

/**
 * Type guard for the popup->SW overlay-toggle request. Shape-only check (no payload).
 */
export function isToggleOverlayFromPopup(
  msg: unknown,
): msg is ToggleOverlayFromPopupMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TOGGLE_OVERLAY_FROM_POPUP
  );
}

/**
 * CLEAR_PAGE: the popup (extension origin) -> service worker request to clear the
 * active page's saved notes. It carries no payload, so the guard is SHAPE-ONLY
 * (mirrors isToggleOverlay / isOverlayReady). `isClearPage` is the shape gate the
 * SW pairs with a popup-origin (`!sender.tab`) sender check in Wave 2 (mitigates
 * T-04-02): a host page cannot originate a popup-authenticated CLEAR_PAGE.
 */
export const CLEAR_PAGE = 'CLEAR_PAGE' as const;

export interface ClearPageMessage {
  type: typeof CLEAR_PAGE;
}

/**
 * Type guard for the popup->SW clear-page request. Shape-only check (no payload).
 */
export function isClearPage(msg: unknown): msg is ClearPageMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CLEAR_PAGE
  );
}

/**
 * Quick 260708-i8q — OPEN_HELP. A payload-less "open the how-to guide" request.
 * Two hops share the ONE message type: (1) CHILD -> PARENT, the toolbar "?" button
 * posts it to the content script, and (2) PARENT -> CHILD, the content script
 * forwards it into the help iframe (which owns the guide's visibility). It carries
 * no payload — the request itself is the whole signal — so the guard is SHAPE-ONLY
 * (mirrors isGrabToggle / isOverlayReady). Each consumer additionally gates on the
 * expected `event.source` before acting (WR-02): the content script trusts it only
 * from the toolbar iframe; the help iframe trusts it only from `window.parent`.
 */
export const OPEN_HELP = 'OPEN_HELP' as const;

export interface OpenHelpMessage {
  type: typeof OPEN_HELP;
}

/**
 * Type guard for the open-the-guide request. Shape-only check (no payload),
 * matching the postMessage trust posture: the receiver reacts by opening a view
 * it already owns; it never trusts payload data from this message.
 */
export function isOpenHelp(msg: unknown): msg is OpenHelpMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === OPEN_HELP
  );
}

/**
 * Quick 260708-i8q — HELP_STATE. Direction: help iframe -> content-script. The
 * help iframe owns the guide's visibility (first-run auto-open, re-open, and the
 * dismiss paths), and it reports each open/close transition here so the content
 * script — which owns the help iframe ELEMENT — can flip the iframe's
 * `pointerEvents` to 'auto' (modal, captures clicks) while the guide is open and
 * back to 'none' (fully passthrough) while it is hidden. This is the SINGLE
 * authority for the help iframe's pointerEvents.
 *
 * `isHelpState` is PAYLOAD-validating (checks `typeof open === 'boolean'`,
 * mirroring isCaptureState's boolean check): the V5 input-validation control
 * applied AFTER the content-side `event.source === helpIframe.contentWindow`
 * source check (WR-01/WR-02). Worst valid-shaped forgery only opens/hides THIS
 * page's own help panel — view-state only, matching the accepted T-02-02 posture.
 */
export const HELP_STATE = 'HELP_STATE' as const;

export interface HelpStateMessage {
  type: typeof HELP_STATE;
  open: boolean;
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * HELP_STATE AND whose `open` is a boolean. The boolean-payload check is the V5
 * input-validation control for the help-visibility report crossing the help-iframe
 * -> content-script boundary.
 */
export function isHelpState(msg: unknown): msg is HelpStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === HELP_STATE &&
    typeof (msg as { open?: unknown }).open === 'boolean'
  );
}

/**
 * Quick 260717-wmz — TRY_TEXT. A payload-less "user pressed Try it now" request.
 * Two hops share the ONE message type (mirroring OPEN_HELP): (1) help iframe ->
 * content script (the first-run guide's "Try it now" button press), and (2)
 * content script -> overlay iframe (arm the text-created watcher). It carries no
 * payload — the request itself is the whole signal — so the guard is SHAPE-ONLY
 * (mirrors isOpenHelp / isOverlayReady). Each consumer additionally gates on the
 * expected `event.source` before acting (WR-02): the content script trusts it only
 * from the help iframe; the overlay iframe trusts it only from `window.parent`.
 */
export const TRY_TEXT = 'TRY_TEXT' as const;

export interface TryTextMessage {
  type: typeof TRY_TEXT;
}

/**
 * Type guard for the try-it-now request. Shape-only check (no payload), matching
 * the postMessage trust posture: the receiver reacts by grabbing/arming a view it
 * already owns; it never trusts payload data from this message.
 */
export function isTryText(msg: unknown): msg is TryTextMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TRY_TEXT
  );
}

/**
 * Quick 260717-wmz — TEXT_CREATED. A payload-less "a new user text element was
 * created" report. Two hops share the ONE message type (mirroring TRY_TEXT): (1)
 * overlay iframe -> content script (the baseline-diffed detector fired), and (2)
 * content script -> help iframe (swap the coach-mark to the success confirmation).
 * It carries no payload — the report itself is the whole signal — so the guard is
 * SHAPE-ONLY (mirrors isTryText / isOverlayReady). Each consumer additionally gates
 * on the expected `event.source` before acting (WR-02): the content script trusts
 * it only from the overlay iframe; the help iframe trusts it only from
 * `window.parent`.
 */
export const TEXT_CREATED = 'TEXT_CREATED' as const;

export interface TextCreatedMessage {
  type: typeof TEXT_CREATED;
}

/**
 * Type guard for the text-created report. Shape-only check (no payload), matching
 * the postMessage trust posture: the receiver reacts by swapping a view it already
 * owns; it never trusts payload data from this message.
 */
export function isTextCreated(msg: unknown): msg is TextCreatedMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TEXT_CREATED
  );
}

/**
 * TabStateView: the shared, typed reply shape for GET_TAB_STATE. Declared here
 * (the pure types/guards module) so the popup (PopupApp.tsx) and the service
 * worker (background.ts) agree on one contract for the per-tab snapshot the popup
 * renders. `normalizedUrl` is nullable to model the "no active/keyable tab" /
 * still-loading case.
 *
 * Phase 6 (D2) removes the `mode` field: the single-mode model has no mode for the
 * popup to render — the UI-SPEC default drops the popup Mode row entirely.
 */
export interface TabStateView {
  normalizedUrl: string | null;
  hasNotes: boolean;
  overlayOn: boolean;
}
