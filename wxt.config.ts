import { defineConfig } from 'wxt';

// See https://wxt.dev/api/config.html
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    // Empty action: a browser-action icon with no popup, so
    // chrome.action.onClicked fires (Pitfall 3 — a popup suppresses onClicked;
    // the popup UI is Phase 4).
    action: {},
    // Least-privilege (V4 / T-01-02): only activeTab. The content script's
    // matches: ['<all_urls>'] covers injection; messaging the active tab needs
    // no broad host permission, no `tabs`/`scripting`.
    permissions: ['activeTab'],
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
    // Font globs are added in plan 02 when Excalidraw assets arrive.
    web_accessible_resources: [
      { resources: ['overlay.html'], matches: ['<all_urls>'] },
    ],
  },
});
