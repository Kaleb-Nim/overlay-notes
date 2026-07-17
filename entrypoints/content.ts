import {
  CAPTURE_STATE,
  CLEAR_PAGE,
  FORCE_IDLE,
  isCaptureIntent,
  isClearPage,
  isElementBounds,
  isGrabToggle,
  isHelpState,
  isNotesChanged,
  isOpenHelp,
  isOverlayReady,
  isReleaseGrab,
  isTextCreated,
  isToggleOverlay,
  isTryText,
  isUiHover,
  isUiRects,
  isWheelForward,
  CREATE_TEXT,
  OPEN_HELP,
  REPORT_STATE,
  SCROLL_SYNC,
  SELECT_ELEMENT,
  TEXT_CREATED,
  TOOL_HOTKEY,
  TRY_TEXT,
  URL_PUSH,
  type CaptureStateMessage,
  type CreateTextMessage,
  type ForceIdleMessage,
  type ReportStateMessage,
  type ScrollSyncMessage,
  type SelectElementMessage,
  type ToolHotkeyMessage,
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
 * Phase 6 — single always-on click-through machine (MODE-06 / D2 / D3). The
 * annotate/browse mode matrix is gone. The content script owns the overlay iframe
 * element's `pointerEvents` and DERIVES whether it should capture pointer input
 * from two boolean inputs (RESEARCH Pattern 2, "change the INPUTS not the output"):
 *   - `wantsCapture` — the last CAPTURE_INTENT the overlay iframe derived from
 *     Excalidraw's live appState (a drawing tool armed / a selection / a
 *     mid-interaction => true).
 *   - `grabLatch` — a one-shot latch set by the pill/hotkey GRAB_TOGGLE or by a
 *     double-click landing on an existing drawing, and cleared on the first real
 *     engagement (CAPTURE_INTENT{true}), on RELEASE_GRAB, or on a pill/hotkey
 *     release.
 * The overlay iframe captures (`pointerEvents:'auto'`) iff `capturing()` =
 * `wantsCapture || grabLatch`; otherwise it is click-through (`'none'`). A fresh
 * overlay mounts click-through immediately (D2). The content script never OVERRIDES
 * the derived signal — to release a grab while a tool is armed it posts FORCE_IDLE
 * so the iframe resets the tool to Selection and clears the selection, dropping
 * `wantsCapture` at its source (Pitfall 5).
 *
 * Two iframes: the overlay (Excalidraw) and a small always-interactive toolbar pill
 * (`/toolbar.html`, `pointerEvents:'auto'` at all times so it is clickable whether
 * the overlay is capturing or click-through). The content script posts CAPTURE_STATE
 * to the toolbar so its pill repaints, forwards inbound GRAB_TOGGLE from EITHER iframe
 * to `handleGrabToggle`, and binds a capture-phase Alt+Shift+E hotkey. All listeners +
 * the pending rAF are torn down in the overlay-off branch so on/off cycles never
 * accumulate them.
 *
 * Phase 3 scroll bridge (ANCH-01/02) is unchanged: the content script streams the
 * host scroll offset to the overlay iframe as a rAF-coalesced SCROLL_SYNC (passive
 * scroll/resize listeners, one tiny post per frame) so sketches stay glued to the
 * page. Listeners belong here (not the heavy iframe) because only the content script
 * can read host scroll and style the iframe element.
 */
export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'manifest',
  main(ctx) {
    let ui: ReturnType<typeof createIframeUi> | null = null;
    // The live overlay iframe element, captured in onMount so the URL_PUSH
    // sender can reach its contentWindow after mount. Cleared on removal.
    let currentIframe: HTMLIFrameElement | null = null;
    // The SECOND, always-interactive toolbar iframe (the grab/release pill).
    // Parallel to `ui` / `currentIframe`: `toolbarUi` is the WXT handle
    // (mount/remove), `toolbarIframe` its live element (for its contentWindow).
    // Both null when the overlay is off.
    let toolbarUi: ReturnType<typeof createIframeUi> | null = null;
    let toolbarIframe: HTMLIFrameElement | null = null;
    // Quick 260708-i8q — the THIRD iframe: the onboarding/how-to guide
    // (help.html). Parallel to `toolbarUi` / `toolbarIframe`. Mounted LAST (so it
    // stacks above overlay+toolbar when open) with pointerEvents:'none' (fully
    // passthrough while the guide is hidden); the content script flips it to
    // 'auto' only while the guide reports itself open (HELP_STATE). Both null when
    // the overlay is off.
    let helpUi: ReturnType<typeof createIframeUi> | null = null;
    let helpIframe: HTMLIFrameElement | null = null;
    // Tears down the SPA-navigation watcher; installed while the overlay is
    // active, called on removal. Null when no overlay / watcher is installed.
    let stopRouteWatch: (() => void) | null = null;
    // Tears down the unified iframe `message` listener (OVERLAY_READY from either
    // iframe + inbound GRAB_TOGGLE / RELEASE_GRAB / CAPTURE_INTENT / NOTES_CHANGED);
    // installed while the overlay is active, removed on toggle-off. Null when no
    // overlay is mounted.
    let stopIframeMessages: (() => void) | null = null;

    // Phase 3 — scroll bridge coalescer handle. Holds the pending
    // requestAnimationFrame id (0 = none scheduled). Cancelled on overlay-off.
    let rafId = 0;

    // Phase 6 — the two derived-capture inputs (RESEARCH Pattern 2).
    // `wantsCapture` is the last CAPTURE_INTENT the overlay iframe reported
    // (derived from Excalidraw's appState). `grabLatch` is the one-shot grab
    // latch (pill/hotkey/dblclick sets it; first real engagement / RELEASE_GRAB /
    // release clears it). The overlay iframe captures iff either is true.
    let wantsCapture = false;
    let grabLatch = false;

    // Derived capture signal — the SINGLE source of truth for the overlay
    // iframe's pointerEvents. Never overridden by a content-side flag; to release
    // we change the INPUTS (clear grabLatch, and FORCE_IDLE the tool so the iframe
    // re-derives wantsCapture=false).
    const capturing = () => wantsCapture || grabLatch;

    // Phase 6 (D1b) — WHEEL FORWARDING accumulator. While the overlay is
    // capturing, the iframe intercepts wheel events (so Excalidraw doesn't
    // pan/zoom the canvas off the page) and forwards raw pixel deltas as
    // WHEEL_FORWARD; the content script accumulates them and enacts ONE
    // `window.scrollBy` per animation frame (rAF-coalesced, mirroring sendScroll
    // but ACCUMULATING deltas since wheel deltas are cumulative, not absolute).
    // The host scroll then loops back through sendScroll -> SCROLL_SYNC so
    // drawings track. `wheelRafId` is the pending frame id (0 = none scheduled).
    let wheelAccX = 0;
    let wheelAccY = 0;
    let wheelRafId = 0;

    // Phase 6 (D3 §3) — the element-bounds cache for the dblclick hit-test. The
    // overlay iframe (the only context that sees Excalidraw's elements) pushes
    // each non-deleted element's document-space AABB as ELEMENT_BOUNDS on every
    // scene change; the content script caches it here. Element x/y are document
    // coords (the viewport lock pins scene origin to document origin), so the
    // dblclick hit-test compares directly against page-space click coords. The
    // array-length cap (ELEMENT_BOUNDS_MAX) is enforced by isElementBounds.
    let boundsCache: Array<{ id: string; x: number; y: number; w: number; h: number }> = [];

    // Symmetric slop (px, in document space) applied to every side of a cached
    // element's AABB in the dblclick hit-test, so a near-miss on a thin stroke
    // still grabs it.
    const HIT_PAD = 6;

    // Quick 260705-sna — the THIRD pointer-events input: UI-chrome hover. While
    // the overlay is click-through, its Excalidraw toolbar is visible but
    // unclickable (the iframe is pointerEvents:'none'), so clicking a tool
    // actually clicked the host page beneath — THE reported bug. Fix: the
    // overlay iframe pushes the viewport rects of its UI chrome (UI_RECTS,
    // client coords — the iframe is full-viewport fixed inset:0, so they map
    // 1:1 onto host client coords); a host pointermove hit-test flips
    // `hoverUI=true` when the pointer enters a rect, which widens the
    // pointerEvents expression to 'auto' so the next click lands on the
    // toolbar. Once the iframe is 'auto' the host stops receiving pointermove —
    // the EXIT path is the overlay's own leave-detection (UI_HOVER{false}).
    // `hoverUI` NEVER feeds the CAPTURE_STATE broadcast (a mere hover must not
    // repaint the pill to "Annotate") and never touches the derived-capture
    // model (wantsCapture/grabLatch semantics unchanged).
    let hoverUI = false;
    let uiRects: Array<{ x: number; y: number; w: number; h: number }> = [];

    // Symmetric slop (px, viewport space) around each cached UI-chrome rect in
    // the hover hit-test, so the flip happens just before the pointer visually
    // reaches the chrome edge (no dead sliver at the border).
    const UI_HOVER_PAD = 4;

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
    // is non-null only while the overlay is mounted). Called on inject (overlay OFF
    // too), on every route change (always-on watcher in main), and in both toggle
    // branches — the full badge-trigger set. The SW gates on `sender.tab?.id` so a
    // forged REPORT_STATE can only mis-badge the forging tab itself (T-04-01).
    //
    // Phase 6 (D2) — the `mode` field is gone from the payload (single-mode model).
    function reportState() {
      void browser.runtime.sendMessage({
        type: REPORT_STATE,
        normalizedUrl: normalizeUrl(location.href),
        overlayOn: ui != null,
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

    // Phase 6 (D2/D3) — apply the DERIVED capture signal to the overlay iframe and
    // broadcast it to the toolbar. Sets the overlay iframe's `pointerEvents` to
    // 'auto' iff `capturing()`, else 'none', and posts CAPTURE_STATE{capturing} so
    // the toolbar repaints its 2-state pill. Idempotent (setting the same
    // pointerEvents is a no-op), so the change-gated CAPTURE_INTENT + this need no
    // debounce. The toolbar iframe's own `pointerEvents` is NEVER touched here — it
    // stays 'auto' so the pill is reachable whether the overlay captures or not.
    function applyCapture() {
      if (currentIframe) {
        // Quick 260705-sna — `hoverUI` is a PARALLEL widening input: the iframe
        // is interactive while capturing OR while the pointer hovers Excalidraw
        // UI chrome. It deliberately does NOT feed CAPTURE_STATE below — a mere
        // hover must never repaint the toolbar pill to "Annotate".
        currentIframe.style.pointerEvents =
          capturing() || hoverUI ? 'auto' : 'none';
      }
      toolbarIframe?.contentWindow?.postMessage(
        { type: CAPTURE_STATE, capturing: capturing() } satisfies CaptureStateMessage,
        '*',
      );
    }

    // Phase 6 (D3 §5) — the 2-way grab/release handler. The toolbar pill and the
    // host Alt+Shift+E hotkey both route here. If the overlay is currently
    // capturing, RELEASE: clear the grab latch, and if a tool is still armed
    // (wantsCapture true) also post FORCE_IDLE so the iframe resets to Selection +
    // clears the selection, dropping the derived signal AT ITS SOURCE (never a
    // content-side override flag — Pitfall 5). Otherwise GRAB: set the one-shot
    // latch. Then re-apply the derived capture.
    function handleGrabToggle() {
      if (capturing()) {
        grabLatch = false;
        if (wantsCapture) {
          currentIframe?.contentWindow?.postMessage(
            { type: FORCE_IDLE } satisfies ForceIdleMessage,
            '*',
          );
        }
      } else {
        grabLatch = true;
      }
      applyCapture();
      // Phase 6 (fix-cycle 3) — release the toolbar's keyboard focus. A pill CLICK
      // gives the toolbar <button> DOM focus, so `document.activeElement` becomes the
      // TOOLBAR iframe — a THIRD keyboard-focus context that neither the host-document
      // tool-hotkey forwarder (fires only on host focus) NOR Excalidraw (handles keys
      // only when the OVERLAY iframe has focus) covers. Left there, every subsequent
      // tool hotkey the user presses lands in the toolbar iframe and is silently
      // dropped — the UAT-reported "after I click, the hotkey doesn't work". Blurring
      // the toolbar iframe returns focus to the host document, where `onToolHotkey`
      // then fires and forwards the key. The guard scopes the blur to the pill-click
      // path only: a GRAB_TOGGLE forwarded from the OVERLAY iframe (Alt+Shift+E in the
      // canvas) or the host-document Alt+Shift+E leaves `activeElement` elsewhere, so
      // we never yank focus off the canvas mid-annotate.
      if (toolbarIframe && document.activeElement === toolbarIframe) {
        toolbarIframe.blur();
      }
    }

    // Phase 6 (fix-cycle 2) — the verified @excalidraw/excalidraw 0.18.1 single-key
    // tool-hotkey map (read from the installed bundle's SHAPES array `Mm` + the KEYS
    // object). Each entry is a REAL Excalidraw tool hotkey; the resolved value is the
    // ToolType passed to `setActiveTool`. Letters are case-sensitive lowercase exactly as
    // Excalidraw matches them (so a Shift-held key produces an uppercase `event.key` that
    // simply misses this map — no explicit Shift guard needed, and Shift-combos are never
    // hijacked). Numeric keys 1-8,0 mirror Excalidraw's numericKey bindings. Image (`9`)
    // is deliberately OMITTED: it has no letter key in Excalidraw either, and arming it
    // opens a file-picker dialog — undesirable from a stray host keystroke.
    const TOOL_HOTKEYS: Record<string, string> = {
      v: 'selection', '1': 'selection',
      r: 'rectangle', '2': 'rectangle',
      d: 'diamond', '3': 'diamond',
      o: 'ellipse', '4': 'ellipse',
      a: 'arrow', '5': 'arrow',
      l: 'line', '6': 'line',
      p: 'freedraw', x: 'freedraw', '7': 'freedraw',
      t: 'text', '8': 'text',
      e: 'eraser', '0': 'eraser',
    };

    // True when the keydown target is a host editable field, so the tool-hotkey forwarder
    // must NOT hijack the key (the user is typing into the page, not drawing). Covers the
    // native form fields plus any contenteditable / isContentEditable host element.
    function isEditableTarget(target: EventTarget | null): boolean {
      const el = target instanceof Element ? target : null;
      if (!el) return false;
      if (
        el.closest(
          'input, textarea, select, [contenteditable]:not([contenteditable="false"])',
        )
      ) {
        return true;
      }
      return el instanceof HTMLElement && el.isContentEditable;
    }

    // Phase 6 (fix-cycle 2 / fix-cycle 4) — capture-phase tool-hotkey forwarder (the "idle
    // hotkeys dead" + "hotkeys dead after clicking annotate" fix). This is a HOST-document
    // capture-phase keydown listener, so it fires ONLY when the HOST document has keyboard
    // focus. That single fact is the load-bearing invariant that makes forwarding always
    // correct:
    //
    //   FOCUS INVARIANT — a keydown is delivered to exactly one focused document. If the
    //   overlay iframe has keyboard focus, its keydowns go to the iframe and the HOST
    //   document never sees them, so this listener does NOT fire and Excalidraw handles the
    //   key natively. Conversely, if this listener fires AT ALL, the overlay iframe does
    //   NOT have keyboard focus — so forwarding the key to it is ALWAYS correct and can
    //   never double-handle (the two paths are mutually exclusive by construction).
    //
    // fix-cycle 4 removed the previous `!capturing()` gate, which was the bug: after a pill
    // GRAB the overlay is capturing (`grabLatch` → `pointerEvents:'auto'`) but keyboard focus
    // is on the HOST document (the fix-cycle-3 pill blur, or a host-hotkey/dblclick grab, all
    // leave focus off the canvas), and the overlay iframe has NOT been focused yet. The old
    // gate skipped this exact state, so the key hit the host, was dropped by the forwarder,
    // and never reached Excalidraw (iframe unfocused) — the reported dead zone. Forwarding
    // regardless of capture is safe by the invariant above, and the TOOL_HOTKEY enactor then
    // focuses the canvas so SUBSEQUENT keys are native. This uniformly covers every
    // capture-engaging path that leaves host focus (pill grab, Alt+Shift+E host grab, dblclick
    // re-grab), not just the idle case.
    //
    // Still gated on: the overlay is mounted (`ui != null`); no ctrl/meta/alt modifier is held
    // (those are host/browser shortcuts, never bare tool hotkeys); and the target is not a host
    // editable field. On a real tool-hotkey match we preventDefault + stopPropagation so a
    // host-page single-key shortcut can't ALSO fire, then post TOOL_HOTKEY. We do NOT set
    // grabLatch here: for a drawing tool the iframe's onChange re-derives `wantsCapture=true`
    // and engages capture; for `selection`/`v` the overlay correctly stays click-through.
    function onToolHotkey(e: KeyboardEvent) {
      if (!ui) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isEditableTarget(e.target)) return;
      const tool = TOOL_HOTKEYS[e.key];
      if (!tool) return;
      e.preventDefault();
      e.stopPropagation();
      currentIframe?.contentWindow?.postMessage(
        { type: TOOL_HOTKEY, tool } satisfies ToolHotkeyMessage,
        '*',
      );
    }

    // True when a dblclick target is INTERACTIVE host content that a double-click should
    // reach untouched (navigate a link, activate a button, edit a field). Broader than
    // `isEditableTarget`: a dblclick on a link/button must pass through so the page's own
    // behavior runs, per the accepted click-through caveat (D3). Used by the dblclick
    // miss-branch to decide between "create text" and "leave the host alone".
    function isInteractiveTarget(target: EventTarget | null): boolean {
      const el = target instanceof Element ? target : null;
      if (!el) return false;
      if (
        el.closest(
          'a, button, input, textarea, select, [contenteditable]:not([contenteditable="false"]), summary, label, [role="button"], [role="link"], [role="textbox"], [role="menuitem"]',
        )
      ) {
        return true;
      }
      return el instanceof HTMLElement && el.isContentEditable;
    }

    // HOTKEY (MODE-01): capture-phase keydown so we see the combo BEFORE the host
    // page and can stop it from also acting. Chosen combo: Alt+Shift+E (modifier-
    // rich to avoid collisions with host shortcuts on Gmail/Notion etc). We call
    // preventDefault + stopPropagation ONLY on that exact combo; every other key
    // passes through untouched (RESEARCH Pitfall 4). When the overlay iframe is
    // pointerEvents:none (click-through), keys land on the host document where this
    // capture listener still fires — so this is the always-available grab/release
    // affordance.
    function onModeKeydown(e: KeyboardEvent) {
      if (e.altKey && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        handleGrabToggle();
      }
    }

    // Phase 6 (D3 §3) — capture-phase dblclick-to-grab on the HOST document. When
    // the overlay is click-through, a double-click reaches the host page (the
    // overlay iframe is pointerEvents:'none'); if it lands inside a cached drawing's
    // bounds we GRAB the canvas and select that element so an existing drawing can
    // always be re-edited with no dead-end (SC3). Returns early when already
    // capturing (the overlay iframe would have received the event itself). Coords
    // are converted client->document (add scrollX/scrollY) to match the cached
    // document-space bounds. We deliberately do NOT preventDefault/stopPropagation
    // (the accepted D3 caveat — the first click of the double-click still reaches
    // the page; a hostile synthesized dblclick can at worst self-grab THIS page's
    // own overlay, view-state only — T-06-05, accepted).
    function onDblClick(e: MouseEvent) {
      if (capturing()) return;
      const docX = e.clientX + window.scrollX;
      const docY = e.clientY + window.scrollY;
      const hit = boundsCache.find(
        (b) =>
          docX >= b.x - HIT_PAD &&
          docX <= b.x + b.w + HIT_PAD &&
          docY >= b.y - HIT_PAD &&
          docY <= b.y + b.h + HIT_PAD,
      );
      if (!hit) {
        // Phase 6 (fix-cycle 2) — MISS branch: an empty-area dblclick creates text (native
        // Excalidraw behavior). Only when the dblclick did NOT land on interactive host
        // content (a link/button/field must keep its own double-click behavior — the
        // accepted click-through caveat). Grab (same latch path as the hit branch) and ask
        // the iframe to open a text editor at the CLIENT (viewport) coords: the overlay
        // iframe is a full-viewport `fixed inset:0` element, so client coords map 1:1 into
        // its canvas (no document-space conversion — unlike the hit-test above, which
        // compares against document-space bounds).
        if (isInteractiveTarget(e.target)) return;
        grabLatch = true;
        applyCapture();
        currentIframe?.contentWindow?.postMessage(
          { type: CREATE_TEXT, x: e.clientX, y: e.clientY } satisfies CreateTextMessage,
          '*',
        );
        return;
      }
      grabLatch = true;
      applyCapture();
      currentIframe?.contentWindow?.postMessage(
        { type: SELECT_ELEMENT, id: hit.id } satisfies SelectElementMessage,
        '*',
      );
    }

    // Quick 260705-sna — host pointermove hover hit-test (the ENTER half of the
    // UI-chrome click-routing fix). While the overlay is click-through, the host
    // still receives pointermove; hit-test the pointer against the cached
    // UI_RECTS (viewport coords, ~4px pad) and flip `hoverUI` on entry so the
    // iframe goes 'auto' and the toolbar becomes clickable. Passive + a simple
    // bounds loop over a <=UI_RECTS_MAX array — no layout reads in this path
    // (T-Q-02). NOTE: once the iframe is 'auto' the host stops receiving
    // pointermove, so the EXIT path is the overlay's UI_HOVER{overUI:false}
    // leave-detection, never this listener.
    function onHostPointerMove(e: PointerEvent) {
      if (!ui) return;
      if (capturing()) return; // iframe already interactive
      if (hoverUI) return; // already flipped; exit is UI_HOVER{false}
      const x = e.clientX;
      const y = e.clientY;
      const hit = uiRects.some(
        (r) =>
          x >= r.x - UI_HOVER_PAD &&
          x <= r.x + r.w + UI_HOVER_PAD &&
          y >= r.y - UI_HOVER_PAD &&
          y <= r.y + r.h + UI_HOVER_PAD,
      );
      if (hit) {
        hoverUI = true;
        applyCapture();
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
        // Tear the toolbar iframe down IN PARALLEL with the main overlay iframe so
        // on/off cycles leave zero iframes behind.
        toolbarUi?.remove();
        toolbarUi = null;
        toolbarIframe = null;
        // Quick 260708-i8q — tear the help iframe down alongside the overlay +
        // toolbar so on/off cycles leave zero iframes behind.
        helpUi?.remove();
        helpUi = null;
        helpIframe = null;
        stopRouteWatch?.();
        stopRouteWatch = null;
        // Remove the unified iframe message listener (OVERLAY_READY + inbound
        // GRAB_TOGGLE / RELEASE_GRAB / CAPTURE_INTENT) so no leaked listener
        // survives the off cycle.
        stopIframeMessages?.();
        stopIframeMessages = null;
        // Phase 3 teardown: remove the scroll/resize/keydown listeners by their
        // named refs and cancel any pending rAF so on/off cycles never accumulate
        // listeners or leak a scheduled frame (PATTERNS.md listener-teardown gap).
        window.removeEventListener('scroll', onScroll);
        window.removeEventListener('resize', onResize);
        document.removeEventListener('keydown', onModeKeydown, true);
        // Phase 6 (fix-cycle 2) — remove the tool-hotkey forwarder so no leaked
        // capture-phase keydown listener survives an on/off cycle.
        document.removeEventListener('keydown', onToolHotkey, true);
        // Phase 6 (D3 §3 / D1b) — tear down the dblclick hit-test listener and the
        // wheel-forward accumulator so no listener/rAF leaks across on/off cycles.
        document.removeEventListener('dblclick', onDblClick, true);
        // Quick 260705-sna — tear down the hover hit-test listener (matching
        // capture flag) and reset its state so the next overlay-on starts clean.
        document.removeEventListener('pointermove', onHostPointerMove, true);
        hoverUI = false;
        uiRects = [];
        cancelAnimationFrame(wheelRafId);
        wheelRafId = 0;
        wheelAccX = 0;
        wheelAccY = 0;
        boundsCache = [];
        cancelAnimationFrame(rafId);
        rafId = 0;
        // Phase 6 — reset the derived-capture inputs so the next overlay-on starts
        // clean (a fresh overlay is click-through: both false => capturing() false).
        wantsCapture = false;
        grabLatch = false;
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
      //     overlay; the toolbar ignores URL_PUSH) AND applyCapture() so a late-
      //     mounting toolbar/overlay gets the current derived capture state.
      //   - GRAB_TOGGLE (from either iframe): route to handleGrabToggle (THE
      //     receiving end for the overlay's forwarded hotkey AND the toolbar-pill
      //     click). The content script owns capture, so it enacts the grab/release.
      //   - RELEASE_GRAB (overlay iframe only): clear the grab latch + re-derive.
      //   - CAPTURE_INTENT (overlay iframe only): record wantsCapture + spend the
      //     one-shot latch on first real engagement.
      //   - NOTES_CHANGED (overlay iframe only): relay to the SW for the badge.
      const onIframeMessage = (event: MessageEvent) => {
        if (
          event.source !== currentIframe?.contentWindow &&
          event.source !== toolbarIframe?.contentWindow &&
          event.source !== helpIframe?.contentWindow
        )
          return;
        if (isOverlayReady(event.data)) {
          sendUrlPush();
          // Prime the requesting iframe with the current derived capture state so a
          // late-mounting toolbar/overlay shows the right pill from first paint.
          applyCapture();
        } else if (isGrabToggle(event.data)) {
          // The toolbar-pill click / forwarded-hotkey receiving end (from EITHER
          // iframe) routes through the 2-way grab/release handler.
          handleGrabToggle();
        } else if (
          isReleaseGrab(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Escape-when-idle in the overlay: an idempotent "ensure released" — clear
          // the latch and re-derive (only the overlay iframe emits it).
          grabLatch = false;
          applyCapture();
        } else if (
          isCaptureIntent(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // The derived-capture consumer. ONLY the OVERLAY iframe (which owns
          // Excalidraw's appState) emits CAPTURE_INTENT; gate on its contentWindow
          // (mirrors the isNotesChanged overlay-source gate) + isCaptureIntent
          // BEFORE mutating state (T-05-01). Record the reported intent; spend the
          // one-shot grab latch on the FIRST real engagement (wantsCapture===true
          // while grabLatch is set — this is D3's "cleared by the first empty-canvas
          // click", since an empty click pulses true-then-false); then re-derive.
          wantsCapture = event.data.wantsCapture;
          if (wantsCapture && grabLatch) grabLatch = false;
          applyCapture();
        } else if (
          isNotesChanged(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Phase 4 — only the OVERLAY iframe (which owns the DB) emits
          // NOTES_CHANGED on the notes 0<->>0 boundary; the toolbar never does.
          // Require the overlay source explicitly, then relay to the SW so it
          // re-asserts the badge for this tab.
          void browser.runtime.sendMessage(event.data);
        } else if (
          isWheelForward(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Phase 6 (D1b) — forwarded wheel deltas from the overlay iframe (only).
          // ACCUMULATE and enact ONE window.scrollBy per animation frame (the DoS
          // bound, T-06-04: even a flood collapses to one scroll/frame; only the
          // overlay iframe can feed it via the source gate). Chromium wheel deltaMode
          // is 0 (pixels), so deltas are used raw — no conversion. The resulting host
          // scroll loops back through sendScroll -> SCROLL_SYNC so drawings track.
          //
          // The OPTIONS form with an explicit `behavior: 'instant'` is REQUIRED here,
          // NOT the two-arg `window.scrollBy(x, y)`. The two-arg form inherits the
          // host page's CSS `scroll-behavior` — and MDN, arXiv, and many article sites
          // set `html { scroll-behavior: smooth }`. Under that CSS each per-frame
          // scrollBy starts a fresh SMOOTH ANIMATION that the next frame's scrollBy
          // interrupts before it finishes, so only a fraction of each frame's delta
          // ever lands and the page crawls at a fraction of the real input speed (the
          // UAT-reported "scroll becomes a lot slower than it actually is"). `'instant'`
          // bypasses the CSS and applies the full accumulated delta every frame.
          wheelAccX += event.data.dx;
          wheelAccY += event.data.dy;
          if (!wheelRafId) {
            wheelRafId = requestAnimationFrame(() => {
              wheelRafId = 0;
              const x = wheelAccX;
              const y = wheelAccY;
              wheelAccX = 0;
              wheelAccY = 0;
              window.scrollBy({ left: x, top: y, behavior: 'instant' });
            });
          }
        } else if (
          isElementBounds(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Phase 6 (D3 §3) — replace the bounds cache used by the dblclick
          // hit-test. Only the overlay iframe emits it; isElementBounds already
          // enforced the length cap + per-item validation (T-06-01). Nothing else
          // writes boundsCache.
          boundsCache = event.data.bounds;
        } else if (
          isUiRects(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Quick 260705-sna — replace the UI-chrome rect cache for the hover
          // hit-test. Only the overlay iframe emits it (same source gate as
          // ELEMENT_BOUNDS); isUiRects already enforced the UI_RECTS_MAX cap +
          // per-item numeric validation (T-Q-01). Nothing else writes uiRects.
          uiRects = event.data.rects;
        } else if (
          isUiHover(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Quick 260705-sna — the EXIT half of the hover flip: the overlay's
          // leave-detection reports whether the pointer is over UI chrome; on
          // overUI=false the iframe returns to click-through (unless capturing).
          hoverUI = event.data.overUI;
          applyCapture();
        } else if (
          isOpenHelp(event.data) &&
          event.source === toolbarIframe?.contentWindow
        ) {
          // Quick 260708-i8q — the toolbar "?" requested the guide. Only the
          // toolbar iframe emits OPEN_HELP; relay it into the help iframe, which
          // owns the guide's visibility (and answers with HELP_STATE{open:true}).
          helpIframe?.contentWindow?.postMessage({ type: OPEN_HELP }, '*');
        } else if (
          isHelpState(event.data) &&
          event.source === helpIframe?.contentWindow
        ) {
          // Quick 260708-i8q — the help iframe reports its visibility. Only the
          // help iframe emits HELP_STATE; the content script owns the help iframe
          // element, so it enacts the modal/passthrough flip. This is the SINGLE
          // authority for the help iframe's pointerEvents.
          if (helpIframe) {
            helpIframe.style.pointerEvents = event.data.open ? 'auto' : 'none';
          }
        } else if (
          isTryText(event.data) &&
          event.source === helpIframe?.contentWindow
        ) {
          // Quick 260717-wmz — the first-run guide's "Try it now" button. Only the
          // help iframe emits TRY_TEXT. Reuse the EXISTING idempotent grab path (the
          // same one the dblclick miss/hit branches use): set the one-shot latch and
          // apply the derived capture, so the capture pill flips to Annotate — do NOT
          // call handleGrabToggle (a flip that could release) and do NOT invent a new
          // capture message. Then forward the arm request into the overlay iframe so
          // it starts watching for the user's first text-created gesture.
          grabLatch = true;
          applyCapture();
          currentIframe?.contentWindow?.postMessage({ type: TRY_TEXT }, '*');
        } else if (
          isTextCreated(event.data) &&
          event.source === currentIframe?.contentWindow
        ) {
          // Quick 260717-wmz — the overlay's baseline-diffed detector fired (a new
          // text element appeared after the arm). Only the overlay iframe emits
          // TEXT_CREATED; relay it into the help iframe, which swaps its coach-mark
          // to the auto-fading success confirmation.
          helpIframe?.contentWindow?.postMessage({ type: TEXT_CREATED }, '*');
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
          // Phase 6 (D2) — a fresh overlay is CLICK-THROUGH immediately: mount
          // pointerEvents 'none'. Capture is derived from here on via applyCapture
          // (both inputs start false => 'none'); the first grab/tool-arm flips it.
          iframe.style.pointerEvents = 'none';

          // Phase 3 — scroll bridge + hotkey setup. Register passive scroll/resize
          // listeners so the host scroll is never blocked (ANCH-02), bind the
          // capture-phase grab/release hotkey, then prime the initial scroll offset
          // and the initial capture state so the iframe/toolbar paint correctly.
          window.addEventListener('scroll', onScroll, { passive: true });
          window.addEventListener('resize', onResize, { passive: true });
          document.addEventListener('keydown', onModeKeydown, true);
          // Phase 6 (fix-cycle 2) — capture-phase tool-hotkey forwarder so idle
          // click-through tool hotkeys (r/o/a/l/p/t/e/v/digits) reach the canvas.
          document.addEventListener('keydown', onToolHotkey, true);
          // Phase 6 (D3 §3) — capture-phase dblclick hit-test on the host document,
          // so a double-click on an existing drawing while click-through grabs it.
          document.addEventListener('dblclick', onDblClick, true);
          // Quick 260705-sna — hover hit-test so Excalidraw UI chrome receives
          // clicks while the overlay is click-through (capture + passive: never
          // blocks host pointer handling).
          document.addEventListener('pointermove', onHostPointerMove, {
            capture: true,
            passive: true,
          });
          sendScroll();
          applyCapture();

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
      // 'auto' ONCE here and NEVER toggled — that is what makes the grab/release pill
      // clickable whether the overlay is capturing or click-through (the overlay
      // iframe goes pointerEvents:'none' when click-through, but this one never does).
      toolbarUi = createIframeUi(ctx, {
        page: '/toolbar.html',
        position: 'overlay',
        anchor: 'html',
        onMount: (_wrapper, iframe) => {
          toolbarIframe = iframe;
          Object.assign(iframe.style, {
            position: 'fixed',
            top: '8px',
            right: '8px',
            // Sized to the Excalidraw-style island (quick 260717): the pill's
            // 2-state label + ⌥⇧E hint + the move-toolbar (⇅) button (quick
            // 260705-sna) + the help "?" button (quick 260708-i8q), plus the
            // island's own margin/padding and the soft drop shadow's bleed. Kept
            // as tight as the content allows: the iframe background is transparent
            // but its pointerEvents is 'auto', so unused width would be a dead
            // click-blocking strip.
            width: '372px',
            height: '58px',
            border: '0',
            margin: '0',
            background: 'transparent',
            zIndex: '2147483647',
            colorScheme: 'normal',
            // Set ONCE — never toggled (reachable in every capture state).
            pointerEvents: 'auto',
          });
        },
      });
      toolbarUi.mount();

      // THIRD HELP IFRAME (quick 260708-i8q). Created/appended AFTER the overlay
      // AND toolbar iframes so it stacks ABOVE them at the shared max z-index (DOM
      // order breaks z-index ties — ORDERING REQUIREMENT: keep this mount after
      // toolbarUi.mount). It is a full-viewport fixed box whose `pointerEvents`
      // starts 'none' (fully passthrough while the guide is hidden, so the toolbar
      // pill + page + overlay all stay reachable); the content script flips it to
      // 'auto' ONLY while the help iframe reports itself open (HELP_STATE). HelpApp
      // auto-opens on first run and posts HELP_STATE{open:true}, which flips it
      // interactive.
      helpUi = createIframeUi(ctx, {
        page: '/help.html',
        position: 'overlay',
        anchor: 'html',
        onMount: (_wrapper, iframe) => {
          helpIframe = iframe;
          Object.assign(iframe.style, {
            position: 'fixed',
            inset: '0',
            width: '100vw',
            height: '100vh',
            border: '0',
            margin: '0',
            background: 'transparent',
            zIndex: '2147483647',
            colorScheme: 'normal',
          });
          iframe.style.pointerEvents = 'none';
        },
      });
      helpUi.mount();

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
    // is control-only with no scene/DB (a CLEAR_PAGE there would silently no-op and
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
