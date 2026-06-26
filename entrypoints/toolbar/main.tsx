// Toolbar iframe React entry. This runs inside the SEPARATE, always-interactive
// toolbar iframe's OWN document (mounted by the content script in 03-05 as a small
// fixed box with pointerEvents:'auto' in BOTH modes). It is distinct from the
// full-page click-through overlay iframe: the overlay goes pointerEvents:'none' in
// browse mode, so the mode control cannot live there — it lives here.
//
// Unlike entrypoints/overlay/main.tsx, this entry deliberately OMITS:
//  - EXCALIDRAW_ASSET_PATH (no Excalidraw here),
//  - the '@excalidraw/excalidraw/index.css' import (no canvas),
//  - window.focus() / rootEl.focus() (the toolbar must NEVER steal focus from the
//    Excalidraw canvas — stealing focus would re-break the CR-01 repro).

import { createRoot } from 'react-dom/client';
import { ToolbarApp } from '@/components/ToolbarApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('[toolbar] #root not found in toolbar.html');
}

createRoot(rootEl).render(<ToolbarApp />);
