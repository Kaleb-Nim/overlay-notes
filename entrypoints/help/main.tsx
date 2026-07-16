// Help iframe React entry. This runs inside the THIRD injected iframe's OWN
// document (help.html, a chrome-extension:// WAR mounted by the content script in
// quick 260708-i8q as a full-page fixed box whose pointerEvents the content script
// flips 'auto' only while the guide is open).
//
// Like entrypoints/toolbar/main.tsx, this entry deliberately OMITS:
//  - EXCALIDRAW_ASSET_PATH (no Excalidraw here),
//  - the '@excalidraw/excalidraw/index.css' import (no canvas),
//  - window.focus() at module top (focus is handled INSIDE HelpApp only when the
//    guide actually opens, so an idle/hidden help iframe never steals focus).

import { createRoot } from 'react-dom/client';
import { HelpApp } from '@/components/HelpApp';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('[help] #root not found in help.html');
}

createRoot(rootEl).render(<HelpApp />);
