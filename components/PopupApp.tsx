import { type CSSProperties, useEffect, useState } from 'react';
import {
  CLEAR_PAGE,
  GET_TAB_STATE,
  OPEN_LOCAL_PDF,
  TOGGLE_OVERLAY_FROM_POPUP,
  type TabStateView,
} from '@/components/messages';

/**
 * PopupApp — the toolbar-icon popup: the per-page MANAGEMENT surface
 * (PERSIST-04 + Phase-4 criterion 3). Three controls:
 *   1. Overlay on/off toggle  — dispatches TOGGLE_OVERLAY_FROM_POPUP (OD-4, a
 *      DISTINCT message from the keyboard TOGGLE_OVERLAY so the SW can audit popup
 *      origin). The Ctrl/Cmd+Shift+Y command still toggles directly.
 *   2. Mode indicator (DISPLAY-ONLY, OD-5) — reads the SW's last-known per-tab
 *      `mode`. The in-page toolbar button + Alt+Shift+E are the ONLY mode SWITCHES;
 *      the popup must NOT add a mode control. When the overlay is OFF the in-page
 *      toolbar is unmounted, so this mirror is the only mode readout available — it
 *      is presented as last-known, not live/authoritative.
 *   3. Clear page notes (PERSIST-04) — an inline TWO-STEP confirm (NEVER
 *      window.confirm), disabled when the page has no notes. Confirm dispatches
 *      CLEAR_PAGE; the SW runs the race-safe clear (iframe-owned when live, direct
 *      delete when off).
 *
 * Conventions (mirrors components/OverlayApp.tsx): single exported function, hooks
 * at top, one `[]`-deps effect for setup. Uses the `browser.*` polyfill (NOT
 * chrome.*, which is reserved for the Playwright harness). The SW owns truth; the
 * popup is short-lived UI, so it uses `useState` (render-driving) rather than refs.
 */
export function PopupApp() {
  // null = still loading the SW snapshot (Pitfall 4 — render a brief loading line
  // rather than a misleading empty/default state).
  const [st, setSt] = useState<TabStateView | null>(null);
  const [confirming, setConfirming] = useState(false);

  // Once-only: ask the SW for the active tab's snapshot. `alive` guards the async
  // setState against an unmount mid-flight (the popup can be dismissed instantly).
  useEffect(() => {
    let alive = true;
    void browser.runtime
      .sendMessage({ type: GET_TAB_STATE })
      .then((reply) => {
        if (alive) setSt(reply as TabStateView);
      });
    return () => {
      alive = false;
    };
  }, []);

  function onToggle() {
    void browser.runtime.sendMessage({ type: TOGGLE_OVERLAY_FROM_POPUP });
    // Optimistic reflect — the SW owns truth, but flipping locally gives instant
    // feedback without a re-query round trip.
    setSt((prev) => (prev ? { ...prev, overlayOn: !prev.overlayOn } : prev));
  }

  function onConfirmClear() {
    void browser.runtime.sendMessage({ type: CLEAR_PAGE });
    setConfirming(false);
    // Optimistic: the page now has no notes, so disable the clear control.
    setSt((prev) => (prev ? { ...prev, hasNotes: false } : prev));
  }

  function onOpenLocalPdf() {
    void browser.runtime.sendMessage({ type: OPEN_LOCAL_PDF });
    window.close();
  }

  if (st === null) {
    return <div style={panelStyle}>Loading…</div>;
  }

  const modeLabel = st.mode === 'browse' ? 'Browse (read-only)' : 'Annotate';

  return (
    <div style={panelStyle}>
      <div style={headerStyle}>Overlay Notes</div>

      {st.localPdfUrl ? (
        <button type="button" style={buttonStyle} onClick={onOpenLocalPdf}>
          Open PDF with Overlay Notes
        </button>
      ) : null}

      {!st.localPdfUrl ? (
        <button type="button" style={buttonStyle} onClick={onToggle}>
          {st.overlayOn ? 'Turn overlay off' : 'Turn overlay on'}
        </button>
      ) : null}

      <div style={rowStyle}>
        <span style={labelStyle}>Mode</span>
        <span style={valueStyle}>{modeLabel}</span>
      </div>

      {!confirming ? (
        <button
          type="button"
          style={dangerButtonStyle}
          disabled={!st.hasNotes}
          onClick={() => setConfirming(true)}
        >
          Clear page notes
        </button>
      ) : (
        <div style={confirmBoxStyle}>
          <span style={confirmTextStyle}>Delete all notes for this page?</span>
          <div style={confirmRowStyle}>
            <button
              type="button"
              style={dangerButtonStyle}
              onClick={onConfirmClear}
            >
              Confirm
            </button>
            <button
              type="button"
              style={buttonStyle}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Minimal inline styling — no external UI library (clean, ~260px panel).
const panelStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '10px',
  padding: '12px',
  fontSize: '13px',
  color: '#1f2933',
};

const headerStyle: CSSProperties = {
  fontWeight: 600,
  fontSize: '14px',
};

const buttonStyle: CSSProperties = {
  padding: '8px 10px',
  border: '1px solid #d2d6dc',
  borderRadius: '6px',
  background: '#f5f6f8',
  color: '#1f2933',
  cursor: 'pointer',
  font: 'inherit',
};

const dangerButtonStyle: CSSProperties = {
  padding: '8px 10px',
  border: '1px solid #e0b4b4',
  borderRadius: '6px',
  background: '#fbeaea',
  color: '#9b1c1c',
  cursor: 'pointer',
  font: 'inherit',
};

const rowStyle: CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
};

const labelStyle: CSSProperties = {
  color: '#52606d',
};

const valueStyle: CSSProperties = {
  fontWeight: 500,
};

const confirmBoxStyle: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: '8px',
};

const confirmTextStyle: CSSProperties = {
  color: '#9b1c1c',
};

const confirmRowStyle: CSSProperties = {
  display: 'flex',
  gap: '8px',
};
