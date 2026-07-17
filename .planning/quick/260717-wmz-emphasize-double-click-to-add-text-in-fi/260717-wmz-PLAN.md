---
phase: quick-260717-wmz
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - components/messages.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - components/HelpApp.tsx
autonomous: false
requirements:
  - quick-260717-wmz
user_setup: []

must_haves:
  truths:
    - "On first launch (overlay on, onboardingSeen falsy) the how-to guide auto-opens with a highlighted dashed-violet callout card emphasizing double-click-to-add-text and a looping CSS cursor demo."
    - "The first-run guide shows an optional 'Try it now' button; pressing it closes the modal, grabs the real page canvas (capture pill flips to Annotate), and shows a floating 'Double-click anywhere to add text' coach-mark."
    - "Double-clicking the page creates an Excalidraw text element; the overlay detects the real gesture and the coach-mark swaps to a success confirmation that auto-fades (~2s)."
    - "'Got it' still dismisses the guide instantly with no coach-mark — the try-it-now nudge is never forced or gated."
    - "Reopening the guide via the toolbar '?' shows the callout card but NOT the 'Try it now' button and does NOT force the coach-mark."
    - "Returning to a page with saved text notes never fires the success confirmation (detector armed only after Try it now, baseline-diffed against load-restored elements)."
  artifacts:
    - components/messages.ts
    - entrypoints/content.ts
    - components/OverlayApp.tsx
    - components/HelpApp.tsx
  key_links:
    - "TRY_TEXT relayed help->content->overlay reuses the OPEN_HELP two-hop shape-only pattern; the grab reuses the existing grabLatch=true + applyCapture() path (no parallel capture message)."
    - "TEXT_CREATED relayed overlay->content->help mirrors the same two-hop pattern; detection is armed only by TRY_TEXT and disarms after one fire."
    - "The help iframe stays pointerEvents:'none' during the coach phase (HELP_STATE{open:false}) so double-clicks pass through to the now-capturing overlay iframe beneath it."
---

<objective>
Emphasize double-click-to-add-text in the first-launch onboarding and make it an
interactive, optional "try it now" step: promote it to a highlighted callout card
(dashed Excalidraw-violet box + looping cursor demo) near the top of the help
guide, add a first-run-only "Try it now" button that closes the modal, grabs the
real page canvas, floats a coach-mark ("Double-click anywhere to add text"),
detects the real text-created gesture, and swaps in a brief auto-fading success
confirmation.

Purpose: Turn a buried bullet into a guided first success so a brand-new user
performs the core "double-click to add a note" gesture during onboarding —
without forcing it ("Got it" still dismisses instantly).

Output: Two new shape-only postMessage types (TRY_TEXT, TEXT_CREATED) mirroring
the existing OPEN_HELP relay pattern; a baseline-diffed text-created detector in
the overlay iframe; content-script relays + an idempotent grab; and a restyled
first-run guide with the callout card, coach-mark, and success states.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@./CLAUDE.md

# The three iframes cannot talk directly — the content script relays every
# cross-iframe message. These four files are the full surface of this change.
@components/messages.ts
@entrypoints/content.ts
@components/OverlayApp.tsx
@components/HelpApp.tsx
@components/ToolbarApp.tsx
</context>

<tasks>

<task type="auto">
  <name>Task 1: Add TRY_TEXT and TEXT_CREATED shape-only message types + guards</name>
  <files>components/messages.ts</files>
  <action>
Append two new message contracts to components/messages.ts, each modeled EXACTLY
on the existing OPEN_HELP/isOpenHelp pair (a payload-less request whose whole
signal is its `type`, so a SHAPE-ONLY guard is correct — do not add payload
fields).

(1) TRY_TEXT: the "user pressed Try it now" request. Like OPEN_HELP it is one
message type reused across TWO relay hops — (a) help iframe -> content script
(the button press), and (b) content script -> overlay iframe (arm the
text-created watcher). Export the `TRY_TEXT` const, the `TryTextMessage`
interface (`type: typeof TRY_TEXT` only), and the `isTryText` guard (object +
non-null + `type === TRY_TEXT`). Add a doc comment mirroring OPEN_HELP's:
document both hops, the shape-only rationale, and that each consumer additionally
gates on the expected `event.source` (content trusts it only from the help
iframe; the overlay trusts it only from `window.parent`) per WR-02.

(2) TEXT_CREATED: the "a new user text element was created" report. One type
reused across two hops — (a) overlay iframe -> content script (detection fired),
and (b) content script -> help iframe (swap coach-mark -> success). Export the
`TEXT_CREATED` const, the `TextCreatedMessage` interface (`type` only), and the
`isTextCreated` guard. Doc comment mirrors TRY_TEXT: shape-only, source-gated at
each consumer (content trusts it only from the overlay iframe; the help iframe
trusts it only from `window.parent`).

Follow the file's existing naming, ordering (const, interface, JSDoc, guard), and
V5 trust-posture comment style verbatim. Add nothing to TabStateView.
  </action>
  <verify>
    <automated>bunx wxt prepare && bunx tsc --noEmit</automated>
  </verify>
  <done>components/messages.ts exports TRY_TEXT, TryTextMessage, isTryText, TEXT_CREATED, TextCreatedMessage, isTextCreated; each guard is shape-only (no payload check); tsc --noEmit passes.</done>
</task>

<task type="auto">
  <name>Task 2: Relay the two messages in content.ts and add the baseline-diffed text detector in OverlayApp.tsx</name>
  <files>entrypoints/content.ts, components/OverlayApp.tsx</files>
  <action>
CONTENT SCRIPT (entrypoints/content.ts): import `isTryText`, `TRY_TEXT`,
`isTextCreated`, `TEXT_CREATED` (and any needed message-type aliases) from
@/components/messages. In the existing `onIframeMessage` dispatcher (the unified
iframe `message` listener), add two branches alongside the current OPEN_HELP /
HELP_STATE branches, using the same `else if` + source-gate style:
  - TRY_TEXT, gated on `event.source === helpIframe?.contentWindow`: reuse the
    EXISTING idempotent grab path used by the dblclick-hit branch — set
    `grabLatch = true;` then call `applyCapture();` (do NOT call handleGrabToggle,
    which would toggle/release; do NOT invent a capture message) — then forward
    the arm request to the overlay iframe via
    `currentIframe?.contentWindow?.postMessage({ type: TRY_TEXT }, '*')` (WR-01
    '*' targetOrigin, mirroring the OPEN_HELP forward into the help iframe).
  - TEXT_CREATED, gated on `event.source === currentIframe?.contentWindow` (the
    overlay iframe only): forward to the help iframe via
    `helpIframe?.contentWindow?.postMessage({ type: TEXT_CREATED }, '*')`.
Add a short comment on each branch tagged `Quick 260717-wmz`. No teardown changes
needed (both ride the existing listener).

OVERLAY IFRAME (components/OverlayApp.tsx): import `TRY_TEXT`/`isTryText` and
`TEXT_CREATED` from @/components/messages. Add two refs beside the existing
`lastWantsCaptureRef`: `textWatchArmedRef` (boolean, default false) and
`textWatchBaselineRef` (a `Set<string>` of element ids present at arm time,
default empty set). In the `onMessage` handler (after the `event.source ===
window.parent` guard, alongside the SELECT_ELEMENT / CREATE_TEXT / FORCE_IDLE
branches), add an `isTryText` branch that arms the detector: read
`apiRef.current?.getSceneElements()`, build the baseline Set from the ids of the
current non-deleted `type === 'text'` elements, store it in
`textWatchBaselineRef`, set `textWatchArmedRef.current = true`, then return.

Add the detection in `onChange` AFTER the hash-change gate assignment
(`lastHashRef.current = hash;`) so it only runs on genuine structural scene
changes and never during a programmatic restore (that path resets lastHashRef and
returns early via isRestoringRef, so a load-restored text never reaches here).
When `textWatchArmedRef.current` is true, scan `elements` for any element with
`type === 'text'` AND `!el.isDeleted` AND whose id is NOT in
`textWatchBaselineRef.current`; on the first match, set
`textWatchArmedRef.current = false` (fire exactly once) and post
`{ type: TEXT_CREATED }` to `window.parent` with '*' targetOrigin (WR-01). Add a
`Quick 260717-wmz` comment explaining the arm-only + baseline-diff guards against
firing on returning-to-a-saved-page loads.
  </action>
  <verify>
    <automated>bunx wxt prepare && bunx tsc --noEmit</automated>
  </verify>
  <done>content.ts relays TRY_TEXT (help->overlay, grabbing via grabLatch+applyCapture) and TEXT_CREATED (overlay->help), each source-gated; OverlayApp arms on TRY_TEXT with a text-id baseline and posts TEXT_CREATED once when a new non-deleted text element appears; tsc --noEmit passes.</done>
</task>

<task type="auto">
  <name>Task 3: Restyle HelpApp with the callout card, Try it now flow, coach-mark, and success states</name>
  <files>components/HelpApp.tsx</files>
  <action>
Rework components/HelpApp.tsx. Reuse the Excalidraw restyle palette already used
in ToolbarApp (define a small local const mirroring its EXC tokens — violet
`#6965db`, island bg `#ffffff`, island border `#e9ecef`, chip bg `#f1f0ff`, chip
border `#b3b0e0`, text greys) and the same font stack (`Assistant, ui-sans-serif,
system-ui, ...`). Modernize only enough for coherence: recolor the "Got it"
button from the old green to the Excalidraw violet, and align the card chrome to
the island greys. Keep the existing HELP_STATE / OPEN_HELP messaging, the
onboardingSeen flag, Escape-to-close, and focus-on-open behavior intact.

FIRST-RUN TRACKING: add a `firstRun` state. Set it true in the mount effect's
first-run auto-open branch (onboardingSeen falsy) and false in the OPEN_HELP
re-open branch, so the "Try it now" button and the auto coach-mark are first-run
only (the '?' replay shows the callout card but never the button and never forces
the coach-mark).

CALLOUT CARD: promote double-click out of the old bullet #4 (remove that "Add
text" list item) into its own highlighted callout card near the TOP of the modal
body, above the remaining bullets. Style it as a dashed Excalidraw-violet box
(dashed border in the chip-border violet, soft `#f1f0ff` wash), containing: a
short emphasized headline about double-clicking anywhere to drop a text note, and
a small looping CSS cursor demo. Implement the demo with a scoped `<style>` block
of `@keyframes` (same technique as ToolbarApp's TOOLBAR_CSS injected `<style>`)
that loops a pointer/cursor glyph performing a double-tap pulse and a small text
chip fading in — CSS-only, no remote assets (CSP/offline safe). When `firstRun`,
render an optional "Try it now" button (violet, Excalidraw-style) inside/under the
callout card.

TRY IT NOW HANDLER: on click — set the modal hidden (`setVisible(false)`), enter
the coach phase, persist `onboardingSeen = true` (engaging the nudge counts as
seen, so a reload mid-try won't re-auto-open), post `HELP_STATE{open:false}` (so
the content script returns the help iframe to pointerEvents:'none' — fully
passthrough for the double-click), and post `{ type: TRY_TEXT }` to
`window.parent` ('*' targetOrigin) so the content script grabs the canvas and arms
the overlay detector.

COACH + SUCCESS STATES: add a `coachPhase` state (`'none' | 'coach' | 'success'`).
Change the early return to render null only when the modal is hidden AND coachPhase
is 'none'; otherwise, when hidden with coachPhase set, render a floating centered
coach-mark/success element with its OWN container `pointerEvents:'none'` (belt-and-
suspenders atop the passthrough iframe) and NO dimming backdrop. Coach text:
"Double-click anywhere to add text." In the mount effect's message listener add an
`isTextCreated` branch (gated on `event.source === window.parent`) that switches
coachPhase to 'success' with copy "Nice — that's your first note. It's saved for
this page." Add a useEffect keyed on coachPhase that auto-fades: 'success' ->
'none' after ~2s, and 'coach' -> 'none' after a generous fallback (~12-15s) so an
ignored nudge does not linger; clear the timer on cleanup. Import `TRY_TEXT`,
`TEXT_CREATED`, and `isTextCreated` from @/components/messages.
  </action>
  <verify>
    <automated>bunx wxt prepare && bunx tsc --noEmit</automated>
  </verify>
  <done>HelpApp shows a dashed-violet callout card with a looping CSS cursor demo; first-run shows a "Try it now" button that hides the modal, posts HELP_STATE{open:false} + TRY_TEXT, and enters a passthrough coach-mark; an inbound TEXT_CREATED swaps to an auto-fading success confirmation; "Got it" still dismisses instantly; '?' replay shows the card without the button or coach-mark; tsc --noEmit passes.</done>
</task>

</tasks>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| help iframe -> content script | TRY_TEXT crosses the host JS world (postMessage) |
| overlay iframe -> content script | TEXT_CREATED crosses the host JS world (postMessage) |
| content script -> help/overlay iframe | forwarded TRY_TEXT / TEXT_CREATED |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-Q717-01 | Spoofing | forged TRY_TEXT from a host-page script | low | mitigate | Consumer gates on `event.source === helpIframe?.contentWindow` (content) / `window.parent` (overlay) PLUS the isTryText shape guard; worst case a self-grab + armed detector on this page's own overlay — view-state only (accepted T-02-02 posture). |
| T-Q717-02 | Spoofing | forged TEXT_CREATED | low | mitigate | Content gates on `event.source === currentIframe?.contentWindow`; help gates on `event.source === window.parent` + isTextCreated; worst case a spurious success toast on this page's own guide — view-state only. |
| T-Q717-03 | Tampering | no new npm/pip/cargo installs | low | accept | No dependency changes; nothing to audit. |
</threat_model>

<verification>
Automated (run in order; run `bunx wxt prepare` first if `.wxt/` types are stale
post-merge, per project memory):
- `bunx wxt prepare && bunx tsc --noEmit` passes (no type errors across the four files).
- `bun run build` succeeds (WXT/Vite production build; the new `<style>` keyframes
  and message branches bundle cleanly, self-hosted assets only).

Human-verify (interactive — the MV3 overlay gesture flow is NOT Playwright-
addressable, per project memory):
1. Clear `onboardingSeen` (fresh profile or `chrome.storage.local.remove('onboardingSeen')`).
2. Toggle the overlay on → the guide auto-opens; confirm the dashed-violet callout
   card sits near the top with the looping cursor demo, and a "Try it now" button.
3. Click "Try it now" → the modal closes, the capture pill flips to "Annotate",
   and a floating "Double-click anywhere to add text" coach-mark appears (page
   still visible, no dimming).
4. Double-click an empty area → an Excalidraw text editor opens AND the coach-mark
   swaps to "Nice — that's your first note. It's saved for this page.", which
   auto-fades after ~2s.
5. Reload → guide does NOT auto-open (onboardingSeen persisted); open it via the
   toolbar "?" → the callout card shows but there is NO "Try it now" button and NO
   coach-mark is forced.
6. Fresh profile again → open guide → click "Got it" → guide dismisses instantly
   with no coach-mark.
7. Revisit a page that already has saved text notes with the overlay on → the
   success confirmation never appears (detector not armed / baseline-diffed).
</verification>

<success_criteria>
- tsc --noEmit and `bun run build` both pass.
- Only TRY_TEXT + TEXT_CREATED are added to messages.ts (shape-only, source-gated);
  no parallel grab/capture message was invented (grab reuses grabLatch+applyCapture).
- First-run guide emphasizes double-click via the callout card + cursor demo; the
  "Try it now" nudge is optional and first-run only; "Got it" dismisses instantly.
- The real double-click gesture (new non-deleted text element) drives the success
  confirmation; returning to a saved page never false-fires it.
</success_criteria>

<output>
Create `.planning/quick/260717-wmz-emphasize-double-click-to-add-text-in-fi/260717-wmz-SUMMARY.md` when done.
</output>
