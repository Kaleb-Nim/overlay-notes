import { useEffect, useState } from 'react';
import {
  CLEAR_PAGE,
  GET_TAB_STATE,
  TOGGLE_OVERLAY_FROM_POPUP,
  type TabStateView,
} from '@/components/messages';

/**
 * PopupApp — the toolbar-icon popup: the per-page MANAGEMENT surface
 * (PERSIST-04 + Phase-4 criterion 3). In the single-mode model (Phase 6 / D2)
 * there is no annotate/browse mode, so the popup keeps exactly TWO controls
 * (the Mode row is removed — the mode concept no longer exists and the popup
 * cannot read live capture-state when the overlay is off):
 *   1. Overlay on/off toggle  — dispatches TOGGLE_OVERLAY_FROM_POPUP (OD-4, a
 *      DISTINCT message from the keyboard TOGGLE_OVERLAY so the SW can audit popup
 *      origin). The Ctrl/Cmd+Shift+Y command still toggles directly.
 *   2. Clear page notes (PERSIST-04) — an inline TWO-STEP confirm (NEVER
 *      window.confirm), disabled when the page has no notes. Confirm dispatches
 *      CLEAR_PAGE; the SW runs the race-safe clear (iframe-owned when live, direct
 *      delete when off).
 *
 * Quick 260717 — restyled to match the Excalidraw canvas chrome: an "island"
 * card, the Excalidraw violet (#6965db) as the primary toggle CTA, and a soft
 * ghost-danger clear control. Hover/active states live in POPUP_CSS (inline
 * styles can't express :hover). Behaviour, messages, and the two-step confirm
 * are unchanged.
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

  if (st === null) {
    return (
      <div className="on-pop">
        <style>{POPUP_CSS}</style>
        <div className="on-pop-loading">Loading…</div>
      </div>
    );
  }

  const overlayOn = st.overlayOn;

  return (
    <div className="on-pop">
      <style>{POPUP_CSS}</style>

      <div className="on-pop-header">
        <span className="on-pop-mark" aria-hidden="true">
          ✏️
        </span>
        <span className="on-pop-title">Overlay Notes</span>
        <span
          className={`on-pop-badge ${overlayOn ? 'is-on' : ''}`}
          aria-hidden="true"
        >
          {overlayOn ? 'On' : 'Off'}
        </span>
      </div>

      <button
        type="button"
        className={`on-pop-btn on-pop-primary ${overlayOn ? 'is-active' : ''}`}
        onClick={onToggle}
      >
        {overlayOn ? 'Turn overlay off' : 'Turn overlay on'}
      </button>

      {!confirming ? (
        <button
          type="button"
          className="on-pop-btn on-pop-danger"
          disabled={!st.hasNotes}
          onClick={() => setConfirming(true)}
        >
          Clear page notes
        </button>
      ) : (
        <div className="on-pop-confirm">
          <span className="on-pop-confirm-text">
            Delete all notes for this page?
          </span>
          <div className="on-pop-confirm-row">
            <button
              type="button"
              className="on-pop-btn on-pop-danger is-solid"
              onClick={onConfirmClear}
            >
              Confirm
            </button>
            <button
              type="button"
              className="on-pop-btn on-pop-ghost"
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

// Quick 260717 — Excalidraw-flavoured popup styling. Injected once into the
// popup document so :hover/:active states work (inline styles can't). `.on-`
// prefix keeps it hygienic. Palette mirrors Excalidraw's own tokens
// (--color-primary #6965db, island greys) so the popup reads as the same product
// as the on-canvas chrome.
const POPUP_CSS = `
.on-pop {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px;
  font-family: Assistant, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  color: #1b1b1f;
  background: #ffffff;
}
.on-pop-loading { font-size: 13px; color: #868e96; padding: 4px 2px; }
.on-pop-header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 10px;
  margin-bottom: 2px;
  border-bottom: 1px solid #eceef1;
}
.on-pop-mark { font-size: 15px; line-height: 1; }
.on-pop-title { font-size: 15px; font-weight: 700; letter-spacing: -0.2px; }
.on-pop-badge {
  margin-left: auto;
  padding: 2px 9px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: .3px;
  background: #f1f3f5;
  color: #868e96;
}
.on-pop-badge.is-on {
  background: #e0dfff;
  color: #4b46c9;
}
.on-pop-btn {
  padding: 10px 12px;
  border-radius: 9px;
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease, filter 120ms ease;
}
.on-pop-btn:disabled { opacity: .5; cursor: not-allowed; }

/* Primary toggle — the Excalidraw violet CTA when the overlay is OFF (inviting
   the user to turn it on); a soft violet chip when it is already ON. */
.on-pop-primary {
  border: 1px solid #6965db;
  background: #6965db;
  color: #ffffff;
  box-shadow: 0 1px 2px rgba(105, 101, 219, 0.25);
}
.on-pop-primary:hover:not(:disabled) { filter: brightness(1.05); }
.on-pop-primary:active:not(:disabled) { filter: brightness(0.96); }
.on-pop-primary.is-active {
  background: #f1f0ff;
  border: 1px solid #d9d7f5;
  color: #4b46c9;
  box-shadow: none;
}
.on-pop-primary.is-active:hover:not(:disabled) { background: #e9e7fc; filter: none; }

/* Danger clear — a quiet ghost-danger control by default; is-solid is the
   Confirm affirmative in the two-step flow. */
.on-pop-danger {
  border: 1px solid #f0cfcf;
  background: #ffffff;
  color: #c92a2a;
}
.on-pop-danger:hover:not(:disabled) { background: #fff5f5; border-color: #e6b3b3; }
.on-pop-danger.is-solid {
  background: #e03131;
  border-color: #e03131;
  color: #ffffff;
  flex: 1;
}
.on-pop-danger.is-solid:hover:not(:disabled) { filter: brightness(1.05); }

.on-pop-ghost {
  border: 1px solid #e2e4e8;
  background: #f8f9fa;
  color: #495057;
  flex: 1;
}
.on-pop-ghost:hover:not(:disabled) { background: #eef0f2; }

.on-pop-confirm { display: flex; flex-direction: column; gap: 8px; }
.on-pop-confirm-text { font-size: 12.5px; color: #c92a2a; font-weight: 500; }
.on-pop-confirm-row { display: flex; gap: 8px; }
`;
