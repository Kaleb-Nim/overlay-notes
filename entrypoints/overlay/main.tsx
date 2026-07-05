// Overlay iframe React entry. This file runs inside the injected
// chrome-extension:// iframe's OWN document (not the host page), so Excalidraw
// mounts into a normal DOM with its stylesheet in THIS iframe's <head> — zero
// host-CSS collisions, full isolation (CLAUDE.md "Critical Decision").

// MUST be the very first executable statement: Excalidraw resolves its font/asset
// URLs at module/first-render time, so the asset path has to be set before any
// Excalidraw import or render runs (Pitfall 1). browser.runtime.getURL('/')
// resolves to "chrome-extension://<id>/"; with the fonts/* + *.woff2
// web_accessible_resources, the loader fetches ${path}fonts/<Family>/... from the
// extension origin — offline- and strict-CSP-safe, never a CDN (T-02-01).
(window as Window & { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH =
  browser.runtime.getURL('/');

import { createRoot } from 'react-dom/client';
import '@excalidraw/excalidraw/index.css';
// Overlay UI-chrome overrides (translucent islands + toolbar-bottom rules).
// MUST come after the Excalidraw stylesheet so the overrides win the cascade.
import './overlay-ui.css';
import { OverlayApp } from '@/components/OverlayApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('[overlay] #root not found in overlay.html');
}

createRoot(rootEl).render(<OverlayApp />);

// Focus the iframe document on mount so the first keystroke (tool hotkeys,
// Delete, Ctrl/Cmd+Z) lands inside Excalidraw rather than the host page
// (RESEARCH Open Question 2 / Pitfall 4). Because the iframe is a separate
// browsing context, once it holds focus its key events never reach the host
// document. handleKeyboardGlobally stays false (default) in OverlayApp so the
// handlers bind to the component, not document.
window.focus();
rootEl.focus?.();
