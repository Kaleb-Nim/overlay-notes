import { useEffect, useState } from 'react';
import {
  GRAB_TOGGLE,
  OVERLAY_READY,
  isCaptureState,
} from '@/components/messages';

/**
 * ToolbarApp — the single always-interactive capture indicator/control.
 *
 * It runs inside the SEPARATE toolbar iframe (toolbar.html), which the content
 * script (03-05) mounts as a small fixed box with `pointerEvents:'auto'` at all
 * times. That is why the control cannot live in the main overlay iframe: the
 * overlay goes `pointerEvents:'none'` when click-through and would swallow no
 * clicks.
 *
 * In the single-mode model (Phase 6 / D2) there is no annotate/browse mode — the
 * overlay's only state is whether it is currently CAPTURING pointer input
 * (`pointerEvents:'auto'`) or click-through (`'none'`). This one native <button>
 * is BOTH:
 *  - the INDICATOR — its visible color + glyph + label always shows the current
 *    capture state as a single-hue (green) TWO-state pill: solid = capturing,
 *    muted + dashed = click-through; and
 *  - the CONTROL — clicking it posts GRAB_TOGGLE to the content script, which
 *    owns capture and answers by flipping pointerEvents and re-broadcasting
 *    CAPTURE_STATE (grab from click-through, release from capturing).
 *
 * Messaging trust posture mirrors OverlayApp: outbound posts use targetOrigin
 * '*' (WR-01 — Chromium drops a pinned extension origin for this cross-process
 * iframe), and the inbound CAPTURE_STATE handler gates on `event.source ===
 * window.parent` (WR-02) AND the isCaptureState payload guard before repainting.
 */
export function ToolbarApp() {
  // Single capture-state mirror, initialized to `true` (capturing) to match the
  // content-script default when the overlay turns on. The authoritative value
  // arrives via CAPTURE_STATE once the content script answers the OVERLAY_READY
  // handshake below. A forged/malformed payload is rejected by isCaptureState.
  const [capturing, setCapturing] = useState(true);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // WR-02 source check: only trust messages from our parent (the content
      // script's window); any other frame can post a `message` event.
      if (event.source !== window.parent) return;
      if (!isCaptureState(event.data)) return;
      setCapturing(event.data.capturing);
    };

    window.addEventListener('message', onMessage);

    // Attach the listener BEFORE pinging so the handshake is race-safe: the
    // content script's reply CAPTURE_STATE can never land before we are
    // listening. Reuses the existing OVERLAY_READY handshake (same as
    // OverlayApp's URL_PUSH).
    window.parent.postMessage({ type: OVERLAY_READY }, '*');

    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, []);

  // Platform-aware shortcut hint (D4 / MODE-05). `navigator.userAgentData` is a
  // first-class Chromium 90+ API but its type isn't always in lib.dom — read it
  // through a minimal cast and fall back to the legacy `navigator.platform`.
  const platform =
    (navigator as Navigator & { userAgentData?: { platform?: string } })
      .userAgentData?.platform ??
    navigator.platform ??
    '';
  const isMac = platform.toLowerCase().includes('mac');
  // Visible glyph differs by platform; the canonical combo (announced to AT via
  // aria-keyshortcuts below) is ALWAYS 'Alt+Shift+E' regardless of the glyph.
  const shortcutHint = isMac ? '⌥⇧E' : 'Alt+Shift+E';

  // Action + current-state aria-label (D-4 / IN-03): states what the click DOES
  // and what capture state is active now, so a screen-reader user knows both.
  const ariaLabel = capturing
    ? 'Release the canvas (currently annotating)'
    : 'Grab the canvas to edit drawings (currently click-through)';

  const handleClick = () => {
    // Request a grab/release; the content script owns capture and enacts it
    // (WR-01 '*'). The content script interprets this contextually (grab from
    // click-through, release from capturing) — the button always posts the same
    // payload.
    window.parent.postMessage({ type: GRAB_TOGGLE }, '*');
  };

  // Single-hue (green) two-state palette (06-UI-SPEC Color). Capturing is the
  // saturated solid fill; click-through is the SAME green muted with a dashed
  // border — the dashed outline IS the click-through affordance signal. No grey
  // browse state exists anymore.
  const background = capturing
    ? 'rgba(34, 139, 84, 0.95)'
    : 'rgba(34, 139, 84, 0.35)'; // muted green so the user sees WHY clicks pass through
  const border = capturing
    ? '2px solid #16a34a'
    : '2px dashed #16a34a'; // dashed outline = the click-through affordance
  const glyph = capturing ? '✏️' : '⤓';
  const label = capturing ? 'Annotate' : 'Click-through';

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={ariaLabel}
      // Canonical combo for assistive tech, independent of the displayed glyph.
      aria-keyshortcuts="Alt+Shift+E"
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 12px',
        borderRadius: 9999,
        background,
        border,
        color: '#ffffff',
        fontFamily:
          'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
        fontSize: 13,
        fontWeight: 600,
        lineHeight: 1,
        boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
        cursor: 'pointer',
        userSelect: 'none',
      }}
    >
      <span aria-hidden="true">{glyph}</span>
      <span>{label}</span>
      {/* Micro-hint shown only when click-through: tells the user the button
          grabs the canvas (Pitfall 7 / O5). Decorative — the action is in
          aria-label. */}
      {!capturing && (
        <span aria-hidden="true" style={{ opacity: 0.85, fontWeight: 500 }}>
          click to grab
        </span>
      )}
      {/* Platform-aware shortcut hint (D4 / MODE-05), muted, decorative — the
          canonical combo is on aria-keyshortcuts. */}
      <kbd
        aria-hidden="true"
        style={{
          marginLeft: 'auto',
          padding: '2px 6px',
          borderRadius: 6,
          background: 'rgba(255, 255, 255, 0.18)',
          border: '1px solid rgba(255, 255, 255, 0.35)',
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
          fontSize: 11,
          fontWeight: 600,
          lineHeight: 1.2,
          whiteSpace: 'nowrap',
        }}
      >
        {shortcutHint}
      </kbd>
    </button>
  );
}
