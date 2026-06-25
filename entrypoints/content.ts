import { isToggleOverlay } from '@/components/messages';

/**
 * Content script: owns the transparent full-page overlay iframe.
 *
 * The iframe loads `/overlay.html` (a chrome-extension:// web-accessible
 * resource), so it runs in the extension's security context — immune to the
 * host page's CSP / frame-ancestors / X-Frame-Options. This is the isolation
 * substrate the rest of the phase builds on (RESEARCH A3).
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

    function toggle() {
      // Already showing -> remove (off).
      if (ui) {
        ui.remove();
        ui = null;
        return;
      }

      // Not showing -> inject a full-page transparent fixed iframe (on).
      ui = createIframeUi(ctx, {
        page: '/overlay.html',
        position: 'overlay',
        anchor: 'html',
        onMount: (_wrapper, iframe) => {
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
