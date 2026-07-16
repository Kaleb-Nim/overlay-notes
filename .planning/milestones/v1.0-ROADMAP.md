# Roadmap: Overlay Notes

## Overview

Overlay Notes ships as a Chrome MV3 extension that overlays a transparent Excalidraw sketch canvas on any webpage. The v1 journey is the **annotate → anchor → persist → restore** loop, built in strict dependency order. We first de-risk the single biggest unknown — mounting Excalidraw correctly inside a WXT-managed iframe overlay that survives real-world host-page CSS/JS/CSP — because every later phase stands on it. Next we get persistence structurally right (service-worker-owned IndexedDB, normalized-URL keying, sync-ready schema) before a single note is saved to the wrong place. Then we build the core value: drawings pinned to document coordinates that scroll with content, plus a clear annotate/browse mode toggle. Finally we close the loop with the discoverability and management surface (badge, popup, clear-all, per-tab state) and harden against real study sites. v1 is on-page only; dashboard, export, search, DOM-element anchoring, and cloud sync are deferred to later milestones.

## Phases

**Phase Numbering:**

- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [x] **Phase 1: Excalidraw Overlay Foundation** - De-risk and stand up the transparent, isolated Excalidraw iframe overlay with the full sketch toolset, toggleable on/off (completed 2026-06-25)
- [x] **Phase 2: Persistence Layer** - Service-worker-owned IndexedDB with normalized-URL keying and a sync-ready schema that auto-saves and auto-restores notes (completed 2026-06-25)
- [x] **Phase 3: Anchoring & Mode Toggle** - Pin drawings to document coordinates so they scroll with content, with a clear annotate/browse mode switch (implementation complete; verification found gaps — MODE-01 toggle control + CR-01 hotkey) (completed 2026-06-28)
- [x] **Phase 4: V1 Loop Closure & Hardening** - Badge, popup, clear-all, per-tab state, and real-site hardening to complete the v1 annotate-and-persist loop (completed 2026-06-28)
- [x] **Phase 5: Smart Passthrough & Shortcut Discoverability** - In annotate mode, auto-pass clicks through to the page when nothing is being drawn or edited (tool+selection based), and surface the annotate↔browse keyboard shortcut on the toolbar control (post-v1.0 UX polish) (completed 2026-06-29)
- [x] **Phase 6: Seamless Always-On Annotate** - Collapse annotate/browse into a single always-on click-through annotate mode and lock the canvas to page scroll so notes never drift from the content they annotate (post-v1.0 UX overhaul) (completed 2026-07-06)

## Phase Details

### Phase 1: Excalidraw Overlay Foundation

**Goal**: A user can summon a transparent, full-page Excalidraw sketch canvas over any website and draw with the complete hand-drawn toolset, with the overlay and host page never visually breaking each other.
**Depends on**: Nothing (first phase)
**Requirements**: OVL-01, OVL-02, SKETCH-01, SKETCH-02
**Success Criteria** (what must be TRUE):

  1. User can toggle the overlay on and off for the current tab via the extension icon and a keyboard shortcut, and it is off by default on a fresh page.
  2. With the overlay on, user can sketch using the full Excalidraw toolset — freehand pen, rectangle/ellipse/diamond, lines, arrows, and text — in the hand-drawn aesthetic.
  3. User can select, move, resize, erase/delete, change stroke color and width, and undo/redo, with these shortcuts scoped to the overlay rather than the host page.
  4. The overlay renders correctly (menus, color picker, context menu, fonts) on both a permissive blog and a strict-CSP site (e.g. GitHub), online and offline, without the host page's CSS/JS breaking it or vice versa.

**Plans**: 3 plans

**Wave 1**

- [x] 01-01-PLAN.md — WXT scaffold + manifest (action/commands/WAR) + background toggle relay + content-script createIframeUi transparent overlay

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 01-02-PLAN.md — Mount Excalidraw in the iframe with the full toolset + self-hosted fonts + EXCALIDRAW_ASSET_PATH + shortcut scoping

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 01-03-PLAN.md — Cross-site / strict-CSP (GitHub) / offline / z-index / shortcut-scoping validation pass (de-risk spike gate)

**UI hint**: yes

### Phase 2: Persistence Layer

**Goal**: Notes the user draws are automatically saved to the extension's own storage and reappear when the user returns to the same page, with a data model ready for future cloud sync.
**Depends on**: Phase 1
**Requirements**: PERSIST-01, PERSIST-02, PERSIST-05, PERSIST-06
**Success Criteria** (what must be TRUE):

  1. As the user draws, annotations auto-save locally with no explicit save action.
  2. Saved annotations are automatically restored when the user revisits the same page, matched by a normalized URL shared by save and restore, including across single-page-app navigations.
  3. Notes live in the extension's own IndexedDB (visible under the chrome-extension origin in DevTools), so clearing a website's site data does not delete them, and they survive service-worker termination.
  4. The stored data model includes sync-ready fields (stable element IDs, normalized URL key, timestamps, schema version) so cloud sync can be added later without a rewrite.

**Plans**: 4 plans

**Wave 1**

- [x] 02-01-PLAN.md — Foundation: install Dexie + sync-ready Dexie store (lib/db.ts), single-source URL normalizer (lib/normalizeUrl.ts), serialize/restore wrappers (lib/serialize.ts), and the URL_PUSH message triad

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 02-02-PLAN.md — Content script: normalize the host URL + detect SPA navigation (no webNavigation perm) + send URL_PUSH to the iframe
- [x] 02-03-PLAN.md — Iframe-owned DB: validated URL_PUSH receiver + onChange autosave (hash-gated debounce → db.notes.put) + initialData/updateScene restore

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 02-04-PLAN.md — End-to-end validation via chrome-extension-dev skill: save→restore, extension-origin DB (host-clear + SW-restart survival), SPA re-key

**UI hint**: no

### Phase 3: Anchoring & Mode Toggle

**Goal**: Drawings stay pinned to the page content as it scrolls, and the user can cleanly switch between annotating the page and browsing through it.
**Depends on**: Phase 2
**Requirements**: ANCH-01, ANCH-02, MODE-01, MODE-02, MODE-03
**Success Criteria** (what must be TRUE):

  1. A sketch placed next to a paragraph stays beside that paragraph as the user scrolls, resizes the window, or zooms the browser.
  2. Scrolling with notes present stays smooth with no noticeable jank and does not degrade the host page's performance.
  3. User can switch between annotate mode (overlay captures pen/clicks) and browse mode (overlay is click-through) via a toolbar control and a keyboard shortcut, and the current mode is always visually obvious.
  4. In browse mode, saved drawings stay visible while all clicks, scrolling, and text selection pass through to the underlying page, including on shortcut-heavy sites (e.g. Gmail, Notion).

**Plans**: 6/6 plans complete

**Wave 1**

- [x] 03-01-PLAN.md — messages.ts SCROLL_SYNC + SET_MODE triads, and content-script scroll bridge (passive + rAF) + mode ownership (pointerEvents flip, SET_MODE, capture-phase Alt+Shift+E hotkey) + overlay-off listener teardown

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 03-02-PLAN.md — iframe consumer: SCROLL_SYNC → updateScene scroll-apply (captureUpdate NEVER) + re-prime after Phase-2 restore, and always-visible in-iframe annotate/browse indicator driven by SET_MODE

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 03-03-PLAN.md — chrome-extension-dev validation: anchor pin-correctness + smoothness, browse-mode click/wheel/text-selection pass-through on Gmail/Notion (settles the wheel-pass-through landmine), Alt+Shift+E no-collision, zoom-anchor at 80/100/150%

**Gap Closure Wave 1** *(verification BLOCKER MODE-01 + critical CR-01)*

- [x] 03-04-PLAN.md — REQUEST_MODE_TOGGLE message triad + new always-interactive toolbar entrypoint (entrypoints/toolbar/* + components/ToolbarApp.tsx: one accessible button = indicator + control) + toolbar.html web-accessible-resource

**Gap Closure Wave 2** *(blocked on Gap Closure Wave 1)*

- [x] 03-05-PLAN.md — content.ts: second toolbar iframe lifecycle + inbound REQUEST_MODE_TOGGLE → setMode (closes CR-01) + SET_MODE fan-out to both iframes; OverlayApp.tsx: capture-phase Alt+Shift+E forwarder + remove the now-redundant display-only badge

**Gap Closure Wave 3** *(blocked on Gap Closure Wave 2)*

- [x] 03-06-PLAN.md — anchor-mode-validate.cjs: new post-drawing keyboard-toggle (real canvas-focus path) + toolbar-click bidirectional scenarios + indicator read from the toolbar iframe; retained anchor/zoom/browse/hotkey regressions; re-queue the end-of-phase human-verify checklist

**UI hint**: yes

### Phase 4: V1 Loop Closure & Hardening

**Goal**: The full annotate-save-close-reopen-restore loop is discoverable and manageable, and works reliably across real study sites.
**Depends on**: Phase 3
**Requirements**: PERSIST-03, PERSIST-04
**Success Criteria** (what must be TRUE):

  1. The extension icon shows a badge/indicator when the current page has saved notes, so restored notes are discoverable.
  2. User can clear all annotations for the current page from the popup, with a confirmation step that prevents accidental loss.
  3. The popup exposes the per-tab overlay toggle, the current mode indicator, and the clear-page action, with per-tab state that survives navigation.
  4. The complete annotate-save-close-reopen-restore loop works on 5+ real study sites (e.g. arXiv, MDN, Wikipedia, Notion, GitHub), with the badge appearing and disappearing correctly.

**Plans**: 3/3 plans complete

**Wave 1**

- [x] 04-01-PLAN.md — Foundation: 5 new message triads + guards (messages.ts) + hasNotes/deleteNote DB helpers (lib/db.ts)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 04-02-PLAN.md — SW per-tab authority + badge (background.ts), content reportState + relays (content.ts), iframe NOTES_CHANGED + race-safe CLEAR_PAGE (OverlayApp.tsx), and the React popup (toggle + read-only mode indicator + clear-with-confirm)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 04-03-PLAN.md — loop-validate.cjs harness: full annotate→save→close→reopen→restore loop + badge appear/disappear + popup + clear-race assertions across arXiv/MDN/Wikipedia/Notion/GitHub, plus the end-of-phase human-verify checklist

**UI hint**: yes

### Phase 5: Smart Passthrough & Shortcut Discoverability

**Goal**: In annotate mode the overlay stays out of the user's way — when they are not drawing or editing a selected element, clicks/scroll/text-selection reach the underlying page (the canvas does not capture the click or pan) — and the annotate↔browse keyboard shortcut is discoverable from the toolbar.
**Depends on**: Phase 3 (mode toggle + always-interactive toolbar iframe), Phase 4 (per-tab state / popup mode indicator)
**Requirements**: MODE-04, MODE-05
**Success Criteria** (what must be TRUE):

  1. In annotate mode with the Selection tool active and nothing selected, clicking, scrolling, and selecting text act on the underlying page (the overlay neither captures the click nor pans the canvas), while saved drawings stay visible.
  2. In annotate mode, the overlay captures input whenever a drawing tool is active OR at least one element is selected — drawing new shapes and moving/resizing a selected element behave exactly as before.
  3. After the canvas has gone idle-passthrough, the user can re-grab it to select and edit an existing drawing via a clear, discoverable affordance (no dead-end where existing drawings become uneditable).
  4. Browse mode is unchanged (always fully click-through), and both existing toggles — the toolbar button and Alt+Shift+E — keep working from every state.
  5. The mode-toggle shortcut (Alt+Shift+E, rendered platform-aware, e.g. ⌥⇧E on macOS) is shown next to the Annotate/Browse control so users discover it.

**Plans**: 2/2 plans complete

Plans:

- [x] 05-01-PLAN.md — Smart-passthrough engine: CAPTURE_INTENT triad, wantsCapture predicate, forceCapture latch + effective-pointerEvents + overloaded re-grab (MODE-04)
- [x] 05-02-PLAN.md — Toolbar third sub-state + platform-aware shortcut hint + smart-passthrough-validate.cjs harness + UAT (MODE-05, MODE-04)

**UI hint**: yes

### Phase 6: Seamless Always-On Annotate

**Goal**: The overlay has exactly one interaction mode — always-on click-through annotate — so the user can draw, click away, use and scroll the page, and draw again with zero mode toggling, and drawings never move independently of the page because the Excalidraw canvas can no longer pan or zoom on its own.
**Depends on**: Phase 5 (smart-passthrough engine + toolbar), Phase 3 (scroll-sync bridge + mode plumbing)
**Requirements**: MODE-06, ANCH-03
**Success Criteria** (what must be TRUE):

  1. With the overlay on, scrolling (mouse wheel, trackpad, keyboard, scrollbar drag) always scrolls the host page and never pans the Excalidraw canvas — in every overlay state (idle, drawing tool active, element selected, text editing) — so a sketch placed beside a paragraph is still beside that paragraph after any scrolling.
  2. Excalidraw's own viewport controls are fully disabled: no wheel/trackpad canvas pan, no space-drag or hand-tool pan, no pinch/Ctrl+wheel canvas zoom — the scene offset is driven exclusively by the content-script scroll sync and canvas zoom stays locked.
  3. The annotate/browse mode toggle no longer exists (toolbar, popup, keyboard shortcut): the overlay is always in click-through annotate — the page stays fully usable (click links, select text, scroll) whenever the user is not actively drawing or editing, and the overlay captures input automatically exactly while a drawing tool is active or an element is selected/being edited.
  4. The seamless loop is dead-end free: draw → click away or Escape → use the page → scroll → draw again works repeatedly, and existing drawings can always be re-grabbed for editing via a discoverable affordance — closing the three deferred Phase-5 gaps (idle-passthrough settles to pointerEvents 'none' (SC1), capture engages from idle on tool/selection (SC2), re-grab from idle never lands in an uneditable state (SC3)).
  5. Badge, popup, persistence, and overlay on/off keep working under the single-mode model (the popup's mode indicator is updated or removed; save/restore and clear-page are unaffected).

**Plans**: 5/5 plans complete

**Wave 1**

- [x] 06-01-PLAN.md — Wave-0 flap diagnostic (non-blocking) + single-mode message contract rewrite (messages.ts: CAPTURE_STATE/GRAB_TOGGLE renames, WHEEL_FORWARD/SELECT_ELEMENT/ELEMENT_BOUNDS/RELEASE_GRAB/FORCE_IDLE new triads, mode field deleted)

**Wave 2** *(blocked on Wave 1 completion)*

- [x] 06-02-PLAN.md — content.ts: derived-capture machine (wantsCapture‖grabLatch, one-shot latch) + host-side wheel forwarding (scrollBy) + double-click-to-grab hit-test; mode/forceCapture matrix deleted (MODE-06/ANCH-03)
- [x] 06-03-PLAN.md — OverlayApp.tsx + overlay entrypoint: three-layer canvas viewport lock (capture-phase wheel intercept + onChange reassert + CSS-hide) + ELEMENT_BOUNDS producer + SELECT_ELEMENT/FORCE_IDLE enactors + Escape→RELEASE_GRAB + anti-flap reassert (ANCH-03/MODE-06)
- [x] 06-04-PLAN.md — Toolbar 2-state pill (browse-grey/eye retired) + popup Mode-row removal + SW mode-field removal (MODE-06)

**Wave 3** *(blocked on Wave 2 completion)*

- [x] 06-05-PLAN.md — smart-passthrough-validate.cjs single-mode + canvas-lock scenario rewrite (SC1/SC2/SC3 closure, wheel-forward/midstroke-freeze/canvas-lock) + end-of-phase human-verify UAT

**UI hint**: yes

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3 → 4 → 5 → 6

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Excalidraw Overlay Foundation | 3/3 | Complete    | 2026-06-25 |
| 2. Persistence Layer | 4/4 | Complete    | 2026-06-25 |
| 3. Anchoring & Mode Toggle | 6/6 | Complete   | 2026-06-26 |
| 4. V1 Loop Closure & Hardening | 3/3 | Complete   | 2026-06-28 |
| 5. Smart Passthrough & Shortcut Discoverability | 2/2 | Complete   | 2026-06-29 |
| 6. Seamless Always-On Annotate | 5/5 | Complete    | 2026-07-06 |
