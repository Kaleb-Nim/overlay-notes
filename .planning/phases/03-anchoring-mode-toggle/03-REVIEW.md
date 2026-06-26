---
phase: 03-anchoring-mode-toggle
reviewed: 2026-06-27
depth: standard
files_reviewed: 4
files_reviewed_list:
  - components/messages.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - .claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs
findings:
  critical: 1
  warning: 4
  info: 4
  total: 9
status: issues_found
---

# Phase 03: Code Review Report

**Reviewed:** 2026-06-27 · **Depth:** standard · **Files:** 4 · **Status:** issues_found

## Summary

postMessage security design is sound — `event.source === window.parent` plus per-message shape guards in every branch; the documented `targetOrigin='*'` deviation is correctly explained and bounded. `CaptureUpdateAction.NEVER` is consistently applied to all three programmatic `updateScene` call sites (scroll sync, re-prime after restore, key-change restore), so anchoring never writes to undo history or persistence. The re-key epoch/isRestoring guard logic is coherent.

One critical functional defect: the Alt+Shift+E hotkey does not toggle annotate→browse once the Excalidraw canvas has focus, because keyboard events originating inside the iframe document do not propagate to the host document where the content script's capture listener lives. The validation harness sidesteps this by focusing a host `<input>` or using a synthetic host `document.dispatchEvent()` — neither reflects real post-drawing behavior. Four warnings cover a NaN-permissive numeric guard, last-stroke data loss at iframe teardown, a rapid-toggle listener leak, and silently swallowed IndexedDB write errors.

---

## Critical

### CR-01: Annotate→browse hotkey is broken once the Excalidraw canvas has focus
**File:** `entrypoints/content.ts:269` (registration) / `:180-186` (handler)

The mode-toggle listener is bound to the **host** document in capture phase: `document.addEventListener('keydown', onModeKeydown, true)`. In annotate mode the iframe's `pointerEvents` is `'auto'`, so after the user draws even one stroke, focus is inside the iframe canvas. Alt+Shift+E then dispatches a keydown to the **iframe's** document, which does not propagate across the frame boundary to the host — so the content-script capture listener never fires. annotate→browse becomes unreachable via keyboard once the canvas has been interacted with. browse→annotate works (because `pointerEvents:'none'` routes input to the host).

Why the harness still passes: `hotkeyRow` calls `inp.focus()` on a host `<input>` before the combo; `ensureMode` falls back to host `document.dispatchEvent(new KeyboardEvent(...))`. Both bypass canvas focus — neither tests the real post-drawing workflow.

**Fix (recommended):** forward the combo from inside the iframe. Add a `REQUEST_MODE_TOGGLE` message + guard to `messages.ts`; in `OverlayApp.tsx` bind a capture-phase keydown that posts `REQUEST_MODE_TOGGLE` to `window.parent`; in `content.ts` handle that inbound message (validated `event.source === iframe.contentWindow`) by calling `setMode(...)`. Tear the listener down with the others.

> Compounds with the verification BLOCKER (MODE-01 has no clickable control): after drawing, the keyboard path is broken AND there is no toolbar control → no reliable way back to browse mode.

---

## Warnings

### WR-01: `isScrollSync` guard permits `NaN`/`Infinity` for x/y
**File:** `components/messages.ts:124-127`
`typeof NaN === 'number'` is `true`, so `{type:'SCROLL_SYNC', x:NaN, y:NaN}` passes the guard and reaches `updateScene({appState:{scrollX:-NaN, scrollY:-NaN}})`, corrupting the viewport (canvas may blank). Same-origin host scripts can forge messages (threat T-02-02). **Fix:** add `Number.isFinite(x)` and `Number.isFinite(y)` to the guard.

### WR-02: Last-stroke data loss — fire-and-forget DB write on iframe unmount may abort before commit
**File:** `components/OverlayApp.tsx:376-381` (cleanup) / `:167` (db.transaction)
useEffect cleanup calls `writePendingSave(...)` which starts an async Dexie transaction. If Chrome destroys the iframe browsing context (WXT `ui.remove()`) before the transaction commits, IndexedDB aborts it silently; strokes within the last ~600 ms are lost. Second path: if WXT removes the iframe without `root.unmount()`, the debounce timer is GC'd without firing. **Fix:** at minimum `.catch` the rejection; for the teardown window, have the content script post `SAVE_NOW` and await a `SAVE_DONE` ack before `ui.remove()`.

### WR-03: Rapid toggle() before onMount leaves scroll/resize/keydown listeners orphaned
**File:** `entrypoints/content.ts:239-305` (onMount)
`createIframeUi` returns before `onMount` fires. toggle-on → toggle-off before onMount: the off branch removes listeners not yet added (no-op), nulls `ui`; then onMount still fires and registers scroll/resize/keydown with no cleanup path. Overlay looks off but three listeners survive; each racing cycle adds another set. **Fix:** a `mountAborted` flag set in toggle-off and checked at the top of onMount.

### WR-04: `db.transaction` errors in `writePendingSave` silently discarded
**File:** `components/OverlayApp.tsx:167`
`void db.transaction(...)` discards rejections — quota/version/conflict errors vanish; the drawing appears saved but is not, with no diagnostic. **Fix:** `.catch((err)=>console.error('[overlay-notes] autosave failed', key, err))`.

---

## Info

### IN-01: `SET_MODE_MSG` declared but never referenced
**File:** `anchor-mode-validate.cjs:70` — dead constant; harness drives mode via the real hotkey/synthetic keydown. **Fix:** remove, or emit in metadata to preserve documentation intent.

### IN-02: `extId` vs `ext` naming mismatch in harness metadata — cosmetic, no assertion impact
**File:** `anchor-mode-validate.cjs:83,97` — `__meta.ext` (build path) and `__meta.extId` (`chrome-extension://<id>` host) are distinct fields; no assertion reads either, so nothing silently passes on `undefined`. **Fix:** rename to `extPath` / `extId` for clarity.

### IN-03: Mode-indicator badge is entirely `aria-hidden` — no screen-reader feedback
**File:** `components/OverlayApp.tsx:403` — outer wrapper `aria-hidden="true"` suppresses the whole subtree; SR users can't determine mode. **Fix:** `role="status"` + `aria-live="polite"` + `aria-label` on the wrapper; keep only the emoji `aria-hidden`.

### IN-04: `handleKeyChange` DB read errors swallowed without logging
**File:** `components/OverlayApp.tsx:234-276` — try/finally with no catch; if `db.notes.get` throws, canvas may show the previous page's scene under the new key, no diagnostic. **Fix:** add a catch that logs and clears the scene when `epoch === rekeyEpochRef.current`.

---

_Reviewer: gsd-code-reviewer (sonnet) · Depth: standard · Note: persisted by orchestrator via bash (subagent Write was blocked by the background-job shared-checkout guard)._
