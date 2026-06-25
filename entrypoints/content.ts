import { isToggleOverlay, URL_PUSH, type UrlPushMessage } from '@/components/messages';
import { normalizeUrl } from '@/lib/normalizeUrl';

/**
 * Content script: owns the transparent full-page overlay iframe AND host-URL
 * normalization + the URL_PUSH sender (the iframe owns the Dexie DB).
 *
 * The iframe loads `/overlay.html` (a chrome-extension:// web-accessible
 * resource), so it runs in the extension's security context — immune to the
 * host page's CSP / frame-ancestors / X-Frame-Options. This is the isolation
 * substrate the rest of the phase builds on (RESEARCH A3).
 *
 * URL keying (PERSIST-02): the per-page save/restore key MUST be derived from
 * the HOST page's `location`, never the iframe's own `overlay.html` location
 * (which would collide every page onto one key). The iframe cannot read the host
 * location, so the content script is the only correct place to compute it. It
 * `normalizeUrl(location.href)`s the host URL and posts it to the iframe as a
 * URL_PUSH on mount and on every navigation. The `postMessage` targetOrigin is
 * pinned to the extension origin so the key is delivered only to the extension
 * iframe and never leaked to the host page (T-02-02I).
 *
 * Off by default: nothing is mounted on load. The overlay only appears after the
 * first TOGGLE_OVERLAY message (sent by the background on icon click or the
 * keyboard command), and the next TOGGLE_OVERLAY removes it.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'manifest',
  main(ctx) {
    let ui: ReturnType<typeof createIframeUi> | null = null;
    // The live overlay iframe element, captured in onMount so the URL_PUSH
    // sender can reach its contentWindow after mount. Cleared on removal.
    let currentIframe: HTMLIFrameElement | null = null;

    // Compute the normalized HOST-page key and post it to the overlay iframe.
    // targetOrigin is pinned to the extension origin (browser.runtime.getURL('/'))
    // so the key reaches only the extension iframe, never the host page (T-02-02I).
    function sendUrlPush() {
      const win = currentIframe?.contentWindow;
      if (!win) return;
      const normalizedUrl = normalizeUrl(location.href);
      win.postMessage(
        { type: URL_PUSH, normalizedUrl } satisfies UrlPushMessage,
        browser.runtime.getURL('/'),
      );
    }

    function toggle() {
      // Already showing -> remove (off).
      if (ui) {
        ui.remove();
        ui = null;
        currentIframe = null;
        return;
      }

      // Not showing -> inject a full-page transparent fixed iframe (on).
      ui = createIframeUi(ctx, {
        page: '/overlay.html',
        position: 'overlay',
        anchor: 'html',
        onMount: (_wrapper, iframe) => {
          currentIframe = iframe;
          Object.assign(iframe.style, {
            position: 'fixed',
            inset: '0',
            width: '100vw',
            height: '100vh',
            border: '0',
            margin: '0',
            background: 'transparent',
            // Top of the host stacking context so sticky navbars / extreme
            // z-index host elements can't cover it (Pitfall 5).
            zIndex: '2147483647',
            colorScheme: 'normal',
          });
          // Phase 1 is on/off visibility only: when on, the overlay always
          // captures input. The pointerEvents 'auto'/'none' browse-mode toggle
          // is Phase 3 — do NOT build it here.
          iframe.style.pointerEvents = 'auto';

          // Send the initial host-page key so the iframe can load this page's
          // notes immediately after mount (PERSIST-02).
          sendUrlPush();
        },
      });
      ui.mount();
    }

    // V5 input validation (T-01-01): only react to a message that is exactly
    // { type: TOGGLE_OVERLAY }. Ignore any other shape. In Phase 1 only the
    // background sends messages.
    browser.runtime.onMessage.addListener((msg) => {
      if (isToggleOverlay(msg)) toggle();
    });
  },
});
