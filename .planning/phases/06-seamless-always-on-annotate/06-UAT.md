# Phase 6 — User Acceptance Test (Seamless Always-On Annotate)

> Records the end-of-phase acceptance for the items that are **NOT Playwright-addressable**
> (project memory: MV3 action popup contents, real-SPA `history.pushState` re-key, and the
> subjective seamless-loop feel). The automated matrix below is the machine-checked half;
> the three human-verify rows require a developer to confirm on a real build.
>
> **Status: APPROVED (developer verified 2026-07-06).** The executor does not self-approve human-verify
> items. On developer approval (`approved`), the folded todo
> `.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md` is deleted (its
> SC1/SC2/SC3 items are closed by this phase).

## Automated matrix (Plan 05, `smart-passthrough-validate.cjs`) — PASS

Headed Playwright run against the freshly-built `.output/chrome-mv3` (Plans 02/03/04):

| Scenario | Requirement | Result |
|----------|-------------|--------|
| fresh-clickthrough | D2 — fresh overlay is click-through immediately (`'none'`) | PASS |
| idle-passthrough | SC1 — grab→draw→deselect settles to `'none'` (stable, no oscillation); host click/wheel/text-selection pass through while ink stays painted | PASS |
| capture-on-tool | SC2 — from idle, grab + arm a tool → capture sustained (`'auto'`) | PASS |
| capture-on-selection | SC2/SC3 — double-click an existing drawing while click-through → grab + select | PASS |
| no-flip-mid-drag | Pitfall 1 — click-through never flips mid-stroke (`'auto'` held during drag) | PASS |
| regrab-from-idle | SC3 — re-grab → select → release round-trips with no dead-end | PASS |
| shortcut-hint | MODE-05 — pill copy `Annotate`/`Click-through` (no `Browse`), `aria-keyshortcuts="Alt+Shift+E"`, platform hint present, retired browse-grey absent | PASS |
| wheel-forward | ANCH-03/D1b — wheel over overlay scrolls the host; ink tracks scroll 1:1 (pin error 0px); canvas does not pan independently | PASS |
| midstroke-freeze | D1b — mid-stroke wheel is frozen; scrolls again after pointer up | PASS |
| canvas-lock | ANCH-03 — Ctrl+wheel and keyboard zoom keep canvas zoom locked at 1 (ink bbox size unchanged) | PASS |
| scroll-fidelity | 06-UAT gap — on a `scroll-behavior:smooth` page, forwarded wheel of total D moves the host `>=90%` of D (no attenuation) | PASS |
| hotkey-from-idle | fix-cycle 2 Item 1 — overlay ON + idle: a tool hotkey on the HOST page engages capture; the same key into a host `<input>` is ignored (no capture; key typed) | PASS |
| dblclick-text | fix-cycle 2 Item 2 — dblclick an empty non-interactive host area opens the Excalidraw text editor + committed text adds a scene element; a dblclick on a host link passes through (no grab; navigates) | PASS |
| hotkey-after-release-cycle | fix-cycle 3 — grab→draw→release via the toolbar PILL (traps keyboard focus in the toolbar iframe)→ a tool hotkey pressed WITHOUT re-focusing the host still engages capture AND the armed tool receives a subsequent drag (new element) | PASS |
| hotkey-while-capturing | fix-cycle 4 — pill-GRAB from click-through (grabLatch→capturing `'auto'`, focus returned to host) → a tool hotkey pressed WHILE capturing WITHOUT a canvas click arms the tool and draws ink on a subsequent drag (RED pre-fix: the `!capturing()` gate drops the key → Selection rubber-band, no ink) | PASS |

Run: `bunx wxt prepare && bun run compile && bun run build` then
`PLAYWRIGHT_PATH=$HOME/.claude/node_modules/playwright node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all`

`bun run compile` exits 0 (whole-project typecheck green — the Plans 01–04 integration gate).
Full headed matrix is **15/15 PASS** after fix-cycle 4 (the four fix-cycle rows below).

---

## Gaps found during human-verify

### Gap 1 (step 3, seamless-loop) — forwarded scroll crawled on smooth-scroll pages — **RESOLVED**

- **Reported:** During step-3 human-verify (drawing tool armed, wheel-scroll a long article),
  the page scrolled **far slower than the physical input** — "the scroll becomes a lot slower
  than it actually is." Drawings stayed pinned correctly; only the scroll *speed* was wrong.
- **Root cause:** The wheel-forward consumer in `entrypoints/content.ts` enacted the host scroll
  with the two-arg `window.scrollBy(x, y)`, which inherits the host page's CSS `scroll-behavior`.
  Article sites (MDN, arXiv, etc.) set `html { scroll-behavior: smooth }`, so each per-frame
  `scrollBy` started a fresh **smooth animation** that the next rAF interrupted before it finished —
  only a fraction of each frame's delta ever landed, so the page crawled. The `wheel-forward`
  automated row missed it because it ran on plain `example.com` (no smooth-scroll CSS).
- **Fix:** Use the options form `window.scrollBy({ left, top, behavior: 'instant' })`, which
  bypasses the CSS `scroll-behavior` and applies the full accumulated delta each frame. The rAF
  accumulator + DoS bound are unchanged.
- **Regression guard:** New permanent `scroll-fidelity` scenario in
  `smart-passthrough-validate.cjs` — on a `html{scroll-behavior:smooth}` page, forwarded wheel of
  a known total D must move the host `>=90%` of D. Reproduced headed: **1440px dispatched →
  400.5px landed (fidelity 0.278) before the fix; 1440px (fidelity 1.0) after.** Full matrix
  now **11/11 PASS** headed.
- **Fix commit:** `7027379` (production fix) · `2cef494` (regression scenario).

> The three human-verify rows below remain **PENDING** — the human will re-verify the
> seamless-loop step (and the other two rows) on the rebuilt extension.

### Gap 2 (step 3, seamless-loop) — idle tool hotkeys were dead in click-through — **RESOLVED**

- **Reported:** "When it's in click-through mode, when I toggle the hotkeys it doesn't toggle
  through. Only when I switch to annotate mode and click out, then I can use the hotkeys to
  toggle between my toolkit." I.e. the Excalidraw tool hotkeys (r/o/a/l/p/t/e/v/digits) did
  nothing while the overlay was idle/click-through; they only worked once a grab put keyboard
  focus inside the canvas.
- **Root cause:** While idle the overlay iframe is `pointerEvents:'none'` and keyboard focus
  lives on the **HOST** page, so Excalidraw's own tool hotkeys (bound inside the iframe, with
  `handleKeyboardGlobally:false`) never received the keystrokes. They only fired after a grab
  moved focus into the canvas.
- **Fix:** A capture-phase keydown forwarder in `entrypoints/content.ts` — while the overlay is
  ON and NOT capturing, no ctrl/meta/alt modifier is held, and the target is not an editable
  host field — maps the verified 0.18.1 single-key tool hotkeys and posts a new `TOOL_HOTKEY`
  message (preventDefault + stopPropagation on consumed keys so host single-key shortcuts don't
  double-fire). `components/OverlayApp.tsx` calls `setActiveTool` (the onChange-derived
  `wantsCapture` then engages capture) and focuses the `.excalidraw` container so **subsequent**
  keys are handled natively. `image` (`9`) is deliberately not forwarded (it opens a file dialog
  and has no letter key in Excalidraw either).
- **Regression guard:** New permanent `hotkey-from-idle` scenario in
  `smart-passthrough-validate.cjs` — idle tool hotkey on the host engages capture, and the same
  key into a focused host `<input>` is ignored. Verified headed: `peAfterHotkey='auto'`,
  input key ignored (`'none'`, key typed into the field).
- **Fix commits:** `e470930` (message contract) · `17bf0bb` (implementation) · `6507d19` (scenario).

#### Gap 2 re-opened then closed (fix-cycle 3) — first fix was incomplete for the real focus state

- **Reported (verbatim):** "The hotkey only worked in click-through mode when it was initially in
  annotate mode and when I scrolled away and I don't click the screen. After I click the screen
  and move, the hotkey doesn't work."
- **Why the first fix (17bf0bb) was incomplete:** the `hotkey-from-idle` guard only covered a
  FRESH overlay whose keyboard focus was still on the host (or in the canvas), so it passed
  vacuously. It never exercised the state the user is actually in: after grabbing, drawing, and
  **releasing via the toolbar pill**.
- **Real root cause (pinpointed empirically with a two-sided state trace + a `document.activeElement`
  probe):** the tool-hotkey forwarder lives ONLY on the host `document`, and Excalidraw handles keys
  ONLY when the OVERLAY iframe has focus. Clicking the toolbar **pill** (the primary grab/release
  control) gives its `<button>` DOM focus, so `document.activeElement` becomes the **TOOLBAR iframe**
  — a THIRD keyboard-focus context that neither handler covers. A tool hotkey pressed there is
  silently dropped (the content-side forwarder never even fires — its trace was empty). That is
  exactly "after I click [the pill], the hotkey doesn't work"; it "worked when I don't click" because
  focus was still in the canvas, where Excalidraw handles keys natively. The activeElement trace was
  conclusive: `OVERLAY (idle) → TOOLBAR (grab pill) → OVERLAY (draw) → TOOLBAR (release pill)`.
- **Fix:** (1) `entrypoints/content.ts` `handleGrabToggle` now blurs the toolbar iframe when it holds
  keyboard focus after a grab/release, returning focus to the host document where `onToolHotkey`
  fires (guarded to the pill-click path so a canvas/host Alt+Shift+E never yanks focus off the
  canvas). (2) `components/OverlayApp.tsx` TOOL_HOTKEY enactor now engages capture deterministically:
  `setActiveTool` does not synchronously fire `onChange`, so the prior bare reassert re-posted the
  STALE idle intent and capture only engaged if the async onChange happened to land its `{true}`
  after — a fragile race. The enactor now sets `lastWantsCaptureRef` to the armed tool's derived
  intent (any non-selection tool captures) and reasserts un-gated, so the correct `CAPTURE_INTENT`
  posts immediately.
- **Regression guard:** New permanent `hotkey-after-release-cycle` scenario — grab → draw + stay
  capturing → release via the toolbar pill → tool hotkey WITHOUT re-focusing the host must engage
  capture AND the armed tool must draw a new element. Verified **RED** against the pre-fix build
  (`activeIsToolbar=true`, `engaged=false`, `drewNewElement=false`) and **GREEN** after the fix
  (`activeIsToolbar=false`, `engaged=true`, `drewNewElement=true`). Full matrix now **14/14 PASS**.
- **Fix commits:** `0414c91` (production fix) · `2fc381d` (regression scenario).

#### Gap 2 re-opened then closed (fix-cycle 4) — the GRAB path had the same dead zone

- **Reported (verbatim):** "Currently when I try it, even when I click annotate, the hotkeys doesn't
  work. However, after I double click to enter the text mode and write notes, I'm able to use the
  hotkeys."
- **Why fix-cycle 3 was incomplete:** fix-cycle 3 tested and fixed the **release** path
  (grab→draw→pill-release→`'none'`→hotkey), where `capturing()` is **false** so the forwarder was
  never blocked — its blur returns toolbar focus to the host and the forwarder fires. But the reported
  bug is the **grab** path: clicking the pill from click-through **grabs** (`grabLatch=true` →
  `capturing()` true, `pointerEvents:'auto'`) and the fix-cycle-3 blur returns keyboard focus to the
  **host document** (the overlay iframe is NOT focused). The `hotkey-after-release-cycle` scenario
  never exercised that state.
- **Real root cause (traced empirically — headed `document.activeElement` + inner-frame focus probe):**
  the tool-hotkey forwarder was gated `if (!ui || capturing()) return`. After a pill grab the state is
  **capturing + host focus + overlay iframe unfocused**, so the `capturing()` gate made the forwarder
  skip the key, while Excalidraw never saw it either (its iframe lacks keyboard focus) — a **capturing-gate
  dead zone**. The dblclick-to-text path "fixes" it only as a side effect: its enactor calls
  `focusCanvas()`, after which keys are native. Confirmed trace (fixed harness): `capturing=true`,
  host `activeElement=BODY`, overlay inner `activeElement=BODY`, `'r'` dropped → **no ink** (Selection
  rubber-band) pre-fix.
- **Fix:** Remove the `!capturing()` gate from `onToolHotkey` in `entrypoints/content.ts`, replaced by
  the **focus invariant**: a keydown is delivered to exactly one focused document, so if this
  host-document capture-phase listener fires at all, the overlay iframe does NOT have keyboard focus,
  and forwarding is **always** correct and can never double-handle (when the iframe has focus the host
  never sees the event). The overlay-on, modifier, and editable-target gates are unchanged. This
  uniformly covers **every** capture-engaging path that leaves host focus — pill grab, host Alt+Shift+E
  grab, and dblclick re-grab (SELECT_ELEMENT, whose enactor does not focus the canvas). The optional
  cross-iframe focus hand-off on grab was **deliberately skipped**: the forwarder invariant makes it
  unnecessary for correctness, and the TOOL_HOTKEY enactor's existing `focusCanvas()` migrates focus
  to native handling after the first forwarded key, whereas focusing a cross-origin extension iframe
  from the content script is fragile.
- **Regression guard:** New permanent `hotkey-while-capturing` scenario — pill-grab from click-through
  → tool hotkey WHILE capturing WITHOUT a canvas click → the armed rectangle must draw ink on a
  subsequent drag. Verified **RED** against the pre-fix build (`capturing=true`, host focus `BODY`,
  `drewWithHotkeyTool=false`, `inkAfter=null`) and **GREEN** after the fix (`drewWithHotkeyTool=true`,
  a 2191-px rectangle drawn, `stillCapturing=true`). Harness robustness also hardened: `clickToolbar`
  now targets the grab/release pill by `aria-keyshortcuts` (the toolbar has two buttons, so the old
  bare `locator('button')` failed Playwright strict-mode and silently never grabbed), and the
  `dblclick-text` negative-half link moved out of Excalidraw's bottom-left zoom/footer chrome so the
  benign UI-chrome hover flip no longer reads `peAfterLink='auto'`. Full matrix now **15/15 PASS**.
- **Fix commits:** `cd9b74c` (production fix) · `101dd0c` (regression scenario + harness robustness).

### Addition (user-requested, in-phase) — double-click empty area creates text

> Recorded as an in-phase **addition** (not a silent change): during step-3 human-verify the
> user requested that **double-clicking an empty area with no host links should create a text
> element**, matching the original Excalidraw double-click-to-create-text shortcut. This extends
> the D3 double-click-to-grab affordance (which previously did nothing on an empty-area miss).

- **Behavior:** While click-through, the content script's capture-phase dblclick hit-test MISS
  branch now grabs and posts a new `CREATE_TEXT` message when the dblclick target is **not**
  interactive host content (links, buttons, form fields, `[role]` widgets keep their own
  double-click behavior — the accepted click-through caveat). `components/OverlayApp.tsx`
  dispatches a synthetic `dblclick` on the interactive canvas at the client coords, which
  triggers Excalidraw's native `handleCanvasDoubleClick` (Selection-tool path, satisfied from
  idle) to open a text editor at that point.
- **Regression guard:** New permanent `dblclick-text` scenario — dblclick empty opens the text
  editor (`.excalidraw-wysiwyg`) and committed text adds a scene element; a dblclick on a host
  `<a>` link passes through untouched (navigates, no grab). Verified headed: `textCreated=true`,
  `linkPassedThrough=true`.
- **Commits:** `e470930` (message contract) · `b8c1db7` (implementation) · `6507d19` (scenario).

> The three human-verify rows below remain **PENDING** — the human re-verifies the seamless-loop
> step (now including idle hotkeys + double-click-to-create-text) on the rebuilt extension.

---

## Human-verify checklist (NOT Playwright-addressable)

Build + load the unpacked extension first:

```bash
bun run build
# chrome://extensions → Developer mode ON → Load unpacked → select .output/chrome-mv3
```

### 1. MV3 popup (06-UI-SPEC) — Mode row removed

Open the extension popup (toolbar icon) on a normal page.

- [x] The popup shows exactly **two** controls: **"Turn overlay on/off"** and **"Clear page notes"**.
- [x] There is **no "Mode" row** and **no "Browse" text** anywhere in the popup.

**Outcome:** PASS (developer verified 2026-07-06)

### 2. Real-SPA re-key (pushState)

On a `pushState`-driven SPA (e.g. GitHub file navigation, or a Notion page):

1. Summon the overlay and draw a note.
2. Navigate within the app (no full page reload).
3. Navigate back to the original view.

- [x] The note **reappears on the original view** and does **not leak** onto the other view.

**Outcome:** PASS (developer verified 2026-07-06)

### 3. Seamless-loop feel (the acceptance sentence)

On a long scrollable article (e.g. an MDN or arXiv page):

1. Summon the overlay; draw a note.
2. Click a link / select text on the page — it **passes through** to the page.
3. With a drawing tool armed, scroll down with the wheel/trackpad.

- [x] The **page** scrolls (not the canvas) and the earlier note stays **pinned** to its paragraph.

4. Draw another note lower down; double-click an existing drawing to re-grab and edit it; press Escape / click empty to release.

- [x] There is **no state where a drawing is visible but uneditable**.
- [x] **No "annotate/browse" mode toggling** was ever needed — zero mode management.

5. (fix-cycle 2, Item 1) While idle/click-through, press an Excalidraw tool hotkey (`r`, `o`, `a`, `l`, `p`, `t`, `e`, …) with the page focused — **not** in a page text field.

- [x] The tool arms and the overlay starts capturing **immediately** (no grab needed first).
- [x] Pressing a tool hotkey while typing in a page input/textarea does **not** hijack the key.

5b. (fix-cycle 3) Grab the canvas (click the pill), draw a note, then **release by clicking the pill** again. Without clicking anywhere else, press a tool hotkey (`r`/`o`/…).

- [x] The tool arms and capturing engages — the hotkey works **even right after clicking the pill** (no longer dead once you've "clicked the screen").

5c. (fix-cycle 4) From click-through, **click the pill to Annotate (grab)** and — without clicking the canvas or double-clicking — press a tool hotkey (`r`/`o`/…), then drag on the canvas.

- [x] The tool arms and the drag draws with that tool — the hotkey works **right after clicking annotate** (no longer requiring a double-click-to-text first to "wake up" the hotkeys).

6. (fix-cycle 2, Item 2) Double-click an empty area of the page (no link/button there).

- [x] A text cursor appears at that spot and you can type a note (native Excalidraw text).
- [x] Double-clicking **on a link** still follows the link (it is not turned into text).

> Note (expected, not a failure): the click that commits an in-progress **text** edit lands on
> the canvas (`'auto'`); the *next* click passes through. This is the platform-faithful
> "one motion ends writing, the next resumes browsing" behavior.

**Outcome:** PASS (developer verified 2026-07-06)

---

## Sign-off

- [x] All three human-verify checks pass → reply `approved` (then the folded todo is deleted).
- [ ] If any step fails, describe which step and what happened so it can be routed to gap closure.

**Approval:** approved — developer sign-off 2026-07-06 (after fix-cycles 1-4; automated matrix 15/15)
