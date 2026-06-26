import {
  isOverlayReady,
  isToggleOverlay,
  SCROLL_SYNC,
  SET_MODE,
  URL_PUSH,
  type ScrollSyncMessage,
  type SetModeMessage,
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
 *
 * Phase 3 — scroll anchoring + mode ownership (ANCH-01/02, MODE-01/03): while the
 * overlay is on, the content script ALSO (a) streams the host scroll offset to the
 * iframe as a rAF-coalesced SCROLL_SYNC (passive scroll/resize listeners, one tiny
 * post per frame — this is what keeps host scroll smooth per CLAUDE.md / ANCH-02),
 * and (b) owns the annotate/browse mode: it flips the iframe element's
 * `pointerEvents` ('auto' = annotate captures input / 'none' = browse clicks pass
 * through to the page), posts SET_MODE so the iframe repaints its indicator, and
 * binds a capture-phase Alt+Shift+E hotkey to toggle the mode. Listeners belong
 * here (not the heavy iframe) because only the content script can read host scroll
 * and style the iframe element. All Phase-3 listeners + the pending rAF are torn
 * down in the overlay-off branch so on/off cycles never accumulate them.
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

    // Phase 3 — scroll bridge coalescer handle. Holds the pending
    // requestAnimationFrame id (0 = none scheduled). Cancelled on overlay-off.
    let rafId = 0;
    // Phase 3 — the active annotate/browse mode the content script OWNS.
    // Re-initialized to 'annotate' on every overlay-on (MODE-03).
    let mode: 'annotate' | 'browse' = 'annotate';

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

    // SCROLL BRIDGE (ANCH-01/02): stream the host scroll offset to the iframe as
    // one rAF-coalesced SCROLL_SYNC per frame. `sendScroll` returns early if a
    // frame is already scheduled (coalesce: at most one post/frame on fast
    // scroll), else schedules a rAF that reads ONLY `window.scrollX/scrollY`
    // (read-only — never getBoundingClientRect/offsetTop, which would force a
    // layout reflow every frame and jank the host scroll — RESEARCH Pitfall 2).
    // The offset is sent in raw CSS px with NO device-pixel/zoom-ratio factor
    // applied: page zoom is already baked into CSS-px scroll offsets, so the
    // anchor math is zoom-invariant (RESEARCH Pitfall 3).
    //
    // targetOrigin is '*', NOT `browser.runtime.getURL('/')` — the same WR-01
    // contract Phase 2 established for URL_PUSH (see components/OverlayApp.tsx):
    // Chromium DROPS a pinned extension-origin targetOrigin for this cross-process
    // out-of-process extension iframe (empirically validated via
    // persist-validate.cjs), so '*' is the only value reliably delivered. This is
    // safe: only THIS content script holds `currentIframe.contentWindow`, and the
    // iframe receiver gates on `event.source === window.parent` + the isScrollSync
    // SHAPE guard before trusting the offset (it never gates on event.origin,
    // which would be the host origin and reject every real post).
    function sendScroll() {
      if (rafId) return; // coalesce: one post per frame
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const win = currentIframe?.contentWindow;
        if (!win) return;
        const x = window.scrollX;
        const y = window.scrollY;
        win.postMessage(
          { type: SCROLL_SYNC, x, y } satisfies ScrollSyncMessage,
          '*',
        );
      });
    }

    // Named passive-listener callbacks (stable refs so the overlay-off branch can
    // remove the exact same function objects). Both just request a scroll post.
    function onScroll() {
      sendScroll();
    }
    function onResize() {
      sendScroll();
    }

    // MODE OWNERSHIP (MODE-01/03): assign the new mode, flip the iframe element's
    // pointerEvents (THE click-through switch — 'auto' = annotate captures input,
    // 'none' = browse lets clicks/selection pass through to the host while the
    // drawings stay painted), and post SET_MODE so the iframe repaints its mode
    // indicator. Same '*' targetOrigin / WR-01 contract as sendScroll above.
    function setMode(next: 'annotate' | 'browse') {
      mode = next;
      if (currentIframe) {
        currentIframe.style.pointerEvents = next === 'annotate' ? 'auto' : 'none';
      }
      const win = currentIframe?.contentWindow;
      if (win) {
        win.postMessage(
          { type: SET_MODE, mode: next } satisfies SetModeMessage,
          '*',
        );
      }
    }

    // HOTKEY (MODE-01): capture-phase keydown so we see the combo BEFORE the host
    // page and can stop it from also acting. Chosen combo: Alt+Shift+E (modifier-
    // rich to avoid collisions with host shortcuts on Gmail/Notion etc). We call
    // preventDefault + stopPropagation ONLY on that exact combo; every other key
    // passes through untouched (RESEARCH Pitfall 4). This is the reliable
    // browse->annotate path: when the iframe is pointerEvents:none (browse), keys
    // land on the host document where this capture listener still fires.
    function onModeKeydown(e: KeyboardEvent) {
      if (e.altKey && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        setMode(mode === 'annotate' ? 'browse' : 'annotate');
      }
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
        // Phase 3 teardown: remove the scroll/resize/keydown listeners by their
        // named refs and cancel any pending rAF so on/off cycles never accumulate
        // listeners or leak a scheduled frame (PATTERNS.md listener-teardown gap).
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onModeKeydown, true);
        cancelAnimationFrame(rafId);
        rafId = 0;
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
          // Overlay-on starts in annotate mode: the iframe captures input.
          // Phase 3 owns transitions from here via setMode (pointerEvents flip).
          iframe.style.pointerEvents = 'auto';

          // Phase 3 — scroll bridge + mode setup. Register passive scroll/resize
          // listeners so the host scroll is never blocked (ANCH-02), bind the
          // capture-phase mode hotkey, then prime the initial scroll offset and
          // the initial mode indicator so the iframe paints correctly from mount.
          mode = 'annotate';
          window.addEventListener('scroll', onScroll, { passive: true });
          window.addEventListener('resize', onResize, { passive: true });
          document.addEventListener('keydown', onModeKeydown, true);
          sendScroll();
          setMode('annotate');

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
