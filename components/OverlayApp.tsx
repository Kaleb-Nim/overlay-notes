import { useEffect, useRef } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import { isUrlPush } from '@/components/messages';

/**
 * Thin wrapper around the full default Excalidraw canvas, rendered into the
 * overlay iframe (see entrypoints/overlay/main.tsx).
 *
 * Phase-1 props give the entire hand-drawn toolset (pen, rectangle/ellipse/
 * diamond, line, arrow, text, selection/move/resize, eraser/delete, stroke
 * color + width, undo/redo) via Excalidraw's DEFAULT UI, so no UIOptions/
 * canvasActions restriction is passed (that would only hide actions). SKETCH-01
 * + SKETCH-02 are satisfied by the defaults.
 *
 * - handleKeyboardGlobally={false} (the default, set explicitly for intent):
 *   binds key handlers to the component instead of `document`, so tool hotkeys /
 *   Delete / Ctrl+Z stay scoped to the iframe and never leak to the host
 *   (Pitfall 4 / T-02-02).
 * - viewBackgroundColor 'transparent': the host page shows through the canvas.
 *
 * Phase-2 persistence is wired here (this file owns the iframe-side key state):
 * - A validated `URL_PUSH` window-message listener holds the current normalized
 *   page URL (the save/restore key). The iframe — never the service worker —
 *   owns persistence (Chromium 40733525 / PERSIST-05). The autosave + restore
 *   wiring (onChange / db.notes / updateScene) lands on top of this key holder.
 *
 * Deliberately NOT here: the pointerEvents browse-mode toggle (Phase 3).
 */
export function OverlayApp() {
  // The current normalized-URL key (the save/restore key). Initialized to null:
  // until the content script's URL_PUSH arrives the iframe has no page key, so
  // no save/restore may run. Kept in a ref (not state) so the onChange/save
  // callbacks read the latest key synchronously without re-subscribing.
  const currentKeyRef = useRef<string | null>(null);

  // Receive + validate URL_PUSH from the content script. V5 input-validation:
  // gate on BOTH event.origin === the extension origin AND isUrlPush(event.data)
  // before trusting the payload as a DB key — a forged host-page postMessage
  // must not be able to drive save/restore (threat T-02-03S).
  useEffect(() => {
    // getURL('/') yields "chrome-extension://<id>/"; MessageEvent.origin carries
    // no trailing slash ("chrome-extension://<id>"), so compare against the
    // trimmed form.
    const extensionOrigin = browser.runtime.getURL('/').replace(/\/$/, '');

    function onMessage(event: MessageEvent) {
      if (event.origin !== extensionOrigin) return;
      if (!isUrlPush(event.data)) return;

      const nextKey = event.data.normalizedUrl;
      if (nextKey === currentKeyRef.current) return;
      currentKeyRef.current = nextKey;
    }

    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Excalidraw
        handleKeyboardGlobally={false}
        initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
      />
    </div>
  );
}
