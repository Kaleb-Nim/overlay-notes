# Phase 3: Anchoring & Mode Toggle - Pattern Map

**Mapped:** 2026-06-25
**Files analyzed:** 4 (all modified; 0 net-new files)
**Analogs found:** 4 / 4 (all in-repo, same files being extended)

## CRITICAL PRECONDITION (planner must read first)

This worktree branch (`plan/phase-01-excalidraw-overlay-foundation`) is at **Phase-1 source state**. Phase 2 (persistence) is *planned* (`.planning/phases/02-persistence-layer/*-PLAN.md`) but **NOT merged into this branch's source**. Verified by reading the actual files:

- `components/messages.ts` (28 lines) contains **only** `TOGGLE_OVERLAY` — there is **no `URL_PUSH` triad**.
- `entrypoints/overlay/main.tsx` and `components/OverlayApp.tsx` contain **no `excalidrawAPI` ref capture, no `excalidrawAPI` prop, no iframe-side `message` listener, no origin validation**.
- `entrypoints/content.ts` posts **nothing** to the iframe (no `postMessage`, no `URL_PUSH` sender).

The 03-RESEARCH.md repeatedly cites Phase-2 analogs ("mirror the `URL_PUSH` triad", "excalidrawApiRef.current", "same origin+shape discipline Phase 2 established") that **do not exist in this branch yet**. The planner MUST resolve this before sequencing:
- Either Phase 2 must be merged/rebased into this branch first (so the `URL_PUSH` triad, `excalidrawAPI` capture, and the iframe `message` listener exist as the stated analogs), or
- Phase 3 plans must **introduce** the iframe-side `message` listener + `excalidrawAPI` ref capture from scratch (no in-repo analog — use RESEARCH Patterns 1 & 5 as the template).

The pattern assignments below cite **what actually exists in this branch**, and explicitly mark every place where the RESEARCH-assumed Phase-2 analog is absent.

## File Classification

| Modified File | Role | Data Flow | Closest Analog | Match Quality |
|---------------|------|-----------|----------------|---------------|
| `components/messages.ts` | shared contract / types | request-response (typed message variants) | itself — existing `TOGGLE_OVERLAY` triad (const + interface + guard) | exact (same-file pattern) |
| `entrypoints/content.ts` | content script | event-driven (host listeners) → request-response (postMessage bridge) | itself — existing `createIframeUi` onMount + `onMessage` listener | exact (same-file extension) |
| `components/OverlayApp.tsx` | component (React, iframe) | event-driven (consume postMessage) → transform (updateScene) | itself (Excalidraw mount); no in-repo `excalidrawAPI`/listener analog (Phase-2 not merged) | role-match only |
| `entrypoints/overlay/main.tsx` | provider / iframe entry | event-driven (window `message` listener) | itself — existing focus/createRoot bootstrap; no in-repo `message` listener analog | role-match only |

## Pattern Assignments

### `components/messages.ts` (shared contract, request-response)

**Analog:** itself — the existing `TOGGLE_OVERLAY` triad. This is the exact convention to replicate for the two new variants. Match quality: **exact**.

**Existing triad to mirror** (lines 12-28) — `const … as const`, `interface`, then a guard that checks `typeof === 'object' && !== null && type === CONST`:
```typescript
export const TOGGLE_OVERLAY = 'TOGGLE_OVERLAY' as const;

export interface ToggleOverlayMessage {
  type: typeof TOGGLE_OVERLAY;
}

export function isToggleOverlay(msg: unknown): msg is ToggleOverlayMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === TOGGLE_OVERLAY
  );
}
```

**New work (follow this exact shape):** add `SCROLL_SYNC` (carries `x:number, y:number`) and `SET_MODE` (carries `mode:'annotate'|'browse'`) triads. The guards must additionally validate the payload fields (`typeof x === 'number'`, `mode === 'annotate' || mode === 'browse'`) — extending the existing `(msg as { field?: unknown }).field` cast idiom already used for `.type`. See RESEARCH Pattern 5 for the literal target code.

**Naming conventions to preserve (from existing file):** SCREAMING_SNAKE const equal to its own string literal `as const`; `PascalCase` + `Message` suffix for the interface; `is<PascalCase>` for the guard; guard param named `msg`/`m` typed `unknown` returning `msg is XMessage`; cast idiom `(msg as { type?: unknown }).type`.

---

### `entrypoints/content.ts` (content script, event-driven → bridge)

**Analog:** itself. Two existing patterns are the insertion points. Match quality: **exact**.

**1. The iframe element handle (lines 30-54)** — `createIframeUi` `onMount` already exposes the `iframe` element. This is where Phase 3 captures the iframe ref, attaches scroll/resize listeners, and flips `pointerEvents`:
```typescript
ui = createIframeUi(ctx, {
  page: '/overlay.html',
  position: 'overlay',
  anchor: 'html',
  onMount: (_wrapper, iframe) => {
    Object.assign(iframe.style, { /* … fixed/inset/zIndex … */ });
    iframe.style.pointerEvents = 'auto';   // <-- Phase 1 hardcodes annotate; Phase 3 owns transitions from here
  },
});
ui.mount();
```
> RESEARCH note at lines 48-51 explicitly reserved the `pointerEvents` toggle for Phase 3. The `iframe` param inside `onMount` is the **only** place the iframe element is in scope — the scroll-bridge listeners (`window.addEventListener('scroll'/'resize', …, { passive:true })`), the rAF sender, the capture-phase `keydown`, and `iframe.contentWindow.postMessage` all must be wired here (or capture `iframe` into a module-scoped ref set inside `onMount`). On `ui.remove()` (the off branch, lines 23-27) those listeners must be torn down — currently the off branch only does `ui.remove(); ui = null;`, so Phase 3 must add listener cleanup there to avoid leaks across on/off cycles.

**2. The message-listener + guard idiom (lines 60-62):**
```typescript
browser.runtime.onMessage.addListener((msg) => {
  if (isToggleOverlay(msg)) toggle();
});
```
This is the established "validate with a `components/messages.ts` guard before acting" discipline. Phase 3's mode state lives in this content-script module (RESEARCH "current-mode state of record = content script"); it survives across `TOGGLE_OVERLAY` on/off because module state persists for the page lifetime.

**3. Posting to the iframe — NO in-repo analog.** Phase 1 content.ts never calls `iframe.contentWindow.postMessage`. RESEARCH assumes Phase 2's `URL_PUSH` sender as the template, but it is absent in this branch. Use RESEARCH Pattern 1 (lines 158-173) and Pattern 2 (lines 196-202) literally: `iframe.contentWindow?.postMessage({ type: SCROLL_SYNC, x, y }, browser.runtime.getURL('/'))` — note the `targetOrigin = browser.runtime.getURL('/')` (the extension origin), matching how `main.tsx` already resolves the extension origin via `browser.runtime.getURL('/')` (see main.tsx line 13).

**Conventions to preserve:** top-of-file JSDoc block explaining the responsibility (every existing file has one); import the message constants/guards from `@/components/messages` (path alias `@/` already in use, content.ts line 1); use `browser.*` (WXT polyfill), never `chrome.*`.

---

### `components/OverlayApp.tsx` (component, transform/consume)

**Analog:** itself for the Excalidraw mount only. Match quality: **role-match** — the `excalidrawAPI` capture and message-consumption it needs do **not** exist in this Phase-1 file.

**Existing mount (lines 22-30)** — Phase-1 props only, no API ref:
```typescript
export function OverlayApp() {
  return (
    <div style={{ position: 'fixed', inset: 0 }}>
      <Excalidraw
        handleKeyboardGlobally={false}
        initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
      />
    </div>
  );
}
```
> Line 20 comment explicitly defers the "pointerEvents browse-mode toggle (Phase 3)". `handleKeyboardGlobally={false}` (lines 13-16 JSDoc) is load-bearing and must stay — it keeps Excalidraw key handlers iframe-scoped, which is *why* the content-script capture-phase mode hotkey (Pattern 3) is the right call.

**New work (no in-repo analog — build per RESEARCH):**
- Capture the imperative API: add `excalidrawAPI={(api) => { apiRef.current = api }}` (the Phase-2 PLAN intended this; not present here). Then on `SCROLL_SYNC`: `apiRef.current?.updateScene({ appState: { scrollX: -x, scrollY: -y }, captureUpdate: CaptureUpdateAction.NEVER })` — import `CaptureUpdateAction` from `@excalidraw/excalidraw` (RESEARCH Pattern 1, lines 176-187).
- Mode indicator (MODE-02): RESEARCH Pattern 4 recommends a sibling fixed-position `<div>` inside this component (or `renderTopRightUI`). It re-renders on `SET_MODE`. Use React `useState` for the mode mirror (no existing useState in the repo — establish it here following standard React 19 conventions; the file already is a function component).

**Where the `message` listener lives:** RESEARCH (lines 147, 234-248) puts the iframe-side `window.addEventListener('message', …)` with `event.origin === browser.runtime.getURL('/')` + `isScrollSync`/`isSetMode` guards either in `main.tsx` (bootstrap) or `OverlayApp.tsx` (component effect). Prefer a `useEffect` in `OverlayApp.tsx` so it can drive React state for the indicator and call `apiRef.current.updateScene`. No in-repo analog exists — this is net-new wiring.

---

### `entrypoints/overlay/main.tsx` (iframe entry / provider)

**Analog:** itself. Match quality: **role-match** (bootstrap analog exists; message-listener does not).

**Existing bootstrap (lines 12-33):**
```typescript
(window as Window & { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH =
  browser.runtime.getURL('/');
// … createRoot(rootEl).render(<OverlayApp />);
window.focus();
rootEl.focus?.();
```
**Reusable conventions:**
- `browser.runtime.getURL('/')` (line 13) is the **exact extension-origin string** the iframe-side `message` handler must compare `event.origin` against, and the same value the content script passes as `postMessage` targetOrigin. Single source of truth — reuse it.
- The `(window as Window & { … })` typed-window cast idiom (line 12) is how this file augments `window` typing; reuse it if attaching any window-level handler typing.
- `window.focus()` on mount (lines 32-33) matters for Phase 3: in annotate mode the iframe should hold focus for Excalidraw keys; the mode hotkey works regardless because it's a host-context content-script capture listener.

**Decision for planner:** keep `main.tsx` as the thin bootstrap and put the `message` listener inside `OverlayApp` (effect) — OR add a top-level listener here that forwards into the component. The existing separation (main = bootstrap, OverlayApp = canvas) favors the former.

## Shared Patterns

### Typed-message contract + runtime guard (V5 input validation)
**Source:** `components/messages.ts` lines 12-28 (the `TOGGLE_OVERLAY` triad).
**Apply to:** every new cross-context message (`SCROLL_SYNC`, `SET_MODE`).
**Rule:** const-as-literal + `Message` interface + `is<Name>` guard returning `msg is XMessage`; the *consumer* always calls the guard before acting (content.ts line 61 is the reference consumer). For the iframe-side consumer, ALSO gate on `event.origin === browser.runtime.getURL('/')` *before* the shape guard (RESEARCH lines 248, 434 — V5/ASVS requirement; no in-repo origin-check analog exists since Phase 2 is unmerged — establish it).

### Extension-origin as the single bridge identifier
**Source:** `entrypoints/overlay/main.tsx` line 13 — `browser.runtime.getURL('/')`.
**Apply to:** content-script `postMessage` targetOrigin AND iframe-side `event.origin` validation. Same string on both ends; do not hardcode `chrome-extension://…`.

### `browser.*` (WXT) + `@/` path alias + top-of-file responsibility JSDoc
**Source:** all four files (content.ts L1/L60, background.ts L13, messages.ts L1-10, main.tsx L13).
**Apply to:** all Phase-3 edits. Never `chrome.*`; import shared types from `@/components/messages`; lead each file with a JSDoc explaining its tier responsibility and what is deliberately deferred to a later phase (the existing files all do this — e.g. content.ts lines 48-51, OverlayApp.tsx line 20).

### Listener registration + (missing) teardown
**Source:** content.ts `onMount` (L34) registers; the off branch (L23-27) currently tears down only the UI.
**Apply to:** Phase-3 host `scroll`/`resize`/`keydown` listeners and the rAF id — register in/around `onMount`, and add explicit removal in the `ui.remove()` branch so on/off cycles don't accumulate listeners. (No existing teardown analog — this is a gap the planner must close.)

## No Analog Found

These required behaviors have **no existing in-repo implementation** in this branch (Phase-2 analogs assumed by RESEARCH are unmerged). Planner should build them from RESEARCH patterns, not copy:

| Capability | Role | Data Flow | Reason / Source to use |
|------------|------|-----------|------------------------|
| `excalidrawAPI` ref capture + imperative `updateScene` | component | transform | Phase-2 PLAN intended it; absent here. Use RESEARCH Pattern 1 (lines 176-187) + verified `updateScene`/`CaptureUpdateAction.NEVER` types. |
| iframe-side `window.addEventListener('message', …)` + `event.origin` validation | component/provider | event-driven | No Phase-1 message receiver in the iframe; Phase-2 `URL_PUSH` receiver unmerged. Use RESEARCH Pattern 5 (lines 230-248). |
| content-script → iframe `postMessage` sender (rAF-coalesced) | content script | bridge | Phase-1 content.ts never posts to the iframe. Use RESEARCH Pattern 1 (lines 158-173). |
| capture-phase `document.addEventListener('keydown', fn, true)` mode hotkey | content script | event-driven | No keydown listener exists. Use RESEARCH Pattern 3 (lines 211-217) + Pitfall 4. |
| in-canvas mode indicator (badge / `renderTopRightUI`) | component | render | No UI-slot usage in Phase-1 OverlayApp. Use RESEARCH Pattern 4 (lines 222-227). |

## Metadata

**Analog search scope:** `components/` (messages.ts, OverlayApp.tsx), `entrypoints/` (content.ts, background.ts, overlay/main.tsx) — the entire current source surface.
**Files scanned:** 5 source files (all read in full; each ≤ 64 lines).
**Branch state verified:** Phase-1 source only; Phase-2 (`URL_PUSH`/persistence) planned but unmerged in this worktree (`git log` + grep confirmed).
**Pattern extraction date:** 2026-06-25
