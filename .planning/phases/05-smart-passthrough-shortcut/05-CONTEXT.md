# Phase 5: Smart Passthrough & Shortcut Discoverability — Context

**Gathered:** 2026-06-29
**Status:** Ready for planning
**Source:** Direct UX feedback + interactive clarification (3 decisions captured)

<domain>
## Phase Boundary

Two post-v1.0 UX refinements to the **annotate/browse mode** system shipped in Phase 3 (mode toggle + always-interactive toolbar iframe) and Phase 4 (per-tab state + popup mode indicator). No new product surface — this sharpens the existing mode model and its discoverability.

**In scope:**
1. **Smart passthrough inside annotate mode** — when the user is not actively drawing or editing a selected element, clicks/scroll/text-selection reach the underlying page instead of being captured by the canvas (and the canvas does not pan). (MODE-04)
2. **Shortcut discoverability** — surface the annotate↔browse keyboard shortcut (`Alt+Shift+E`) on the toolbar control so users know it exists. (MODE-05)

**Out of scope (deferred — see `<deferred>`):**
- Per-pointer hit-test passthrough (clicks through empty space but captured over a drawing's pixels) — explicitly rejected in favor of the simpler tool+selection model.
- A 3-way hard-override toggle (auto / force-annotate / force-browse).
- Any change to browse mode, scroll anchoring, persistence, badge, or popup beyond reflecting the new effective state.
</domain>

<decisions>
## Implementation Decisions

### D1 — Passthrough trigger: tool + selection based (LOCKED)
In **annotate** mode, the overlay's effective `pointerEvents` is derived from Excalidraw's live `appState`:
- **Capture (`pointerEvents: 'auto'`)** whenever a **drawing tool is active** (anything that is not the Selection tool) **OR at least one element is selected**.
- **Pass through (`pointerEvents: 'none'`)** when the **Selection tool is active AND nothing is selected** ("idle-passthrough").

This is a **whole-iframe** flip driven off `onChange` state — NOT per-pixel hit-testing. Rejected alternative: smart hit-test (capture only over a drawing's pixels) — too complex for the value.

### D2 — Coexistence with the manual Annotate/Browse toggle: "Smart Annotate + toggle override" (LOCKED)
- **Browse mode is unchanged** — always fully click-through (`pointerEvents: 'none'`), drawings inert-but-visible.
- **Annotate mode gains** the D1 auto-passthrough. All current annotate behavior is preserved as a **superset** — when a tool is active or something is selected, annotate behaves exactly as it does today.
- The existing toggles (toolbar button + `Alt+Shift+E`) keep working from every state.

### D3 — Re-grab path: external control only (LOCKED by architecture)
**Critical constraint discovered during context-gathering:** Excalidraw's own tool palette lives *inside* the overlay iframe. When that iframe is `pointerEvents:none` (idle-passthrough), the palette is ALSO click-through — so the user **cannot** "pick a drawing tool" to re-engage from the canvas itself. Therefore the re-grab affordance MUST come from outside the overlay iframe:
- the **always-interactive toolbar iframe** (`toolbar.html`, always `pointerEvents:'auto'`), and/or
- the **host-level `Alt+Shift+E` hotkey** (capture-phase listener in `content.ts`, fires even when the overlay iframe is `none`).

Once the user re-grabs (force-capture), they can use Excalidraw's palette; picking a drawing tool or selecting an element then sustains capture via D1 naturally.

### D4 — Shortcut hint (MODE-05) (LOCKED)
Show the **mode-toggle** shortcut `Alt+Shift+E` (the hardcoded combo in `content.ts` / `OverlayApp.tsx`, distinct from the manifest on/off command) next to the Annotate/Browse label in `ToolbarApp.tsx`. Render **platform-aware**: `⌥⇧E` on macOS, `Alt+Shift+E` elsewhere.

### Claude's Discretion (resolve in research/planning, surface concrete design for approval)
- **Exact force-capture / re-grab mechanic.** Recommended default: when in annotate mode AND currently idle-passthrough, the toolbar button + `Alt+Shift+E` perform a **force-capture ("grab the canvas")** instead of switching to browse; from a capturing annotate state they switch to browse (today's behavior); from browse they return to annotate. Force-capture auto-releases back to D1 once the user draws/selects (or on the next deselect-on-empty). Research should confirm the least-surprising, most-discoverable variant and whether a dedicated affordance reads better than overloading the toggle. **Must not create a dead-end where existing drawings become uneditable.**
- **Toolbar indicator for the idle-passthrough sub-state.** The button is both indicator and control (MODE-02). Decide whether to show a distinct third visual sub-state ("annotate — passing through") vs. two states + a hint, so the user understands *why* clicks are reaching the page. Keep the annotate-green / browse-grey palette as the baseline.
- **New message + state plumbing.** The capture/idle signal originates in the overlay iframe (`OverlayApp.onChange`) but the `pointerEvents` flip is owned by `content.ts`. This needs a new iframe→content message triad (constant + interface + payload-validating guard) in `components/messages.ts`, following the existing `SET_MODE`/`REPORT_STATE` patterns, change-gated so it only posts when the derived intent flips. The content script computes effective `pointerEvents` from `mode` + the reported intent + any force-capture override; browse always wins as `none`.
- Exact tool taxonomy (which `activeTool.type` values count as "drawing/capture": e.g. `eraser`, `hand`, `laser`, `image`, `frame`, locked tool) — research to confirm against Excalidraw 0.18.1.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Mode ownership + pointer routing (the core of this phase)
- `entrypoints/content.ts` — owns `mode`, `setMode()` (the `pointerEvents` flip on `currentIframe`), the second always-interactive toolbar iframe lifecycle, the capture-phase `Alt+Shift+E` host hotkey (`onModeKeydown`), the `REQUEST_MODE_TOGGLE` consumer, and the `SET_MODE` fan-out to both iframes. The new effective-pointerEvents logic + new-message consumer land here.
- `components/OverlayApp.tsx` — the overlay iframe React app. `onChange(elements, appState, files)` is the source of the capture/idle signal (`appState.activeTool.type`, `appState.selectedElementIds`). Already forwards `Alt+Shift+E` as `REQUEST_MODE_TOGGLE` and consumes `SCROLL_SYNC`/`URL_PUSH`/`CLEAR_PAGE`. The intent-derivation + new outbound post land here. Mind the existing change-gate (`hashElementsVersion`) and `isRestoringRef` suppression patterns.
- `components/ToolbarApp.tsx` — the single always-interactive button = indicator + control. Consumes `SET_MODE`, posts `REQUEST_MODE_TOGGLE`. The shortcut hint (D4) and any idle-passthrough sub-state indicator land here. Current box is 190×46 (`content.ts` toolbar iframe styles) — may need widening for the hint.
- `components/messages.ts` — all message constants + type guards. The new iframe→content intent message triad goes here; follow the payload-validating guard pattern (`isSetMode`/`isReportState`), not the shape-only pattern.

### Supporting context
- `entrypoints/toolbar/` (index.html + main.tsx) — the toolbar iframe entrypoint mounting `ToolbarApp`.
- `components/PopupApp.tsx` + `entrypoints/background.ts` — per-tab state + read-only mode indicator (Phase 4). Check whether the popup's mode indicator should reflect the new sub-state; likely no change, but confirm it does not misreport.
- `.planning/phases/03-anchoring-mode-toggle/03-05-PLAN.md` and `03-06-PLAN.md` — how the toolbar iframe + `REQUEST_MODE_TOGGLE` + `SET_MODE` fan-out were built (the patterns this phase extends).
- `.planning/phases/03-anchoring-mode-toggle/03-RESEARCH.md` — prior research on pointer routing / wheel-passthrough landmines.

### Validation harnesses (extend, don't rebuild)
- `.claude/skills/chrome-extension-dev/` and the phase `*-validate.cjs` harnesses (e.g. `anchor-mode-validate.cjs`, `loop-validate.cjs`) — headed Playwright MV3 validation. Note (project memory): the MV3 action popup and main-world re-key are NOT Playwright-addressable → human-verify, not bugs.
</canonical_refs>

<specifics>
## Specific Ideas

- **Intent derivation (illustrative, research to finalize):**
  `const tool = appState.activeTool.type;`
  `const hasSelection = Object.keys(appState.selectedElementIds ?? {}).length > 0;`
  `const wantsCapture = tool !== 'selection' || hasSelection;`
  Post the new intent message to `window.parent` only when `wantsCapture` flips (gate like the existing hash-gate). The content script applies it: `effective = mode === 'browse' ? 'none' : (forceCapture || wantsCapture ? 'auto' : 'none')`.
- **Platform detection for D4:** prefer `navigator.userAgentData?.platform` with `navigator.platform` fallback; map macOS → `⌥⇧E`, else `Alt+Shift+E`.
- **Trust posture:** the new message crosses overlay-iframe → content-script (host JS world). Reuse the established `event.source === currentIframe.contentWindow` source check + a payload-validating shape guard; outbound `targetOrigin: '*'` (WR-01 — Chromium drops a pinned extension origin for these cross-process iframes).
- **Teardown:** any new listener/state must be torn down in the overlay-off branch of `content.ts.toggle()` alongside the existing listeners (the project's listener-teardown discipline).
</specifics>

<deferred>
## Deferred Ideas

- **Per-pointer hit-test passthrough** (Option A from clarification) — clicks pass through empty space but are captured over a drawing's pixels, letting you click a drawing to select it while idle. Best UX but needs scene hit-testing + dynamic flipping; revisit if the tool+selection model proves too coarse.
- **3-way hard-override toggle** (Option B from clarification) — auto / pinned-annotate / pinned-browse. More control, more UI; not now.
- **Auto-render saved notes in browse mode on load** (RESTORE-01, already a v2 item) — unrelated but adjacent to mode UX.
</deferred>

---

*Phase: 05-smart-passthrough-shortcut*
*Context gathered: 2026-06-29 via direct UX feedback + interactive clarification*
