import { useEffect, useRef, useState } from 'react';
import {
  HELP_STATE,
  OPEN_HELP,
  TRY_TEXT,
  isOpenHelp,
  isTextCreated,
  type HelpStateMessage,
} from '@/components/messages';

/**
 * HelpApp — the onboarding/how-to guide (quick 260708-i8q; reworked quick 260717-wmz).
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
 * Quick 260717-wmz — double-click-to-add-text is promoted from a buried bullet
 * into a highlighted callout card (dashed-violet box + looping CSS cursor demo)
 * near the top of the guide, plus an OPTIONAL first-run-only "Try it now" step: it
 * hides the modal, asks the content script to grab the canvas + arm the overlay's
 * text-created detector (TRY_TEXT), floats a passthrough coach-mark, and swaps to a
 * brief auto-fading success confirmation when the real gesture fires (TEXT_CREATED).
 * "Got it" still dismisses instantly — the nudge is never forced or gated.
 *
 * Messaging trust posture mirrors ToolbarApp/OverlayApp: outbound posts use
 * targetOrigin '*' (WR-01 — Chromium drops a pinned extension origin for this
 * cross-process iframe), and the inbound OPEN_HELP / TEXT_CREATED handlers gate on
 * `event.source === window.parent` (WR-02) AND the shape guard before acting.
 */

// Quick 260717-wmz — Excalidraw's palette (the tokens this guide needs), mirroring
// ToolbarApp's EXC const so the guide reads as part of Excalidraw rather than a
// bolted-on browser dialog. Values track Excalidraw's own CSS custom props.
const EXC = {
  primary: '#6965db', // --color-primary (the Excalidraw violet)
  islandBg: '#ffffff', // --island-bg-color (light)
  islandBorder: '#e9ecef',
  chipBg: '#f1f0ff', // soft violet-tinted wash
  chipBorder: '#b3b0e0',
  textPrimary: '#1b1b1f',
  textSecondary: '#495057',
  textMuted: '#868e96',
} as const;

const fontFamily =
  'Assistant, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// Quick 260717-wmz — the looping CSS cursor demo for the callout card. Scoped
// under `.on-wmz-` classes and injected via a <style> block (the same technique as
// ToolbarApp's TOOLBAR_CSS) because inline styles cannot express @keyframes. It is
// CSS-only (no remote assets → CSP/offline safe): a pointer glyph performs a
// double-tap pulse, a tap ring flashes on each tap, and a small text chip fades in
// after the second tap — a wordless "double-click here → a note appears" loop.
const DEMO_CSS = `
@keyframes on-wmz-tap {
  0%, 100% { transform: scale(1); }
  12% { transform: scale(0.82); }
  24% { transform: scale(1); }
  36% { transform: scale(0.82); }
  48% { transform: scale(1); }
}
@keyframes on-wmz-ring {
  0%, 22% { opacity: 0; transform: translate(-50%, -50%) scale(0.3); }
  30% { opacity: 0.55; transform: translate(-50%, -50%) scale(0.55); }
  50% { opacity: 0; transform: translate(-50%, -50%) scale(1.5); }
  100% { opacity: 0; transform: translate(-50%, -50%) scale(1.5); }
}
@keyframes on-wmz-chip {
  0%, 48% { opacity: 0; transform: translateY(6px) scale(0.95); }
  62% { opacity: 1; transform: translateY(0) scale(1); }
  90% { opacity: 1; transform: translateY(0) scale(1); }
  100% { opacity: 0; transform: translateY(0) scale(1); }
}
.on-wmz-demo {
  position: relative;
  height: 74px;
  border-radius: 10px;
  background: #ffffff;
  border: 1px solid ${EXC.islandBorder};
  overflow: hidden;
}
.on-wmz-cursor {
  position: absolute;
  left: 34px;
  top: 30px;
  font-size: 22px;
  line-height: 1;
  transform-origin: 30% 30%;
  animation: on-wmz-tap 2.8s ease-in-out infinite;
}
.on-wmz-ring {
  position: absolute;
  left: 40px;
  top: 34px;
  width: 26px;
  height: 26px;
  border-radius: 9999px;
  border: 2px solid ${EXC.primary};
  animation: on-wmz-ring 2.8s ease-in-out infinite;
}
.on-wmz-chip {
  position: absolute;
  left: 74px;
  top: 22px;
  padding: 5px 10px;
  border-radius: 7px;
  background: ${EXC.chipBg};
  border: 1px solid ${EXC.chipBorder};
  color: ${EXC.primary};
  font-family: ${fontFamily};
  font-size: 12.5px;
  font-weight: 600;
  animation: on-wmz-chip 2.8s ease-in-out infinite;
}
`;

export function HelpApp() {
  // Hidden by default; the mount effect flips it true on first run, and an inbound
  // OPEN_HELP (the toolbar "?") re-opens it thereafter.
  const [visible, setVisible] = useState(false);
  // Quick 260717-wmz — true ONLY for the first-run auto-open. Gates the optional
  // "Try it now" button and the auto coach-mark so they never appear on a '?'
  // replay (which re-opens with firstRun=false: the callout card shows, but no
  // button and no forced coach-mark).
  const [firstRun, setFirstRun] = useState(false);
  // Quick 260717-wmz — the passthrough nudge phase, independent of the modal's
  // visibility: 'none' (no nudge), 'coach' (floating "double-click anywhere"
  // prompt while the modal is hidden), 'success' (auto-fading confirmation once
  // the real text-created gesture fires).
  const [coachPhase, setCoachPhase] = useState<'none' | 'coach' | 'success'>(
    'none',
  );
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

  // Setup: first-run auto-open + the re-open (OPEN_HELP), text-created, and Escape
  // listeners. One []-deps effect; all listeners removed on cleanup.
  useEffect(() => {
    let cancelled = false;

    // First-run auto-open: if the onboardingSeen flag is falsy, show the guide,
    // mark this as the first run (unlocks the Try-it-now nudge), and tell the
    // content script to make the iframe interactive.
    void browser.storage.local.get('onboardingSeen').then((res) => {
      if (cancelled) return;
      if (!res.onboardingSeen) {
        setFirstRun(true);
        setVisible(true);
        postHelpState(true);
      }
    });

    // Re-open path: the toolbar "?" posts OPEN_HELP to the content script, which
    // forwards it here. Gate on window.parent (WR-02) + the shape guard. A replay
    // is NEVER a first run — clear firstRun so the Try-it-now button/coach-mark
    // stay hidden. TEXT_CREATED (quick 260717-wmz) is the overlay's baseline-diffed
    // detector firing after Try it now: swap the coach-mark to the success state
    // (only while actually coaching, so a stray report can't conjure a toast).
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent) return;
      if (isOpenHelp(event.data)) {
        setFirstRun(false);
        setVisible(true);
        postHelpState(true);
        return;
      }
      if (isTextCreated(event.data)) {
        setCoachPhase((p) => (p === 'coach' ? 'success' : p));
      }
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

  // Quick 260717-wmz — auto-fade the passthrough nudge. 'success' clears after ~2s
  // (a brief confirmation), and an ignored 'coach' clears after a generous fallback
  // (~14s) so the nudge never lingers if the user does nothing. Timer cleared on
  // cleanup / phase change so no stale timeout fires against an unmounted phase.
  useEffect(() => {
    if (coachPhase === 'none') return;
    const ms = coachPhase === 'success' ? 2000 : 14000;
    const t = setTimeout(() => setCoachPhase('none'), ms);
    return () => clearTimeout(t);
  }, [coachPhase]);

  // Dismiss: hide, persist the seen flag (so it never auto-opens again), and tell
  // the content script to return the iframe to passthrough.
  const close = () => {
    setVisible(false);
    void browser.storage.local.set({ onboardingSeen: true });
    postHelpState(false);
  };

  // Quick 260717-wmz — the optional "Try it now" step (first-run only). Hide the
  // modal, enter the coach phase, and persist onboardingSeen=true (engaging the
  // nudge counts as seen, so a reload mid-try won't re-auto-open). Post
  // HELP_STATE{open:false} so the content script returns the help iframe to
  // pointerEvents:'none' (fully passthrough — the double-click reaches the overlay
  // beneath), then post TRY_TEXT so the content script grabs the canvas and arms
  // the overlay's text-created detector. '*' targetOrigin per WR-01.
  const tryItNow = () => {
    setVisible(false);
    setCoachPhase('coach');
    void browser.storage.local.set({ onboardingSeen: true });
    postHelpState(false);
    window.parent.postMessage({ type: TRY_TEXT }, '*');
  };

  // Hidden AND no nudge -> render nothing so the iframe stays transparent and the
  // content script keeps it pointerEvents:'none' (fully passthrough).
  if (!visible && coachPhase === 'none') return null;

  // Hidden but coaching/confirming -> a floating centered nudge with its OWN
  // container pointerEvents:'none' (belt-and-suspenders atop the already-passthrough
  // iframe) and NO dimming backdrop, so the double-click lands on the page/overlay.
  if (!visible) {
    const success = coachPhase === 'success';
    return (
      <div
        role="status"
        aria-live="polite"
        style={{
          position: 'fixed',
          inset: 0,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          paddingTop: '18vh',
          pointerEvents: 'none',
          fontFamily,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: 'min(420px, 92vw)',
            boxSizing: 'border-box',
            padding: '12px 18px',
            borderRadius: 12,
            background: EXC.islandBg,
            color: EXC.textPrimary,
            border: `1px solid ${success ? EXC.primary : EXC.chipBorder}`,
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.18)',
            fontSize: 14,
            fontWeight: 600,
            lineHeight: 1.4,
          }}
        >
          <span aria-hidden="true" style={{ fontSize: 18 }}>
            {success ? '✅' : '🖱️'}
          </span>
          <span>
            {success
              ? "Nice — that's your first note. It's saved for this page."
              : 'Double-click anywhere to add text.'}
          </span>
        </div>
      </div>
    );
  }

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
        background: 'rgba(27, 27, 31, 0.5)',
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
          background: EXC.islandBg,
          color: EXC.textPrimary,
          border: `1px solid ${EXC.islandBorder}`,
          boxShadow: '0 20px 60px rgba(0, 0, 0, 0.28)',
          lineHeight: 1.5,
        }}
      >
        <h1 style={{ margin: '0 0 6px', fontSize: 22, fontWeight: 700 }}>
          Welcome to Overlay Notes
        </h1>
        <p style={{ margin: '0 0 18px', fontSize: 14, color: EXC.textSecondary }}>
          Sketch Excalidraw-style notes over any page. Here is how it works.
        </p>

        {/* Quick 260717-wmz — the double-click callout card, promoted to the top of
            the body: a dashed Excalidraw-violet box with a soft violet wash, an
            emphasized headline, and a looping CSS cursor demo. On first run it also
            offers the optional "Try it now" button. */}
        <style>{DEMO_CSS}</style>
        <div
          style={{
            marginBottom: 18,
            padding: '16px 18px',
            borderRadius: 12,
            background: EXC.chipBg,
            border: `2px dashed ${EXC.chipBorder}`,
          }}
        >
          <div
            style={{
              fontSize: 15.5,
              fontWeight: 700,
              color: EXC.textPrimary,
              marginBottom: 4,
            }}
          >
            ✏️ Double-click anywhere to drop a text note
          </div>
          <div
            style={{ fontSize: 13, color: EXC.textSecondary, marginBottom: 12 }}
          >
            The fastest way to annotate — just double-click an empty spot and start
            typing.
          </div>

          <div className="on-wmz-demo" aria-hidden="true">
            <span className="on-wmz-ring" />
            <span className="on-wmz-cursor">👆</span>
            <span className="on-wmz-chip">Your note…</span>
          </div>

          {firstRun && (
            <button
              type="button"
              onClick={tryItNow}
              style={{
                marginTop: 14,
                padding: '10px 18px',
                borderRadius: 9,
                background: EXC.primary,
                border: `1px solid ${EXC.primary}`,
                color: '#ffffff',
                fontFamily,
                fontSize: 13.5,
                fontWeight: 600,
                lineHeight: 1,
                cursor: 'pointer',
              }}
            >
              Try it now
            </button>
          )}
        </div>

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
            click-through until you <em>grab</em> the canvas. Click the pill (or
            press <kbd style={kbdStyle}>Alt</kbd>+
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
            <strong>Your notes are saved per page.</strong> They autosave and
            reappear when you return to the same URL. Clear a page&rsquo;s notes
            anytime from the toolbar-icon popup.
          </li>
        </ul>

        <p style={{ margin: '18px 0 0', fontSize: 12.5, color: EXC.textMuted }}>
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
              background: EXC.primary,
              border: `1px solid ${EXC.primary}`,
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
  background: '#f1f3f5',
  border: `1px solid ${EXC.islandBorder}`,
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
  fontSize: 12,
  fontWeight: 600,
  whiteSpace: 'nowrap',
};
