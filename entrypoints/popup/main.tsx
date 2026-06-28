// Popup React entry. This runs inside the action popup's OWN document (opened by
// Chromium when the toolbar icon is clicked — the popup SUPPRESSES
// chrome.action.onClicked, Pitfall 1). It mirrors entrypoints/overlay/main.tsx's
// createRoot mount but deliberately OMITS the Excalidraw-only bits: no
// EXCALIDRAW_ASSET_PATH, no '@excalidraw/excalidraw/index.css' import, no
// window.focus() (the popup is a normal extension document, not a canvas iframe).

import { createRoot } from 'react-dom/client';
import { PopupApp } from '@/components/PopupApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('[popup] #root not found in popup.html');
}

createRoot(rootEl).render(<PopupApp />);
