import { useEffect, useState } from 'react';
import {
  REQUEST_MODE_TOGGLE,
  OVERLAY_READY,
  isSetMode,
} from '@/components/messages';

/**
 * ToolbarApp — the single always-interactive mode toggle.
 *
 * It runs inside the SEPARATE toolbar iframe (toolbar.html), which the content
 * script (03-05) mounts as a small fixed box with `pointerEvents:'auto'` in BOTH
 * modes. That is why the control cannot live in the main overlay iframe: the
 * overlay goes `pointerEvents:'none'` in browse mode and would swallow no clicks.
 *
 * This one native <button> is BOTH:
 *  - the INDICATOR — its visible color + glyph + label always shows the CURRENT
 *    mode, reusing the exact annotate-green / browse-grey styling carried over
 *    from the OverlayApp badge so MODE-02 distinctness survives the badge removal
 *    (done in 03-05); and
 *  - the CONTROL — clicking it posts REQUEST_MODE_TOGGLE to the content script,
 *    which owns the mode and answers by flipping pointerEvents and re-broadcasting
 *    SET_MODE (MODE-01).
 *
 * Messaging trust posture mirrors OverlayApp: outbound posts use targetOrigin
 * '*' (WR-01 — Chromium drops a pinned extension origin for this cross-process
 * iframe), and the inbound SET_MODE handler gates on `event.source ===
 * window.parent` (WR-02) AND the isSetMode payload guard before repainting.
 */
export function ToolbarApp() {
  // Mode mirror, initialized to 'annotate' to match the content-script default
  // when the overlay turns on. The authoritative value arrives via SET_MODE once
  // the content script answers the OVERLAY_READY handshake below.
  const [mode, setMode] = useState<'annotate' | 'browse'>('annotate');

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // WR-02 source check: only trust messages from our parent (the content
      // script's window); any other frame can post a `message` event.
      if (event.source !== window.parent) return;
      if (!isSetMode(event.data)) return;
      setMode(event.data.mode);
    };

    window.addEventListener('message', onMessage);

    // Attach the listener BEFORE pinging so the handshake is race-safe: the
    // content script's reply SET_MODE can never land before we are listening.
    // Reuses the existing OVERLAY_READY handshake (same as OverlayApp's URL_PUSH).
    window.parent.postMessage({ type: OVERLAY_READY }, '*');

    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, []);

  const isAnnotate = mode === 'annotate';

  // Action + current-state aria-label (D-4 / IN-03): states what the click DOES
  // and what mode is active now, so a screen-reader user knows both.
  const ariaLabel = isAnnotate
    ? 'Switch to browse mode (currently annotate)'
    : 'Switch to annotate mode (currently browse)';

  const handleClick = () => {
    // Request a flip; the content script owns the mode and enacts it (WR-01 '*').
    window.parent.postMessage({ type: REQUEST_MODE_TOGGLE }, '*');
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={ariaLabel}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 12px',
        borderRadius: 9999,
        // Distinct annotate-green / browse-grey carried over verbatim from the
        // OverlayApp badge so MODE-02 distinctness is preserved.
        background: isAnnotate
          ? 'rgba(34, 139, 84, 0.95)'
          : 'rgba(71, 85, 105, 0.95)',
        border: `2px solid ${isAnnotate ? '#16a34a' : '#94a3b8'}`,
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
      <span aria-hidden="true">{isAnnotate ? '✏️' : '👁️'}</span>
      <span>{isAnnotate ? 'Annotate' : 'Browse'}</span>
    </button>
  );
}
