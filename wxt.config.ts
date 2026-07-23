import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Annotate & Study on Any Website | Overlay Notes',
    description:
      'Draw, annotate & handwrite notes on any webpage while you study. Notes pin to the content, save per page, stay 100% local.',
    // Phase 4 adds the popup: the `entrypoints/popup/` directory entrypoint makes
    // WXT auto-inject `action.default_popup` (popup.html) and MERGE it into this
    // `action: {}`, so keep `action: {}` (the merge target). Because a popup
    // SUPPRESSES chrome.action.onClicked (Pitfall 1), background.ts no longer
    // registers an onClicked listener — the popup drives the overlay toggle via
    // TOGGLE_OVERLAY_FROM_POPUP, and the Ctrl/Cmd+Shift+Y command stays the direct
    // toggle path. popup.html is NOT injected into pages, so it is deliberately
    // absent from web_accessible_resources below.
    action: {},
    // Least-privilege (V4 / T-01-02): activeTab for messaging the active tab
    // (the content script's matches: ['<all_urls>'] covers injection; no broad
    // host permission, no `tabs`/`scripting`). `storage` (quick 260705-sna) is
    // required for the persisted `toolbarPosition` setting: chrome.storage.local
    // is the CLAUDE.md-mandated store for tiny settings flags, and without the
    // permission `chrome.storage` is undefined in the extension-page iframes
    // (overlay.html / toolbar.html crash at mount). Note data stays in
    // IndexedDB/Dexie — storage.local holds ONLY small config.
    permissions: ['activeTab', 'storage'],
    commands: {
      'toggle-overlay': {
        suggested_key: {
          default: 'Ctrl+Shift+Y',
          mac: 'Command+Shift+Y',
        },
        description: 'Toggle the Overlay Notes sketch canvas',
      },
    },
    // The injected iframe loads overlay.html as a chrome-extension:// WAR, so it
    // runs in the extension's security context (immune to host CSP). The
    // dynamic-URL flag stays off (default) so the origin is stable and
    // runtime.getURL('/') asset paths stay valid (Pitfall 2 / T-01-04).
    // Self-hosted Excalidraw fonts (public/fonts/<Family>/*.woff2) are exposed so
    // EXCALIDRAW_ASSET_PATH = runtime.getURL('/') resolves ${path}fonts/... from
    // chrome-extension://<id>/ — no CDN fetch, offline + strict-CSP safe (T-02-01).
    // toolbar.html is the SECOND injected chrome-extension:// WAR iframe (the
    // always-interactive mode toggle, mounted by the content script in 03-05).
    // help.html is the THIRD injected WAR iframe (the onboarding/how-to guide,
    // mounted by the content script in quick 260708-i8q). The WAR list is MANUAL,
    // so a new HTML entrypoint does NOT auto-register — each injected iframe page
    // must be listed here or it is blocked at runtime (MODE-01).
    web_accessible_resources: [
      {
        resources: [
          'overlay.html',
          'toolbar.html',
          'help.html',
          'fonts/*',
          '*.woff2',
        ],
        matches: ['<all_urls>'],
      },
    ],
  },
});
