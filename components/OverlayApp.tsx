import { type ComponentProps, useEffect, useRef } from 'react';
import {
  CaptureUpdateAction,
  Excalidraw,
  getCommonBounds,
  hashElementsVersion,
} from '@excalidraw/excalidraw';
import { db, type NoteRecord } from '@/lib/db';
import { sceneToInitialData, serializeScene } from '@/lib/serialize';
import {
  CAPTURE_INTENT,
  ELEMENT_BOUNDS,
  GRAB_TOGGLE,
  isClearPage,
  isCreateText,
  isForceIdle,
  isScrollSync,
  isSelectElement,
  isToolHotkey,
  isUrlPush,
  isTryText,
  NOTES_CHANGED,
  OVERLAY_READY,
  RELEASE_GRAB,
  TEXT_CREATED,
  UI_HOVER,
  UI_RECTS,
  UI_RECTS_MAX,
  WHEEL_FORWARD,
} from '@/components/messages';

// Derive the onChange / excalidrawAPI signatures straight from the component's
// own props (the source of truth) instead of importing fragile internal element
// type-paths — mirrors the Parameters<>/ReturnType<> approach in lib/serialize.ts.
type ExcalidrawProps = ComponentProps<typeof Excalidraw>;
type OnChange = NonNullable<ExcalidrawProps['onChange']>;
type ChangeElements = Parameters<OnChange>[0];
type ChangeAppState = Parameters<OnChange>[1];
type ChangeFiles = Parameters<OnChange>[2];
type ExcalidrawAPI = Parameters<NonNullable<ExcalidrawProps['excalidrawAPI']>>[0];
// updateScene's argument (carries the partial appState + captureUpdate option).
type UpdateSceneData = Parameters<ExcalidrawAPI['updateScene']>[0];
// setActiveTool's argument (its `type` field is the ToolType union) — derived from the
// component's own handle so no fragile internal type-path is imported.
type SetActiveToolArg = Parameters<ExcalidrawAPI['setActiveTool']>[0];

// Phase 6 (fix-cycle 2) — the allowlist of tool types the TOOL_HOTKEY enactor will pass
// to `setActiveTool`. Mirrors the verified 0.18.1 tool set that the content-script
// forwarder maps single keys to (image is intentionally excluded there too). A forged
// TOOL_HOTKEY naming anything outside this set is ignored (V5 posture — the content
// script only ever sends these). `as const` + `Set<string>` so membership is a cheap
// string check without importing Excalidraw's internal ToolType union.
const FORWARDABLE_TOOLS: ReadonlySet<string> = new Set([
  'selection',
  'rectangle',
  'diamond',
  'ellipse',
  'arrow',
  'line',
  'freedraw',
  'text',
  'eraser',
]);

// Trailing autosave debounce. ADOPTED DEFAULT A3 (range 500-800 ms): 600 ms is
// long enough to coalesce a burst of strokes into one IndexedDB write yet short
// enough that closing the tab rarely loses the last stroke. Tunable.
const AUTOSAVE_DEBOUNCE_MS = 600;

// Quick 260705-sna — the UI-chrome elements measured for UI_RECTS (all verified
// present in the 0.18.1 bundle CSS). These are the MEASURE selectors (scoped to
// `.excalidraw` so nothing outside the component is ever measured); the content
// script hit-tests host pointermoves against their client rects to flip the
// overlay iframe interactive while the pointer is over chrome.
const UI_RECTS_SELECTOR = [
  '.excalidraw .Island',
  '.excalidraw .App-toolbar-container',
  '.excalidraw .dropdown-menu-button',
  '.excalidraw .undo-redo-buttons',
  '.excalidraw .zoom-actions',
  '.excalidraw .footer-center',
].join(', ');

// The HOVER selector for the iframe-side leave-detection (`target.closest`):
// slightly broader than the measure list — it adds open popups (.dropdown-menu,
// .Modal, .Dialog) so the pointer inside an open menu/dialog is still "over UI"
// even though the popup itself was not in the last measured rect set.
const UI_HOVER_SELECTOR = [
  '.Island',
  '.App-toolbar-container',
  '.dropdown-menu-button',
  '.dropdown-menu',
  '.undo-redo-buttons',
  '.zoom-actions',
  '.footer-center',
  '.Modal',
  '.Dialog',
].join(', ');

/**
 * Phase 5 (MODE-04) — derive the smart-passthrough capture intent from Excalidraw's
 * live `appState`. Returns true (the overlay iframe should CAPTURE input) whenever a
 * drawing tool is active OR an element is selected OR the user is mid-interaction;
 * false (idle — the content script may make the iframe click-through) only when the
 * Selection tool is active, nothing is selected, and no interaction is in progress.
 *
 * Selection is the ONLY idle-eligible tool in the 0.18.1 ToolType union — every
 * other tool (rectangle/ellipse/arrow/freedraw/text/eraser/hand/laser/...) captures,
 * which is exactly `activeTool.type !== 'selection'` (no per-tool list to maintain).
 *
 * The mid-interaction guard is the cardinal correctness rule (Pitfall 1): never go
 * click-through while the user is mid-action. The locked tool+selection rule misses
 * rubber-band drag-select (Selection tool over empty space — `selectionElement`),
 * multi-point arrows/lines (`multiElement`), and in-flight text edits — all of which
 * START while the tool is still `selection` with nothing selected yet. The guard reads
 * the VERIFIED 0.18.1 in-progress fields plus `cursorButton === 'down'` (the catch-all
 * "never release while the button is down"). `draggingElement`/`editingElement` do NOT
 * exist in 0.18.1 (split into newElement/selectionElement/selectedElementsAreBeingDragged
 * and editingTextElement/editingLinearElement) — do not reference them.
 */
function deriveWantsCapture(appState: ChangeAppState): boolean {
  const tool = appState.activeTool.type;
  const hasSelection =
    Object.keys(appState.selectedElementIds ?? {}).length > 0;
  const midInteraction =
    appState.newElement != null ||
    appState.selectionElement != null || // rubber-band drag-select (Selection + empty)
    appState.multiElement != null || // multi-point arrow/line in progress
    appState.editingTextElement != null || // text being typed/edited
    appState.editingLinearElement != null || // linear-point editing
    appState.resizingElement != null ||
    appState.selectedElementsAreBeingDragged === true ||
    appState.isResizing === true ||
    appState.isRotating === true ||
    appState.cursorButton === 'down'; // pointer down -> NEVER release (Pitfall 1)
  return tool !== 'selection' || hasSelection || midInteraction;
}

/**
 * Phase 6 (D3 / MODE-06) — ELEMENT_BOUNDS producer. The overlay iframe is the only
 * context that can see Excalidraw's live elements, so it computes each non-deleted
 * element's rotation-aware document-space AABB and pushes the array to the content
 * script, which caches it for the capture-phase double-click hit-test (SELECT_ELEMENT)
 * that lets any existing drawing be re-grabbed with no dead-end.
 *
 * Coordinates are RAW element (= document) coordinates — NOT scroll-relative (Pitfall
 * 7). The viewport lock (Plan 03 Task 1) pins the scene origin to the document origin,
 * so element x/y already ARE document coordinates; applying the scroll offset here
 * would make the cache stale the instant the page scrolls. The cache is thus
 * scroll-invariant and only invalidates on a real scene change.
 *
 * `getCommonBounds([el])` is the verified rotation-aware AABB source (0.18.1) — never
 * hand-roll the x/y/w/h/angle trig. `'*'` targetOrigin per WR-01. Typed against
 * `getCommonBounds`'s own input type so no fragile internal element type-path is
 * imported (mirrors the Parameters<>/ReturnType<> approach used elsewhere here).
 */
function postElementBounds(
  elements: Parameters<typeof getCommonBounds>[0],
): void {
  const bounds = elements
    .filter((el) => !el.isDeleted)
    .map((el) => {
      const [minX, minY, maxX, maxY] = getCommonBounds([el]);
      return { id: el.id, x: minX, y: minY, w: maxX - minX, h: maxY - minY };
    });
  window.parent?.postMessage({ type: ELEMENT_BOUNDS, bounds }, '*');
}

/**
 * Thin wrapper around the full default Excalidraw canvas, rendered into the
 * overlay iframe (see entrypoints/overlay/main.tsx).
 *
 * Phase-1 props give the entire hand-drawn toolset (pen, rectangle/ellipse/
 * diamond, line, arrow, text, selection/move/resize, eraser/delete, stroke
 * color + width, undo/redo) via Excalidraw's DEFAULT UI, so no UIOptions/
 * canvasActions restriction is passed (that would only hide actions). SKETCH-01
 * + SKETCH-02 are satisfied by the defaults.
 *
 * - handleKeyboardGlobally={false} (the default, set explicitly for intent):
 *   binds key handlers to the component instead of `document`, so tool hotkeys /
 *   Delete / Ctrl+Z stay scoped to the iframe and never leak to the host
 *   (Pitfall 4 / T-02-02).
 * - viewBackgroundColor 'transparent': the host page shows through the canvas.
 *
 * Phase-2 persistence IS wired here (this file owns the iframe-side DB —
 * PERSIST-01/02/05):
 * - A validated `URL_PUSH` window-message listener holds the current normalized
 *   page URL (the save/restore key). The iframe — never the service worker —
 *   owns the Dexie `db` (Chromium 40733525 / PERSIST-05).
 * - `onChange` auto-saves the scene with a `hashElementsVersion` change gate and
 *   a 600 ms trailing debounce → `db.notes.put` (PERSIST-01). No write runs
 *   while the key is null (no page key yet).
 * - `initialData` restores the matching record on first paint. On an SPA re-key
 *   (or a first key that arrives after the initial paint — the 02-02 mount
 *   race) the listener flushes the old key's pending save, then repaints via
 *   `updateScene` with `CaptureUpdateAction.NEVER` so the restore stays off the
 *   undo stack (PERSIST-02 restore half / Pitfall 4).
 *
 * Phase-3 scroll anchoring IS wired here (this file owns the iframe-side
 * Excalidraw viewport — ANCH-01/02):
 * - A validated `SCROLL_SYNC` branch on the same window-message listener applies
 *   the NEGATED host scroll offset via `updateScene({ appState: { scrollX, scrollY },
 *   captureUpdate: CaptureUpdateAction.NEVER })` so element document coordinates
 *   stay pinned to the page as it scrolls/resizes/page-zooms. The offset is cached
 *   and re-primed after every restore/re-key (Pitfall 6) and is NEVER persisted.
 *
 * Phase-3 gap-closure (CR-01): the in-iframe display-only mode badge is REMOVED —
 * the always-interactive toolbar iframe (toolbar.html) now owns capture-state display
 * + the grab/release control. Because a keydown inside a focused Excalidraw canvas
 * never crosses the frame boundary to the host document, the content script's
 * host-capture hotkey can't fire once the canvas has focus; so this file registers a
 * CAPTURE-PHASE keydown forwarder that, on the exact Alt+Shift+E combo, posts
 * GRAB_TOGGLE to `window.parent` (the content script enacts the grab/release). That
 * is the CR-01 send side — it restores the hotkey after the canvas has focus.
 *
 * Phase-6 (ANCH-03 / MODE-06): this file now also owns the Excalidraw VIEWPORT LOCK
 * (capture-phase wheel interception + the onChange scroll/zoom reassert guard + wheel
 * forwarding), the ELEMENT_BOUNDS producer for the content-side double-click
 * hit-test, and the SELECT_ELEMENT / FORCE_IDLE enactors that drive capture through
 * Excalidraw's own state (derived signal stays the single source of truth). The
 * Escape-when-idle key posts RELEASE_GRAB (without preventDefault), and the derived
 * CAPTURE_INTENT is re-asserted at interaction boundaries so a lost post self-heals.
 *
 * Still NOT here: the `pointerEvents` capture flip itself lives in the content script
 * (it owns the iframe element); this file only DERIVES/REQUESTS intent, translates
 * the scene on SCROLL_SYNC, and forwards wheel/hotkey/bounds to the parent.
 */
export function OverlayApp() {
  // The Excalidraw imperative handle, captured via the `excalidrawAPI` prop and
  // used for the re-key `updateScene` repaint.
  const apiRef = useRef<ExcalidrawAPI | null>(null);

  // The current normalized-URL key (the save/restore key). Initialized to null:
  // until the content script's URL_PUSH arrives the iframe has no page key, so
  // no save/restore may run. Kept in a ref (not state) so the onChange/save
  // callbacks read the latest key synchronously without re-subscribing.
  const currentKeyRef = useRef<string | null>(null);

  // Pending trailing-debounce timer + the latest scene snapshot it would write.
  // Held in refs so a re-key can flush the OLD key's pending save synchronously
  // before loading the new key (RESEARCH Pitfall 3: flush-old-then-load-new).
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  );
  const pendingSceneRef = useRef<{
    elements: ChangeElements;
    appState: ChangeAppState;
    files: ChangeFiles;
  } | null>(null);
  // Last hashed scene version — the change gate. Skips pure pointer moves /
  // no-op onChange calls so we don't thrash IndexedDB (RESEARCH Pattern 1).
  const lastHashRef = useRef<number>(0);

  // Phase 4 — last reported notes-present state (PERSIST-03). The badge trigger is
  // the 0<->>0 boundary only: NOTES_CHANGED is posted to the parent (and relayed to
  // the SW) just when the page crosses from "no notes" to "has notes" or back, so a
  // running autosave does not spam the badge channel on every save.
  const hadNotesRef = useRef(false);

  // Phase 5 — last reported smart-passthrough capture intent (MODE-04). The change
  // gate for CAPTURE_INTENT: onChange fires on every pointer move, so we post to the
  // content script ONLY when the derived `wantsCapture` boolean flips (mirrors
  // hadNotesRef / the NOTES_CHANGED boundary post). Defaults false — the content
  // script's forceCapture latch covers t=0 so a fresh overlay is still 'auto'.
  const lastWantsCaptureRef = useRef(false);

  // Quick 260717-wmz — first-run "Try it now" text-created detector. `textWatchArmedRef`
  // is armed ONLY by an inbound TRY_TEXT (the onboarding nudge); `textWatchBaselineRef`
  // snapshots the ids of the text elements present at arm time. The detector fires
  // exactly once — when onChange sees a genuinely NEW (not-in-baseline), non-deleted
  // text element — then disarms and posts TEXT_CREATED. Both guards are what stop a
  // returning-to-a-saved-page load (which restores existing text) from ever false-firing:
  // the watcher is never armed on a plain load, and even if armed, load-restored ids are
  // in the baseline (and restores never reach the detection point — see onChange).
  const textWatchArmedRef = useRef(false);
  const textWatchBaselineRef = useRef<Set<string>>(new Set());

  // Re-key epoch + in-flight guard (CR-01). `rekeyEpochRef` is a monotonically
  // increasing token bumped on every URL_PUSH that actually changes the key.
  // `isRestoringRef` is true from the moment a re-key is accepted until the new
  // key's scene has actually been painted (updateScene done, or the empty-scene
  // reset for a brand-new key). While it is true, `onChange`-driven autosave
  // arming is SUPPRESSED.
  //
  // Why this is required: previously `currentKeyRef` flipped to `nextKey`
  // synchronously, but `handleKeyChange` then `await`ed `db.notes.get(nextKey)`
  // before repainting. During that await the canvas still showed the OLD page's
  // scene while the key was already the NEW one, so any onChange (a user stroke,
  // or Excalidraw's trailing change from the still-rendered old scene) armed a
  // save carrying page A's elements under page B's key → cross-page corruption.
  // The guard makes the key flip atomic-with-the-repaint from the save path's
  // point of view: no save may be armed under nextKey until nextKey's scene is
  // on the canvas. The epoch lets a stale in-flight restore detect it was
  // superseded by a newer re-key (compare on completion) and bail without
  // clobbering the newer key's scene or its change gate.
  const rekeyEpochRef = useRef(0);
  const isRestoringRef = useRef(false);

  // Phase-3 scroll anchoring: the most recent host scroll offset (CSS px) pushed
  // by the content script's SCROLL_SYNC stream. Held in a ref (not state) because
  // (a) it changes once per animation frame during a scroll — re-rendering on each
  // would be wasteful — and (b) the re-key restore path reads it synchronously to
  // re-prime the offset after repainting elements (RESEARCH Pitfall 6). Initialized
  // to {0,0}: until the first SCROLL_SYNC the page is at scroll-origin anyway.
  const lastScrollRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  // Phase 6 (ANCH-03 / D1 / D1b) — canvas viewport lock state.
  // `pointerDownRef` is set by capture-phase pointerdown/up/cancel window
  // listeners so the wheel interceptor can FREEZE (swallow) wheel deltas while a
  // stroke is in progress (D1b mid-stroke freeze — Pitfall 3 requires the pointer
  // tracking to live in the SAME iframe context as the wheel handler so the freeze
  // decision is synchronous with the event, never racing a postMessage from the
  // host). `reassertPendingRef` guards the Layer-2 scroll/zoom reassert so at most
  // ONE requestAnimationFrame is queued during a sustained space-drag (no rAF
  // pileup); it is set when a drift is detected in onChange and cleared inside the
  // deferred callback (RESEARCH Pattern 1 Layer 2, Pitfall 2).
  const pointerDownRef = useRef(false);
  const reassertPendingRef = useRef(false);

  // Quick 260705-sna — UI_RECTS producer state. `lastUiRectsRef` is the change
  // gate (the JSON of the last posted rounded rect array — skip the post when
  // rects are unchanged); `uiRectsPendingRef` is the single-frame guard
  // (mirroring `reassertPendingRef`) so a busy onChange stream schedules at most
  // ONE rAF-deferred measure per frame; `lastOverUIRef` is the UI_HOVER change
  // gate (post only when the over-chrome boolean flips, mirroring
  // `lastWantsCaptureRef`).
  const lastUiRectsRef = useRef('');
  const uiRectsPendingRef = useRef(false);
  const lastOverUIRef = useRef(false);

  // Quick 260705-sna — measure the visible Excalidraw UI chrome and post the
  // client rects to the content script (UI_RECTS). Because the overlay iframe is
  // a full-viewport `fixed inset:0` element, these client rects map 1:1 onto
  // HOST client coords — post them raw, no scroll math. Dedupe: skip any element
  // whose ancestor already produced a rect (nested Islands inside the measured
  // containers), skip zero-area rects, cap at UI_RECTS_MAX. Values are rounded
  // so the change gate compares stably across sub-pixel layout jitter.
  function postUiRects() {
    const els = Array.from(document.querySelectorAll(UI_RECTS_SELECTOR));
    const taken: Element[] = [];
    const rects: Array<{ x: number; y: number; w: number; h: number }> = [];
    for (const el of els) {
      if (rects.length >= UI_RECTS_MAX) break;
      // querySelectorAll returns document order (ancestors before descendants),
      // so a containment check against already-measured elements dedupes nests.
      if (taken.some((t) => t.contains(el))) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      taken.push(el);
      rects.push({
        x: Math.round(r.x),
        y: Math.round(r.y),
        w: Math.round(r.width),
        h: Math.round(r.height),
      });
    }
    const keyed = JSON.stringify(rects);
    if (keyed === lastUiRectsRef.current) return; // unchanged — skip the post
    lastUiRectsRef.current = keyed;
    window.parent?.postMessage({ type: UI_RECTS, rects }, '*');
  }

  // rAF-deferred single-frame scheduler for postUiRects (the reassertPendingRef
  // pattern): tool changes / panel open-close / menu opens all flow through
  // onChange, and the rAF lands post-paint so the measured rects are fresh.
  function scheduleUiRects() {
    if (uiRectsPendingRef.current) return;
    uiRectsPendingRef.current = true;
    requestAnimationFrame(() => {
      uiRectsPendingRef.current = false;
      postUiRects();
    });
  }

  // Write the current pending scene for `key` to IndexedDB now, clearing the
  // debounce. No-op when there is no key or no pending scene.
  function writePendingSave(key: string | null) {
    clearTimeout(saveTimerRef.current);
    saveTimerRef.current = undefined;
    const pending = pendingSceneRef.current;
    pendingSceneRef.current = null;
    if (key === null || pending === null) return;

    const now = Date.now();
    const scene = serializeScene(
      pending.elements,
      pending.appState,
      pending.files,
    );
    // CR-02: preserve the original `createdAt`. A naive `put` rewrites the whole
    // record, so setting `createdAt: now` unconditionally would make
    // `createdAt === updatedAt` forever after the first autosave — violating the
    // field's documented "first created" meaning (lib/db.ts) and the PERSIST-06
    // sync-ready invariant. Read-modify-write inside a Dexie 'rw' transaction so
    // the read + write are atomic against concurrent writes: keep the existing
    // record's `createdAt` on update, only stamp `createdAt = now` on a brand-new
    // record. `updatedAt` is always `now`. The hash-gate already bounds write
    // frequency, so the extra read is cheap.
    void db.transaction('rw', db.notes, async () => {
      const existing = await db.notes.get(key);
      const record: NoteRecord = {
        normalizedUrl: key,
        schemaVersion: 1,
        scene,
        elementCount: pending.elements.length,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      await db.notes.put(record);
    });

    // Phase 4 — badge boundary (PERSIST-03, Triggers 2/3). The persisted record's
    // `elementCount` === `pending.elements.length` (available synchronously), so we
    // do not wait on the CR-02 transaction above. Post NOTES_CHANGED to the parent
    // (which relays it to the SW) ONLY when the notes-present state crosses the
    // 0<->>0 boundary — cheap, and it never spams the badge channel mid-drawing.
    const has = pending.elements.length > 0;
    if (has !== hadNotesRef.current) {
      hadNotesRef.current = has;
      window.parent?.postMessage({ type: NOTES_CHANGED, hasNotes: has }, '*');
    }
  }

  // Autosave pipeline (RESEARCH Pattern 1): hash-gate, then (re)arm a trailing
  // debounce that snapshots the scene and writes it for the CURRENT key.
  const onChange: OnChange = (elements, appState, files) => {
    // Phase 5 (MODE-04) — derive + post the smart-passthrough capture intent. This
    // runs BEFORE the isRestoringRef early-return below because it is READ-ONLY
    // (touches no save state) and MUST run even during a re-key restore, or a
    // wantsCapture change around an SPA navigation would never be reported and the
    // overlay's click-through state would stay stuck (Pitfall 5). Change-gated on
    // lastWantsCaptureRef so the noisy per-pointer onChange collapses to one post
    // per real flip (Pitfall 4); '*' targetOrigin per WR-01 (Chromium drops a pinned
    // extension origin for this cross-process iframe). This is the ONLY place
    // CAPTURE_INTENT is posted from the autosave path.
    const wantsCapture = deriveWantsCapture(appState);
    if (wantsCapture !== lastWantsCaptureRef.current) {
      lastWantsCaptureRef.current = wantsCapture;
      window.parent?.postMessage({ type: CAPTURE_INTENT, wantsCapture }, '*');
    }

    // Quick 260705-sna — re-measure the UI chrome rects (rAF-deferred, one
    // measure per frame max). Tool changes, style-panel open/close and menu
    // opens all flow through onChange; the deferred measure lands post-paint so
    // the rects are fresh, and postUiRects' own change gate collapses no-op
    // frames to zero posts. READ-ONLY (like the intent post above), so it also
    // runs during a re-key restore.
    scheduleUiRects();

    // Phase 6 (ANCH-03 / D1 Layer 2) — scroll/zoom reassert guard. This is the
    // catch-all BACKSTOP for every pan/zoom surface the capture-phase wheel lock
    // (Layer 1) does NOT intercept: space-drag pan, the hand tool (`h`), keyboard
    // zoom (Ctrl+=/Ctrl+-/Shift+1), and any GestureEvent pinch residue. The
    // canonical viewport is fully determined by the host scroll offset already
    // cached in `lastScrollRef` (scene origin pinned to document origin) and zoom
    // locked at 1; if Excalidraw's appState has drifted off either, snap it back.
    //
    // Placed here — BEFORE the `isRestoringRef` early-return — deliberately, so the
    // lock holds even during a re-key restore (mirrors the read-only CAPTURE_INTENT
    // post above). It is READ-ONLY apart from scheduling one deferred updateScene.
    //
    // NEVER call updateScene synchronously inside onChange (Pitfall 2: re-entering
    // the update cycle risks max-update-depth warnings / dropped frames). Defer one
    // requestAnimationFrame, guarded by `reassertPendingRef` so a sustained drag
    // queues at most one frame. Re-read `lastScrollRef` INSIDE the callback: a newer
    // SCROLL_SYNC may have landed between detection and the frame, and stomping it
    // with a stale value would fight the scroll loop. `CaptureUpdateAction.NEVER`
    // keeps every reassert off the undo stack (same discipline as SCROLL_SYNC).
    // Loop-safety: the reassert triggers one more onChange whose values now equal
    // canonical → the guard is silent → converges in exactly one extra frame.
    const wantX = -lastScrollRef.current.x;
    const wantY = -lastScrollRef.current.y;
    if (
      (appState.scrollX !== wantX ||
        appState.scrollY !== wantY ||
        appState.zoom.value !== 1) &&
      !reassertPendingRef.current
    ) {
      reassertPendingRef.current = true;
      requestAnimationFrame(() => {
        reassertPendingRef.current = false;
        apiRef.current?.updateScene({
          appState: {
            scrollX: -lastScrollRef.current.x,
            scrollY: -lastScrollRef.current.y,
            // `zoom.value` is the branded NormalizedZoomValue; cast the literal 1
            // at the boundary via the component's own appState type alias (mirrors
            // the existing restore-path casts — no fragile internal type import).
            zoom: { value: 1 as ChangeAppState['zoom']['value'] },
          },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      });
    }

    // CR-01: while a re-key restore is in flight, `currentKeyRef` already points
    // at the NEW key but the canvas may still be showing the OLD page's scene
    // (the new scene has not been painted yet). Suppress autosave arming in that
    // window so we never persist page A's elements under page B's key. The
    // `handleKeyChange` path resets `lastHashRef` and re-paints; once it clears
    // `isRestoringRef`, normal autosave resumes against the now-correct scene.
    if (isRestoringRef.current) return;

    const hash = hashElementsVersion(elements);
    if (hash === lastHashRef.current) return; // pointer move / no structural change
    lastHashRef.current = hash;

    // Quick 260717-wmz — first-run text-created detection. Placed AFTER the
    // hash-change gate (so it only runs on genuine structural scene changes) and
    // AFTER the `isRestoringRef` early-return above (so a programmatic load-restore
    // — which resets lastHashRef and returns early — can NEVER reach here). Combined
    // with the arm-only + baseline-diff guards, this guarantees returning to a page
    // with saved text notes never false-fires the success confirmation. When armed,
    // scan for the first NON-baseline, non-deleted text element; on a match, disarm
    // (fire exactly once) and report TEXT_CREATED to the content script ('*' per WR-01).
    if (textWatchArmedRef.current) {
      const created = elements.some(
        (el) =>
          el.type === 'text' &&
          !el.isDeleted &&
          !textWatchBaselineRef.current.has(el.id),
      );
      if (created) {
        textWatchArmedRef.current = false;
        window.parent?.postMessage({ type: TEXT_CREATED }, '*');
      }
    }

    // Phase 6 (D3) — piggyback the ELEMENT_BOUNDS producer on the SAME hash-change
    // gate as autosave: bounds only change when the scene structurally changes, so
    // this is the exact right (and cheap) cadence. One post per real scene edit.
    postElementBounds(elements);

    pendingSceneRef.current = { elements, appState, files };
    clearTimeout(saveTimerRef.current);
    const keyAtArm = currentKeyRef.current;
    saveTimerRef.current = setTimeout(() => {
      writePendingSave(keyAtArm);
    }, AUTOSAVE_DEBOUNCE_MS);
  };

  // Re-key orchestration: flush the OLD key's pending save first so the user's
  // last strokes are not lost (Pitfall 3), then load the NEW key's record and
  // repaint the live canvas with capture suppressed so the restore never lands
  // on the undo stack (Pitfall 4). Also covers the 02-02 first-mount race: if
  // the very first URL_PUSH arrives after Excalidraw's initialData has already
  // resolved (with no key), this path repaints with the restored record.
  //
  // CR-01: `epoch` is the re-key token captured by the caller at the instant
  // this re-key was accepted. `isRestoringRef` stays true for the whole
  // operation (set by the caller, cleared here) so onChange-driven saves are
  // suppressed until the new key's scene is actually on the canvas. The async
  // `db.notes.get` await is the dangerous window; after it resolves we re-check
  // the epoch and bail if a NEWER re-key has superseded this one, so a slow
  // stale restore can never clobber the newer key's scene or change gate.
  async function handleKeyChange(
    epoch: number,
    _previousKey: string | null,
    nextKey: string,
  ) {
    // The OLD key's pending save is already flushed by the onMessage caller
    // (before the key flip), so no flush is needed here.
    const api = apiRef.current;
    if (!api) {
      // Not yet mounted; initialData will pick up currentKeyRef. Nothing will be
      // painted by this path, so end the restore window now (guarded by epoch so
      // we don't clear a newer re-key's in-flight flag).
      if (epoch === rekeyEpochRef.current) isRestoringRef.current = false;
      return;
    }

    try {
      const rec = await db.notes.get(nextKey);
      // Superseded by a newer re-key while we awaited the DB read — abandon this
      // stale restore. The newer re-key owns `isRestoringRef` and the repaint.
      if (epoch !== rekeyEpochRef.current) return;
      const scene = rec
        ? sceneToInitialData(rec.scene)
        : {
            elements: [],
            appState: { viewBackgroundColor: 'transparent' },
          };

      // Reset the change gate so the programmatic repaint isn't mistaken for a
      // user edit and immediately re-saved.
      lastHashRef.current = hashElementsVersion(scene.elements);
      // `restore`'s partial appState is the documented input to updateScene, but
      // Excalidraw's SceneData widens `appState` to a full Pick<AppState> — cast
      // at this boundary (the values are the canonical restore output).
      api.updateScene({
        elements: scene.elements,
        appState: scene.appState as UpdateSceneData['appState'],
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      // RE-PRIME AFTER RESTORE (RESEARCH Pitfall 6): the restore above repaints
      // elements at their DOCUMENT coordinates with the scene at scroll-origin
      // (0,0). Immediately re-apply the most recent scroll offset so restored
      // notes land beside their content at the page's CURRENT scroll position
      // rather than at (0,0) until the next SCROLL_SYNC frame. Order matters:
      // elements first, then the offset. Capture suppressed (same discipline).
      api.updateScene({
        appState: {
          scrollX: -lastScrollRef.current.x,
          scrollY: -lastScrollRef.current.y,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
      // Phase 6 (D3) — re-publish bounds for the restored scene. The restore path
      // repaints via updateScene (capture suppressed), and onChange returns early
      // while `isRestoringRef` is set, so the hash-gated producer in onChange never
      // fires for a restore. Push here so the content-side hit-test cache matches
      // the newly-painted scene immediately after an SPA re-key.
      postElementBounds(scene.elements);
    } finally {
      // Only the CURRENT (not superseded) re-key may reopen the save path: a
      // stale restore that returned early above left `isRestoringRef` owned by
      // the newer re-key, so guard on the epoch before clearing.
      if (epoch === rekeyEpochRef.current) {
        isRestoringRef.current = false;
        // Phase 5 (Pitfall 5) — the restored scene is idle (Selection tool +
        // empty selection), so the live capture intent is now false. If the
        // last reported intent was still true from the PRE-navigation page,
        // re-normalize + post CAPTURE_INTENT{false} so the overlay's click-through
        // state is correct after the SPA re-key (onChange may not fire again until
        // the user interacts). Read-only — touches no save state.
        if (lastWantsCaptureRef.current) {
          lastWantsCaptureRef.current = false;
          window.parent?.postMessage(
            { type: CAPTURE_INTENT, wantsCapture: false },
            '*',
          );
        }
      }
    }
  }

  // Receive + validate URL_PUSH from the content script. The REAL origin
  // contract (WR-01 — keep this in sync with entrypoints/content.ts):
  //
  // The SEND side (entrypoints/content.ts) posts with `targetOrigin: '*'`, NOT
  // the extension origin. Chromium DROPS a pinned extension-origin (or
  // host-origin) targetOrigin for this cross-process, out-of-process extension
  // iframe — empirically verified via persist-validate.cjs — so '*' is the only
  // value that is reliably delivered. There is therefore NO targetOrigin
  // delivery guard ("delivered to this iframe and nowhere else" is NOT true).
  //
  // The actual controls are:
  //   1. `event.source !== window.parent` rejects any URL_PUSH that did not come
  //      from the parent (host) frame that injected this iframe (WR-02 — mirrors
  //      the content script's READY `event.source` guard, removing sibling-frame
  //      / unexpected-source forgery from the surface).
  //   2. `isUrlPush` message-SHAPE validation is the payload trust boundary.
  //
  // We deliberately do NOT gate on `event.origin`: `MessageEvent.origin` is the
  // SENDER's origin, and the content script runs in the HOST page's JS world, so
  // every URL_PUSH it sends is stamped with the host page origin (e.g.
  // https://example.com), never the extension origin. An `event.origin === extension
  // origin` check could therefore never accept a real push — that was the bug that
  // kept currentKeyRef null and disarmed persistence.
  //
  // Accepted residual (matches the already-accepted T-02-02 posture): a
  // same-origin host-page script that can reach this iframe could post a forged
  // URL_PUSH, but its only effect is to re-key THIS page's own canvas — no
  // cross-page access and no data exfiltration, since the iframe only ever
  // reads/writes the record for the key it is handed.
  useEffect(() => {
    // Phase 6 (Pitfall 1 anti-flap) — re-post the CURRENT derived capture intent
    // UN-gated (bypassing the `lastWantsCaptureRef` change gate). onChange only
    // posts CAPTURE_INTENT when the derived boolean FLIPS, so a single lost or
    // reordered post would leave the content script's click-through state stuck
    // forever (the Phase-5 flap mechanism 2). Re-asserting the current value at
    // low-frequency interaction boundaries (inbound SELECT_ELEMENT/FORCE_IDLE,
    // every pointerup/keyup, and after a re-key restore) bounds any desync to ONE
    // user interaction instead of forever. '*' targetOrigin per WR-01.
    function reassertCaptureIntent() {
      window.parent?.postMessage(
        { type: CAPTURE_INTENT, wantsCapture: lastWantsCaptureRef.current },
        '*',
      );
    }

    // Phase 6 (fix-cycle 2) — hand keyboard focus to the Excalidraw canvas from inside the
    // iframe. Required after an enactor that the user drove from the HOST page (a forwarded
    // TOOL_HOTKEY, or the dblclick-to-create-text path): focus was on the host, so without
    // this the NEXT keystroke would still miss the iframe. `window.focus()` makes the iframe
    // the active document; focusing the `.excalidraw` container (it carries the keydown
    // handler + a tabIndex when `handleKeyboardGlobally` is false — verified in the 0.18.1
    // bundle) routes subsequent keys into Excalidraw's own handler natively.
    function focusCanvas() {
      window.focus();
      const container = document.querySelector('.excalidraw');
      if (container instanceof HTMLElement) container.focus();
    }

    function onMessage(event: MessageEvent) {
      // WR-02: only honor a message from the parent (host) frame that injected
      // this iframe, mirroring the content script's READY `event.source` guard.
      // This single source check guards every Phase-2 + Phase-3 message branch
      // below. NOTE (WR-01): we deliberately do NOT gate on `event.origin` — the
      // SEND side posts with `targetOrigin '*'` (Chromium drops a pinned
      // extension-origin for this cross-process iframe, empirically verified in
      // Phase 2 / re-affirmed in 03-01), and `event.origin` is the HOST page's
      // origin, never the extension's. The trust controls are `event.source ===
      // window.parent` (here) AND the per-message shape/payload guard (below).
      if (event.source !== window.parent) return;

      // Phase-3 SCROLL_SYNC (ANCH-01/02): translate the live Excalidraw scene so
      // element document coordinates stay glued to the page. When the host scrolls
      // DOWN by y, the scene content must move UP by y to track its paragraph, so
      // the viewport offset is the NEGATED scroll offset: appState.scrollX = -x,
      // scrollY = -y (RESEARCH Pattern 1). No device-pixel/zoom-ratio factor is
      // applied — page zoom is zoom-invariant in CSS px (Pitfall 3).
      // `CaptureUpdateAction.NEVER` keeps
      // every per-frame scroll OFF the undo stack (Anti-Patterns: otherwise the
      // first Ctrl+Z would "undo a scroll"). The offset is NEVER written into the
      // persisted note record — it is ephemeral view state only. We cache it in
      // `lastScrollRef` so the re-key restore path can re-prime it (Pitfall 6).
      if (isScrollSync(event.data)) {
        lastScrollRef.current = { x: event.data.x, y: event.data.y };
        apiRef.current?.updateScene({
          appState: { scrollX: -event.data.x, scrollY: -event.data.y },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        return;
      }

      // Phase 6 (D3) — SELECT_ELEMENT enactor. The content script's dblclick
      // hit-test grabbed (grabLatch=true + applyCapture) and asks us to
      // programmatically select the hit element by id so `deriveWantsCapture`
      // re-derives `hasSelection` and self-confirms the capture (the one-shot latch
      // is then spent by the resulting CAPTURE_INTENT{true}). Validate the id STILL
      // exists in the live scene first: a stale bounds cache after a rapid delete
      // could name a dead element — skip cleanly if absent (T-06-08). Programmatic
      // selection via updateScene(appState.selectedElementIds) is the supported
      // 0.18.1 path (no dedicated selectElements API); capture suppressed so the
      // selection never lands on the undo stack.
      if (isSelectElement(event.data)) {
        const id = event.data.id;
        const exists = apiRef.current
          ?.getSceneElements()
          .some((el) => el.id === id);
        if (exists) {
          apiRef.current?.updateScene({
            appState: { selectedElementIds: { [id]: true as const } },
            captureUpdate: CaptureUpdateAction.NEVER,
          });
        }
        // Anti-flap sync-point: re-assert the derived intent un-gated (the onChange
        // from the selection will also post the flip; this heals any prior loss).
        reassertCaptureIntent();
        return;
      }

      // Phase 6 (fix-cycle 2) — TOOL_HOTKEY enactor. The content script forwards a single-
      // key Excalidraw tool hotkey the user pressed while the overlay was idle/click-through
      // (focus was on the host, so the key never reached the canvas). Arm the tool via the
      // supported `setActiveTool` API; the resulting onChange re-derives `wantsCapture`
      // (true for any drawing tool, false for `selection`) and the content script flips
      // pointer capture accordingly — no explicit grab needed. Then hand keyboard focus to
      // the canvas so SUBSEQUENT keys are processed natively by Excalidraw. Validate the
      // tool against the allowlist first (a forged TOOL_HOTKEY could name an unknown tool;
      // worst case is view-state only on this page's own overlay — accepted T-06 posture).
      if (isToolHotkey(event.data)) {
        if (FORWARDABLE_TOOLS.has(event.data.tool)) {
          // The allowlist guarantees a standard (non-`custom`) ToolType, so cast the
          // whole arg to setActiveTool's union at this boundary (the `custom` variant
          // requires an extra `customType` field we never send).
          apiRef.current?.setActiveTool({
            type: event.data.tool,
          } as SetActiveToolArg);
          focusCanvas();
          // Phase 6 (fix-cycle 5, WR-04) — engage capture DETERMINISTICALLY, and
          // DERIVE the intent from live appState instead of ASSUMING it from the
          // pressed tool name. `setActiveTool` does NOT synchronously fire `onChange`
          // (verified: `getAppState().activeTool` still reads the OLD tool right after
          // the call), so a bare `reassertCaptureIntent()` here re-posts the PRE-arm
          // idle value — fragile. The earlier fix hardcoded `tool !== 'selection'`, but
          // fix-cycle 4 removed the forwarder's `!capturing()` gate (content.ts), so a
          // TOOL_HOTKEY can now arrive WHILE an element is selected (post-pill-grab /
          // post-dblclick SELECT_ELEMENT). Pressing `v`/`1` (selection) there would post
          // a WRONG CAPTURE_INTENT{false} while the live selection still demands capture
          // — the same-tick pointerEvents flicker the verifier traced. Read the live
          // appState (which already reflects the still-present selection / mid-
          // interaction even though `activeTool` lags one tick) and OR it with the
          // freshly-armed tool (whose non-selection value is not yet visible in
          // appState). The posted intent then always matches reality; the follow-up
          // onChange agrees (its change-gate sees no flip) instead of racing this post.
          const armedAppState = apiRef.current?.getAppState();
          lastWantsCaptureRef.current = armedAppState
            ? deriveWantsCapture(armedAppState as ChangeAppState) ||
              event.data.tool !== 'selection'
            : event.data.tool !== 'selection';
          reassertCaptureIntent();
        }
        return;
      }

      // Phase 6 (fix-cycle 2) — CREATE_TEXT enactor (double-click empty area -> text). The
      // content script's dblclick miss-branch grabbed (grabLatch=true + applyCapture) and
      // asks us to enact Excalidraw's native double-click-to-create-text at the given CLIENT
      // coords. Excalidraw 0.18.1 binds `handleCanvasDoubleClick` to the interactive canvas
      // and creates+opens a text editor from a `dblclick` whose `clientX/clientY` it reads —
      // BUT only while the Selection tool is active (verified in the bundle). This path only
      // fires from idle click-through, where the tool IS Selection, so we dispatch a
      // synthetic `dblclick` on the interactive canvas at (x,y) rather than forcing a tool
      // switch (which would both fail the Selection-only guard and not flush synchronously).
      // Focus the canvas first so the opened text editor receives typing. The resulting
      // editingTextElement makes `deriveWantsCapture` true -> capture engages via onChange.
      if (isCreateText(event.data)) {
        const { x, y } = event.data;
        focusCanvas();
        const canvas = document.querySelector('.excalidraw__canvas.interactive');
        if (canvas instanceof HTMLElement) {
          canvas.dispatchEvent(
            new MouseEvent('dblclick', {
              bubbles: true,
              cancelable: true,
              view: window,
              clientX: x,
              clientY: y,
            }),
          );
        }
        // Anti-flap sync-point: the text edit will post the intent flip via onChange;
        // re-assert un-gated to heal any prior loss.
        reassertCaptureIntent();
        return;
      }

      // Phase 6 (Pitfall 5) — FORCE_IDLE enactor. When the user releases via the
      // pill/hotkey WHILE a drawing tool is armed, the content script cannot simply
      // set pointerEvents:'none' (capture is a DERIVED signal it must never
      // override). Instead it asks us to change the INPUTS: reset the active tool to
      // Selection and clear the selection, so `deriveWantsCapture` itself drops to
      // false and the derived CAPTURE_INTENT re-posts {false}. Single source of
      // truth stays derived. Capture suppressed on the selection clear.
      if (isForceIdle(event.data)) {
        apiRef.current?.setActiveTool({ type: 'selection' });
        apiRef.current?.updateScene({
          appState: { selectedElementIds: {} },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        // Anti-flap sync-point (also a deterministic reassert — Pitfall 1).
        reassertCaptureIntent();
        return;
      }

      // Quick 260717-wmz — TRY_TEXT: arm the first-run text-created detector. The
      // content script (relaying the help guide's "Try it now" press) has already
      // grabbed the canvas; here we snapshot the ids of the CURRENT non-deleted text
      // elements as the baseline and arm the watcher. The onChange detector then
      // fires TEXT_CREATED on the first NEW text id (see onChange). Reading the live
      // scene at arm time (not at load) is what makes the success confirmation track
      // the user's REAL gesture and never a load-restored note.
      if (isTryText(event.data)) {
        const els = apiRef.current?.getSceneElements() ?? [];
        textWatchBaselineRef.current = new Set(
          els
            .filter((el) => el.type === 'text' && !el.isDeleted)
            .map((el) => el.id),
        );
        textWatchArmedRef.current = true;
        return;
      }

      // NOTE: SET_MODE is no longer consumed here — the display-only badge was
      // removed in 03-05; the always-interactive toolbar iframe (toolbar.html) now
      // owns mode display + the toggle. This file only translates the scene on
      // SCROLL_SYNC and re-keys on URL_PUSH.

      // Phase 4 — race-safe CLEAR_PAGE (PERSIST-04, Pitfall 3 / T-04-05). The SW
      // routes CLEAR_PAGE here (via the content script) ONLY while the overlay is
      // live, because THIS iframe owns the debounced autosave: a bare SW
      // db.notes.delete would be clobbered by a pending writePendingSave or the
      // unmount flush re-`put`ting the on-screen elements. The only race-free order
      // is: clear the scene (capture suppressed so it stays off the undo stack) ->
      // reset the hash gate so the now-empty scene is not re-saved -> drop the
      // pending snapshot + cancel the debounce -> THEN delete the record. Placed
      // BEFORE the isUrlPush early-return below (CLEAR_PAGE is not a URL_PUSH, so
      // that guard would otherwise swallow it).
      if (isClearPage(event.data)) {
        apiRef.current?.updateScene({
          elements: [],
          appState: { viewBackgroundColor: 'transparent' },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
        lastHashRef.current = hashElementsVersion([]);
        pendingSceneRef.current = null;
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = undefined;
        if (currentKeyRef.current) void db.notes.delete(currentKeyRef.current);
        hadNotesRef.current = false;
        window.parent?.postMessage(
          { type: NOTES_CHANGED, hasNotes: false },
          '*',
        );
        // Phase 6 (D3) — the scene is now empty, so the content-side hit-test cache
        // must be emptied too (a stale cache would let a dblclick re-grab a deleted
        // element). Push an empty ELEMENT_BOUNDS array.
        postElementBounds([]);
        return;
      }

      if (!isUrlPush(event.data)) return;

      const nextKey = event.data.normalizedUrl;
      if (nextKey === currentKeyRef.current) return;
      const previousKey = currentKeyRef.current;
      // CR-01: flush the OLD key's pending save BEFORE flipping the key, then
      // open the restore window (bump the epoch + mark restoring) so no save can
      // be armed under `nextKey` until its scene is actually painted by
      // handleKeyChange. The epoch supersedes any older in-flight restore.
      writePendingSave(previousKey);
      const epoch = ++rekeyEpochRef.current;
      isRestoringRef.current = true;
      currentKeyRef.current = nextKey;
      void handleKeyChange(epoch, previousKey, nextKey);
    }

    window.addEventListener('message', onMessage);

    // CR-01 FORWARDER (D-2): a keydown inside the focused Excalidraw canvas never
    // crosses the frame boundary to the HOST document, so the content script's
    // host-capture Alt+Shift+E hotkey can't fire once the canvas has focus. Forward
    // the exact combo to the parent so grab/release keeps working after drawing.
    //
    // Phase 6 (D2/D3): the posted message is now GRAB_TOGGLE (single-mode model — a
    // grab/release request the content script enacts on the one-shot grabLatch), not
    // the old mode-toggle. Only Alt+Shift+E is swallowed (preventDefault +
    // stopPropagation so Excalidraw never also sees it). The SAME capture-phase
    // handler grows an Escape branch: when the current derived intent is idle, post
    // RELEASE_GRAB — but WITHOUT preventDefault/stopPropagation (Pitfall 6), so
    // Excalidraw still processes Escape for deselect / cancel / close-dialog. Every
    // other key passes through untouched. '*' targetOrigin per WR-01.
    function onModeHotkey(e: KeyboardEvent) {
      if (e.altKey && e.shiftKey && e.code === 'KeyE') {
        e.preventDefault();
        e.stopPropagation();
        window.parent?.postMessage({ type: GRAB_TOGGLE }, '*');
        return;
      }
      // Escape-when-idle → explicit release request. NO preventDefault (Pitfall 6).
      if (e.key === 'Escape' && !lastWantsCaptureRef.current) {
        window.parent?.postMessage({ type: RELEASE_GRAB }, '*');
      }
    }
    window.addEventListener('keydown', onModeHotkey, true);

    // Phase 6 (ANCH-03 / D1 Layer 1) — capture-phase wheel interception: THE canvas
    // lock and the D1b delta source. Excalidraw 0.18.1 binds its `handleWheel` to the
    // component CONTAINER element in the BUBBLE phase (`{passive:false}`) — verified in
    // the installed bundle. A capture-phase listener on the iframe's own `window`
    // therefore fires BEFORE that handler every time, regardless of registration
    // order. Always preventDefault() + stopPropagation() so Excalidraw's handler never
    // runs (no wheel pan, no Ctrl/Cmd+wheel zoom, no trackpad pinch — Chromium delivers
    // pinch as ctrl+wheel) AND the browser never zooms the page. Then decide what to
    // forward to the host:
    //   - pointer down (mid-stroke): swallow — freezing wheel mid-stroke prevents a
    //     wheel tick from warping the in-progress line (D1b freeze, Pitfall 3).
    //   - Ctrl/Cmd (zoom gesture): swallow — do NOT scroll the page on a zoom attempt.
    //   - otherwise: post WHEEL_FORWARD{dx,dy}; the content script accumulates the
    //     deltas and window.scrollBy()s the HOST, and the drawings track via the
    //     existing SCROLL_SYNC loop (single scroll authority stays the host page).
    // '*' targetOrigin per WR-01 (Chromium drops a pinned extension origin for this
    // cross-process iframe).
    function onWheelCapture(e: WheelEvent) {
      e.preventDefault();
      e.stopPropagation();
      if (pointerDownRef.current) return; // mid-stroke freeze
      if (e.ctrlKey || e.metaKey) return; // zoom gesture — swallow, don't scroll
      window.parent?.postMessage(
        { type: WHEEL_FORWARD, dx: e.deltaX, dy: e.deltaY },
        '*',
      );
    }
    // Track pointer up/down in the SAME context as the wheel handler (capture phase
    // so Excalidraw's own pointer handlers cannot hide the event) — the mid-stroke
    // freeze decision is then synchronous with the wheel event (Pitfall 3).
    const onPointerDown = () => {
      pointerDownRef.current = true;
    };
    const onPointerUp = () => {
      pointerDownRef.current = false;
      // Phase 6 anti-flap (Pitfall 1) — pointerup is a low-frequency interaction
      // boundary; re-assert the current derived intent un-gated so a lost/reordered
      // CAPTURE_INTENT heals within one stroke.
      reassertCaptureIntent();
    };
    // keyup is the other cheap boundary (covers keyboard-driven idle/engage such as
    // Delete clearing the selection or a tool hotkey) — re-assert there too.
    const onKeyUp = () => {
      reassertCaptureIntent();
    };
    // Quick 260705-sna — UI_HOVER leave-detection. Once the content script flips
    // the iframe interactive because the pointer entered a chrome rect, the HOST
    // stops seeing pointermove — only THIS iframe can detect the pointer leaving
    // the chrome. Over the transparent canvas the event target is the
    // `.excalidraw__canvas` element (matches none of the chrome selectors), so
    // `closest` cleanly yields overUI=false there. Change-gated on
    // `lastOverUIRef` (one post per real flip, the lastWantsCaptureRef pattern).
    const onUiPointerMove = (e: PointerEvent) => {
      const overUI =
        e.target instanceof Element &&
        e.target.closest(UI_HOVER_SELECTOR) !== null;
      if (overUI !== lastOverUIRef.current) {
        lastOverUIRef.current = overUI;
        window.parent?.postMessage({ type: UI_HOVER, overUI }, '*');
      }
    };
    // Quick 260705-sna — viewport resize moves every chrome rect; re-measure
    // (rAF-deferred, change-gated inside postUiRects).
    const onUiResize = () => {
      scheduleUiRects();
    };
    window.addEventListener('wheel', onWheelCapture, {
      capture: true,
      passive: false,
    });
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointermove', onUiPointerMove, true);
    window.addEventListener('resize', onUiResize);

    // Quick 260705-sna — first measure once the initial Excalidraw paint is on
    // screen (rAF from the mount effect; scheduleUiRects' guard coalesces this
    // with any onChange-driven measure landing the same frame).
    scheduleUiRects();

    // Quick 260705-sna — persisted toolbar position. overlay.html is a
    // chrome-extension:// extension page, so `browser.storage.local` is
    // DIRECTLY available (no postMessage channel). Apply the `toolbar-bottom`
    // class on the iframe's own <html> (the hook the Task-1 CSS rules key on),
    // then re-measure the UI rects: a class flip repositions the whole toolbar
    // row but fires NO Excalidraw onChange, so the scheduleUiRects here is the
    // ONLY re-measure trigger for the move (the hover hit-test must follow the
    // repositioned chrome). Same on every subsequent storage.onChanged flip
    // (written by the toolbar pill's move button, possibly in another tab).
    function applyToolbarPosition(pos: unknown) {
      document.documentElement.classList.toggle(
        'toolbar-bottom',
        pos === 'bottom',
      );
      scheduleUiRects();
    }
    void browser.storage.local.get('toolbarPosition').then((res) => {
      applyToolbarPosition(res.toolbarPosition);
    });
    // Derive the listener type from the API itself (no fragile manual types).
    const onToolbarPositionChanged: Parameters<
      typeof browser.storage.onChanged.addListener
    >[0] = (changes, area) => {
      if (area !== 'local') return;
      const change = changes.toolbarPosition;
      if (!change) return;
      applyToolbarPosition(change.newValue);
    };
    browser.storage.onChanged.addListener(onToolbarPositionChanged);

    // Handshake: tell the content script we are now listening so it (re)sends the
    // page key. The content script's single onMount URL_PUSH races this React
    // mount and is normally lost (this listener attaches after it fires), which
    // would leave the page un-keyed forever. Posting OVERLAY_READY to the parent
    // closes that race deterministically — the content script answers with the
    // current key. targetOrigin '*' mirrors the inbound contract (the parent is
    // the host page frame; only it injected this iframe and only it answers).
    window.parent?.postMessage({ type: OVERLAY_READY }, '*');

    return () => {
      window.removeEventListener('message', onMessage);
      window.removeEventListener('keydown', onModeHotkey, true);
      // Phase 6 — remove the capture-phase wheel lock + pointer-tracking listeners
      // so no leaked capture-phase listeners survive a remount (they would double
      // preventDefault every wheel and desync `pointerDownRef`). Same {capture:true}
      // registration flags must be passed to removeEventListener to match.
      window.removeEventListener('wheel', onWheelCapture, { capture: true });
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
      window.removeEventListener('keyup', onKeyUp, true);
      // Quick 260705-sna — remove the UI-hover leave-detection + resize
      // re-measure listeners (matching capture flags) and the toolbar-position
      // storage subscription.
      window.removeEventListener('pointermove', onUiPointerMove, true);
      window.removeEventListener('resize', onUiResize);
      browser.storage.onChanged.removeListener(onToolbarPositionChanged);
      // Flush any pending save on unmount so the last strokes survive the
      // overlay being torn down.
      writePendingSave(currentKeyRef.current);
    };
    // onMessage/handleKeyChange/onModeHotkey close over stable refs; mount once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Excalidraw
        excalidrawAPI={(api) => {
          apiRef.current = api;
        }}
        handleKeyboardGlobally={false}
        onChange={onChange}
        // First-paint restore (RESEARCH Pattern 2). Reads the key the moment
        // Excalidraw invokes the loader; if no URL_PUSH has arrived yet the
        // scene starts transparent/empty and the URL_PUSH handler's re-key path
        // repaints it once the key lands (covers the 02-02 mount race).
        initialData={async () => {
          const key = currentKeyRef.current;
          const rec = key ? await db.notes.get(key) : undefined;
          if (rec) {
            const scene = sceneToInitialData(rec.scene);
            lastHashRef.current = hashElementsVersion(scene.elements);
            return scene;
          }
          return { appState: { viewBackgroundColor: 'transparent' } };
        }}
      />
    </div>
  );
}
