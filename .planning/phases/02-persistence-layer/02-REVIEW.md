---
phase: 02-persistence-layer
reviewed: 2026-06-25T00:00:00Z
depth: standard
files_reviewed: 7
files_reviewed_list:
  - lib/db.ts
  - lib/normalizeUrl.ts
  - lib/serialize.ts
  - components/messages.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - .claude/skills/chrome-extension-dev/scripts/persist-validate.cjs
findings:
  critical: 2
  warning: 6
  info: 4
  total: 12
status: issues_found
resolved:
  - CR-01
  - CR-02
  - WR-01
  - WR-02
resolved_in: 4bd35e1
open_after_resolution: 6
---

# Phase 2: Code Review Report

> **Resolution (2026-06-25, commit `4bd35e1`):** Both Criticals and two related Warnings
> were fixed during phase execution and re-verified green against the live `persist-validate.cjs`
> harness (all four assertions PASS):
> - **CR-01** — re-key save race closed via a re-key epoch + `isRestoringRef` guard
>   (flush old key before flip; suppress autosave arming during the async restore; epoch-check
>   so a stale restore can't clobber a newer key).
> - **CR-02** — `createdAt` now preserved via a read-modify-write Dexie `'rw'` transaction.
> - **WR-01** — corrected the stale `targetOrigin` comment to describe the real `'*'` send +
>   shape-validation receiver contract (accepted T-02-02 posture).
> - **WR-02** — `URL_PUSH` listener now gated on `event.source !== window.parent`.
>
> **Open for user triage (6):** WR-03 (fire-and-forget unmount flush can lose last strokes),
> WR-04 (empty-string key accepted), WR-05 (`normalizeUrl` can throw out of monkeypatched
> `pushState`), WR-06 (history-patch teardown can clobber a third-party patch), plus the 4 Info items.

**Reviewed:** 2026-06-25
**Depth:** standard
**Files Reviewed:** 7
**Status:** issues_found

## Summary

Reviewed the Phase-2 persistence layer: the Dexie note store (`lib/db.ts`), the
URL key normalizer (`lib/normalizeUrl.ts`), scene serialize/restore wrappers
(`lib/serialize.ts`), the cross-context message contract (`components/messages.ts`),
the content-script URL sender + SPA watcher (`entrypoints/content.ts`), the
iframe-side autosave/restore engine (`components/OverlayApp.tsx`), and the
Playwright validation harness (`.claude/skills/.../persist-validate.cjs`).

The architecture is coherent and the documentation is unusually thorough, but the
thoroughness masks two correctness defects that the prose actively asserts are
handled. The most serious is a **re-key data-corruption race** in `OverlayApp.tsx`:
the key ref is flipped synchronously while the async restore is still in flight,
so a stroke drawn (or a final `onChange` fired) during that window is saved under
the *new* page's key — the exact cross-page leak the comments claim is prevented.
The second is **`createdAt` being silently destroyed on every autosave**, which
breaks the sync-readiness invariant the schema was explicitly designed for. There
is also a factual contradiction between the documented postMessage origin contract
in `OverlayApp.tsx` and what `content.ts` actually sends, which undermines the
security reasoning recorded for T-02-02.

The normalizer and serialize wrappers are sound. The harness is test code and
weighted lower; one assertion gap is noted as Info.

## Critical Issues

### CR-01: Re-key race writes the OLD page's strokes under the NEW page's key

**File:** `components/OverlayApp.tsx:118-129, 137-162, 183-192`

**Issue:** On a URL change, `onMessage` flips the key **synchronously** and then
kicks off the restore **asynchronously**:

```ts
const previousKey = currentKeyRef.current;
currentKeyRef.current = nextKey;          // <-- key is now nextKey
void handleKeyChange(previousKey, nextKey); // async: awaits db.notes.get(nextKey)
```

`handleKeyChange` then `await`s `db.notes.get(nextKey)` before it repaints the
canvas with `updateScene`. During that await window the canvas still shows the
**old page's** scene, but `currentKeyRef.current` already equals `nextKey`. If an
`onChange` fires in that window — a user stroke on an SPA route transition, or
Excalidraw emitting a trailing change for the still-rendered old scene — the
debounce arms with `keyAtArm = currentKeyRef.current = nextKey`:

```ts
const keyAtArm = currentKeyRef.current; // == nextKey, but elements are page A's
saveTimerRef.current = setTimeout(() => writePendingSave(keyAtArm), 600);
```

The result is page A's elements persisted under page B's key — the precise
cross-page leak the file header and the T-02-02 notes claim is structurally
impossible. `writePendingSave(previousKey)` flushing the old pending save does not
protect against this, because the offending `onChange` happens *after* that flush,
during the `await`.

There is a second, related corruption vector: `handleKeyChange` sets
`lastHashRef.current = hashElementsVersion(scene.elements)` and calls
`updateScene` to repaint the restored scene. `updateScene` itself triggers
`onChange`. If a real user `onChange` is interleaved between the `await` resolving
and `updateScene` completing, the hash gate can be left pointing at the wrong
scene, either dropping a legitimate save or re-saving the restored scene back over
itself.

**Fix:** Make the key flip atomic with the repaint. Capture an epoch/token at the
start of `handleKeyChange`, gate `onChange` on it, and do not let the key be
"live" for saves until the restore has actually painted. Minimal version:

```ts
const rekeyEpochRef = useRef(0);

function onMessage(event: MessageEvent) {
  if (!isUrlPush(event.data)) return;
  const nextKey = event.data.normalizedUrl;
  if (nextKey === currentKeyRef.current) return;
  const previousKey = currentKeyRef.current;
  writePendingSave(previousKey);        // flush old key BEFORE flipping
  const epoch = ++rekeyEpochRef.current;
  currentKeyRef.current = nextKey;
  void handleKeyChange(epoch, previousKey, nextKey);
}

async function handleKeyChange(epoch: number, prev: string | null, next: string) {
  const api = apiRef.current;
  if (!api) return;
  const rec = await db.notes.get(next);
  if (epoch !== rekeyEpochRef.current) return; // superseded by a newer re-key
  const scene = rec ? sceneToInitialData(rec.scene) : EMPTY;
  lastHashRef.current = hashElementsVersion(scene.elements);
  api.updateScene({ ...scene, captureUpdate: CaptureUpdateAction.NEVER });
}
```

And in `onChange`, discard changes that race a pending re-key by checking the
epoch, or suppress the gate update while a restore is in flight. The key point is
that no save may be armed under `nextKey` until `nextKey`'s scene is actually on
the canvas.

### CR-02: `createdAt` is overwritten on every autosave, destroying the sync-readiness invariant

**File:** `components/OverlayApp.tsx:101-113`; schema contract in `lib/db.ts:30-34`

**Issue:** `db.notes.put(record)` replaces the entire record on every write, and
`writePendingSave` sets `createdAt: now` unconditionally:

```ts
const now = Date.now();
const record: NoteRecord = {
  normalizedUrl: key,
  ...
  createdAt: now,   // <-- overwrites the original creation time on EVERY save
  updatedAt: now,
};
void db.notes.put(record);
```

`lib/db.ts` documents `createdAt` as "Epoch ms when the record was **first
created**" and the whole schema is justified (PERSIST-06) as carrying
"sync-ready fields ... so cloud sync can be layered on later without a rewrite."
A `createdAt` that equals `updatedAt` after the first autosave is not sync-ready —
it is wrong data. The inline comment even acknowledges this ("for v1 the put
overwrites with `now`") but ships the defect anyway, silently violating the
field's own contract. Any future sync/conflict-resolution that trusts `createdAt`
will mis-order records.

**Fix:** Read-modify-write to preserve the original `createdAt`, done inside a
Dexie transaction so it is atomic against concurrent writes:

```ts
await db.transaction('rw', db.notes, async () => {
  const existing = await db.notes.get(key);
  await db.notes.put({
    normalizedUrl: key,
    schemaVersion: 1,
    scene,
    elementCount: pending.elements.length,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  });
});
```

If the read cost is unwanted, use Dexie's `update`/`modify` for the
already-exists path and `add` for the first write. Either way `createdAt` must be
set once and never rewritten.

## Warnings

### WR-01: Documented send-side origin contract contradicts the actual `content.ts` code

**File:** `components/OverlayApp.tsx:164-168` vs `entrypoints/content.ts:78-86`

**Issue:** The inbound-message comment in `OverlayApp.tsx` states the security
contract as:

> "the SEND side (entrypoints/content.ts) pins `targetOrigin` to the extension
> origin (browser.runtime.getURL('/')), which matches THIS iframe's document
> origin ... so Chromium delivers the message to this iframe and nowhere else
> (T-02-02I, the real delivery guard)."

But `content.ts` does the **opposite** — it sends with `targetOrigin: '*'` and the
adjacent comment there explains at length *why* pinning to the extension origin is
impossible (Chromium drops it). So `OverlayApp.tsx` documents a delivery guard
("nowhere else") that does not exist; the real posture is "broadcast with `'*'`,
relying solely on shape validation." This is not a cosmetic doc drift — it is the
recorded security justification for accepting T-02-02, and it asserts a
confidentiality guarantee the code does not provide. A future reader auditing the
threat model will trust a guard that isn't there.

**Fix:** Correct the `OverlayApp.tsx` comment to match reality: the send side uses
`'*'`, there is no targetOrigin delivery guard, and `isUrlPush` shape validation
(plus the accepted same-origin-forgery residual) is the *only* control. Keep the
two files' security narratives in sync.

### WR-02: Inbound `URL_PUSH` is not gated on `event.source`, unlike the READY handshake

**File:** `components/OverlayApp.tsx:183-192`

**Issue:** The content script tightens its READY listener with
`if (event.source !== currentIframe?.contentWindow) return;`
(`content.ts:167`). The iframe's `URL_PUSH` handler has no symmetric check — it
accepts a `URL_PUSH` from *any* window that can post to it, gated only by shape.
While the comment argues the residual forgery surface is limited to re-keying this
page's own canvas, the cheap, free hardening is to require the message come from
the parent:

```ts
if (event.source !== window.parent) return;
if (!isUrlPush(event.data)) return;
```

This costs nothing, matches the asymmetric `event.source` check already used for
READY, and removes sibling-frame / unexpected-source forgery from the surface.

**Fix:** Add `if (event.source !== window.parent) return;` as the first line of
`onMessage`, mirroring the content script's READY guard.

### WR-03: Unmount/toggle-off flush is fire-and-forget; the last save can be lost

**File:** `components/OverlayApp.tsx:205-210, 113`; `entrypoints/content.ts:119-127`

**Issue:** The cleanup effect calls `writePendingSave(currentKeyRef.current)` to
"flush any pending save on unmount so the last strokes survive." But
`writePendingSave` ends in `void db.notes.put(record)` — fire-and-forget. On a
toggle-off, `content.ts` calls `ui.remove()` which tears down the iframe document
synchronously right after React's cleanup runs. The IndexedDB `put` transaction
may not have committed before the iframe (and its IndexedDB connection) is
destroyed, losing the final strokes — defeating the stated purpose of the flush.
React cleanup cannot be async, so awaiting here is not directly possible.

**Fix:** Either (a) flush on a `visibilitychange`/`pagehide` handler *before* the
teardown path, (b) have the content script signal an intent-to-close, await an
ack from the iframe that the flush committed, then `ui.remove()`, or (c) at
minimum keep the DB write resilient by not relying on the synchronous-teardown
flush as the primary durability mechanism (the debounce already covers steady
state; document that the very last sub-600ms stroke before toggle-off is
best-effort). Today the comment overpromises ("survive the overlay being torn
down") relative to what fire-and-forget on a destroyed context can guarantee.

### WR-04: `isUrlPush` accepts the empty string as a valid DB key

**File:** `components/messages.ts:77-84`; consumed at `components/OverlayApp.tsx:185-190`

**Issue:** `isUrlPush` validates `typeof normalizedUrl === 'string'` only. The
empty string passes and would be used directly as a Dexie primary key in
`db.notes.get('')` / `db.notes.put({ normalizedUrl: '' })`. While `normalizeUrl`
never returns `''` for a valid href, the guard is presented as *the* input
validation boundary for an untrusted cross-context message (a forged push can
carry any string). A degenerate `''` key silently creates a junk record.

**Fix:** Tighten the guard to reject empty/whitespace keys:

```ts
typeof (msg as { normalizedUrl?: unknown }).normalizedUrl === 'string' &&
(msg as { normalizedUrl: string }).normalizedUrl.length > 0
```

Optionally assert it parses as an absolute URL.

### WR-05: `normalizeUrl` throws on non-absolute / opaque inputs with no guard at the boundary

**File:** `lib/normalizeUrl.ts:42`; called at `entrypoints/content.ts:81`

**Issue:** `new URL(href)` throws `TypeError` on an invalid/relative href. In
`content.ts`, `sendUrlPush` calls `normalizeUrl(location.href)` with no try/catch.
For normal http(s) pages `location.href` is always absolute, but the content
script matches `<all_urls>`, which includes pages where `location.href` can be
unusual (e.g. `about:`-style or sandboxed contexts) or where a hostile page has
tampered with `location` accessors. An uncaught throw inside the monkeypatched
`history.pushState` wrapper (`sendUrlPush` is the route-change callback) would
propagate into the host page's own `pushState` call site, breaking host
navigation — a host-page-breaking side effect the isolation model is supposed to
prevent.

**Fix:** Guard the normalize + send, and never let the route-change callback throw
into host code:

```ts
function sendUrlPush() {
  const win = currentIframe?.contentWindow;
  if (!win) return;
  let normalizedUrl: string;
  try { normalizedUrl = normalizeUrl(location.href); }
  catch { return; }
  win.postMessage({ type: URL_PUSH, normalizedUrl } satisfies UrlPushMessage, '*');
}
```

### WR-06: `history` monkeypatch teardown can restore a stale/wrong function

**File:** `entrypoints/content.ts:93-115`

**Issue:** `onRouteChange` captures `history[method]` at install time and restores
it on teardown. If the overlay is toggled on, then the host page (or another
extension) replaces `history.pushState` while the overlay is active, the teardown
overwrites that newer wrapper with the originally-captured function, silently
removing the other party's patch. Conversely, if anything wraps on top of our
wrapper, our teardown leaves their wrapper pointing at a now-detached closure.
This is the classic monkeypatch-stacking hazard; the file's own comment
acknowledges a hostile page "could re-patch history," but the teardown path makes
the benign-collision case lossy too.

**Fix:** Only restore if the current value is still our wrapper; otherwise leave it
alone:

```ts
for (const method of ['pushState', 'replaceState'] as const) {
  if (history[method] === patched[method]) {
    history[method] = original[method] as History[typeof method];
  }
}
```

(track the `patched` reference you installed, compare before restoring).

## Info

### IN-01: Harness draws one rectangle but asserts `restoredCount === drewCount` without observing the live canvas

**File:** `.claude/skills/chrome-extension-dev/scripts/persist-validate.cjs:232-235`

**Issue:** The save→restore assertion uses `restoredCount === drewCount`. Because
the harness reads the *persisted record* on both sides (not the live React scene),
this proves the record was not mutated by reload, but it does not independently
prove the canvas actually repainted the restored elements (the in-memory restore
is never observed). The test can pass even if `initialData`/re-key restore failed
to paint, as long as the stored record is intact. This is acceptable for a v1
record-level harness but the PASS does not fully cover "auto-restore" as a
user-visible outcome.

**Fix:** If feasible, additionally assert against the live scene (e.g. count
`.excalidraw` rendered elements, or expose a debug count), or document explicitly
that the harness validates record persistence, not on-canvas repaint.

### IN-02: `web_accessible_resources` exposes `overlay.html` to `<all_urls>`, enabling extension fingerprinting

**File:** `wxt.config.ts:31-36`

**Issue:** Declaring `overlay.html` web-accessible to `matches: ['<all_urls>']`
lets any page probe `chrome-extension://<id>/overlay.html` and detect the
extension's presence/ID. This is inherent to the iframe-overlay architecture and
likely accepted, but it is a real (low) information-disclosure surface worth an
explicit note in the threat model rather than leaving it implicit.

**Fix:** Document the fingerprinting trade-off alongside T-01-04, or use
`use_dynamic_url` if/when the design can tolerate rotating resource URLs (noted as
intentionally off here for stable asset paths).

### IN-03: `onChange` arrow assignment missing terminating semicolon (style/ASI)

**File:** `components/OverlayApp.tsx:118-129`

**Issue:** `const onChange: OnChange = (…) => { … }` has no closing semicolon at
line 129, unlike the surrounding statements. Harmless under ASI but inconsistent
with the file's own style and a minor footgun if code is later appended.

**Fix:** Add the trailing `;`.

### IN-04: `lastHashRef` initialized to `0` can collide with a real empty-scene hash

**File:** `components/OverlayApp.tsx:84, 119-121`

**Issue:** The change gate seeds `lastHashRef` to `0`. If `hashElementsVersion`
ever returns `0` for some genuine scene state, the very first `onChange` for that
state would be treated as "no change" and skipped. The probability is negligible
and the first real stroke changes the hash, but seeding to a sentinel that the
hash function cannot produce (e.g. `-1`, or a separate "unset" boolean) removes
the theoretical first-save-drop.

**Fix:** Use an explicit "unset" sentinel/flag rather than `0` as the initial
compare value.

---

_Reviewed: 2026-06-25_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
