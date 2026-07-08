import { useEffect, useRef, useState } from 'react';
import {
  HELP_STATE,
  OPEN_HELP,
  isOpenHelp,
  type HelpStateMessage,
} from '@/components/messages';

/**
 * HelpApp — the onboarding/how-to guide (quick 260708-i8q).
 *
 * It runs inside the THIRD injected iframe (help.html), which the content script
 * mounts LAST as a full-page fixed box with `pointerEvents:'none'` (fully
 * passthrough) while the guide is hidden. The guide CANNOT live in the overlay
 * iframe (that mounts click-through, so a first-run modal there would be
 * unclickable) nor in the toolbar iframe (a small fixed box). This dedicated
 * full-viewport iframe is the correct home for a centered modal.
 *
 * This component OWNS the guide's visibility and the `onboardingSeen` first-run
 * flag. help.html is a chrome-extension:// page, so `browser.storage.local` is
 * DIRECTLY available (no content-script round-trip — same as ToolbarApp's
 * toolbarPosition). It reports every open/close transition to the content script
 * as HELP_STATE{open}; the content script (the element owner) enacts the
 * pointerEvents flip. `chrome.storage.local` is the CLAUDE.md-mandated store for
 * tiny settings flags.
 *
 * Messaging trust posture mirrors ToolbarApp/OverlayApp: outbound posts use
 * targetOrigin '*' (WR-01 — Chromium drops a pinned extension origin for this
 * cross-process iframe), and the inbound OPEN_HELP handler gates on
 * `event.source === window.parent` (WR-02) AND the isOpenHelp shape guard before
 * acting.
 */
export function HelpApp() {
  // Hidden by default; the mount effect flips it true on first run, and an inbound
  // OPEN_HELP (the toolbar "?") re-opens it thereafter.
  const [visible, setVisible] = useState(false);
  // The close button — focused when the guide opens so Escape lands in THIS iframe
  // (the overlay iframe may currently hold keyboard focus).
  const closeRef = useRef<HTMLButtonElement | null>(null);

  // Report the guide's visibility to the content script, which owns the help
  // iframe element and flips its pointerEvents ('auto' modal / 'none' passthrough).
  function postHelpState(open: boolean) {
    window.parent.postMessage(
      { type: HELP_STATE, open } satisfies HelpStateMessage,
      '*',
    );
  }

  // Setup: first-run auto-open + the re-open (OPEN_HELP) and Escape listeners. One
  // []-deps effect; all listeners removed on cleanup.
  useEffect(() => {
    let cancelled = false;

    // First-run auto-open: if the onboardingSeen flag is falsy, show the guide and
    // tell the content script to make the iframe interactive.
    void browser.storage.local.get('onboardingSeen').then((res) => {
      if (cancelled) return;
      if (!res.onboardingSeen) {
        setVisible(true);
        postHelpState(true);
      }
    });

    // Re-open path: the toolbar "?" posts OPEN_HELP to the content script, which
    // forwards it here. Gate on window.parent (WR-02) + the shape guard.
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (!isOpenHelp(event.data)) return;
      setVisible(true);
      postHelpState(true);
    };
    window.addEventListener('message', onMessage);

    // Escape closes the guide when it is visible.
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setVisible((v) => {
          if (!v) return v;
          void browser.storage.local.set({ onboardingSeen: true });
          postHelpState(false);
          return false;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      cancelled = true;
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  // When the guide OPENS, pull keyboard focus into this iframe and onto the close
  // button so Escape works even if the overlay iframe held focus.
  useEffect(() => {
    if (visible) {
      window.focus();
      closeRef.current?.focus();
    }
  }, [visible]);

  // Dismiss: hide, persist the seen flag (so it never auto-opens again), and tell
  // the content script to return the iframe to passthrough.
  const close = () => {
    setVisible(false);
    void browser.storage.local.set({ onboardingSeen: true });
    postHelpState(false);
  };

  // Hidden -> render nothing so the iframe stays transparent and the content script
  // keeps it pointerEvents:'none' (fully passthrough).
  if (!visible) return null;

  const fontFamily =
    'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

  return (
    // Full-viewport dimmed backdrop; clicking it (outside the card) closes.
    <div
      role="presentation"
      onClick={close}
      style={{
        position: 'fixed',
        inset: 0,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        boxSizing: 'border-box',
        background: 'rgba(15, 23, 42, 0.55)',
        fontFamily,
      }}
    >
      {/* The card. Stop propagation so clicks inside don't hit the backdrop. */}
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Overlay Notes how-to guide"
        onClick={(e) => e.stopPropagation()}
        style={{
          position: 'relative',
          width: 'min(560px, 100%)',
          maxHeight: '85vh',
          overflowY: 'auto',
          boxSizing: 'border-box',
          padding: '28px 30px',
          borderRadius: 16,
          background: '#ffffff',
          color: '#0f172a',
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.4)',
          lineHeight: 1.5,
        }}
      >
        <h1 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 700 }}>
          Welcome to Overlay Notes
        </h1>
        <p style={{ margin: '0 0 18px', fontSize: 14, color: '#475569' }}>
          Sketch Excalidraw-style notes over any page. Here is how it works.
        </p>

        <ul
          style={{
            margin: 0,
            padding: 0,
            listStyle: 'none',
            display: 'flex',
            flexDirection: 'column',
            gap: 14,
            fontSize: 14,
          }}
        >
          <li>
            <strong>Turn the overlay on/off.</strong> Click the toolbar icon
            (the popup&rsquo;s &ldquo;Turn overlay on/off&rdquo;) or press{' '}
            <kbd style={kbdStyle}>Ctrl</kbd>+<kbd style={kbdStyle}>Shift</kbd>+
            <kbd style={kbdStyle}>Y</kbd> (
            <kbd style={kbdStyle}>Cmd</kbd>+<kbd style={kbdStyle}>Shift</kbd>+
            <kbd style={kbdStyle}>Y</kbd> on Mac).
          </li>
          <li>
            <strong>Draw vs. browse.</strong> The overlay is always
            click-through until you <em>grab</em> the canvas. Click the green
            pill (or press <kbd style={kbdStyle}>Alt</kbd>+
            <kbd style={kbdStyle}>Shift</kbd>+<kbd style={kbdStyle}>E</kbd>) to
            grab and draw; release it the same way (or press{' '}
            <kbd style={kbdStyle}>Esc</kbd> when idle) to click straight through
            to the page while your notes stay visible. Picking any drawing tool
            also grabs automatically.
          </li>
          <li>
            <strong>The toolbar tools.</strong> Hover any tool button in the
            Excalidraw toolbar to see a tooltip describing it and its single-key
            shortcut.
          </li>
          <li>
            <strong>Add text.</strong> Double-click any empty spot on the canvas
            to drop a text label.
          </li>
          <li>
            <strong>Your notes are saved per page.</strong> They autosave and
            reappear when you return to the same URL. Clear a page&rsquo;s notes
            anytime from the toolbar-icon popup.
          </li>
        </ul>

        <p style={{ margin: '18px 0 0', fontSize: 12.5, color: '#64748b' }}>
          You can reopen this guide anytime from the &ldquo;?&rdquo; on the
          toolbar.
        </p>

        <div
          style={{
            marginTop: 22,
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button
            ref={closeRef}
            type="button"
            onClick={close}
            style={{
              padding: '10px 20px',
              borderRadius: 9999,
              background: 'rgba(34, 139, 84, 0.95)',
              border: '2px solid #16a34a',
              color: '#ffffff',
              fontFamily,
              fontSize: 14,
              fontWeight: 600,
              lineHeight: 1,
              cursor: 'pointer',
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
}

const kbdStyle: React.CSSProperties = {
  padding: '1px 6px',
  borderRadius: 5,
  background: '#f1f5f9',
  border: '1px solid #cbd5e1',
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: 'nowrap',
};
