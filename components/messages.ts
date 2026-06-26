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
 * Phase 3 adds two more content-script -> iframe messages: SCROLL_SYNC and
 * SET_MODE. They are the cross-context transport for the scroll-anchor and
 * mode-switch features.
 *
 * SCROLL_SYNC carries the host page's current scroll offset (`x`/`y` in CSS px);
 * the content script streams one rAF-coalesced post per frame while the overlay
 * is on, and the iframe translates the Excalidraw scene so sketches stay glued to
 * their paragraph (ANCH-01/02). SET_MODE carries the active `mode`
 * ('annotate' | 'browse'); the content script owns the mode (it flips the iframe
 * element's `pointerEvents`) and posts SET_MODE so the iframe repaints its mode
 * indicator (MODE-01/03).
 *
 * `isScrollSync` / `isSetMode` are the V5 input-validation control the iframe
 * applies AFTER its `event.source === window.parent` source check (the same
 * trust posture Phase 2 established for URL_PUSH — see components/OverlayApp.tsx
 * WR-01/WR-02). Unlike the shape-only TOGGLE_OVERLAY guard, both guards also
 * validate the PAYLOAD fields (numeric x/y; the mode literal) so the iframe never
 * trusts a malformed offset or an out-of-range mode string.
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

export const SET_MODE = 'SET_MODE' as const;

export interface SetModeMessage {
  type: typeof SET_MODE;
  mode: 'annotate' | 'browse';
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * SET_MODE AND whose `mode` is one of the two allowed literals. The mode-literal
 * check is the V5 control for the mode value crossing the content-script ->
 * iframe boundary.
 */
export function isSetMode(msg: unknown): msg is SetModeMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === SET_MODE &&
    ((msg as { mode?: unknown }).mode === 'annotate' ||
      (msg as { mode?: unknown }).mode === 'browse')
  );
}

/**
 * Phase 3 gap-closure adds REQUEST_MODE_TOGGLE: the CHILD -> PARENT (iframe ->
 * content-script) request to flip the active mode. Two iframes post it: (1) the
 * overlay iframe forwards the toggle hotkey here once the Excalidraw canvas has
 * focus and swallows the key (closing CR-01 — the bare content-script command
 * never reaches a focused canvas), and (2) the new always-interactive toolbar
 * button posts it on click (MODE-01 — the verification BLOCKER had no clickable
 * toggle). The content script owns the mode, so it cannot live in the iframe;
 * the iframe can only REQUEST a flip, which the parent then enacts (flips
 * pointerEvents + re-broadcasts SET_MODE).
 *
 * It carries no payload — the request itself is the whole signal — so the guard
 * is SHAPE-ONLY (like isToggleOverlay / isOverlayReady). The content-script
 * consumer (03-05) trusts it only after validating `event.source` is one of the
 * extension iframes' contentWindow PLUS this shape guard — the same trust
 * posture as OVERLAY_READY.
 */
export const REQUEST_MODE_TOGGLE = 'REQUEST_MODE_TOGGLE' as const;

export interface RequestModeToggleMessage {
  type: typeof REQUEST_MODE_TOGGLE;
}

/**
 * Type guard for the iframe->content-script mode-toggle request. Shape-only
 * check (no payload), matching the postMessage trust posture: the content script
 * reacts by toggling the mode it already owns; it never trusts payload data from
 * this message.
 */
export function isRequestModeToggle(
  msg: unknown,
): msg is RequestModeToggleMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === REQUEST_MODE_TOGGLE
  );
}
