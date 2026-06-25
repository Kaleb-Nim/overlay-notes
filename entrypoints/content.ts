import {
  isOverlayReady,
  isToggleOverlay,
  URL_PUSH,
  type UrlPushMessage,
} from '@/components/messages';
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
 * '*' (a pinned extension/host origin is dropped by Chromium for this
 * cross-process extension iframe — see sendUrlPush). Delivery is constrained by
 * the fact that only this content script holds the iframe's contentWindow, and
 * the receiver validates message shape; the residual same-origin-forgery surface
 * only re-keys this page's own canvas (T-02-02, accepted).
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
    // Tears down the OVERLAY_READY handshake listener; installed while the overlay
    // is active, removed on toggle-off. Null when no overlay is mounted.
    let stopReadyListen: (() => void) | null = null;

    // Compute the normalized HOST-page key and post it to the overlay iframe.
    //
    // targetOrigin MUST be '*' here, NOT the extension origin. The overlay iframe
    // is a cross-process, out-of-process extension document (overlay.html, a
    // chrome-extension:// WAR). From this content script's frame, Chromium reports
    // that cross-origin child's recipient origin as the HOST page origin for
    // postMessage targetOrigin matching — NOT the iframe's real extension origin.
    // Empirically (validated via persist-validate.cjs): pinning targetOrigin to
    // `browser.runtime.getURL('/')` makes Chromium DROP the message with
    // "The target origin provided ('chrome-extension://<id>') does not match the
    // recipient window's origin ('https://<host>')", and pinning to
    // `location.origin` is silently dropped too. Only '*' is reliably delivered.
    //
    // This is safe: only THIS content script holds `currentIframe.contentWindow`
    // and posts to it, the iframe runs in the isolated extension origin, and the
    // receiver (components/OverlayApp.tsx) validates message SHAPE via isUrlPush
    // before trusting the key. The residual exposure — a same-origin host-page
    // script forging a URL_PUSH — only re-keys THIS page's own canvas (no
    // cross-page leak, no exfiltration), matching the accepted T-02-02 posture.
    function sendUrlPush() {
      const win = currentIframe?.contentWindow;
      if (!win) return;
      const normalizedUrl = normalizeUrl(location.href);
      win.postMessage(
        { type: URL_PUSH, normalizedUrl } satisfies UrlPushMessage,
        '*',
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
        stopReadyListen?.();
        stopReadyListen = null;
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

          // Answer the iframe's OVERLAY_READY handshake by (re)sending the key.
          // This deterministically closes the iframe-mount race: the onMount
          // sendUrlPush below races the iframe's React app and is usually lost
          // (the app's message listener isn't attached yet), so the page would
          // stay un-keyed and never save/restore. The iframe posts OVERLAY_READY
          // the instant its listener mounts; this listener (installed here, BEFORE
          // the iframe document finishes loading) catches it and pushes the key
          // when the iframe is provably listening. Installed before sendUrlPush so
          // an early READY can never be missed.
          stopReadyListen?.();
          const onReady = (event: MessageEvent) => {
            // Only honor a READY from THIS overlay iframe's window.
            if (event.source !== currentIframe?.contentWindow) return;
            if (!isOverlayReady(event.data)) return;
            sendUrlPush();
          };
          window.addEventListener('message', onReady);
          stopReadyListen = () =>
            window.removeEventListener('message', onReady);

          // Best-effort initial push (covers the case where the iframe was
          // already listening before this handler ran). The handshake above is
          // the reliable path; this is a harmless belt-and-suspenders.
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
