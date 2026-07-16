---
phase: 05-smart-passthrough-shortcut
reviewed: 2026-06-29T00:00:00Z
depth: standard
files_reviewed: 5
files_reviewed_list:
  - components/messages.ts
  - components/OverlayApp.tsx
  - components/ToolbarApp.tsx
  - entrypoints/content.ts
  - .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs
findings:
  critical: 0
  warning: 2
  info: 3
  total: 5
status: issues_found
---

# Phase 5: Code Review Report

**Reviewed:** 2026-06-29
**Depth:** standard
**Files Reviewed:** 5
**Status:** issues_found

## Summary

Reviewed the Phase-5 smart-passthrough + shortcut-discoverability slice: the `CAPTURE_INTENT`
message triad, the `SET_MODE.passthrough` sub-state, the `forceCapture`/`wantsCapture` latch
in the content script, the toolbar sub-state + platform-aware shortcut hint, and the headed
Playwright validation harness.

The load-bearing logic is sound under adversarial tracing:

- **Pointer routing** — `effectivePointerEvents()` correctly makes `browse` always win as
  `'none'` (D2) and gates annotate on `forceCapture || wantsCapture`. I traced every transition
  (fresh overlay, first engagement, idle→passthrough, re-grab from idle, browse round-trip,
  mid-drag) and found **no dead-end and no mid-stroke flip**: the latch re-arms on every
  `setMode('annotate')`, releases only on the first demonstrated engagement, and `handleToggleRequest`
  always moves the user toward more control before releasing to browse. The toolbar iframe is
  never toggled off `'auto'`, so the re-grab control is always reachable, and the host-capture
  Alt+Shift+E listener still fires when the overlay is `'none'`. No stuck-passthrough state exists.
- **Message contracts** — every cross-context message is gated on a source check
  (`event.source === window.parent` in the iframes; `event.source === currentIframe.contentWindow`
  for `CAPTURE_INTENT`/`NOTES_CHANGED` in the content script) **plus** a payload-validating type
  guard before any state mutation. The toolbar cannot forge `CAPTURE_INTENT`. The `'*'` targetOrigin
  use is documented and its residual (re-key this page's own canvas) is the already-accepted T-02-02
  posture.
- **Listener lifecycle** — the unified `onIframeMessage`, scroll/resize, hotkey, and rAF are all
  torn down in the overlay-off branch by stable refs; no new leak introduced.

Two robustness Warnings and three Info-level cleanups follow. No Critical issues found.

## Warnings

### WR-01: Always-on history monkeypatch can throw into the host page's `pushState`/`replaceState`

**File:** `entrypoints/content.ts:320-342, 559`
**Issue:** `main()` installs `onRouteChange(reportState)` for the content script's whole lifetime
(teardown intentionally discarded). `onRouteChange` wraps `history.pushState`/`replaceState` so that
each call runs the original **then `cb()`**. Here `cb` is `reportState`, whose body is
`void browser.runtime.sendMessage({...})`. After an extension context invalidation (extension
reload/update/disable while the page stays open), `browser.runtime.sendMessage` can throw
**synchronously** ("Extension context invalidated"). The `void` only discards a returned promise — a
synchronous throw propagates out of the wrapper and into the host page's own `pushState` caller,
which can break host-page client-side navigation (not just the extension). The overlay-on
`onRouteChange(sendUrlPush)` is `void`-guarded against a dead `contentWindow`, but the always-on
`reportState` path is not. (Pre-existing from Phase 4, but live in the reviewed file and adjacent to
the Phase-5 `reportState()` calls.)
**Fix:** Isolate the callback so a dead context can never reach the host's history call:
```ts
function reportState() {
  try {
    void browser.runtime.sendMessage({ /* ... */ } satisfies ReportStateMessage)
      ?.catch(() => {}); // swallow async rejection too
  } catch {
    /* context invalidated — never propagate into the patched history method */
  }
}
```
Additionally consider tearing the monkeypatch down on `ctx.onInvalidated` (WXT exposes the
invalidation signal) so the wrapper is removed entirely once the extension context dies.

### WR-02: `deriveWantsCapture` silently degrades if Excalidraw's internal appState fields are renamed

**File:** `components/OverlayApp.tsx:57-73`
**Issue:** The cardinal "never flip click-through mid-stroke" guard (Pitfall 1) is built entirely on
undocumented internal `appState` fields: `newElement`, `selectionElement`, `multiElement`,
`editingTextElement`, `editingLinearElement`, `resizingElement`, `selectedElementsAreBeingDragged`,
`isResizing`, `isRotating`, `cursorButton`. Because each is read with `!= null` / `=== true`, a field
that is renamed or removed in a future Excalidraw upgrade evaluates to "not mid-interaction" with **no
type error and no runtime error** — `undefined != null` is `false`. The failure mode is the worst
one: the overlay could flip to `pointerEvents:'none'` mid-drag and abort the user's stroke, exactly
the landmine the guard exists to prevent. The pinned `@excalidraw/excalidraw@0.18.1` reduces but does
not eliminate the risk (any dependency bump re-opens it), and the `no-flip-mid-drag` harness scenario
only covers the rectangle-drag path, not multi-point lines or text edits.
**Fix:** Pin the contract so a rename surfaces loudly — either (a) reference the fields through a typed
helper that fails compilation if a name disappears, or (b) add a lightweight assertion/test that the
expected keys exist on a known appState at startup, and broaden the harness `no-flip-mid-drag` case to
multi-point line + in-flight text edit. At minimum, keep the verified-version comment enforced rather
than advisory.

## Info

### IN-01: Unused local `isAnnotateCapturing`

**File:** `components/ToolbarApp.tsx:72`
**Issue:** `const isAnnotateCapturing = isAnnotate && !passthrough;` is computed but never referenced
— the render derives everything it needs from `isBrowse` and `isAnnotatePassthrough`. Confirmed dead
code (matches the diagnostics flag). Not a hard build break (the WXT-generated base tsconfig does not
enable `noUnusedLocals`), so it is a quality defect rather than a blocker.
**Fix:** Delete the line:
```ts
// remove:
const isAnnotateCapturing = isAnnotate && !passthrough;
```

### IN-02: Inconsistent optional chaining on `window.parent.postMessage`

**File:** `components/ToolbarApp.tsx:60, 100`
**Issue:** `ToolbarApp` posts via `window.parent.postMessage(...)` while `OverlayApp` consistently
uses `window.parent?.postMessage(...)` (e.g. OverlayApp.tsx:239, 258, 498, 510). `window.parent` is
never null inside a child iframe, so this is not a runtime bug, but the divergence is a readability /
copy-paste hazard for the next message added to the toolbar.
**Fix:** Use `window.parent?.postMessage(...)` in `ToolbarApp` to match the established pattern.

### IN-03: Validation harness records console errors but never asserts on them

**File:** `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs:105-110, 282-288, 531-542`
**Issue:** `instrument(page)` captures `consoleErrors` and each scenario reports
`consoleErrorCount`, but `printMatrix()` derives PASS/FAIL purely from pointer-event / pass-through
booleans. A scenario that throws a console error or `pageerror` (e.g. the WR-02 silent-degradation
case, or a message-guard rejection) still reports PASS as long as the pointer states line up, so the
harness can green-light a run that emitted runtime errors.
**Fix:** Fold a `consoleErrorCount === 0` (or an allowlist check) into each row's pass predicate, or
emit a dedicated "no console errors" row in the matrix so a noisy run is visibly distinguished from a
clean one.

---

_Reviewed: 2026-06-29_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: standard_
