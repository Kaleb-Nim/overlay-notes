/**
 * lib/serialize.ts — centralized Excalidraw scene <-> stored-string wrappers.
 *
 * Two reasons this lives in one place rather than inlined at the call sites:
 *
 *   1. The 'database' serialize type is load-bearing. serializeAsJSON(..., 'database')
 *      strips the transient appState (and the `collaborators` Map, which is not
 *      JSON-serializable) and keeps a stable, round-trippable shape. Never hand-roll
 *      JSON.stringify of elements + appState — it bloats/corrupts the record.
 *
 *   2. A stored record is UNTRUSTED INPUT on read (it may be malformed or from an
 *      older schema). sceneToInitialData wraps JSON.parse + restore in a single
 *      try/catch boundary so a corrupt/old record cannot crash the overlay
 *      (RESEARCH Pitfall 5 / threat T-02-05). On failure it logs and returns an
 *      empty transparent scene — it does NOT delete the bad record, which may be
 *      recoverable after a fix.
 *
 * Every restore path also FORCES `viewBackgroundColor: 'transparent'` so a scene
 * saved with an opaque background can never hide the host page (RESEARCH Pitfall 6).
 */

import { restore, serializeAsJSON } from '@excalidraw/excalidraw';

type SerializeArgs = Parameters<typeof serializeAsJSON>;
type SceneElements = SerializeArgs[0];
type SceneAppState = SerializeArgs[1];
type SceneFiles = SerializeArgs[2];

type RestoredData = ReturnType<typeof restore>;

/**
 * Serialize a live Excalidraw scene to the storable 'database' JSON string.
 * The returned string is exactly what `sceneToInitialData` consumes on restore.
 */
export function serializeScene(
  elements: SceneElements,
  appState: SceneAppState,
  files: SceneFiles,
): string {
  return serializeAsJSON(elements, appState, files, 'database');
}

/**
 * Parse + restore a stored scene string into Excalidraw initial data.
 *
 * Treats `raw` as untrusted: JSON.parse + restore run inside a try/catch. On any
 * failure it logs and returns an empty transparent scene rather than throwing, so a
 * single corrupt/old record cannot take down the iframe overlay (Pitfall 5). The
 * background is forced transparent on every successful restore (Pitfall 6).
 */
export function sceneToInitialData(raw: string): {
  elements: RestoredData['elements'];
  appState: RestoredData['appState'];
} {
  try {
    const parsed = JSON.parse(raw);
    const data = restore(parsed, null, null, { repairBindings: true });
    return {
      elements: data.elements,
      appState: { ...data.appState, viewBackgroundColor: 'transparent' },
    };
  } catch (err) {
    console.error('[overlay-notes] failed to restore stored scene; using empty scene', err);
    return {
      elements: [],
      appState: { viewBackgroundColor: 'transparent' } as RestoredData['appState'],
    };
  }
}
