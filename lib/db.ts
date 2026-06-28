/**
 * lib/db.ts — the per-page IndexedDB note store (Dexie).
 *
 * LOAD-BEARING ARCHITECTURE DECISION: this database is instantiated and OWNED in
 * the IFRAME overlay document (chrome-extension:// origin), NOT in the MV3 service
 * worker. The service worker is killed arbitrarily by Chromium and has a documented
 * record of losing in-flight IndexedDB transactions mid-write (Chromium 40733525) —
 * exactly the moment autosave runs. The iframe document is long-lived while the
 * overlay is open (which is when writes happen), so owning the DB there avoids that
 * loss. Both contexts are chrome-extension origin, so notes stay extension-owned and
 * DevTools-visible either way (PERSIST-05). The service worker stays a lightweight
 * relay and is the natural future home for a cloud-sync push.
 *
 * The record carries sync-ready fields (normalized-URL primary key, schemaVersion,
 * createdAt, updatedAt) so cloud sync can be layered on later without a rewrite
 * (PERSIST-06), and a future schema bump can migrate rows in place via
 * db.version(2).stores(...).upgrade(...) — see the commented example below.
 */

import Dexie, { type Table } from 'dexie';

export interface NoteRecord {
  /** Primary key: the shared save/restore key from normalizeUrl() (PERSIST-02/06). */
  normalizedUrl: string;
  /** Record-level version for forward migration (PERSIST-06). */
  schemaVersion: number;
  /** serializeAsJSON(..., 'database') output, stored as the raw string (RESEARCH Open Q3). */
  scene: string;
  /** Cheap "has notes?" signal — feeds the Phase-4 badge without parsing the scene. */
  elementCount: number;
  /** Epoch ms when the record was first created (PERSIST-06). */
  createdAt: number;
  /** Epoch ms of the last write, indexed for recency queries (PERSIST-06). */
  updatedAt: number;
}

export class NotesDB extends Dexie {
  notes!: Table<NoteRecord, string>;

  constructor() {
    super('overlay-notes');
    // '&normalizedUrl' = unique primary key; 'updatedAt' = secondary index.
    this.version(1).stores({ notes: '&normalizedUrl, updatedAt' });

    // Forward-compat demo (PERSIST-06 "without a rewrite"): a future v2 can add
    // fields/indexes and migrate existing rows in place, leaving v1 untouched:
    //
    // this.version(2)
    //   .stores({ notes: '&normalizedUrl, updatedAt, *tags' })
    //   .upgrade((tx) =>
    //     tx.table('notes').toCollection().modify((r) => {
    //       r.tags = [];
    //     }),
    //   );
  }
}

/** Module-level singleton — instantiated and used only in the iframe overlay context. */
export const db = new NotesDB();

/** Cheap badge signal (PERSIST-03): true when the URL has a saved record with elements. */
export async function hasNotes(url: string): Promise<boolean> {
  return (((await db.notes.get(url))?.elementCount) ?? 0) > 0;
}

/** One-shot clear-all delete (PERSIST-04). Safe from the SW (single delete, not a burst write). */
export async function deleteNote(url: string): Promise<void> {
  await db.notes.delete(url);
}
