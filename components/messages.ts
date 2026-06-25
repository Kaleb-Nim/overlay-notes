/**
 * Shared message types for the content-script <-> background bridge.
 *
 * Phase 1 has exactly one message: TOGGLE_OVERLAY. The background relays it to
 * the active tab's content script (on icon click or the keyboard command), and
 * the content script mounts/removes the overlay iframe in response.
 *
 * `isToggleOverlay` is a runtime type guard (V5 input-validation control): the
 * content script rejects any message that is not exactly `{ type: TOGGLE_OVERLAY }`.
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
