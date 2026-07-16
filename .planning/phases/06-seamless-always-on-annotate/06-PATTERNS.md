# Phase 6: Seamless Always-On Annotate - Pattern Map

**Mapped:** 2026-07-05
**Files analyzed:** 6 modified (no net-new files — this is a demolition/refactor phase)
**Analogs found:** 6 / 6 (every touched file is its own best analog — the patterns to copy live in-file and in sibling files)

> This is a REFACTOR phase. There are no green-field files: every artifact already exists and is being rewritten, extended, or slimmed. "Analog" here = the in-repo pattern the new code must mirror (the same-file established idiom or a sibling file's proven approach). The RESEARCH.md Demolition Map (lines 347-364) and Message-triad table (lines 330-345) are the authoritative change list; this document maps each change to the concrete code excerpt it should copy.

## File Classification

| Modified File | Role | Data Flow | Closest Analog (pattern source) | Match Quality |
|---------------|------|-----------|---------------------------------|---------------|
| `components/messages.ts` | config (message contracts) | event-driven / pub-sub | itself — existing triad+guard idiom (CAPTURE_INTENT, SCROLL_SYNC) | exact (self) |
| `entrypoints/content.ts` | controller (host-frame owner) | event-driven / request-response | itself — listener lifecycle + rAF bridge + capture-phase hotkey | exact (self) |
| `components/OverlayApp.tsx` | component (iframe React app) | event-driven / transform | itself — onChange derivation + updateScene NEVER + hash-gate | exact (self) |
| `components/ToolbarApp.tsx` | component (pill UI) | request-response | itself — SET_MODE mirror + click→post pattern | exact (self) |
| `components/PopupApp.tsx` | component (popup UI) | request-response | itself — GET_TAB_STATE snapshot render | exact (self) |
| `entrypoints/background.ts` | service (SW state authority) | request-response / pub-sub | itself — TabState Map + REPORT_STATE fold | exact (self) |
| `.claude/skills/.../smart-passthrough-validate.cjs` | test (Playwright MV3 harness) | request-response | itself — scenario struct + pointerEventsOf poll | exact (self) |

---

## Pattern Assignments

### `components/messages.ts` (config, event-driven) — 4 new triads, 2 renames, 3 deletions

**Analog:** the file's own established **constant + interface + payload-validating guard** idiom. Two guard flavours exist and both are load-bearing precedents:

**Shape-only guard** (copy for `GRAB_TOGGLE`, `RELEASE_GRAB`, `FORCE_IDLE`) — mirror `isRequestModeToggle` (lines 189-197):
```typescript
export const REQUEST_MODE_TOGGLE = 'REQUEST_MODE_TOGGLE' as const;
export interface RequestModeToggleMessage { type: typeof REQUEST_MODE_TOGGLE; }
export function isRequestModeToggle(msg: unknown): msg is RequestModeToggleMessage {
  return (
    typeof msg === 'object' && msg !== null &&
    (msg as { type?: unknown }).type === REQUEST_MODE_TOGGLE
  );
}
```

**Payload-validating guard** (copy for `WHEEL_FORWARD` {dx,dy numeric}, `SELECT_ELEMENT` {id string}, `CAPTURE_STATE` {capturing boolean}) — mirror `isScrollSync`'s numeric-field check (lines 120-128) and `isCaptureIntent`'s boolean check (lines 312-319):
```typescript
export function isScrollSync(msg: unknown): msg is ScrollSyncMessage {
  return (
    typeof msg === 'object' && msg !== null &&
    (msg as { type?: unknown }).type === SCROLL_SYNC &&
    typeof (msg as { x?: unknown }).x === 'number' &&
    typeof (msg as { y?: unknown }).y === 'number'
  );
}
```

**`ELEMENT_BOUNDS` per-item + array-cap guard** (new shape, no exact precedent) — extend the numeric idiom with `Array.isArray` + a length cap (RESEARCH line 338: cap ~5000) + per-item field validation. Build it from the same primitives (`typeof === 'number'`/`'string'`) used in `isScrollSync`.

**Deletions (Demolition Map, RESEARCH 356-358):** remove `SET_MODE`/`SetModeMessage`/`isSetMode` (lines 130-158, incl. the `passthrough?` field), `REQUEST_MODE_TOGGLE`/`RequestModeToggleMessage`/`isRequestModeToggle` (lines 177-197 → renamed to `GRAB_TOGGLE`), and the `mode` field from `ReportStateMessage` (line 219), `isReportState` (lines 236-237), and `TabStateView` (line 407).

**Rename map:** `SET_MODE`→`CAPTURE_STATE` (payload `{capturing:boolean}`); `REQUEST_MODE_TOGGLE`→`GRAB_TOGGLE` (shape-only). Keep `CAPTURE_INTENT`, `SCROLL_SYNC`, `URL_PUSH`, `OVERLAY_READY`, `NOTES_CHANGED`, `CLEAR_PAGE`, `GET_TAB_STATE`, `TOGGLE_OVERLAY*` unchanged.

**Doc-comment convention (MUST copy):** every triad in this file carries a multi-line JSDoc explaining direction, trust posture (WR-01/WR-02), and which guard flavour and why (see the CAPTURE_INTENT block lines 273-298). New triads must be documented to the same standard.

---

### `entrypoints/content.ts` (controller, event-driven) — the biggest rewrite

**Analog:** itself. Four in-file patterns are the templates for the new machinery.

**Pattern A — rAF-coalesced bridge (copy for `WHEEL_FORWARD` accumulator).** The existing `sendScroll` (lines 183-196) is the exact template; the wheel-forward accumulator (RESEARCH Pattern 3) mirrors it but ACCUMULATES deltas instead of reading absolute scroll:
```typescript
function sendScroll() {
  if (rafId) return; // coalesce: one post per frame
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    const win = currentIframe?.contentWindow;
    if (!win) return;
    win.postMessage({ type: SCROLL_SYNC, x: window.scrollX, y: window.scrollY }, '*');
  });
}
```
New code adds `wheelAccX/wheelAccY/wheelRafId` module vars → `window.scrollBy(x,y)` in the rAF callback.

**Pattern B — capture-phase host hotkey (KEEP, reroute).** `onModeKeydown` (lines 303-313) stays but routes to grab/release. Note the `preventDefault + stopPropagation` ONLY on the exact combo — preserve that discipline. New `onDblClick` capture-phase listener (RESEARCH Pattern 4) follows the SAME registration/teardown shape but must NOT preventDefault (accepted D3 caveat).

**Pattern C — the state machine collapse (D2/D3).** DELETE `mode` (line 104), `forceCapture` (line 115), `effectivePointerEvents()` (224-227), `broadcastSubState()` (233-238), `postModeToIframes()` (213-217), `setMode()` (259-272), the 3-way `handleToggleRequest()` (281-294). REPLACE with the RESEARCH Pattern 2 machine:
```typescript
let wantsCapture = false;   // last CAPTURE_INTENT from overlay iframe
let grabLatch = false;      // one-shot; set by pill / Alt+Shift+E / dblclick-hit
const capturing = () => wantsCapture || grabLatch;
function applyCapture() {
  if (currentIframe) currentIframe.style.pointerEvents = capturing() ? 'auto' : 'none';
  toolbarIframe?.contentWindow?.postMessage({ type: CAPTURE_STATE, capturing: capturing() }, '*');
}
```
The `applyEffective()` (245-250) → `applyCapture()` rename keeps the "compute, flip iframe pointerEvents, notify toolbar" shape but drops the sub-state broadcast.

**Pattern D — CAPTURE_INTENT consumer (rewrite the latch clear).** The existing consumer (lines 411-426) records `wantsCapture` and clears `forceCapture` on first-true. New logic (RESEARCH line 246): clear the one-shot `grabLatch` on the first `CAPTURE_INTENT{true}` received while set, then `applyCapture()`.

**Pattern E — onMount fresh-overlay flip (CHANGE).** Lines 465/471-476 currently set `pointerEvents='auto'` + `setMode('annotate')`. Change to `pointerEvents='none'` + `applyCapture()` (D2: fresh overlay is click-through immediately). Delete the `forceCapture`/`wantsCapture` reset block in `toggle()` off-branch (lines 369-374) and reset the new booleans instead.

**Teardown discipline (CRITICAL — copy exactly).** `toggle()` off-branch (lines 344-379) removes every listener by named ref + cancels the pending rAF. EVERY new listener (`onWheelForward` consumer is content-side but the wheel rAF, the `dblclick` listener) MUST be added to this teardown block:
```typescript
window.removeEventListener('scroll', onScroll);
window.removeEventListener('resize', onResize);
document.removeEventListener('keydown', onModeKeydown, true);
cancelAnimationFrame(rafId);
rafId = 0;
```
Add: `document.removeEventListener('dblclick', onDblClick, true); cancelAnimationFrame(wheelRafId); wheelRafId = 0; wheelAccX = wheelAccY = 0;` and clear `boundsCache`.

**`reportState()` (155-162):** delete the `mode` field from the payload.

**dblclick hit-test (new, RESEARCH Pattern 4 lines 293-311):** capture-phase on `document`, converts `clientX+scrollX`→doc coords, hit-tests `boundsCache` with `HIT_PAD=6`, on hit sets `grabLatch=true` + `applyCapture()` + posts `SELECT_ELEMENT`. Guard `if (capturing()) return` first.

---

### `components/OverlayApp.tsx` (component, transform) — canvas lock + bounds producer

**Analog:** itself. The onChange pipeline and updateScene idioms are the templates.

**Pattern A — `updateScene` with `CaptureUpdateAction.NEVER` (copy for scroll/zoom reassert AND programmatic selection).** The SCROLL_SYNC apply (lines 423-429) is the exact template:
```typescript
if (isScrollSync(event.data)) {
  lastScrollRef.current = { x: event.data.x, y: event.data.y };
  apiRef.current?.updateScene({
    appState: { scrollX: -event.data.x, scrollY: -event.data.y },
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  return;
}
```
- **Reassert guard** (RESEARCH Pattern 1 Layer 2): inside `onChange`, BEFORE the `isRestoringRef` early-return (line 267), compare `appState.scrollX/scrollY/zoom.value` against `-lastScrollRef.current` / `1`, and if drifted, defer one rAF (with a `reassertPendingRef` flag) then `updateScene(...NEVER)`. Place it next to the CAPTURE_INTENT post (lines 255-259), which is the established "read-only, runs even during restore" precedent.
- **SELECT_ELEMENT enactment** (RESEARCH Pattern 4): new message branch → `updateScene({ appState: { selectedElementIds: { [id]: true } }, captureUpdate: NEVER })`. Validate id exists in scene first.

**Pattern B — hash-gated side-effect (copy for ELEMENT_BOUNDS push).** The autosave hash gate (lines 269-271) and the NOTES_CHANGED boundary post (lines 236-240) are the cadence template. Piggyback bounds production on the SAME `hashElementsVersion` change (RESEARCH Pattern 4 lines 280-288): filter `!isDeleted`, map via `getCommonBounds([el])`, post `ELEMENT_BOUNDS` to parent. Also push after restore/re-key/CLEAR_PAGE (empty array on clear — line 447-464 CLEAR_PAGE branch is where to add it).

**Pattern C — capture-phase window listeners in the mount effect (copy for wheel lock).** The `onModeHotkey` keydown forwarder (lines 494-501, registered `true` capture, torn down in cleanup 512-518) is the template. Add `onWheelCapture` (RESEARCH Pattern 1 Layer 1) + pointerdown/up/cancel tracking to the SAME `[]`-deps effect and the SAME cleanup:
```typescript
function onModeHotkey(e: KeyboardEvent) {
  if (e.altKey && e.shiftKey && e.code === 'KeyE') {
    e.preventDefault(); e.stopPropagation();
    window.parent?.postMessage({ type: REQUEST_MODE_TOGGLE }, '*'); // → rename GRAB_TOGGLE
  }
}
window.addEventListener('keydown', onModeHotkey, true);
```
- **KEEP `onModeHotkey`, rename its posted message to `GRAB_TOGGLE`, and add an Escape branch** that posts `RELEASE_GRAB` WITHOUT preventDefault (RESEARCH line 247, Pitfall 6 — never swallow Escape).
- **`onWheelCapture`** (RESEARCH lines 171-188): `preventDefault()+stopPropagation()` always; return early if `pointerDownRef.current` (mid-stroke freeze) or `e.ctrlKey/metaKey` (zoom gesture); else post `WHEEL_FORWARD{dx,dy}`. Register all four listeners `{capture:true, passive:false}` (wheel) / `true` (pointer) and remove all four in cleanup.

**Pattern D — `deriveWantsCapture` (KEEP unchanged, lines 57-73).** The formula + mid-interaction guard fields are D3's derived signal; verified 0.18.1 field names — do not touch.

**Anti-flap reassert points (RESEARCH Pattern 2 line 251):** re-post the current derived `wantsCapture` un-gated on low-frequency boundaries (inbound SELECT_ELEMENT/FORCE_IDLE, after re-key restore — the existing re-normalize at lines 359-365 is the precedent, on OVERLAY_READY, on pointerup/keyup). The lines 359-365 block is the template:
```typescript
if (lastWantsCaptureRef.current) {
  lastWantsCaptureRef.current = false;
  window.parent?.postMessage({ type: CAPTURE_INTENT, wantsCapture: false }, '*');
}
```

**FORCE_IDLE branch (new, RESEARCH Pitfall 5):** on validated FORCE_IDLE → `api.setActiveTool({ type: 'selection' })` + clear selection via updateScene, so the derived signal itself drops (never override the output).

**CSS lock (RESEARCH Pattern 1 Layer 3):** inject `<style>` hiding `[data-testid="toolbar-hand"]`, `.zoom-actions`, `.scroll-back-to-content` in the overlay entrypoint (`entrypoints/overlay/`).

---

### `components/ToolbarApp.tsx` (component, request-response) — 3-state pill → 2-state

**Analog:** itself. The mirror-state + click→post pattern stays; the 3-state styling collapses to 2.

**KEEP the messaging skeleton** (lines 41-65): `onMessage` gated on `event.source === window.parent` + payload guard, `OVERLAY_READY` handshake ping, cleanup remove. RENAME its consumed message `SET_MODE`/`isSetMode` → `CAPTURE_STATE`/`isCaptureState` and the mirrored value from `{mode, passthrough}` to a single `capturing: boolean`.

**REWRITE the derived sub-states + styling** (lines 67-121) from the 3-way (browse-grey `👁️` / annotate-passthrough dashed `⤓` / annotate-solid `✏️`) to a 2-state boolean per 06-UI-SPEC: `Annotate` (solid green, capturing) vs `Click-through` (idle). DELETE the browse-grey `rgba(71,85,105,0.95)` branch and the `👁️` glyph entirely (Demolition Map line 359 — removed from the file, not just unused; the harness `shortcut-hint` scenario adds a negative assertion that this grey never appears).

**KEEP** the click handler (lines 96-101, posts `GRAB_TOGGLE` now), the platform-aware `⌥⇧E`/`Alt+Shift+E` hint (lines 77-85), and the `aria-keyshortcuts`/`aria-label` accessibility pattern (lines 90-94, 127-129) — update aria copy for grab/release semantics.

---

### `components/PopupApp.tsx` (component, request-response) — remove the Mode row

**Analog:** itself. Minimal change.

**DELETE the Mode row** (lines 78-81) + `modeLabel` (line 68) + any `st.mode` read (Demolition Map line 360, 06-UI-SPEC). The `TabStateView` loses its `mode` field (messages.ts), so `st.mode` no longer type-checks — this is the compiler-enforced tripwire. Everything else (GET_TAB_STATE snapshot fetch lines 38-48, toggle, two-step clear confirm) is untouched.

---

### `entrypoints/background.ts` (service, request-response) — slim the snapshot

**Analog:** itself. Field deletion only; badge/overlayOn/hasNotes logic untouched (Phase 4 per-tab on/off stays).

**DELETE `mode` from** the `TabState` interface (line 43), the `state.set` in the REPORT_STATE fold (line 93), the GET_TAB_STATE reply (lines 122-126, 129-134), and drop reading `msg.mode` (line 93). The `isReportState` guard change in messages.ts is the upstream trigger. Do NOT touch the badge set/clear (lines 96, 106-109, 157), the `sender.tab?.id` vs `!sender.tab` trust gates (lines 87/102/114/139/148), or the toggle relay.

---

### `smart-passthrough-validate.cjs` (test) — rewrite scenarios for single-mode

**Analog:** itself. The scenario harness structure (`OVERLAY_SEL` line 70, `TOOLBAR_SEL` line 75, `pointerEventsOf` lines 114-117, `waitPointerEvents` poll lines 121-126, `drawRect` line 180, `reachIdlePassthrough` line 199) is reused; scenarios are rewritten per RESEARCH Harness Impact (lines 448-465).

**Setup change that breaks every scenario (RESEARCH Pitfall 4):** fresh overlay is now `'none'` (D2), so `drawRect` draws nothing until a grab. Every scenario's setup must GRAB FIRST (toolbar click or dispatch Alt+Shift+E) before drawing — treat as a harness rewrite, not a patch.

**Scenario fates (RESEARCH lines 451-463):** REWRITE `idle-passthrough`, `capture-on-tool`, `capture-on-selection`, `regrab-from-idle`; KEEP (setup adjusted) `no-flip-mid-drag`, `shortcut-hint` (+ negative browse-grey assertion); INVERT `first-frame-grab`→`fresh-clickthrough` (fresh reads `'none'`, old `'auto'` expectation now a FAILURE); DELETE `browse-unchanged`; ADD `wheel-forward`, `midstroke-freeze`, `canvas-lock`, and a temporary Wave-0 `instrumented-diagnosis`.

**pointerEventsOf poll template (copy):**
```javascript
const pointerEventsOf = (page) => page.evaluate((sel) => {
  const el = document.querySelector(sel);
  return el ? el.style.pointerEvents : null;
}, OVERLAY_SEL);
```

---

## Shared Patterns

### postMessage trust posture (WR-01 / WR-02) — apply to EVERY new triad
**Source:** `components/OverlayApp.tsx` lines 399-410 (receiver) + `entrypoints/content.ts` lines 136-144 (sender).
**Apply to:** all new message consumers/producers (WHEEL_FORWARD, ELEMENT_BOUNDS, SELECT_ELEMENT, CAPTURE_STATE, GRAB_TOGGLE, RELEASE_GRAB, FORCE_IDLE).
```typescript
// SEND: always '*' targetOrigin (Chromium drops a pinned extension origin for this
//       cross-process iframe — empirically verified).
win.postMessage({ type: URL_PUSH, normalizedUrl }, '*');
// RECEIVE: gate on event.source (window.parent in iframes; the specific
//          contentWindow in content.ts) + the payload guard. NEVER gate on event.origin.
if (event.source !== window.parent) return;
```
Content-side consumers additionally distinguish overlay vs toolbar source: `event.source === currentIframe?.contentWindow` for overlay-only messages (CAPTURE_INTENT, ELEMENT_BOUNDS, WHEEL_FORWARD) — mirror lines 411-413.

### `CaptureUpdateAction.NEVER` on every programmatic scene write
**Source:** `components/OverlayApp.tsx` lines 425-428, 447-452, 340-346 (03-02-PLAN rule).
**Apply to:** scroll/zoom reassert, SELECT_ELEMENT selection, any FORCE_IDLE tool reset. Keeps every non-user mutation off the undo stack.

### Listener lifecycle: register in overlay-on, tear down by named ref in `toggle()`
**Source:** `entrypoints/content.ts` lines 364-368 (content-side) + `components/OverlayApp.tsx` lines 512-518 (iframe-side effect cleanup).
**Apply to:** the new dblclick listener + wheel rAF (content), the wheel/pointer capture listeners (iframe). Named function refs so the exact object is removable; cancel any pending rAF.

### Change-gated / boundary-only posting (avoid per-pointer spam)
**Source:** `components/OverlayApp.tsx` lines 256-259 (CAPTURE_INTENT gate) + 236-240 (NOTES_CHANGED 0↔>0 boundary).
**Apply to:** ELEMENT_BOUNDS (hash-gated, reuse `lastHashRef` cadence). PLUS the anti-flap exception (RESEARCH line 251): re-post current derived value UN-gated on low-frequency boundaries (pointerup/keyup/inbound-control) so a lost message heals within one interaction.

---

## No Analog Found

None. Every touched file is an existing file with an in-repo idiom to mirror. The only genuinely new mechanisms (capture-phase wheel interception, `getCommonBounds` AABB extraction, `updateScene selectedElementIds` selection) are new USES of already-verified 0.18.1 APIs (RESEARCH "Don't Hand-Roll" table lines 367-374), not new file archetypes — their code is fully specified inline in RESEARCH Patterns 1 & 4.

## Metadata

**Analog search scope:** `components/`, `entrypoints/`, `.claude/skills/chrome-extension-dev/scripts/` (all files read in full).
**Files scanned:** 7 (messages.ts, content.ts, OverlayApp.tsx, ToolbarApp.tsx, PopupApp.tsx, background.ts, smart-passthrough-validate.cjs via grep).
**Pattern extraction date:** 2026-07-05
