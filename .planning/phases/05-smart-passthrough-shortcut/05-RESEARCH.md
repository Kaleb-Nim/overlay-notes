# Phase 5: Smart Passthrough & Shortcut Discoverability - Research

**Researched:** 2026-06-29
**Domain:** Excalidraw 0.18.1 `appState` interaction contract (`activeTool.type` / `selectedElementIds` / in-progress fields), overlay-iframe `pointerEvents` state-driven toggling, content-script ↔ iframe message plumbing, platform-aware shortcut rendering
**Confidence:** HIGH — the `appState` shape, tool union, and in-progress fields are read directly from the installed `@excalidraw/excalidraw@0.18.1` `.d.ts`; the message/teardown patterns are read from the shipped Phase 3/4 source this phase extends.

## Summary

Phase 5 adds two refinements on top of the Phase 3 annotate/browse machinery: (1) inside annotate mode, make the overlay iframe click-through whenever Excalidraw is "idle" (Selection tool active AND nothing selected AND no interaction in progress), and (2) surface the `Alt+Shift+E` mode shortcut on the toolbar button, platform-aware. Both are layered onto the existing `pointerEvents` flip that the content script already owns — no new product surface, no schema change, no new dependency.

The whole feature reduces to three moving parts that already have a home in the codebase. **(a)** A `wantsCapture` predicate derived in `OverlayApp.onChange` from `appState` (verified fields below), change-gated exactly like the existing `hadNotesRef`/`hashElementsVersion` gates, posted to the parent as a new `CAPTURE_INTENT` message only when the boolean flips. **(b)** The content script computes effective pointer-events as `mode === 'browse' ? 'none' : (forceCapture || wantsCapture ? 'auto' : 'none')`, applies it to `currentIframe.style.pointerEvents`, and fans the resulting sub-state to the toolbar so the indicator can show "annotate · pass-through". **(c)** A `forceCapture` latch (owned in `content.ts` alongside `mode`) solves the two landmines — the **first-frame palette dead-end** (a fresh overlay defaults to Selection+nothing → would instantly go click-through, but the Excalidraw palette lives *inside* that now-click-through iframe) and the **re-grab dead-end** (in idle-passthrough you cannot click an existing drawing to select it, because the click hits the page). `forceCapture` starts `true` on every annotate-enable and is released to the natural rule only after the user first engages the canvas.

The single most important correctness rule: **never flip to `'none'` while the user is mid-interaction.** The locked tool+selection rule mostly guarantees this (any drawing tool ⇒ capture; any selection ⇒ capture), but rubber-band drag-select, multi-point arrows, and in-flight text edits start while the tool is still `selection` with nothing yet selected. The robust predicate therefore also checks the verified in-progress `appState` fields (`newElement`, `selectionElement`, `multiElement`, `editingTextElement`, `editingLinearElement`, `resizingElement`, `selectedElementsAreBeingDragged`) and — the belt-and-suspenders guard — `cursorButton === 'down'`.

**Primary recommendation:** Derive `wantsCapture = activeTool.type !== 'selection' || hasSelection || midInteraction` in `OverlayApp.onChange` (Selection is the ONLY idle-eligible tool in the 0.18.1 union); post a change-gated `CAPTURE_INTENT` to the content script; compute `effective = mode==='browse' ? 'none' : (forceCapture || wantsCapture ? 'auto' : 'none')` in `content.ts`; latch `forceCapture` true on annotate-enable and release on first engagement; overload the toolbar button + `Alt+Shift+E` so they "grab the canvas" from idle-passthrough and "switch to browse" from a capturing state; render the shortcut as a platform-aware `⌥⇧E` / `Alt+Shift+E` hint with `aria-keyshortcuts`.

<user_constraints>
## User Constraints (from 05-CONTEXT.md)

### Locked Decisions (do NOT re-litigate — design within them)
- **D1 — Passthrough trigger is tool + selection based.** Annotate-mode effective `pointerEvents`: **capture (`'auto'`)** when a drawing tool is active (anything not Selection) **OR** ≥1 element selected; **pass through (`'none'`)** when Selection is active AND nothing selected ("idle-passthrough"). **Whole-iframe flip off `onChange` state — NOT per-pixel hit-testing.**
- **D2 — Smart Annotate + toggle override.** Browse mode is **unchanged** (always `'none'`). Annotate **gains** the auto-passthrough as a strict superset (when a tool is active or something is selected, annotate behaves exactly as today). Toolbar button + `Alt+Shift+E` keep working from every state.
- **D3 — Re-grab is external only (locked by architecture).** Excalidraw's palette lives *inside* the overlay iframe; when that iframe is `pointerEvents:none`, the palette is click-through too, so the user cannot pick a tool from the canvas to re-engage. The re-grab affordance MUST come from the always-interactive **toolbar iframe** and/or the host-level capture-phase **`Alt+Shift+E`** hotkey.
- **D4 — Shortcut hint.** Show the mode-toggle combo `Alt+Shift+E` next to the Annotate/Browse label in `ToolbarApp.tsx`, platform-aware: `⌥⇧E` on macOS, `Alt+Shift+E` elsewhere.

### Claude's Discretion (resolved here; surface for approval)
- Exact force-capture / re-grab mechanic (must not create a dead-end where existing drawings become uneditable) → see **Force-Capture State Machine** + **Open Choices O2/O3**.
- Toolbar indicator for the idle-passthrough sub-state (third visual state vs two + hint) → **O5** (recommend third sub-state).
- New message + state plumbing (constant + interface + payload-validating guard; change-gated; browse always wins as `none`) → **Message Triad** + **O4**.
- Exact tool taxonomy (which `activeTool.type` count as capture) → **Tool Taxonomy** (verified against 0.18.1: Selection is the only idle tool).

### Deferred (OUT OF SCOPE)
- Per-pointer hit-test passthrough (capture only over a drawing's pixels).
- 3-way hard-override toggle (auto / pinned-annotate / pinned-browse).
- Auto-render saved notes in browse mode on load (RESTORE-01).
- Any change to browse mode, scroll anchoring, persistence, badge, or popup beyond reflecting the new effective state.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| MODE-04 | In annotate mode, when Selection is active and nothing is selected the overlay is click-through; capture resumes automatically when a drawing tool is active or an element is selected; the user can re-grab the canvas to edit existing drawings | `wantsCapture` predicate (verified `appState` fields) + effective-pointerEvents computation + `CAPTURE_INTENT` triad + `forceCapture` state machine (re-grab path, no dead-end). |
| MODE-05 | The annotate↔browse shortcut is discoverable from the toolbar control — shown alongside the Annotate/Browse label, platform-aware | Platform-aware hint in `ToolbarApp.tsx` (`navigator.userAgentData?.platform` → `⌥⇧E` / `Alt+Shift+E`) + `aria-keyshortcuts`; toolbar box widening in `content.ts`. |
</phase_requirements>

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Derive `wantsCapture` from live `appState` | Overlay iframe (`OverlayApp.onChange`) | — | Only the iframe sees Excalidraw's `appState` (`activeTool`, `selectedElementIds`, in-progress fields). |
| Change-gate + transport the intent | Overlay iframe → content (`CAPTURE_INTENT` postMessage) | — | Mirrors the existing `NOTES_CHANGED` boundary-gated post; one message per boolean flip. |
| Compute + apply effective `pointerEvents` | Content script (`content.ts`) | — | The content script owns the iframe *element* and the `mode` + `forceCapture` state; only it can style the element. Browse always wins as `none`. |
| `forceCapture` latch (initial grab + re-grab) | Content script | Toolbar iframe + host hotkey (triggers) | The latch must outlive iframe focus and be settable from outside the overlay iframe (D3). |
| Sub-state indicator (annotate / pass-through / browse) | Toolbar iframe (`ToolbarApp`) | Content script (broadcasts sub-state) | The toolbar iframe is always `pointerEvents:auto`; it is the only always-visible, always-clickable control. |
| Platform-aware shortcut hint | Toolbar iframe (`ToolbarApp`) | — | Pure presentation inside the toolbar document. |
| Popup mode indicator | Service worker / `PopupApp` (Phase 4) | — | **No change** — `mode` stays `'annotate'` during idle-passthrough; confirm it does not misreport a sub-state it doesn't model. |

## Standard Stack

**No new runtime dependencies.** Phase 5 is built entirely from already-installed APIs and the shipped Phase 3/4 plumbing.

| Library | Version | Purpose in Phase 5 | Source |
|---------|---------|--------------------|--------|
| `@excalidraw/excalidraw` | 0.18.1 | `onChange(elements, appState, files)` exposes `appState.activeTool.type`, `appState.selectedElementIds`, and the in-progress fields the predicate reads | `[VERIFIED: installed types.d.ts:89-97,178-288]` |
| `wxt` | 0.20.27 | existing `createIframeUi` iframes; `iframe.style.pointerEvents` flip + toolbar box geometry | `[VERIFIED: entrypoints/content.ts]` |
| `react` / `react-dom` | 19.2.7 | the iframe apps (existing) | `[VERIFIED: package.json]` |
| `@types/chrome` | 0.2.0 | content-script / messaging types (existing) | `[VERIFIED: package.json]` |
| (built-in) `postMessage` | — | the new `CAPTURE_INTENT` (overlay→content) + extended `SET_MODE` (content→toolbar) | existing bridge |
| (built-in) `navigator.userAgentData?.platform` / `navigator.platform` | — | macOS detection for the `⌥⇧E` hint | `[CITED: MDN NavigatorUAData.platform]` |

**Installation:** none — `bun install` already provides everything. No `bun add` in this phase.

## Package Legitimacy Audit

> **Not applicable — Phase 5 installs no external packages.** All capabilities use already-installed `@excalidraw/excalidraw@0.18.1` / `wxt@0.20.27` / `react@19.2.7` plus built-in browser/extension APIs. No `bun add`, no new dependency, no slopcheck surface.

## Recommended Approach

### 1. The `wantsCapture` predicate (derived in `OverlayApp.onChange`)

Verified `appState` facts (installed `@excalidraw/excalidraw@0.18.1` `dist/types/excalidraw/types.d.ts`):

- **`ToolType` union** (`types.d.ts:89`) `[VERIFIED]`:
  `"selection" | "rectangle" | "diamond" | "ellipse" | "arrow" | "line" | "freedraw" | "text" | "image" | "eraser" | "hand" | "frame" | "magicframe" | "embeddable" | "laser"`
- **`appState.activeTool`** (`types.d.ts:215-222`) is `{ lastActiveTool: ActiveTool | null; locked: boolean } & ActiveTool`, where `ActiveTool` is `{ type: ToolType; customType: null } | { type: "custom"; customType: string }` (`types.d.ts:91-97`). So `appState.activeTool.type` is the tool discriminant. `[VERIFIED]`
- **`appState.selectedElementIds`** (`types.d.ts:279-281`) is `Readonly<{ [id: string]: true }>` — a presence map; "has selection" = `Object.keys(...).length > 0`. `[VERIFIED]`

In-progress fields (all verified in `types.d.ts`, used to never flip mid-interaction):

| Field | Line | Meaning |
|-------|------|---------|
| `newElement` | 182 | element being created (pointer-down→move→up) |
| `resizingElement` | 187 | a selected element being resized |
| `multiElement` | 192 | multi-point linear element being built by clicking (arrow/line) |
| `selectionElement` | 197 | the rubber-band drag-select rectangle (created with Selection tool over empty space) |
| `editingTextElement` | 213 | a text element being created or edited |
| `editingLinearElement` | 214 | a line/arrow whose points are being edited |
| `selectedElementsAreBeingDragged` | 288 | selected elements mid-drag |
| `cursorButton` | 247 | `"up" \| "down"` — pointer button state |
| `isResizing` / `isRotating` | 250/251 | transform in progress |

> **`draggingElement` and a generic `editingElement` do NOT exist in 0.18.1** — the old `draggingElement` was split into `newElement` + `selectionElement` + `selectedElementsAreBeingDragged`, and editing is split into `editingTextElement` / `editingLinearElement`. `[VERIFIED: absent from types.d.ts]` Do not reference them.

**Recommended predicate:**

```typescript
// components/OverlayApp.tsx — inside onChange, BEFORE the isRestoringRef early-return
// (this derivation is read-only — it must run even during a re-key restore so the
// reported intent never stays stuck at the pre-navigation value; see Pitfall 5).
function deriveWantsCapture(appState: ChangeAppState): boolean {
  const tool = appState.activeTool.type;                       // [VERIFIED] discriminant
  const hasSelection =
    Object.keys(appState.selectedElementIds ?? {}).length > 0; // [VERIFIED] presence map
  const midInteraction =
    appState.newElement != null ||
    appState.selectionElement != null ||      // rubber-band drag-select (Selection + empty!)
    appState.multiElement != null ||          // multi-point arrow/line in progress
    appState.editingTextElement != null ||    // text being typed/edited
    appState.editingLinearElement != null ||  // linear-point editing
    appState.resizingElement != null ||
    appState.selectedElementsAreBeingDragged === true ||
    appState.isResizing === true ||
    appState.isRotating === true ||
    appState.cursorButton === 'down';         // pointer is down -> NEVER release (Pitfall 1)
  // Selection is the ONLY idle-eligible tool in the 0.18.1 union.
  return tool !== 'selection' || hasSelection || midInteraction;
}
```

### 2. Tool Taxonomy (which `activeTool.type` count as capture)

| Tool | Capture? | Rationale |
|------|----------|-----------|
| `selection` | **idle-eligible** (passthrough when nothing selected & not mid-interaction) | The only tool that can yield `'none'`. |
| `rectangle` `diamond` `ellipse` `arrow` `line` `freedraw` `text` `image` `frame` `magicframe` `embeddable` | **capture** | Drawing/placement tools — `tool !== 'selection'`. |
| `eraser` | **capture** | Must receive clicks to erase strokes. |
| `laser` | **capture** | Ephemeral laser trail needs the pointer. |
| `hand` | **capture** | `tool !== 'selection'`. Keep simple — do NOT special-case. Note: hand-panning shifts `appState.scrollX/Y`, but the next `SCROLL_SYNC` frame re-asserts the host-derived offset (minor oddity, Pitfall 8). |

**Rule: `selection` is the only idle tool; every other `ToolType` captures.** This is exactly `tool !== 'selection'` — no per-tool list to maintain, robust against the locked union.

### 3. Effective pointer-events computation (`content.ts`)

```typescript
// content.ts — new module state alongside `mode`
let wantsCapture = false;       // last reported overlay intent (default false; forceCapture covers t=0)
let forceCapture = true;        // latch: true on every annotate-enable, released on first engagement

function effectivePointerEvents(): 'auto' | 'none' {
  if (mode === 'browse') return 'none';                 // browse ALWAYS wins (D2)
  return forceCapture || wantsCapture ? 'auto' : 'none';
}

function applyEffective() {
  if (currentIframe) currentIframe.style.pointerEvents = effectivePointerEvents();
  // Broadcast the annotate sub-state to the toolbar so the indicator is correct (O4/O5).
  broadcastSubState();
}
```

Call `applyEffective()` from: `setMode()` (replacing the inline `pointerEvents` line), the new `CAPTURE_INTENT` consumer, and the re-grab handler. `setMode` keeps `reportState()` (popup path) unchanged — `mode` is still `'annotate'`/`'browse'` only.

### 4. Force-capture state machine + initial-state rule

```
                       overlay-on  /  setMode('annotate')
                                │  forceCapture = true
                                ▼
   ┌──────────────────────── ANNOTATE ────────────────────────────┐
   │                                                               │
   │  forceCapture=true  ──(effective='auto', palette reachable)── │
   │        │                                                      │
   │        │ first CAPTURE_INTENT with wantsCapture=true          │
   │        │   (user picked a tool / selected / started drawing)  │
   │        ▼   forceCapture = false                               │
   │  natural rule:  wantsCapture ? 'auto' : 'none'                │
   │        ▲                          │ idle (Selection+empty)    │
   │        │ re-grab (toolbar / hotkey from idle-passthrough)     │
   │        │   forceCapture = true ───┘  -> 'auto' again          │
   │                                                               │
   └───────────────────────────────────────────────────────────────┘
        toggle from a CAPTURING annotate state  ->  BROWSE ('none')
        toggle from BROWSE                       ->  ANNOTATE (forceCapture=true)
```

- **Initial-state rule (kills the first-frame palette dead-end):** `forceCapture` starts `true` on overlay-on and on every `setMode('annotate')`. A fresh overlay is `'auto'` (palette reachable) even though the default tool is Selection+nothing.
- **Release rule:** clear `forceCapture` the first time a `CAPTURE_INTENT{wantsCapture:true}` is observed (user demonstrably engaged the canvas — picked a tool or selected something). After that the natural rule governs: idle ⇒ passthrough; engaged ⇒ capture.
- **Re-grab (no dead-end for editing existing drawings):** in idle-passthrough, clicks hit the page, so the user cannot select an existing drawing from the canvas (D3). The toolbar button + `Alt+Shift+E` set `forceCapture = true`, restoring `'auto'`; the user can then click a drawing to select it (→ `hasSelection` → capture sustained) and the latch releases again on the next engagement.

### 5. Re-grab UX — overload the existing controls (recommended)

The toolbar button and `Alt+Shift+E` become context-sensitive, computed from the *current effective sub-state* the content script already knows:

| From state | Single-control action (toolbar click / `Alt+Shift+E`) |
|------------|-------------------------------------------------------|
| **browse** | → annotate (forceCapture=true) — *today's behavior* |
| **annotate, capturing** (`forceCapture` or `wantsCapture`) | → browse — *today's behavior* |
| **annotate, idle-passthrough** (`!forceCapture && !wantsCapture`) | → **force-capture** (grab the canvas), stay annotate |

This is the least-surprising overload: the control always moves you toward *more canvas control* until you're grabbed, then releases you to browse. It requires **no new control surface** — just a branch in the existing `REQUEST_MODE_TOGGLE` consumer / `onModeKeydown` in `content.ts`:

```typescript
// content.ts — replaces the bare `setMode(mode==='annotate'?'browse':'annotate')`
function handleToggleRequest() {
  if (mode === 'browse') { setMode('annotate'); return; }      // forceCapture=true inside setMode
  if (effectivePointerEvents() === 'none') {                    // annotate + idle-passthrough
    forceCapture = true;                                        // RE-GRAB
    applyEffective();
    return;
  }
  setMode('browse');                                            // annotate + capturing -> browse
}
```

Both `onModeKeydown` (host hotkey) and the inbound `REQUEST_MODE_TOGGLE` branch call `handleToggleRequest()`.

### 6. Toolbar indicator + shortcut hint (`ToolbarApp.tsx`)

Three sub-states (recommend a distinct third visual, O5):

| Sub-state | Visual | Label | Why |
|-----------|--------|-------|-----|
| annotate · capturing | solid green (today) ✏️ | `Annotate` | unchanged |
| annotate · pass-through | muted/outlined green + pass-through glyph (e.g. dashed border or `⤓`) | `Annotate · click-through` (micro-hint `click to grab`) | user must understand *why* clicks reach the page, and that the button grabs |
| browse | grey (today) 👁️ | `Browse` | unchanged |

Shortcut hint (D4 / MODE-05), appended next to the label:

```typescript
// ToolbarApp.tsx
const platform = (navigator.userAgentData?.platform ?? navigator.platform ?? '');
const isMac = platform.toLowerCase().includes('mac');
const shortcutHint = isMac ? '⌥⇧E' : 'Alt+Shift+E';
// render as a muted <kbd>/<span aria-hidden="true">; expose the canonical combo to AT:
//   <button aria-keyshortcuts="Alt+Shift+E" aria-label={action+state} ...>
```

The toolbar box is currently **190×46** (`content.ts` toolbar iframe style); the hint + the longer "click-through" label need more width — widen to ~**240–260×46** (O6).

## Message Triad (Q5)

### New: `CAPTURE_INTENT` (overlay iframe → content script)

Payload-validating guard (mirrors `isReportState`/`isNotesChanged`, NOT the shape-only pattern), added to `components/messages.ts`:

```typescript
export const CAPTURE_INTENT = 'CAPTURE_INTENT' as const;

export interface CaptureIntentMessage {
  type: typeof CAPTURE_INTENT;
  wantsCapture: boolean;
}

export function isCaptureIntent(msg: unknown): msg is CaptureIntentMessage {
  return (
    typeof msg === 'object' &&
    msg !== null &&
    (msg as { type?: unknown }).type === CAPTURE_INTENT &&
    typeof (msg as { wantsCapture?: unknown }).wantsCapture === 'boolean'
  );
}
```

- **Sender (`OverlayApp`):** change-gated like `hadNotesRef` — keep a `lastWantsCaptureRef`; post only when the derived boolean flips. `window.parent.postMessage({ type: CAPTURE_INTENT, wantsCapture }, '*')` (WR-01 `'*'`).
- **Consumer (`content.ts.onIframeMessage`):** add a branch gated `event.source === currentIframe?.contentWindow` (the OVERLAY only — NOT the toolbar, mirroring the existing `isNotesChanged` overlay-only gate) **and** `isCaptureIntent`. On accept: `wantsCapture = event.data.wantsCapture; if (wantsCapture && forceCapture) forceCapture = false; applyEffective();`

### Extended: `SET_MODE` sub-state to the toolbar (content → toolbar) — recommended (O4)

`ToolbarApp` is the only `SET_MODE` consumer (the overlay stopped consuming it in 03-05), so extend it minimally with an **optional** field — `isSetMode` stays valid and `REPORT_STATE`/popup are untouched:

```typescript
export interface SetModeMessage {
  type: typeof SET_MODE;
  mode: 'annotate' | 'browse';
  passthrough?: boolean;   // meaningful only when mode === 'annotate'
}
// isSetMode unchanged (optional field needs no new check); ToolbarApp reads passthrough.
```

`broadcastSubState()` in `content.ts` calls `postModeToIframes(mode, effectivePointerEvents() === 'none' && mode === 'annotate')`. *Alternative (O4):* a dedicated `SET_SUBSTATE` message — more explicit, one extra triad; recommended only if the planner prefers not to widen `SET_MODE`.

### Trust posture & teardown
- `CAPTURE_INTENT` crosses overlay-iframe → content (host JS world). Controls: `event.source === currentIframe.contentWindow` + `isCaptureIntent` shape guard; outbound `targetOrigin:'*'` (WR-01 — Chromium drops a pinned extension origin for these cross-process iframes). Accepted residual (matches T-02-02): a same-origin host script could forge `CAPTURE_INTENT` to force-capture (block its own page) or force-passthrough (drop an in-progress stroke on *that* page) — impact is confined to the forging tab's own overlay interactivity; re-grab is always available via the toolbar/hotkey. No data write, no cross-page leak.
- **Teardown:** the consumer lives inside `onIframeMessage`, already removed by `stopIframeMessages?.()` in `toggle()`'s overlay-off branch — **no new listener to tear down.** Reset the new module state in the overlay-off branch (and re-init on overlay-on): `wantsCapture = false; forceCapture = true;` alongside the existing `mode` reset.

## Key Patterns (files / line ranges to mirror)

| Pattern | Mirror | Where |
|---------|--------|-------|
| Change-gated boundary post (only on flip) | `hadNotesRef` + `NOTES_CHANGED` post | `OverlayApp.tsx:112-116,189-193` |
| Hash/idempotence gate to collapse noisy `onChange` | `lastHashRef` / `hashElementsVersion` | `OverlayApp.tsx:108-110,207-209` |
| Read-only derivation must run despite re-key suppression | `isRestoringRef` early-return at `onChange` top | `OverlayApp.tsx:198-205` (put intent derivation BEFORE this return) |
| Payload-validating guard | `isReportState` / `isNotesChanged` | `messages.ts:222-264` |
| Overlay-only source gate for an inbound iframe message | `isNotesChanged && event.source === currentIframe?.contentWindow` | `content.ts:323-334` |
| `pointerEvents` flip ownership + fan-out | `setMode()` / `postModeToIframes()` | `content.ts:201-224` |
| Re-grab triggers (external, D3) | `onModeKeydown` (host hotkey) + inbound `REQUEST_MODE_TOGGLE` | `content.ts:233-239,314-335` |
| Toolbar = indicator + control, `'*'` posts, `event.source===window.parent` gate | `ToolbarApp` button + `isSetMode` | `ToolbarApp.tsx:30-101` |
| Toolbar iframe geometry (widen here) | `width:'190px', height:'46px'` | `content.ts:403-416` |
| Module-state reset on on/off | `mode='annotate'` re-init + teardown branch | `content.ts:103,290-298,369` |

## Common Pitfalls

### Pitfall 1: Flipping to `'none'` while the pointer is down / mid-stroke (THE cardinal landmine)
**What goes wrong:** the iframe goes click-through during a drag; Excalidraw never receives `pointerup`, the stroke is lost or the canvas is left in a stuck drag state.
**Why it happens:** a naive `tool !== 'selection' || hasSelection` predicate evaluates `false` at moments the user is mid-action — rubber-band drag-select (`selectionElement`, Selection tool, nothing selected *yet*), a multi-point arrow (`multiElement`), or an in-flight text edit (`editingTextElement`).
**How to avoid:** include the in-progress fields AND `cursorButton === 'down'` in `wantsCapture` (Approach §1). `cursorButton==='down'` is the catch-all "never release while the button is down." Note that idle-passthrough only arises when the iframe was *already* `'auto'` and `onChange` reported idle, so the flip happens *between* interactions — the guards make that the only time it can fire.
**Confidence:** HIGH — all guard fields verified in `types.d.ts`.

### Pitfall 2: First-frame palette dead-end
**What goes wrong:** on overlay-on the default is Selection+nothing → `wantsCapture=false` → iframe instantly `'none'` → the Excalidraw palette (inside that iframe) is click-through → the user cannot pick a tool to draw.
**How to avoid:** `forceCapture = true` on every annotate-enable; release only after the first `wantsCapture=true` (Force-Capture State Machine §4).
**Warning signs:** opening the overlay leaves you unable to click any Excalidraw tool.

### Pitfall 3: Re-grab dead-end (existing drawings become uneditable)
**What goes wrong:** in idle-passthrough a click hits the page, not the canvas, so the user can't click an existing drawing to select/edit it — and the palette is also click-through (D3).
**How to avoid:** external re-grab — toolbar button + `Alt+Shift+E` set `forceCapture=true`; after grabbing, the user clicks the drawing (→ `hasSelection` → capture sustained). The overload in §5 makes the button do exactly this from idle-passthrough.
**Warning signs:** a saved sketch is visible but un-selectable with no way back into the canvas.

### Pitfall 4: Flip thrash on noisy `onChange`
**What goes wrong:** `onChange` fires on every pointer move; recomputing/posting intent each time floods the bridge and may rapidly toggle `pointerEvents`.
**How to avoid:** change-gate the `CAPTURE_INTENT` post on the boolean flip (a `lastWantsCaptureRef`), exactly like `NOTES_CHANGED`; in `content.ts`, `applyEffective()` is idempotent (setting the same `pointerEvents` is a no-op). No debounce needed.

### Pitfall 5: Intent goes stale across an SPA re-key
**What goes wrong:** during a re-key restore `onChange` early-returns on `isRestoringRef`, so a `wantsCapture` change around navigation is never reported; the overlay stays captured/passthrough incorrectly after the new page loads.
**How to avoid:** derive + post `CAPTURE_INTENT` **before** the `isRestoringRef` early-return (it's read-only, touches no save state), and re-post the current intent once `handleKeyChange` clears `isRestoringRef` (the restored scene has empty selection → idle).
**Warning signs:** after an in-app navigation the overlay's click-through state doesn't match the live tool/selection.

### Pitfall 6: Wheel/scroll pass-through in idle-passthrough (inherited Landmine 1)
**What goes wrong:** as in Phase 3 browse mode, wheel-scroll over a `pointerEvents:none` iframe must reach the host.
**Status:** idle-passthrough uses the **identical** `pointerEvents:none` that Phase 3's `anchor-mode-validate.cjs` already proved PASS for browse on Gmail/Notion. Low risk; re-validate the idle-passthrough path with the same assertion (Validation §).

### Pitfall 7: Toolbar overload reads as surprising
**What goes wrong:** user expects toggle→browse but gets force-capture (or vice-versa).
**How to avoid:** the distinct third indicator sub-state ("Annotate · click-through" + "click to grab" micro-hint, O5) makes the button's contextual action legible before the click.

### Pitfall 8: `hand` tool fights scroll anchoring
**What goes wrong:** panning with the hand tool shifts `appState.scrollX/Y`, momentarily desyncing from the host scroll anchor.
**How to avoid:** none needed — the next `SCROLL_SYNC` frame re-asserts the host-derived negated offset (`OverlayApp.tsx:346-353`). Documented oddity, not a blocker. Do NOT special-case `hand` in the predicate.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Detect "is the user mid-interaction" | Custom pointer-tracking / timers in the content script | Read Excalidraw's verified `appState` in-progress fields in `onChange` | The content script can't see canvas state; `appState` already models every in-progress case. |
| Decide capture vs passthrough | Per-pixel scene hit-testing | Whole-iframe flip off `wantsCapture` (D1) | Hit-testing is explicitly deferred; the tool+selection model is the locked, simpler design. |
| Transport the intent | A new socket / observer | Extend `components/messages.ts` with one `CAPTURE_INTENT` triad | Reuses the existing `postMessage` bridge + guard pattern; zero new surface. |
| macOS detection | UA-string regex parsing | `navigator.userAgentData?.platform ?? navigator.platform` | First-class API (Chromium 90+) with a built-in fallback. |

**Key insight:** every signal this phase needs already exists — Excalidraw's `appState` is the in-progress source of truth, the content script already owns the `pointerEvents` flip, and the message/guard/teardown patterns are shipped. Phase 5 is one new boolean message, one latch, and a toolbar presentation change.

## Open Choices for the Planner

| # | Choice | Options | Recommendation |
|---|--------|---------|----------------|
| O1 | `wantsCapture` richness | (a) bare `tool!=='selection' \|\| hasSelection` (literal D1) vs (b) + in-progress fields + `cursorButton` | **(b)** — bare D1 flips mid rubber-band/multipoint/text-edit (Pitfall 1). The extra fields are a strict superset of D1, fully within the locked decision. |
| O2 | Re-grab mechanic | (a) overload toolbar+hotkey vs (b) dedicated affordance | **(a)** — no new control surface; least-surprising with the third indicator sub-state. |
| O3 | Force-capture auto-release | (a) on first `wantsCapture=true` vs (b) on next idle vs (c) timeout | **(a)** — releases exactly when the user has demonstrably engaged; never drops the grab before they can click an existing drawing. |
| O4 | Toolbar sub-state transport | (a) extend `SET_MODE` with optional `passthrough` vs (b) new `SET_SUBSTATE` triad | **(a)** — toolbar is the only `SET_MODE` consumer; optional field keeps `isSetMode` valid and leaves popup/`REPORT_STATE` untouched. |
| O5 | Idle-passthrough indicator | (a) distinct third visual + micro-hint vs (b) two states + tooltip | **(a)** — the user must see *why* clicks reach the page; keep annotate-green/browse-grey baseline, muted/outlined for pass-through. |
| O6 | Toolbar box width | keep 190px vs widen | **Widen to ~240–260px** (`content.ts:407-410`) to fit the `⌥⇧E` hint + "click-through" label. |
| O7 | Popup mode indicator | reflect sub-state vs leave as-is | **Leave as-is** — `mode` stays `'annotate'` during idle-passthrough; verify `PopupApp`/`TabStateView` don't misreport (they model only annotate/browse, which remains correct). |

## Validation Architecture

> `nyquist_validation: false` in config → no formal Nyquist section. This is the harness-extension plan for the planner's verification steps, extending the existing `chrome-extension-dev` Playwright skill (do NOT rebuild). Pattern source: `.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs` (per-scenario persistent context, `toggle(sw)` to turn the overlay on, `pointerEventsOf(page)` to read the flip, `drawRect()` to draw, `inkBox()` to read ink, `toolbarFrame()`/`overlayFrame()` content frames, `<RESULT_JSON>` + markdown matrix).

### New harness: `smart-passthrough-validate.cjs` (mirror `anchor-mode-validate.cjs` scaffolding)

| Scenario | Asserts (MODE-04/05) | Mechanic |
|----------|----------------------|----------|
| `idle-passthrough` | Selection tool + nothing selected → `pointerEventsOf(page) === 'none'` while a drawing stays painted (`inkBox` non-null); a host click + wheel-scroll + text-selection pass through (reuse `browseRow` assertions) | overlay-on → draw → `Escape`/select Selection tool → deselect → read pointerEvents + passthrough sentinels |
| `capture-on-tool` | picking a drawing tool (`page.keyboard.press('r')` into focused canvas) → `pointerEventsOf === 'auto'` | from idle-passthrough, re-grab first (toolbar click), pick tool, assert capture |
| `capture-on-selection` | selecting an existing element → `'auto'` (capture sustained) | re-grab, click a drawn rectangle, assert `'auto'` + survives until deselect |
| `no-flip-mid-drag` | during a drag (`mouse.down` … no `up`) the iframe stays `'auto'`; only after `mouse.up`+deselect can it reach `'none'` | drive a partial drag, sample `pointerEventsOf` mid-drag |
| `first-frame-grab` | fresh overlay-on → `pointerEventsOf === 'auto'` (palette reachable) despite default Selection tool | overlay-on, immediately read pointerEvents (no draw) |
| `regrab-from-idle` | from idle-passthrough, a toolbar click → `'auto'`; then a click selects an existing drawing (capture sustained) | reach idle, `toolbarFrame().locator('button').click()`, assert `'auto'`, select drawing |
| `browse-unchanged` | browse still `'none'` from any annotate sub-state; round-trips back to annotate | toggle to browse, assert `'none'`, toggle back |
| `shortcut-hint` | toolbar button text/`aria-keyshortcuts` contains the platform hint (`⌥⇧E` on mac-emulated UA, else `Alt+Shift+E`) and the action+state `aria-label` | read button text + attributes in `toolbarFrame` |

### NOT Playwright-addressable → human-verify (per project memory)
- The **MV3 action popup** mode indicator (O7 confirmation that it doesn't misreport the sub-state) — popup DOM is not reliably drivable from the page context.
- **Main-world `history.pushState` re-key** interaction with intent re-derivation (Pitfall 5) on a real SPA — the re-key path is the known not-addressable item; assert the predicate logic in a unit-style check and human-verify on a live SPA.
- Subjective **"least-surprising" re-grab UX / indicator legibility** (O2/O5) — UAT.

## Runtime State Inventory

> Phase 5 is additive view-layer code, not a rename/refactor/migration. Included for completeness.

| Category | Items Found | Action Required |
|----------|-------------|------------------|
| Stored data | None — passthrough is ephemeral pointer-routing state; nothing persisted. The Dexie `notes` record is untouched. | None. |
| Live service config | None — no external services. | None. |
| OS-registered state | None — the `toggle-overlay` command and the in-page `Alt+Shift+E` keydown are unchanged in registration. | None. |
| Secrets/env vars | None. | None. |
| Build artifacts | New `CAPTURE_INTENT` triad + optional `SetModeMessage.passthrough` in `components/messages.ts`; edits to `content.ts`, `OverlayApp.tsx`, `ToolbarApp.tsx`. New `smart-passthrough-validate.cjs` harness. | `bun run build` re-emits; no migration. |

**Verified:** offline-first, IndexedDB-only, no backend; Phase 5 adds no persistent state.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Bun | build/run | ✓ | 1.3.x | — |
| Chrome / Chromium | overlay runtime + validation | ✓ | — | — |
| Playwright + bundled Chromium | `chrome-extension-dev` validation | ✓ (Phase 1) | — | manual DevTools |
| `@excalidraw/excalidraw` 0.18.1 / `wxt` 0.20.27 / React 19.2.7 | all Phase-5 APIs | ✓ installed (parent repo `node_modules`) | — | — |

> Note: this worktree has **no `node_modules`** (gitignored, not installed). `appState` facts were verified against the parent repo's installed `@excalidraw/excalidraw@0.18.1` `.d.ts`. The planner/executor must run `bun install` (and `bunx wxt prepare`, per project memory on stale `.wxt` types) in the worktree before building.

**Missing dependencies with no fallback:** none — Phase 5 adds no dependency.

## Security Domain

> `security_enforcement: true`, ASVS Level 1, block-on: high. Phase 5 adds ONE new cross-context message (`CAPTURE_INTENT`) and one optional field on an existing one. No network, auth, or new persistence.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V1 Architecture / least-privilege | yes | No new permissions, no new `chrome.commands`, no new listener (consumer rides the existing `onIframeMessage`). |
| V2 Authentication | no | No accounts. |
| V3 Session Management | no | No sessions. |
| V4 Access Control | partial | Intent state is content-script-local; the iframe only *requests*, the content script *enacts*. Cross-context isolation preserved. |
| V5 Input Validation | yes | `isCaptureIntent` payload guard (`typeof wantsCapture === 'boolean'`) + `event.source === currentIframe.contentWindow` source gate, applied BEFORE acting — same discipline as `URL_PUSH`/`REPORT_STATE`. |
| V6 Cryptography | no | None. |
| V14 Config (CSP) | yes (unchanged) | No remote code/assets introduced. |

### Known Threat Patterns
| Pattern | STRIDE | Mitigation |
|---------|--------|------------|
| Host page forges `CAPTURE_INTENT` to force-capture (block its own page) or force-passthrough (drop an in-progress stroke) | Spoofing / Tampering / DoS | `event.source` + `isCaptureIntent` guard; impact confined to the forging tab's own overlay; re-grab always available. Accepted residual (matches T-02-02). |
| Forged extended `SET_MODE.passthrough` to the toolbar | Spoofing | `ToolbarApp` already gates on `event.source === window.parent` + `isSetMode`; worst case is a cosmetic wrong sub-state glyph on the forging tab. |
| Intent flood as DoS on `pointerEvents` | DoS | change-gated post (one per boolean flip) + idempotent `applyEffective()`. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Including the in-progress fields + `cursorButton==='down'` fully prevents mid-interaction flip-to-none across all 0.18.1 tools | Predicate / Pitfall 1 | LOW-MEDIUM — fields verified present; the *behavioral* completeness (every drag path sets at least one) should be confirmed by the `no-flip-mid-drag` harness row. |
| A2 | `onChange` fires synchronously and reliably on tool/selection/in-progress changes such that the reported intent tracks the canvas | Predicate | LOW — `onChange` is documented to fire on any appState change (Context7); the existing autosave/scroll paths already depend on this. |
| A3 | Idle-passthrough (`pointerEvents:none`) inherits Phase 3's proven wheel/click/text pass-through (Gmail/Notion) | Pitfall 6 | LOW — identical mechanism; re-validate the idle path to be safe. |
| A4 | Release-on-first-engagement gives a non-surprising UX (fresh overlay stays captured until first tool/selection) | State machine / O3 | MEDIUM — UX judgment; confirm in UAT. A read-only browse of the page from a fresh overlay requires one toggle to browse, which is expected. |
| A5 | Extending `SetModeMessage` with an optional `passthrough` does not affect `REPORT_STATE`/popup | O4 / O7 | LOW — distinct message; `isSetMode` unchanged. Verify popup still reads `mode` only. |

**Flag for discuss/UAT:** A4 (re-grab UX feel), A1 (mid-drag completeness — settled by the harness row).

## Open Questions (RESOLVED)

> Both resolved by adopting the inline recommendations; the plans implement them (O5 → 05-02 Task 1 third sub-state; A4 → kept, confirmed via 05-02 Task 3 UAT row). The residual is UAT/UI-review *confirmation of feel*, not an open design choice.

1. **Should a fresh overlay that the user wants to *read under* require an explicit toggle to browse?** (A4)
   - Known: release-on-first-engagement keeps a fresh overlay captured until the user picks a tool/selects.
   - Recommendation: yes for v1 (it's one `Alt+Shift+E`/toolbar click to browse); the alternative — passthrough-by-default with a visible "grab" affordance — is the same control surface but inverts the initial state and re-introduces the palette-reachability question. Confirm in UAT.

2. **Third indicator visual vs two-states + tooltip** (O5)
   - Recommendation: distinct third sub-state with a micro-hint; the page-click-through behavior is otherwise unexplained to the user. Confirm the exact glyph/copy in UI review.

## Sources

### Primary (HIGH confidence)
- **Installed `@excalidraw/excalidraw@0.18.1` `dist/types/excalidraw/types.d.ts`** — `ToolType` union (89), `ActiveTool` (91-97), `appState.activeTool` (215-222), in-progress fields `newElement` (182) `resizingElement` (187) `multiElement` (192) `selectionElement` (197) `editingTextElement` (213) `editingLinearElement` (214) `cursorButton` (247) `isResizing`/`isRotating` (250-251) `selectedElementIds` (279-281) `selectedElementsAreBeingDragged` (288); confirmed **absence** of `draggingElement`/`editingElement`.
- **Shipped Phase 3/4 source** — `content.ts` (`setMode`/`postModeToIframes`/`onModeKeydown`/`onIframeMessage`/teardown/toolbar geometry), `OverlayApp.tsx` (`onChange` gate, `isRestoringRef`, `NOTES_CHANGED` boundary post), `ToolbarApp.tsx` (indicator+control, `event.source` gate), `messages.ts` (`isReportState`/`isNotesChanged`/`isSetMode` patterns).
- **`.claude/skills/chrome-extension-dev/scripts/anchor-mode-validate.cjs`** — the harness scaffolding to mirror for `smart-passthrough-validate.cjs`.
- **Phase 3 RESEARCH (`03-RESEARCH.md`)** — pointer-routing landmines; wheel pass-through proven PASS for `pointerEvents:none`.

### Secondary (MEDIUM confidence)
- **Context7 `/excalidraw/excalidraw`** — `onChange(elements, appState, files)` fires on any component update (elements/appState/files).
- **MDN `NavigatorUAData.platform` / `Navigator.platform`** — modern platform API + fallback for macOS detection.

## Metadata

**Confidence breakdown:**
- `appState` contract (tool union, selection map, in-progress fields): HIGH — read from installed `.d.ts`.
- Effective-pointerEvents + force-capture state machine: HIGH on mechanics (extends the shipped `setMode` flip); MEDIUM on UX feel (A4 — confirm in UAT).
- Message triad + teardown: HIGH — mirrors existing guards and the already-torn-down `onIframeMessage`.
- Platform-aware hint: HIGH — first-class API + fallback.
- Validation: harness pattern proven in Phase 3; the new rows are straightforward extensions.

**Research date:** 2026-06-29
**Valid until:** ~2026-07-29 (stable libs; re-verify if Excalidraw or WXT minor-bumps before planning).

## RESEARCH COMPLETE

**Phase:** 5 - Smart Passthrough & Shortcut Discoverability
**Confidence:** HIGH (appState contract + message/teardown patterns verified); MEDIUM only on the re-grab UX *feel* (A4, a UAT judgment).

### Key Findings
- **Selection is the ONLY idle-eligible tool** in the verified 0.18.1 `ToolType` union — the locked rule is exactly `activeTool.type !== 'selection'`, with no per-tool list to maintain. `eraser`/`hand`/`laser` all capture.
- **The robust predicate must add the verified in-progress fields + `cursorButton==='down'`** to D1, or it flips to click-through mid rubber-band-select / multi-point arrow / text edit (Pitfall 1). `draggingElement`/`editingElement` do NOT exist in 0.18.1 — use `newElement`/`selectionElement`/`editingTextElement`/`selectedElementsAreBeingDragged`.
- **Two dead-end landmines need one `forceCapture` latch:** the first-frame palette dead-end (fresh overlay defaults to Selection+nothing) and the re-grab dead-end (can't click an existing drawing from idle-passthrough, D3). Start `forceCapture=true` on annotate-enable; release on first engagement; re-grab sets it true again.
- **Plumbing is minimal and already-patterned:** one new payload-validated `CAPTURE_INTENT` (overlay→content, change-gated like `NOTES_CHANGED`, consumed on the existing `onIframeMessage` with the overlay-only source gate — no new listener, no new teardown) + an optional `passthrough` field on `SET_MODE` for the toolbar's third sub-state.
- **Overload the existing controls** (toolbar button + `Alt+Shift+E`): grab-from-idle, switch-to-browse-from-capturing; a distinct "Annotate · click-through" indicator + platform-aware `⌥⇧E`/`Alt+Shift+E` hint (`aria-keyshortcuts`). Widen the 190px toolbar box.

### File Created
`.planning/phases/05-smart-passthrough-shortcut/05-RESEARCH.md`

### Confidence Assessment
| Area | Level | Reason |
|------|-------|--------|
| appState contract / predicate | HIGH | tool union + all in-progress fields read from installed `.d.ts`. |
| pointerEvents computation + force-capture | HIGH mechanics / MEDIUM UX | extends shipped `setMode`; UX feel (A4) is a UAT call. |
| Message triad + teardown | HIGH | mirrors `isNotesChanged`/`isReportState`; rides existing torn-down listener. |
| Shortcut hint | HIGH | `userAgentData.platform` + `navigator.platform` fallback. |

### Open Questions (for discuss/UAT)
1. Fresh-overlay-captured-until-engagement UX (A4) — recommend keep; confirm in UAT.
2. Third indicator visual + copy (O5) — recommend distinct sub-state; confirm in UI review.

### Ready for Planning
Research complete. The planner can write tasks: extend `messages.ts` (`CAPTURE_INTENT` triad + optional `SET_MODE.passthrough`) → `OverlayApp` intent derivation + change-gated post (before `isRestoringRef`) → `content.ts` `forceCapture` latch + `effectivePointerEvents()` + `applyEffective()` + overloaded `handleToggleRequest()` + state reset on on/off → `ToolbarApp` third sub-state + platform-aware hint + box widening → `smart-passthrough-validate.cjs` harness rows (idle-passthrough, capture-on-tool/selection, no-flip-mid-drag, first-frame-grab, regrab-from-idle, browse-unchanged, shortcut-hint) with the MV3-popup + SPA-re-key rows flagged human-verify.
