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
  // Phase 5 (O4/O5) — the annotate sub-state mirror. `passthrough` is the third
  // visual sub-state ("Annotate · click-through"): the overlay iframe is currently
  // pointerEvents:'none' (idle-passthrough) so clicks reach the page. It is only
  // ever true in annotate mode — a forged/absent field falls back to false (O7/A5).
  const [passthrough, setPassthrough] = useState(false);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // WR-02 source check: only trust messages from our parent (the content
      // script's window); any other frame can post a `message` event.
      if (event.source !== window.parent) return;
      if (!isSetMode(event.data)) return;
      setMode(event.data.mode);
      // The sub-state is meaningful ONLY in annotate; gate on mode so a forged or
      // stale `passthrough` can never paint a browse button as click-through (A5).
      setPassthrough(
        event.data.mode === 'annotate' && event.data.passthrough === true,
      );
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
  // The three locally-derived sub-states (O5): browse, annotate-capturing (solid
  // green, today's styling), and annotate-passthrough (muted/outlined green).
  const isBrowse = mode === 'browse';
  const isAnnotatePassthrough = isAnnotate && passthrough;
  const isAnnotateCapturing = isAnnotate && !passthrough;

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
  // and what sub-state is active now, so a screen-reader user knows both. In
  // idle-passthrough the click GRABS the canvas (it does not switch to browse).
  const ariaLabel = isBrowse
    ? 'Switch to annotate mode (currently browse)'
    : isAnnotatePassthrough
      ? 'Grab the canvas (currently annotate, click-through)'
      : 'Switch to browse mode (currently annotate)';

  const handleClick = () => {
    // Request a flip; the content script owns the mode and enacts it (WR-01 '*').
    // The content script interprets this contextually (re-grab from idle-passthrough,
    // switch-to-browse from capturing) — the button always posts the same payload.
    window.parent.postMessage({ type: REQUEST_MODE_TOGGLE }, '*');
  };

  // Baseline palette unchanged (MODE-02): annotate-green / browse-grey. The
  // passthrough sub-state is a MUTED/OUTLINED variant of the SAME green (lower
  // opacity fill + dashed border) — not a new color.
  const background = isBrowse
    ? 'rgba(71, 85, 105, 0.95)'
    : isAnnotatePassthrough
      ? 'rgba(34, 139, 84, 0.35)' // muted green so the user sees WHY clicks pass through
      : 'rgba(34, 139, 84, 0.95)';
  const border = isBrowse
    ? '2px solid #94a3b8'
    : isAnnotatePassthrough
      ? '2px dashed #16a34a' // dashed outline = the click-through affordance
      : '2px solid #16a34a';
  const glyph = isBrowse ? '👁️' : isAnnotatePassthrough ? '⤓' : '✏️';
  const label = isBrowse
    ? 'Browse'
    : isAnnotatePassthrough
      ? 'Annotate · click-through'
      : 'Annotate';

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
      {/* Micro-hint shown only in idle-passthrough: tells the user the button grabs
          the canvas (Pitfall 7 / O5). Decorative — the action is in aria-label. */}
      {isAnnotatePassthrough && (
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
