import {
  CLEAR_PAGE,
  isCaptureIntent,
  isClearPage,
  isNotesChanged,
  isOverlayReady,
  isRequestModeToggle,
  isToggleOverlay,
  REPORT_STATE,
  SCROLL_SYNC,
  SET_MODE,
  URL_PUSH,
  type ReportStateMessage,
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
 *
 * Phase 3 gap-closure (CR-01 / MODE-01 / MODE-02): the content script ALSO mounts a
 * SECOND always-interactive toolbar iframe (`/toolbar.html`, compact top-right,
 * `pointerEvents:'auto'` at all times so it is clickable in BOTH modes), forwards an
 * inbound source-validated REQUEST_MODE_TOGGLE from EITHER iframe to `setMode`
 * (closing CR-01 — a keydown inside a focused canvas never reaches the host listener,
 * so the overlay iframe forwards the combo, and the toolbar button posts the same
 * request on click), and fans SET_MODE out to BOTH iframes so the toolbar indicator
 * always reflects the live mode. Both iframes + the unified message listener are torn
 * down together in the overlay-off branch.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'manifest',
  main(ctx) {
    let ui: ReturnType<typeof createIframeUi> | null = null;
    // The live overlay iframe element, captured in onMount so the URL_PUSH
    // sender can reach its contentWindow after mount. Cleared on removal.
    let currentIframe: HTMLIFrameElement | null = null;
    // Phase 3 gap-closure — the SECOND, always-interactive toolbar iframe (the
    // mode toggle). Parallel to `ui` / `currentIframe`: `toolbarUi` is the WXT
    // handle (mount/remove), `toolbarIframe` its live element (for its
    // contentWindow). Both null when the overlay is off.
    let toolbarUi: ReturnType<typeof createIframeUi> | null = null;
    let toolbarIframe: HTMLIFrameElement | null = null;
    // Tears down the SPA-navigation watcher; installed while the overlay is
    // active, called on removal. Null when no overlay / watcher is installed.
    let stopRouteWatch: (() => void) | null = null;
    // Tears down the unified iframe `message` listener (OVERLAY_READY from either
    // iframe + inbound REQUEST_MODE_TOGGLE); installed while the overlay is active,
    // removed on toggle-off. Null when no overlay is mounted.
    let stopIframeMessages: (() => void) | null = null;

    // Phase 3 — scroll bridge coalescer handle. Holds the pending
    // requestAnimationFrame id (0 = none scheduled). Cancelled on overlay-off.
    let rafId = 0;
    // Phase 3 — the active annotate/browse mode the content script OWNS.
    // Re-initialized to 'annotate' on every overlay-on (MODE-03).
    let mode: 'annotate' | 'browse' = 'annotate';
    // Phase 5 — smart-passthrough state (MODE-04). `wantsCapture` is the last
    // CAPTURE_INTENT reported by the overlay iframe (derived from Excalidraw's live
    // appState: a drawing tool / a selection / a mid-interaction => true). It
    // defaults false. `forceCapture` is the latch that kills the two dead-end
    // landmines: it starts true on EVERY annotate-enable (so a fresh overlay is
    // 'auto' and the Excalidraw palette is reachable despite the default
    // Selection+nothing being idle — Pitfall 2), and is released on the first
    // demonstrated engagement (first CAPTURE_INTENT{true}); the toolbar button /
    // Alt+Shift+E re-arm it to re-grab the canvas from idle-passthrough (Pitfall 3).
    let wantsCapture = false;
    let forceCapture = true;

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

    // Phase 4 — report the per-tab snapshot to the service worker (the proactive
    // badge data path, PERSIST-03). Sent over `browser.runtime` (NOT a postMessage
    // to the iframe): the SW folds it into its per-tab Map and sets/clears the
    // badge for THIS tab. `ui != null` is the live overlayOn source (the WXT handle
    // is non-null only while the overlay is mounted); `mode` is the Phase-3
    // content-owned mode. Called on inject (overlay OFF too), on every route change
    // (always-on watcher in main), on every mode change (setMode), and in both
    // toggle branches — the full badge-trigger set. The SW gates on `sender.tab?.id`
    // so a forged REPORT_STATE can only mis-badge the forging tab itself (T-04-01).
    function reportState() {
      void browser.runtime.sendMessage({
        type: REPORT_STATE,
        normalizedUrl: normalizeUrl(location.href),
        overlayOn: ui != null,
        mode,
      } satisfies ReportStateMessage);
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

    // SET_MODE FAN-OUT (D-3, MODE-02): broadcast the active mode to BOTH iframes so
    // the overlay indicator AND the always-interactive toolbar button stay in sync.
    // Same '*' targetOrigin / WR-01 contract as sendScroll (Chromium drops a pinned
    // extension origin for these cross-process iframes). Each contentWindow is
    // null-guarded — a not-yet-mounted iframe simply misses this post and is primed
    // by its OVERLAY_READY handshake instead.
    function postModeToIframes(m: 'annotate' | 'browse', passthrough = false) {
      const msg = { type: SET_MODE, mode: m, passthrough } satisfies SetModeMessage;
      currentIframe?.contentWindow?.postMessage(msg, '*');
      toolbarIframe?.contentWindow?.postMessage(msg, '*');
    }

    // Phase 5 (MODE-04) — compute the EFFECTIVE overlay-iframe pointerEvents from the
    // mode + the smart-passthrough state. Browse ALWAYS wins as 'none' (D2 — browse
    // is unchanged, fully click-through). In annotate, the iframe captures ('auto')
    // iff the latch is armed (forceCapture, covers t=0 + re-grab) OR the overlay has
    // demonstrated engagement (wantsCapture); otherwise it is idle-passthrough ('none').
    function effectivePointerEvents(): 'auto' | 'none' {
      if (mode === 'browse') return 'none';
      return forceCapture || wantsCapture ? 'auto' : 'none';
    }

    // Phase 5 — broadcast the active mode + the annotate sub-state to BOTH iframes so
    // the toolbar's third indicator ("annotate · click-through") is accurate. The
    // passthrough flag is true only when annotate is currently idle-passthrough
    // (effective 'none'); it is meaningless in browse (always false there).
    function broadcastSubState() {
      postModeToIframes(
        mode,
        effectivePointerEvents() === 'none' && mode === 'annotate',
      );
    }

    // Phase 5 — apply the computed effective pointerEvents to the overlay iframe and
    // fan the resulting sub-state out to the toolbar. Idempotent: setting the same
    // pointerEvents is a no-op, so the change-gated CAPTURE_INTENT + this together
    // need no debounce (Pitfall 4). The toolbar iframe's pointerEvents is NEVER
    // touched (it stays 'auto' so the toggle is reachable in every sub-state).
    function applyEffective() {
      if (currentIframe) {
        currentIframe.style.pointerEvents = effectivePointerEvents();
      }
      broadcastSubState();
    }

    // MODE OWNERSHIP (MODE-01/03 + Phase 5 MODE-04): assign the new mode and route
    // the pointerEvents flip + the SET_MODE fan-out through applyEffective(). On
    // entering annotate, RE-ARM the forceCapture latch (and clear the stale reported
    // intent) so a fresh annotate is 'auto' and the Excalidraw palette is reachable
    // even though the default tool is Selection+nothing (Pitfall 2). The toolbar
    // iframe's pointerEvents is NEVER touched here — it stays 'auto' at all times so
    // the toggle is reachable in browse mode and in idle-passthrough too.
    function setMode(next: 'annotate' | 'browse') {
      mode = next;
      if (next === 'annotate') {
        forceCapture = true;
        wantsCapture = false;
      }
      applyEffective();
      // Phase 4 — setMode is the SINGLE choke point for every mode change (inbound
      // REQUEST_MODE_TOGGLE from the toolbar click / the overlay's forwarded
      // Alt+Shift+E, AND the host-capture hotkey), so reporting here updates the
      // popup's read-only mode indicator on EVERY path with one call. `mode` stays
      // 'annotate'/'browse' only — the popup does not model the passthrough sub-state.
      reportState();
    }

    // Phase 5 (MODE-04 / D3 §5) — the OVERLOADED re-grab control. The toolbar button
    // and the host Alt+Shift+E hotkey both route here so a single control always moves
    // the user toward MORE canvas control until grabbed, then releases to browse — with
    // NO dead-end (Pitfall 3, the re-grab landmine). From browse -> annotate (latch
    // re-armed inside setMode). From annotate + idle-passthrough -> force-capture (grab
    // the canvas so the user can click an existing drawing to edit it). From annotate +
    // capturing -> browse (today's behavior).
    function handleToggleRequest() {
      if (mode === 'browse') {
        setMode('annotate');
        return;
      }
      if (effectivePointerEvents() === 'none') {
        // annotate + idle-passthrough -> RE-GRAB the canvas (no dead-end).
        forceCapture = true;
        applyEffective();
        return;
      }
      // annotate + capturing -> switch to browse.
      setMode('browse');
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
        // Phase 5 — route through the overloaded re-grab handler (D3 §5): from
        // idle-passthrough this grabs the canvas instead of switching to browse, so
        // the hotkey is the always-available re-grab affordance even when the overlay
        // iframe is pointerEvents:none (this host-capture listener still fires).
        handleToggleRequest();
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
        // Phase 3 gap-closure: tear the toolbar iframe down IN PARALLEL with the
        // main overlay iframe so on/off cycles leave zero iframes behind.
        toolbarUi?.remove();
        toolbarUi = null;
        toolbarIframe = null;
        stopRouteWatch?.();
        stopRouteWatch = null;
        // Remove the unified iframe message listener (OVERLAY_READY + inbound
        // REQUEST_MODE_TOGGLE) so no leaked listener survives the off cycle.
        stopIframeMessages?.();
        stopIframeMessages = null;
        // Phase 3 teardown: remove the scroll/resize/keydown listeners by their
        // named refs and cancel any pending rAF so on/off cycles never accumulate
        // listeners or leak a scheduled frame (PATTERNS.md listener-teardown gap).
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onModeKeydown, true);
        cancelAnimationFrame(rafId);
        rafId = 0;
        // Phase 5 — reset smart-passthrough state so the next overlay-on starts
        // clean. The on-branch re-arm is covered by onMount's setMode('annotate')
        // (which sets forceCapture=true / wantsCapture=false), but resetting here
        // too keeps the module state consistent while the overlay is off.
        wantsCapture = false;
        forceCapture = true;
        // Phase 4 — overlayOn just became false; report so the SW updates the
        // tab's overlayOn (Trigger 7). Toggling OFF does NOT clear the badge — the
        // badge reflects the DB (saved notes), not the overlay's on/off state.
        reportState();
        return;
      }

      // UNIFIED IFRAME MESSAGE LISTENER (D-2 inbound + readiness). Registered HERE,
      // in the on-branch BEFORE either iframe is mounted, so no early OVERLAY_READY
      // from a fast-loading iframe React app can be missed. It source-validates
      // against BOTH the overlay AND the toolbar iframe's contentWindow (the WR-02
      // posture extended to two iframes), then dispatches:
      //   - OVERLAY_READY (from either iframe): answer with sendUrlPush() (re-key the
      //     overlay; the toolbar ignores URL_PUSH) AND postModeToIframes(mode) to
      //     prime the requesting iframe's indicator with the current mode — race-safe
      //     for a late-mounting toolbar or overlay.
      //   - REQUEST_MODE_TOGGLE (from either iframe): toggle the mode (THE CR-01
      //     receiving end for the overlay's forwarded hotkey AND the toolbar-click
      //     receiving end). The content script owns the mode, so it enacts the flip.
      const onIframeMessage = (event: MessageEvent) => {
        if (
          event.source !== currentIframe?.contentWindow &&
          event.source !== toolbarIframe?.contentWindow
        )
          return;
        if (isOverlayReady(event.data)) {
          sendUrlPush();
          // Phase 5 — prime the requesting iframe with the correct mode AND the
          // current annotate sub-state (broadcastSubState, not the bare
          // postModeToIframes(mode)) so a late-mounting toolbar/overlay shows the
          // right "annotate · click-through" indicator from first paint.
          broadcastSubState();
        } else if (isRequestModeToggle(event.data)) {
          // Phase 5 — the toolbar-click / forwarded-hotkey receiving end routes
          // through the overloaded re-grab handler (D3 §5), same as onModeKeydown.
          handleToggleRequest();
        } else if (
          isCaptureIntent(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Phase 5 (MODE-04) — the smart-passthrough consumer. ONLY the OVERLAY
          // iframe (which owns Excalidraw's appState) emits CAPTURE_INTENT; gate on
          // its contentWindow (mirrors the isNotesChanged overlay-source gate) +
          // isCaptureIntent BEFORE mutating state (T-05-01). Record the reported
          // intent; release the forceCapture latch on the FIRST demonstrated
          // engagement (wantsCapture=true), after which the natural rule governs
          // (idle => passthrough, engaged => capture); then re-apply the effective
          // pointerEvents. No new listener, no new teardown — this rides
          // onIframeMessage.
          wantsCapture = event.data.wantsCapture;
          if (wantsCapture && forceCapture) forceCapture = false;
          applyEffective();
        } else if (
          isNotesChanged(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Phase 4 — only the OVERLAY iframe (which owns the DB) emits
          // NOTES_CHANGED on the notes 0<->>0 boundary; the toolbar never does.
          // Require the overlay source explicitly, then relay to the SW so it
          // re-asserts the badge for this tab.
          void browser.runtime.sendMessage(event.data);
        }
      };
      stopIframeMessages?.();
      window.addEventListener('message', onIframeMessage);
      stopIframeMessages = () =>
        window.removeEventListener('message', onIframeMessage);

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

          // Best-effort initial push (covers the case where the iframe was
          // already listening before this handler ran). The unified OVERLAY_READY
          // handshake above is the reliable path; this is belt-and-suspenders.
          sendUrlPush();

          // While the overlay is active, re-push the freshly normalized key on
          // every host route change (full nav, SPA pushState/replaceState,
          // popstate, hashchange) so the iframe re-keys (flush old, load new).
          stopRouteWatch?.();
          stopRouteWatch = onRouteChange(sendUrlPush);
        },
      });
      ui.mount();

      // SECOND TOOLBAR IFRAME (D-3, MODE-01). Created/appended AFTER the main
      // overlay iframe so it stacks ABOVE it at the shared max z-index (DOM order
      // breaks z-index ties — ORDERING REQUIREMENT: keep this mount after ui.mount).
      // It is a small fixed box in the top-right whose `pointerEvents` is set to
      // 'auto' ONCE here and NEVER toggled by setMode — that is what makes the mode
      // toggle clickable in BOTH annotate and browse modes (the overlay iframe goes
      // pointerEvents:'none' in browse, but this one never does).
      toolbarUi = createIframeUi(ctx, {
        page: '/toolbar.html',
        position: 'overlay',
        anchor: 'html',
        onMount: (_wrapper, iframe) => {
          toolbarIframe = iframe;
          Object.assign(iframe.style, {
            position: 'fixed',
            top: '12px',
            right: '12px',
            // Phase 5 (O6) — widened from 190px to fit the ⌥⇧E hint + the
            // "click-through" sub-state label rendered by the toolbar in Plan 05-02.
            width: '250px',
            height: '46px',
            border: '0',
            margin: '0',
            background: 'transparent',
            zIndex: '2147483647',
            colorScheme: 'normal',
            // Set ONCE — never toggled by setMode (reachable in both modes).
            pointerEvents: 'auto',
          });
        },
      });
      toolbarUi.mount();

      // Phase 4 — overlayOn just became true; report so the SW updates the tab's
      // overlayOn (it routes a live CLEAR_PAGE to the iframe rather than deleting
      // directly while the overlay is open).
      reportState();
    }

    // V5 input validation (T-01-01): react only to known SW->content message
    // shapes. TOGGLE_OVERLAY mounts/removes the overlay; CLEAR_PAGE (Phase 4) is
    // forwarded to the OVERLAY iframe when the overlay is live so the iframe does
    // the race-safe scene-clear + record delete (it owns the Dexie scene/DB). The
    // CLEAR_PAGE post targets ONLY `currentIframe` — NEVER `toolbarIframe`, which
    // is mode-only with no scene/DB (a CLEAR_PAGE there would silently no-op and
    // leave the record undeleted). Same '*' targetOrigin / WR-01 contract as
    // sendUrlPush. When the overlay is OFF the SW deletes the record directly, so
    // this leg only ever fires with a live overlay iframe.
    browser.runtime.onMessage.addListener((msg) => {
      if (isToggleOverlay(msg)) {
        toggle();
        return;
      }
      if (isClearPage(msg)) {
        currentIframe?.contentWindow?.postMessage({ type: CLEAR_PAGE }, '*');
      }
    });

    // Phase 4 — ALWAYS-ON per-tab state reporting (PERSIST-03). Report the host
    // URL on inject (overlay OFF too) and install a route watcher that re-reports
    // on every navigation, so the SW badge reflects this page's saved notes even
    // before the overlay is ever opened. This watcher is INSTALLED IN main()
    // INDEPENDENTLY of the overlay/toolbar lifecycle (which only exists while the
    // overlay is on) and stays installed for the content script's lifetime — it is
    // the badge driver, distinct from the overlay-on-only onRouteChange(sendUrlPush)
    // re-key watcher.
    reportState();
    onRouteChange(reportState);
  },
});
