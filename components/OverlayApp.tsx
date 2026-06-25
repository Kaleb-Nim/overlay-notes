import { type ComponentProps, useEffect, useRef } from 'react';
import {
  CaptureUpdateAction,
  Excalidraw,
  hashElementsVersion,
} from '@excalidraw/excalidraw';
import { db, type NoteRecord } from '@/lib/db';
import { sceneToInitialData, serializeScene } from '@/lib/serialize';
import { isUrlPush, OVERLAY_READY } from '@/components/messages';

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
 * Deliberately NOT here: the pointerEvents browse-mode toggle (Phase 3).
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
    const record: NoteRecord = {
      normalizedUrl: key,
      schemaVersion: 1,
      scene,
      elementCount: pending.elements.length,
      // createdAt is preserved on update via Dexie's put-then-modify is overkill
      // here; we set both and let a later sync layer reconcile. updatedAt is the
      // authoritative recency field (indexed). A future read-modify-write could
      // keep the original createdAt; for v1 the put overwrites with `now`.
      createdAt: now,
      updatedAt: now,
    };
    void db.notes.put(record);
  }

  // Autosave pipeline (RESEARCH Pattern 1): hash-gate, then (re)arm a trailing
  // debounce that snapshots the scene and writes it for the CURRENT key.
  const onChange: OnChange = (elements, appState, files) => {
    const hash = hashElementsVersion(elements);
    if (hash === lastHashRef.current) return; // pointer move / no structural change
    lastHashRef.current = hash;

    pendingSceneRef.current = { elements, appState, files };
    clearTimeout(saveTimerRef.current);
    const keyAtArm = currentKeyRef.current;
    saveTimerRef.current = setTimeout(() => {
      writePendingSave(keyAtArm);
    }, AUTOSAVE_DEBOUNCE_MS);
  }

  // Re-key orchestration: flush the OLD key's pending save first so the user's
  // last strokes are not lost (Pitfall 3), then load the NEW key's record and
  // repaint the live canvas with capture suppressed so the restore never lands
  // on the undo stack (Pitfall 4). Also covers the 02-02 first-mount race: if
  // the very first URL_PUSH arrives after Excalidraw's initialData has already
  // resolved (with no key), this path repaints with the restored record.
  async function handleKeyChange(previousKey: string | null, nextKey: string) {
    writePendingSave(previousKey);

    const api = apiRef.current;
    if (!api) return; // not yet mounted; initialData will pick up currentKeyRef

    const rec = await db.notes.get(nextKey);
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
  }

  // Receive + validate URL_PUSH from the content script. The origin contract:
  // the SEND side (entrypoints/content.ts) pins `targetOrigin` to the extension
  // origin (browser.runtime.getURL('/')), which matches THIS iframe's document
  // origin (overlay.html is a chrome-extension:// WAR) — so Chromium delivers the
  // message to this iframe and nowhere else (T-02-02I, the real delivery guard).
  //
  // We deliberately do NOT gate on `event.origin`: `MessageEvent.origin` is the
  // SENDER's origin, and the content script runs in the HOST page's JS world, so
  // every URL_PUSH it sends is stamped with the host page origin (e.g.
  // https://example.com), never the extension origin. An `event.origin === extension
  // origin` check could therefore never accept a real push — that was the bug that
  // kept currentKeyRef null and disarmed persistence. Shape validation via
  // `isUrlPush` is now the sole guard.
  //
  // Accepted trade-off (matches the already-accepted T-02-02T posture): a
  // same-origin host-page script could post a forged URL_PUSH, but its only effect
  // is to re-key THIS page's own canvas — no cross-page access and no data
  // exfiltration, since the iframe only ever reads/writes the record for the key
  // it is handed.
  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!isUrlPush(event.data)) return;

      const nextKey = event.data.normalizedUrl;
      if (nextKey === currentKeyRef.current) return;
      const previousKey = currentKeyRef.current;
      currentKeyRef.current = nextKey;
      void handleKeyChange(previousKey, nextKey);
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
