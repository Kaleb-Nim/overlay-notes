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
 * SPA navigation: `history.pushState`/`replaceState` change the URL but fire NO
 * native event, so a route change inside a single-page app would otherwise leave
 * the iframe keyed to the wrong page (notes leak between views / never restore —
 * RESEARCH Pitfall 3). We detect these by monkeypatching `pushState`/`replaceState`
 * and listening for `popstate`/`hashchange`, re-pushing the freshly normalized key
 * on each change. This deliberately AVOIDS the broad navigation-observer permission
 * (least-privilege, ASVS V1 / ADOPTED DEFAULT A5; T-02-02E). The tradeoff (a
 * hostile page could re-patch history and suppress re-keying) is accepted for v1:
 * impact is limited to that page's own notes failing to re-key, no cross-page leak.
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
    // Tears down the SPA-navigation watcher; installed while the overlay is
    // active, called on removal. Null when no overlay / watcher is installed.
    let stopRouteWatch: (() => void) | null = null;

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

    // Detect host-page route changes that fire no native event. Monkeypatch
    // history.pushState/replaceState so each call runs the original then `cb`,
    // and listen for popstate/hashchange. Returns a teardown that restores the
    // originals and removes the listeners. NO broad navigation-observer
    // permission needed (least-privilege; ADOPTED DEFAULT A5 / T-02-02E).
    function onRouteChange(cb: () => void): () => void {
      const original: Partial<Record<'pushState' | 'replaceState', History[keyof History]>> = {};
      for (const method of ['pushState', 'replaceState'] as const) {
        const orig = history[method];
        original[method] = orig;
        history[method] = function (this: History, ...args: unknown[]) {
          const result = (orig as (...a: unknown[]) => unknown).apply(this, args);
          cb();
          return result;
        } as History[typeof method];
      }
      window.addEventListener('popstate', cb);
      window.addEventListener('hashchange', cb);

      return () => {
        for (const method of ['pushState', 'replaceState'] as const) {
          const orig = original[method];
          if (orig) history[method] = orig as History[typeof method];
        }
        window.removeEventListener('popstate', cb);
        window.removeEventListener('hashchange', cb);
      };
    }

    function toggle() {
      // Already showing -> remove (off).
      if (ui) {
        ui.remove();
        ui = null;
        currentIframe = null;
        stopRouteWatch?.();
        stopRouteWatch = null;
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

          // While the overlay is active, re-push the freshly normalized key on
          // every host route change (full nav, SPA pushState/replaceState,
          // popstate, hashchange) so the iframe re-keys (flush old, load new).
          stopRouteWatch?.();
          stopRouteWatch = onRouteChange(sendUrlPush);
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
