import { type ComponentProps, useEffect, useRef, useState } from 'react';
import {
  CaptureUpdateAction,
  Excalidraw,
  hashElementsVersion,
} from '@excalidraw/excalidraw';
import { db, type NoteRecord } from '@/lib/db';
import { sceneToInitialData, serializeScene } from '@/lib/serialize';
import {
  isScrollSync,
  isSetMode,
  isUrlPush,
  OVERLAY_READY,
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

// Trailing autosave debounce. ADOPTED DEFAULT A3 (range 500-800 ms): 600 ms is
// long enough to coalesce a burst of strokes into one IndexedDB write yet short
// enough that closing the tab rarely loses the last stroke. Tunable.
const AUTOSAVE_DEBOUNCE_MS = 600;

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
 * Phase-3 scroll anchoring + mode indicator ARE wired here (this file owns the
 * iframe-side Excalidraw viewport — ANCH-01/02, MODE-02/03):
 * - A validated `SCROLL_SYNC` branch on the same window-message listener applies
 *   the NEGATED host scroll offset via `updateScene({ appState: { scrollX, scrollY },
 *   captureUpdate: CaptureUpdateAction.NEVER })` so element document coordinates
 *   stay pinned to the page as it scrolls/resizes/page-zooms. The offset is cached
 *   and re-primed after every restore/re-key (Pitfall 6) and is NEVER persisted.
 * - A validated `SET_MODE` branch drives a React `mode` mirror that repaints an
 *   always-visible, non-interactive in-iframe badge. It is a PAINTED element
 *   (`pointerEvents:'none'`), so it stays visible in browse mode where the parent
 *   iframe is `pointer-events:none` (Pitfall 5).
 *
 * Still NOT here: the `pointerEvents` browse-mode flip itself lives in the content
 * script (it owns the iframe element); this file only consumes SET_MODE to display
 * the current mode and SCROLL_SYNC to translate the scene.
 */
export function OverlayApp() {
  // The Excalidraw imperative handle, captured via the `excalidrawAPI` prop and
  // used for the re-key `updateScene` repaint.
  const apiRef = useRef<ExcalidrawAPI | null>(null);

  // Phase-3 mode mirror (MODE-02). The content script OWNS the mode (it flips the
  // iframe element's `pointerEvents`); this is a read-only display mirror updated
  // via SET_MODE so the in-iframe indicator repaints on every mode change. Stored
  // in React state (not a ref) precisely because it must trigger a re-render of
  // the badge. Initialized to 'annotate' to match the content-script default on
  // overlay-on; a lost initial SET_MODE is therefore harmless (the badge already
  // shows the correct starting mode — 03-01 best-effort initial post).
  const [mode, setMode] = useState<'annotate' | 'browse'>('annotate');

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
  }

  // Autosave pipeline (RESEARCH Pattern 1): hash-gate, then (re)arm a trailing
  // debounce that snapshots the scene and writes it for the CURRENT key.
  const onChange: OnChange = (elements, appState, files) => {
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
    } finally {
      // Only the CURRENT (not superseded) re-key may reopen the save path: a
      // stale restore that returned early above left `isRestoringRef` owned by
      // the newer re-key, so guard on the epoch before clearing.
      if (epoch === rekeyEpochRef.current) isRestoringRef.current = false;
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

      // Phase-3 SET_MODE (MODE-02): mirror the content-script-owned mode so the
      // in-iframe indicator repaints. View-only — this branch never flips
      // pointerEvents (the content script owns that on the iframe ELEMENT, which
      // is unreachable from inside the iframe document).
      if (isSetMode(event.data)) {
        setMode(event.data.mode);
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
      // Flush any pending save on unmount so the last strokes survive the
      // overlay being torn down.
      writePendingSave(currentKeyRef.current);
    };
    // onMessage/handleKeyChange close over stable refs; mount the listener once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // MODE-02/03 indicator appearance. Distinct color + glyph + label per mode so
  // the current mode is unmissable at a glance.
  const isAnnotate = mode === 'annotate';

  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      {/*
        Always-visible mode indicator (MODE-02 / RESEARCH Pattern 4 option 3): a
        sibling fixed-position badge INSIDE the iframe wrapper — most placement /
        contrast control, fully isolated from host CSS. It is a PAINTED,
        NON-INTERACTIVE element: `pointerEvents: 'none'` means it never intercepts
        canvas input AND (crucially) it stays VISIBLE when the parent iframe is
        `pointer-events:none` in browse mode — pointer-events disables
        interactivity, not painting (Pitfall 5). It only DISPLAYS state; the way
        back from browse -> annotate is the content-script Alt+Shift+E hotkey, not
        this badge (a click-through iframe can't receive the click anyway).
      */}
      <div
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 12,
          right: 12,
          zIndex: 2147483647,
          pointerEvents: 'none',
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 12px',
          borderRadius: 9999,
          fontFamily:
            'ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          fontSize: 13,
          fontWeight: 600,
          lineHeight: 1,
          color: '#ffffff',
          background: isAnnotate
            ? 'rgba(34, 139, 84, 0.95)'
            : 'rgba(71, 85, 105, 0.95)',
          border: `2px solid ${isAnnotate ? '#16a34a' : '#94a3b8'}`,
          boxShadow: '0 2px 8px rgba(0, 0, 0, 0.35)',
          userSelect: 'none',
        }}
      >
        <span aria-hidden="true">{isAnnotate ? '✏️' : '👁️'}</span>
        <span>{isAnnotate ? 'Annotate' : 'Browse'}</span>
      </div>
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
