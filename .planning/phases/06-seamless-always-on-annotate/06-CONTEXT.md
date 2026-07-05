# Phase 6: Seamless Always-On Annotate — Context

**Gathered:** 2026-07-05
**Status:** Ready for planning
**Source:** Direct user UX spec (verbal, via /gsd-plan-phase invocation) + interactive /gsd-discuss-phase session (9 decisions) + Phase 5 UAT deferred gaps (05-UAT.md, todo folded)

<domain>
## Phase Boundary

A post-v1.0 UX overhaul of the overlay's interaction model. The user's spec, in their own words (lightly condensed):

> "Whatever diagrams or text that has been written on the website should automatically be sticky and fixed to that position. The underlying Excalidraw is a canvas, so when you scroll it will scroll the canvas and move the entire text away — I want to completely disable that feature. By default it should be the current annotate click-through mode; the normal annotate mode should not exist. The end goal is a seamless experience: constantly annotate notes, scroll to the next section, annotate there, leaving the other note always sticky — write, click away, scroll, find another section, annotate again — without having to toggle 'annotate' on and off."

**In scope:**
1. **Immovable canvas (ANCH-03)** — completely disable Excalidraw's own viewport movement (wheel/trackpad pan, space-drag/hand pan, pinch & Ctrl+wheel zoom). The scene offset is driven *exclusively* by the Phase-3 host-scroll sync, so a drawing can never drift from the content it annotates.
2. **Single always-on annotate mode (MODE-06)** — the annotate/browse toggle is removed; click-through annotate (Phase 5's smart passthrough) IS the overlay's only mode. Capture engages automatically exactly while a drawing tool is active or an element is selected/being edited; otherwise the page is fully usable through the overlay.
3. **Close the three deferred Phase-5 UAT gaps** (05-UAT.md, user-approved deferral 2026-07-05) — the redesigned engine must actually settle idle-passthrough to `pointerEvents:'none'` (SC1), engage capture from idle on tool/selection (SC2), and re-grab without dead-ends (SC3). The observed auto/none flapping is a symptom the redesign must diagnose and eliminate, not paper over.

**Explicitly NOT in scope:**
- **Overlay auto-on.** "Always-on annotate" means: *while the overlay is on*, it is always in click-through annotate. The overlay itself stays **off by default** per page and is explicitly summoned (extension icon / manifest command) — the REQUIREMENTS.md scope fence ("always-on overlay auto-capturing input on every page" is out) still stands.
- Per-pixel hit-test passthrough (still deferred, see `<deferred>`).
- Any change to persistence, badge logic, URL normalization, or the overlay on/off summon path beyond what the mode-model removal forces (e.g. popup mode indicator).
</domain>

<decisions>
## Implementation Decisions

### D1 — Canvas viewport is locked to the page; Excalidraw never scrolls itself (LOCKED)
Scrolling anywhere (mouse wheel, trackpad, keyboard scroll keys, scrollbar drag) must scroll the **host page** and never pan the Excalidraw canvas — in *every* overlay state, including while a drawing tool is active, an element is selected, or text is being edited. Excalidraw's internal pan/zoom surface is disabled wholesale:
- No wheel/trackpad canvas pan; no space-drag or hand-tool pan; no pinch-zoom or Ctrl+wheel zoom; canvas zoom stays locked (zoom = 1; browser zoom remains the only zoom, as validated in Phase 3 at 80/100/150%).
- `scrollX/scrollY` remain owned by the SCROLL_SYNC bridge (content-script scroll listener → iframe `updateScene`), exactly as Phase 3 built it. This phase removes every *other* writer of scroll/zoom state.
- User phrasing is absolute ("completely disable that feature") — prefer hard interception (e.g. capture-phase wheel handling / tool removal / state reassertion, whichever research validates) over soft discouragement.

### D1b — Wheel over the overlay while capturing scrolls the PAGE (LOCKED, discussed)
- With a drawing tool active or an element selected (canvas captured), wheel/trackpad input over the overlay is **forwarded to the host page** — the page scrolls, drawings stay pinned, the scene follows via SCROLL_SYNC. The pen never has to be put down to scroll.
- **Mid-stroke exception (LOCKED):** while the pointer is actually down mid-stroke/drag, wheel input is ignored (frozen) — no page scroll, no canvas pan — resuming the moment the pointer lifts. Scrolling mid-stroke would warp the line being drawn.
- Forwarding must feel smooth (rAF-batched delta relay, following the Phase-3 scroll-bridge pattern); research validates the mechanics, not the decision.

### D2 — One mode: click-through annotate. Browse mode and the toggle are DELETED (LOCKED, discussed)
- **Browse mode is deleted entirely — no browse state in code or UI, not even a hidden escape hatch.** The "normal" full-capture annotate mode likewise disappears. What remains is Phase 5's smart-passthrough behavior as the *permanent* state: resting = click-through (`pointerEvents:'none'`), capture (`'auto'`) engages automatically while a drawing tool is active OR an element is selected/being edited.
- No annotate↔browse toggle anywhere. The toolbar pill and `Alt+Shift+E` are **repurposed as grab/release** (see D3); the popup's mode row is removed (per 06-UI-SPEC.md).
- A freshly-summoned overlay starts **click-through immediately** (replaces Phase 5's captured-until-first-engagement grace state — one less special case in the machine).
- The seamless loop is the acceptance bar: draw → click away → click links/select text/scroll the page → draw again, repeatedly, with zero mode management.

### D3 — Re-grab & edit UX: three grab paths, one-shot latch, derived capture (LOCKED, discussed)
Because the Excalidraw palette lives inside the overlay iframe (click-through while idle — Phase 5 D3 constraint), grab affordances must come from outside the overlay iframe. All three ship:
1. **Toolbar pill** — capture-state indicator + control: click while click-through = grab; click while capturing = release.
2. **`Alt+Shift+E`** — keyboard parity with the pill: grab from click-through, release from capturing (platform-aware hint ⌥⇧E stays on the pill).
3. **Double-click on an existing drawing (NEW, user-requested)** — while click-through, the content script hit-tests `dblclick` coordinates against cached element bounds (pushed from the iframe on scene change); a hit auto-grabs the canvas AND selects that element for editing. Accepted caveat: the first click of the double-click still reaches the page (a link under a drawing may navigate) — inherent to click-through; do not add pointer-blocking to prevent it.

Capture semantics (the simplified machine):
- **Capture is purely derived** from Excalidraw state — `tool !== 'selection' || hasSelection || editingText` — plus a **one-shot grab latch** set by pill/hotkey/double-click.
- **The latch clears on the first empty-canvas click** (user choice: snappy release; recovery is cheap via pill/double-click), and on Escape or pill-release. No persistent forceCapture state survives this phase.
- **Drawing tools stay armed** for multi-stroke sketching (pen keeps capturing across strokes); disengage via Escape, pill click, or switching to Selection and clicking empty. **Eraser follows the same rule as the pen** (stays armed; no special-casing).
- **Text editing: a click outside the text commits it AND releases in one gesture** — the click lands on the page (deselect → derived capture drops → click-through). One motion ends writing and resumes browsing.
- No state may leave drawings visible but uneditable (closes UAT SC3).

### D4 — Phase-5 gap closure is part of this phase's definition of done (LOCKED)
The three deferred majors from 05-UAT.md are folded in as success criteria, re-expressed for the single-mode model:
- SC1: with Selection tool active and nothing selected, the overlay settles to `pointerEvents:'none'` (no auto/none flapping) and host click/wheel/text-selection all reach the page.
- SC2: from idle, picking a drawing tool or selecting an element restores capture.
- SC3: re-grab from idle always yields an editable canvas.
The existing `smart-passthrough-validate.cjs` harness is updated for the new model (browse-mode scenarios removed/replaced) and must pass.

### Claude's Discretion (resolve in research/planning)
- **Root-cause the SC1 flapping before rebuilding on top of it.** 05-UAT observed `pointerEvents` flapping auto/none. The folded todo (2026-07-05-smart-passthrough-ux-modifications.md) narrows the suspects: `CAPTURE_INTENT{false}` arriving late, swallowed by the change-gate (`lastWantsCaptureRef`), or applied to a different iframe than the harness probes; plus SCROLL_SYNC `updateScene` → `onChange` → intent-recompute feedback and the (now-deleted) grace state. The simplified derived-capture machine (D3) should eliminate the mode×intent×latch matrix — validate that it does.
- **Excalidraw surface for the lock.** Which mechanism(s) actually hold in 0.18.1: intercepting wheel in the iframe document (capture phase) before Excalidraw's handlers, removing/disabling the hand tool + pan shortcuts (UIOptions/props), reasserting `scrollX/scrollY/zoom` on deviation (`onScrollChange` / `onChange` revert) — research picks the robust combination and proves it doesn't fight the SCROLL_SYNC writer or retrigger the flapping loop.
- **Wheel-forwarding mechanics.** D1b locks the behavior (page scrolls); research picks the mechanism (iframe capture-phase wheel listener → postMessage delta → content `window.scrollBy`, rAF-batched) and the mid-stroke freeze detection (pointer-down tracking).
- **Double-click hit-test mechanics.** Bounds representation (AABB of live elements is sufficient; rotation approximated), push cadence (on scene change, reuse the autosave hash-gate), dblclick threshold handling, and how the iframe is told to select the hit element (new message or extend an existing triad).
- **State-machine demolition depth.** With modes gone, how much of Phase 3/4/5 plumbing (SET_MODE triad, REQUEST_MODE_TOGGLE, mode fan-out, popup mode indicator, forceCapture latch) is deleted vs repurposed into the single capture-state signal. Prefer deletion over vestigial complexity; per-tab overlay on/off state (Phase 4) is untouched.
- **Message/protocol changes.** New/renamed triads in `components/messages.ts` follow the established constant + interface + payload-validating guard pattern; teardown discipline in `content.ts.toggle()` applies to any new listeners.
</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Interaction model core (this phase rewrites/simplifies these)
- `entrypoints/content.ts` — owns mode state + `setMode()` pointerEvents flip, effective-pointerEvents computation (Phase 5 CAPTURE_INTENT consumer + forceCapture), SCROLL_SYNC producer (passive scroll listener + rAF), toolbar iframe lifecycle, capture-phase `Alt+Shift+E` hotkey, SET_MODE fan-out, listener teardown in `toggle()`.
- `components/OverlayApp.tsx` — overlay iframe React app: Excalidraw mount, `onChange` intent derivation (`wantsCapture`), SCROLL_SYNC → `updateScene` scroll-apply (captureUpdate NEVER pattern), restore/re-prime, CLEAR_PAGE, hash-gated autosave. D1's canvas lock and the intent simplification land here.
- `components/ToolbarApp.tsx` — always-interactive button (indicator + control + Phase 5 shortcut hint + third sub-state). Becomes the re-grab affordance / capture indicator (or is removed — see Discretion).
- `components/messages.ts` — all message triads + guards (SET_MODE, REQUEST_MODE_TOGGLE, CAPTURE_INTENT, SCROLL_SYNC, REPORT_STATE…). Mode-triad removal/renaming happens here.
- `components/PopupApp.tsx` + `entrypoints/background.ts` — popup mode indicator + per-tab state + badge (Phase 4). Mode indicator must be updated/removed without breaking toggle/badge/clear.

### Phase 6 companion artifacts
- `.planning/phases/06-seamless-always-on-annotate/06-UI-SPEC.md` — verified UI design contract (pill 2-state collapse, popup Mode-row removal, copy, retired browse styling). Planner/executor MUST honor it; the double-click-to-grab path was added after its verification and is specified here (D3).
- `.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md` — folded into this phase (D4); contains the untriaged CAPTURE_INTENT suspects for the SC1 flap. Delete/close the todo when the phase completes.

### Prior decisions & diagnostics (read before redesigning)
- `.planning/phases/05-smart-passthrough-shortcut/05-UAT.md` — the three deferred majors (SC1 flapping evidence, SC2 precondition failure, SC3 dead-end repro) this phase must close.
- `.planning/phases/05-smart-passthrough-shortcut/05-RESEARCH.md` + `05-CONTEXT.md` — wantsCapture derivation, tool taxonomy, forceCapture latch design, palette-inside-iframe constraint (D3 here inherits it).
- `.planning/phases/03-anchoring-mode-toggle/03-RESEARCH.md` — scroll-sync architecture + wheel-passthrough landmine notes.
- `.planning/phases/03-anchoring-mode-toggle/03-02-PLAN.md` — how SCROLL_SYNC scroll-apply avoids polluting undo/history (captureUpdate NEVER) — the canvas lock must respect the same rules.

### Validation harness (extend, don't rebuild)
- `.claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs` + `.claude/skills/chrome-extension-dev/` skill — headed Playwright MV3 harness (`PLAYWRIGHT_PATH=~/.claude/node_modules/playwright`). Project memory: MV3 action popup + main-world pushState re-key are NOT Playwright-addressable → human-verify rows, not harness bugs.
</canonical_refs>

<specifics>
## Specific Ideas

- **Target state machine (illustrative):** with modes gone, effective pointerEvents reduces to `capturing = wantsCapture || grabLatch` → `'auto' : 'none'`, where `wantsCapture = activeTool.type !== 'selection' || hasSelection || isEditingText`, and `grabLatch` is a ONE-SHOT latch set by pill / Alt+Shift+E / double-click-on-drawing and cleared by the first empty-canvas click, Escape, or pill-release. One boolean signal iframe→content replaces the mode×intent matrix.
- **Double-click-to-grab dataflow (illustrative):** iframe pushes `[{id, x, y, w, h}]` document-coord AABBs on scene change (hash-gated like autosave) → content script caches them → capture-phase `dblclick` listener converts client→document coords, hit-tests, and on hit sets the grab latch (`pointerEvents:'auto'`) + posts "select element {id}" to the iframe.
- **Canvas lock sketch (research to validate):** capture-phase `wheel` listener on the iframe document that `preventDefault()`s before Excalidraw pans (and optionally posts the delta to content for host `scrollBy` forwarding); disable/remove the hand tool; suppress space-drag; clamp `zoom` to 1 and revert any `scrollX/scrollY` write that didn't originate from SCROLL_SYNC (tag applied offsets so the guard can tell them apart).
- **Deletion candidates once modes die:** `SET_MODE`/`REQUEST_MODE_TOGGLE` semantics, browse branches in content.ts/ToolbarApp/PopupApp, mode rows in REPORT_STATE — replaced by a single capture-state signal where UI still needs it (toolbar indicator, maybe popup).
- **User's mental model to preserve:** "write → click away → scroll → write again, notes stay put." Every design choice should be scored against that sentence.
</specifics>

<deferred>
## Deferred Ideas

- **Per-pixel hit-test passthrough** (clicks pass through empty canvas but are captured over a drawing's pixels — would make re-grab implicit). Still the best long-term UX; still deferred for complexity. The re-grab affordance (D3) is the interim.
- **A vestigial "hard browse" escape hatch** (pin the overlay fully inert) — only reconsider if real-world sites surface capture bugs that strand users; would contradict the single-mode model, so it needs its own phase + UX story if ever revived.
- **RESTORE-01** (auto-render saved notes without arming the overlay) — unchanged v2 item; the overlay still summons off by default.
- Phase 4 open UAT rows (MV3 popup human-verify, real-SPA badge re-key) — tracked in STATE.md deferred items, not expanded here.
</deferred>

---

*Phase: 06-seamless-always-on-annotate*
*Context gathered: 2026-07-05 from direct user UX spec + Phase 5 UAT deferral*
