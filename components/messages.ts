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
  // Phase 5 (O4) — OPTIONAL annotate sub-state for the toolbar's third indicator
  // ("annotate · click-through"). meaningful only when mode === 'annotate':
  // true => the overlay iframe is currently pointerEvents:'none' (idle-passthrough),
  // false/absent => annotate is capturing. The toolbar (the only SET_MODE consumer
  // since 03-05) reads it; popup/REPORT_STATE are untouched. isSetMode stays
  // unchanged — an optional field needs no new validation (A5).
  passthrough?: boolean;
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

/**
 * Phase 4 adds the per-tab badge + popup loop. REPORT_STATE is the content
 * script -> service worker snapshot the SW folds into its per-tab state Map: the
 * normalized page URL (the badge/DB key), whether the overlay is currently on,
 * and the active mode. It crosses the host-JS-world -> SW trust boundary, so a
 * hostile host page sharing the content script's world can attempt to forge it.
 *
 * `isReportState` is therefore PAYLOAD-validating (mirrors isUrlPush / isSetMode,
 * not the shape-only TOGGLE_OVERLAY guard): it checks the string URL, the boolean
 * overlay flag, AND the mode literal (reusing the isSetMode mode-literal pattern).
 * This is the V5 input-validation control that mitigates T-04-01 — a malformed
 * forged REPORT_STATE is rejected outright; the worst valid-shaped forgery is a
 * cosmetic wrong badge on the forging tab only.
 */
export const REPORT_STATE = 'REPORT_STATE' as const;

export interface ReportStateMessage {
  type: typeof REPORT_STATE;
  normalizedUrl: string;
  overlayOn: boolean;
  mode: 'annotate' | 'browse';
}

/**
 * Type guard: true only when `msg` is a non-null object whose `type` is exactly
 * REPORT_STATE AND whose `normalizedUrl` is a string, `overlayOn` is a boolean,
 * and `mode` is one of the two allowed literals. The full payload check is the
 * V5 input-validation control for the content-script -> SW badge snapshot
 * (mitigates T-04-01).
 */
export function isReportState(msg: unknown): msg is ReportStateMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === REPORT_STATE &&
    typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string' &&
    typeof (msg as { overlayOn?: unknown }).overlayOn === 'boolean' &&
    ((msg as { mode?: unknown }).mode === 'annotate' ||
      (msg as { mode?: unknown }).mode === 'browse')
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
 * TabStateView: the shared, typed reply shape for GET_TAB_STATE. Declared here
 * (the pure types/guards module) so the popup (PopupApp.tsx) and the service
 * worker (background.ts) agree on one contract for the per-tab snapshot the popup
 * renders. `normalizedUrl` is nullable to model the "no active/keyable tab" /
 * still-loading case.
 */
export interface TabStateView {
  normalizedUrl: string | null;
  hasNotes: boolean;
  overlayOn: boolean;
  mode: 'annotate' | 'browse';
}
