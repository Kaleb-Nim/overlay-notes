# Phase 6: Seamless Always-On Annotate - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-07-05
**Phase:** 06-seamless-always-on-annotate
**Areas discussed:** Toggle & shortcut fate, Scroll while drawing, Re-grab & edit UX
**Not selected (draft defaults kept):** Zoom & fresh-canvas state (zoom locked to 1 / browser zoom only; fresh overlay starts click-through)

---

## Routing

| Option | Description | Selected |
|--------|-------------|----------|
| Update it | Keep auto-drafted CONTEXT.md as baseline; discussion overrides | ✓ |
| View it | Display draft before deciding | |
| Skip | Keep draft as-is, exit discussion | |

**User's choice:** Update it
**Notes:** CONTEXT.md had been auto-drafted from the user's /gsd-plan-phase verbal spec earlier in the session.

| Option | Description | Selected |
|--------|-------------|----------|
| Fold it in | 3 Phase-5 UAT gap fixes become Phase 6 done-criteria | ✓ |
| Keep separate | Gaps stay deferred; Phase 6 only does the new UX model | |

**User's choice:** Fold it in (todo: 2026-07-05-smart-passthrough-ux-modifications.md, match score 0.6)

---

## Toggle & shortcut fate

| Option | Description | Selected |
|--------|-------------|----------|
| Delete entirely | No browse state in code or UI; click-through-when-idle covers browsing | ✓ |
| Hidden escape hatch | Internal force-passthrough reachable via hotkey only | |
| Keep toggle for now | Ship only the canvas-scroll lock this phase | |

**User's choice:** Delete browse entirely

| Option | Description | Selected |
|--------|-------------|----------|
| Grab/release + indicator | Pill shows capture state; click grabs/releases | ✓ |
| Indicator only | Re-grab via hotkey only | |
| Remove the pill | No toolbar iframe; hotkey-only re-grab | |

**User's choice:** Grab/release + indicator

| Option | Description | Selected |
|--------|-------------|----------|
| Grab/release | Keyboard parity with the pill | ✓ (second ask) |
| Remove it | Drop the hotkey entirely | |
| Overlay on/off | Repurpose as second overlay toggle | |

**User's choice:** First response was freeform (see Notes); on re-ask, Grab/release.
**Notes:** User asked (freeform): *"Is it possible to include where mouse double clicks over an existing annotated object it will automatically shift towards the grab of the element."* → Confirmed feasible (content-script dblclick hit-test vs cached element bounds; caveat: first click of the double-click still reaches the page). Captured as a NEW LOCKED decision: double-click-on-drawing → auto-grab + select that element.

---

## Scroll while drawing

| Option | Description | Selected |
|--------|-------------|----------|
| Page scrolls | Wheel deltas forwarded to host page while capturing; drawings stay pinned | ✓ |
| Nothing scrolls | Wheel swallowed while capturing; must release before scrolling | |

**User's choice:** Page scrolls (wheel always means page-scroll)

| Option | Description | Selected |
|--------|-------------|----------|
| Freeze during stroke | Wheel ignored only while pointer is down mid-stroke | ✓ |
| Scroll anyway | Page scrolls even mid-stroke | |

**User's choice:** Freeze during stroke

---

## Re-grab & edit UX

| Option | Description | Selected |
|--------|-------------|----------|
| Stay armed | Pen keeps capturing across strokes until explicit disengage | ✓ |
| One-shot tool | Every stroke auto-returns to Selection | |

**User's choice:** Stay armed

| Option | Description | Selected |
|--------|-------------|----------|
| Stay grabbed | Grab survives empty clicks; explicit disengage only | |
| Release on empty click | Empty click = instant return to click-through | ✓ |

**User's choice:** Release on empty click — grab latch is one-shot; recovery via pill/double-click is cheap. (Went against the recommendation; user prefers snappier release.)

| Option | Description | Selected |
|--------|-------------|----------|
| Commit + release | Click outside text commits it and drops to click-through in one gesture | ✓ |
| Commit, stay captured | First click commits only; second click releases | |

**User's choice:** Commit + release

| Option | Description | Selected |
|--------|-------------|----------|
| Same as pen | Eraser stays armed; one rule for all tools | ✓ |
| One-shot eraser | Each erase drag auto-returns to Selection | |

**User's choice:** Same as pen

---

## Claude's Discretion

- Excalidraw 0.18.1 lock mechanism (wheel interception vs UIOptions vs state reassertion — research picks)
- Wheel-forwarding + mid-stroke-freeze mechanics (rAF batching, pointer-down tracking)
- Double-click hit-test mechanics (bounds representation, push cadence, select-element message)
- State-machine demolition depth (what SET_MODE/REQUEST_MODE_TOGGLE/mode plumbing is deleted vs repurposed)
- Message triad naming/shape (follow messages.ts guard patterns)
- SC1 flap root-cause validation (folded-todo suspects: late/swallowed CAPTURE_INTENT, wrong-iframe probe)

## Deferred Ideas

- Per-pixel hit-test passthrough (single-click-to-grab over drawing pixels) — still deferred; double-click-to-grab is the interim
- Hard "browse" escape hatch — rejected this phase; would need its own phase + UX story if capture bugs ever strand users
