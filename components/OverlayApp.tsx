import { Excalidraw } from '@excalidraw/excalidraw';

/**
 * Thin wrapper around the full default Excalidraw canvas, rendered into the
 * overlay iframe (see entrypoints/overlay/main.tsx).
 *
 * Phase-1 props only — the entire hand-drawn toolset (pen, rectangle/ellipse/
 * diamond, line, arrow, text, selection/move/resize, eraser/delete, stroke
 * color + width, undo/redo) is Excalidraw's DEFAULT UI, so no UIOptions/
 * canvasActions restriction is passed (that would only hide actions). SKETCH-01
 * + SKETCH-02 are satisfied by the defaults.
 *
 * - handleKeyboardGlobally={false} (the default, set explicitly for intent):
 *   binds key handlers to the component instead of `document`, so tool hotkeys /
 *   Delete / Ctrl+Z stay scoped to the iframe and never leak to the host
 *   (Pitfall 4 / T-02-02).
 * - viewBackgroundColor 'transparent': the host page shows through the canvas.
 *
 * Deliberately NOT here: no persistence/onChange/Dexie (Phase 2) and no
 * pointerEvents browse-mode toggle (Phase 3).
 */
export function OverlayApp() {
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Excalidraw
        handleKeyboardGlobally={false}
        initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
      />
    </div>
  );
}
