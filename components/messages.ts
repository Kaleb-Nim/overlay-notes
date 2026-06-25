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
