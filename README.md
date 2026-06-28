# Overlay Notes

> Sketch freehand, Excalidraw-style notes on top of **any** webpage. They stay
> anchored to the content as you scroll and reappear when you come back — turning
> passive reading into active annotation.

Overlay Notes is a Chrome (Manifest V3) extension that drops a transparent,
Excalidraw-powered sketch canvas over whatever site you're reading. Draw with the
full hand-drawn toolset — freehand pen, shapes, arrows, hand-drawn text — mark up
the page while you study, then forget about it. Your sketches autosave per page
(locally, no account) and restore the next time you open that URL.

![Annotate mode over a webpage](docs/screenshots/01-annotate-example.png)

---

## Table of contents

- [Why I built this](#why-i-built-this)
- [Features](#features)
- [Screenshots](#screenshots)
- [How it works (architecture)](#how-it-works-architecture)
- [Tech stack](#tech-stack)
- [Install & build](#install--build)
- [Usage](#usage)
- [The Playwright validation CLI](#the-playwright-validation-cli)
- [Project structure](#project-structure)
- [Status & roadmap](#status--roadmap)
- [Out of scope (v1)](#out-of-scope-v1)

---

## Why I built this

I read a lot on the web — papers on arXiv, docs on MDN, long-form articles,
GitHub threads. Passive reading doesn't stick. I wanted the thing I do on paper:
circle a claim, draw an arrow from one paragraph to another, scribble "this is
the key idea" in the margin — **directly on the page**, not in a separate notes
app where the context is lost.

Existing options didn't fit:

- **Highlighter extensions** only let you highlight existing text. I wanted to
  *draw* — freehand, shapes, arrows, anywhere on the page.
- **Excalidraw itself** is a wonderful whiteboard, but it's a blank canvas in its
  own tab. It has no idea what page I'm reading.
- **Screenshot-then-annotate** tools break the link to the live page — you can't
  scroll, click through, or come back to the same annotated page later.

So Overlay Notes reuses Excalidraw's canvas engine and hand-drawn aesthetic, but
replaces the standalone whiteboard with a **per-page transparent overlay** that:

1. floats over the live page (you can still click through and use the site),
2. **pins drawings to the document** so they scroll with the content they
   annotate, and
3. **saves per URL** locally, so revisiting a page brings your notes back.

It's a personal active-reading tool — a place to think *on top of* the web.

---

## Features

- 🎨 **Full Excalidraw toolset** — freehand pen, rectangle/ellipse/diamond, lines,
  arrows, hand-drawn text, select/move/resize, eraser, stroke color & width,
  undo/redo. The complete default Excalidraw 0.18 UI.
- 🪟 **Works on any site** — proven on permissive pages *and* strict-CSP sites like
  GitHub, online **and** offline. The overlay can't be broken by (or break) the
  host page's CSS/JS.
- 🖊️ **Annotate ↔ Browse modes** — annotate mode captures your pen; browse mode
  makes the overlay click-through so the underlying page stays fully usable while
  your notes show on top. Toggle from the on-page pill or `Alt+Shift+E`.
- 📌 **Scroll-anchored drawings** — a sketch placed beside a paragraph stays beside
  that paragraph as you scroll, resize, or zoom.
- 💾 **Automatic per-page persistence** — notes autosave to the extension's own
  IndexedDB, keyed by a normalized URL. No save button, no account, fully offline.
- 🔁 **Auto-restore** — revisit a page and your notes reappear, including across
  single-page-app navigations.
- 🔵 **Badge + popup** — the toolbar icon shows a dot when the current page has
  saved notes; the popup toggles the overlay, mirrors the current mode, and clears
  the page's notes (with a confirm step).
- 🔒 **Local-first & private** — your notes live only in your browser, under the
  extension's own origin. Clearing a *website's* site data won't touch them.

---

## Screenshots

**Annotate mode** — the full Excalidraw canvas over `example.com`. The green
**Annotate** pill (top-left) is the always-reachable mode toggle.

![Annotate mode](docs/screenshots/01-annotate-example.png)

**Browse mode** — flip the pill to grey **Browse** and the overlay becomes
click-through: your drawings stay painted, but every click, scroll, and text
selection passes straight to the page underneath.

![Browse mode](docs/screenshots/02-browse-example.png)

**Strict-CSP sites** — because the canvas runs in an extension-origin iframe, it
mounts unmodified even on locked-down pages like GitHub (no CSP violations, no
host-CSS collisions).

![Overlay over GitHub](docs/screenshots/03-strict-csp-github.png)

**The popup** — per-page management: toggle the overlay, see the current mode, and
clear this page's notes (the clear button is disabled when there's nothing to
clear, and asks to confirm).

![Popup](docs/screenshots/04-popup.png)

---

## How it works (architecture)

The single most important design decision is **how Excalidraw is embedded**.

### The critical decision: iframe overlay, *not* Shadow DOM

Excalidraw [does not work inside a Shadow DOM](https://github.com/excalidraw/excalidraw/issues/7322)
— its stylesheet attaches to the document `<head>` (so it renders unstyled in a
shadow root) and its menus/dialogs break because `event.target` doesn't cross the
shadow boundary. So instead of a shadow root, the content script injects a
**full-page, fixed, transparent `<iframe>`** that loads `overlay.html`, a
`chrome-extension://` web-accessible resource.

Because the iframe is its own document in the **extension's** security context:

- Excalidraw mounts into a normal DOM with its stylesheet in *that* iframe's head
  → **zero host-CSS collisions**.
- The iframe is immune to the host page's CSP / `frame-ancestors` /
  `X-Frame-Options` → it works on GitHub and other strict sites.
- The host page's scripts can't reach into the canvas, and vice versa.

### The three contexts and the messages between them

```
┌──────────────────────────────────────────────────────────────────────┐
│  Service worker  (entrypoints/background.ts)                           │
│  • per-tab state authority + badge driver                             │
│  • keyboard command + popup toggle → relay TOGGLE_OVERLAY             │
└───────────▲───────────────────────────────▲──────────────────────────┘
            │ REPORT_STATE / NOTES_CHANGED   │ GET_TAB_STATE
            │ (chrome.runtime)               │ TOGGLE_OVERLAY_FROM_POPUP
            │                                │ CLEAR_PAGE
            │                          ┌─────┴──────────────────┐
            │                          │ Popup (PopupApp.tsx)   │
            │                          │ toggle · mode · clear  │
            │                          └────────────────────────┘
┌───────────┴──────────────────────────────────────────────────────────┐
│  Content script  (entrypoints/content.ts)  — runs in the HOST page     │
│  • owns & styles the overlay iframe (z-index 2147483647, transparent) │
│  • owns the toolbar iframe (always-clickable mode pill)               │
│  • normalizes the host URL → URL_PUSH                                 │
│  • streams host scroll → SCROLL_SYNC (rAF-coalesced, passive)        │
│  • owns annotate/browse mode → flips iframe pointerEvents + SET_MODE  │
└───────────▲───────────────────────────────▲──────────────────────────┘
            │ postMessage('*')               │ postMessage('*')
            │ URL_PUSH / SCROLL_SYNC         │ SET_MODE
            │ SET_MODE / CLEAR_PAGE          │ OVERLAY_READY ▲ REQUEST_MODE_TOGGLE
┌───────────┴────────────────────┐  ┌────────┴──────────────────────────┐
│ Overlay iframe (OverlayApp.tsx)│  │ Toolbar iframe (ToolbarApp.tsx)   │
│ chrome-extension:// origin     │  │ the annotate/browse pill          │
│ • mounts <Excalidraw/>         │  └───────────────────────────────────┘
│ • OWNS the Dexie IndexedDB     │
│ • autosave + restore + anchor  │
└────────────────────────────────┘
```

### Key mechanisms

- **Toggle / off by default.** Nothing is mounted on load. The service worker
  relays `TOGGLE_OVERLAY` to the active tab (from `Ctrl/Cmd+Shift+Y` or the popup
  button); the content script mounts/removes the two iframes.

- **Pointer routing (the mode toggle).** Annotate vs browse is just the overlay
  iframe's `pointerEvents`: `'auto'` captures the pen, `'none'` lets clicks pass
  through to the page. A *second*, tiny toolbar iframe stays `pointerEvents:'auto'`
  at all times so the mode pill is reachable in both modes.

- **Scroll anchoring.** The content script (not the heavy iframe) holds the
  passive scroll/resize listeners and posts one rAF-coalesced `SCROLL_SYNC` per
  frame. The iframe translates the Excalidraw scene by the *negated* offset, so
  element document-coordinates stay glued to the page — and it only reads
  `scrollX/scrollY` (never `getBoundingClientRect`) to avoid layout thrash.

- **Persistence (iframe-owned).** The Dexie/IndexedDB store lives in the **iframe**,
  not the service worker — Chromium kills the SW arbitrarily and has
  [lost in-flight IndexedDB writes](https://issues.chromium.org/issues/40733525)
  mid-transaction, exactly when autosave runs. Notes are keyed by a single
  `normalizeUrl()` (the *same* function for save and restore, so keys never
  diverge), stored as Excalidraw's `serializeAsJSON(..., 'database')` string, with
  sync-ready fields (`schemaVersion`, `createdAt`, `updatedAt`) so cloud sync can
  be layered on later without a rewrite. Autosave is a hash-gated 600 ms debounce;
  restore happens on first paint and on every URL re-key.

- **SPA navigation.** `history.pushState`/`replaceState` fire no event, so the
  content script monkeypatches them (plus `popstate`/`hashchange`) to re-key the
  overlay on route changes — *without* requesting a broad navigation permission.

- **Badge + per-tab state.** The content script reports `{url, overlayOn, mode}` to
  the SW on inject and every navigation; the SW keeps an in-memory `Map<tabId>` and
  sets/clears the toolbar badge dot from a live "has notes?" DB read.

- **Least privilege.** The manifest requests only `activeTab` — no `tabs`, no
  `scripting`, no `storage`, no host permissions beyond the `<all_urls>` content
  script match.

- **Fonts self-hosted, offline-safe.** Excalidraw's hand-drawn fonts are copied
  into `public/fonts/` and `EXCALIDRAW_ASSET_PATH` points at the packaged
  `chrome-extension://` path, so nothing is ever fetched from a CDN (CSP-safe +
  works offline).

---

## Tech stack

| Layer | Choice | Why |
|------|--------|-----|
| Extension framework | **WXT 0.20** (Vite-based, MV3) | First-class `createIframeUi`, manifest generation, MV3 service-worker handling, HMR. |
| Canvas engine | **@excalidraw/excalidraw 0.18.1** + React 19 / ReactDOM 19 | Reuse the Excalidraw toolset & aesthetic instead of rebuilding a drawing engine. |
| Persistence | **Dexie 4** (IndexedDB) | Per-URL note store with a versioned, sync-ready schema. |
| Embedding | **iframe overlay** (not Shadow DOM) | The load-bearing isolation decision — see above. |
| Tooling | **Bun** (install + scripts), TypeScript 5 | Bun runs Vite/Rolldown under the hood; no npm. |
| E2E validation | **Playwright CLI/SDK** + bundled Chromium | Loads the unpacked MV3 build in real headed Chromium (see below). |

---

## Install & build

> Requires [Bun](https://bun.com). This project does **not** use npm.

```bash
bun install        # installs deps; postinstall runs `wxt prepare` + copies Excalidraw fonts
bun run dev        # WXT dev server with HMR — launches a dev Chromium with the extension loaded
bun run build      # production build → .output/chrome-mv3/
bun run zip        # package a distributable zip
bun run compile    # type-check (tsc --noEmit)
```

To load the production build manually:

1. `bun run build`
2. Open `chrome://extensions`, enable **Developer mode**.
3. **Load unpacked** → select `.output/chrome-mv3/`.

---

## Usage

| Action | How |
|--------|-----|
| Toggle the overlay on/off | `Ctrl+Shift+Y` (Mac: `Cmd+Shift+Y`), or the popup button |
| Switch annotate ↔ browse | Click the on-page **pill** (top corner), or `Alt+Shift+E` |
| Draw | Annotate mode + the Excalidraw toolbar (`p` pen, `r` rect, `a` arrow, `t` text, …) |
| Clear this page's notes | Popup → **Clear page notes** → confirm |
| See if a page has saved notes | The toolbar icon shows a **●** badge |

Notes save automatically as you draw and restore automatically when you return to
the same URL.

---

## The Playwright validation CLI

Testing a Manifest V3 overlay is hard: it only runs inside a real Chromium with
the unpacked extension loaded, the canvas lives in a cross-origin iframe, and the
behaviors that matter (strict-CSP isolation, offline font loading, click-through,
z-index stacking, keyboard scoping) can't be checked with a normal unit test. No
off-the-shelf tool loads an unpacked MV3 extension and drives it — so this repo
ships its own **Playwright-based validation harness** as a project skill under
[`.claude/skills/chrome-extension-dev/`](.claude/skills/chrome-extension-dev/).

### What it does

It launches a **real, headed Chromium** with the built extension, reaches the
background **service worker** to replicate the icon-click path
(`chrome.tabs.sendMessage(tabId, { type: 'TOGGLE_OVERLAY' })`), and then asserts a
full validation matrix across multiple real sites — online and offline.

```
┌─ run-matrix.sh ──────────────────────────────────────────────┐
│  for scenario in permissive github offline shortcut:         │
│     node overlay-validate.cjs .output/chrome-mv3 <scenario>  │
│            │                                                  │
│            ▼                                                  │
│   chromium.launchPersistentContext(                          │
│     --load-extension=.output/chrome-mv3                       │
│     --disable-extensions-except=.output/chrome-mv3 )         │
│            │                                                  │
│            ▼  reach the service worker → TOGGLE_OVERLAY       │
│   assert: iframe[src*=overlay.html] appears                  │
│           .excalidraw mounts · fonts load from chrome-ext:// │
│           z-index = 2147483647 · 0 CSP violations            │
│           0 console errors · no host key-leak                │
└──────────────────────────────────────────────────────────────┘
```

Each scenario runs in **its own process** (sequential headed launches in one
process are flaky), writes a `<RESULT_JSON>…</RESULT_JSON>` block of per-row
evidence, and `--report` aggregates them into a PASS/FAIL matrix.

### How to run it

```bash
# 1. Build the extension first
bun run build

# 2. Run the full matrix (one scenario per process, then a combined table)
bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh "$(pwd)/.output/chrome-mv3"

# Or run a single scenario:
node .claude/skills/chrome-extension-dev/scripts/overlay-validate.cjs \
     "$(pwd)/.output/chrome-mv3" github
# scenarios: permissive | github | offline | shortcut | all
```

Playwright is resolved portably (no install needed if any of these exist):
`PLAYWRIGHT_PATH` env → project `node_modules/playwright` →
`~/.claude/node_modules/playwright` → global. If missing:
`bunx playwright install chromium`.

### What you see

The same harness that asserts the matrix is what produced the product screenshots
above — it drives the real overlay in real Chromium. A run looks like this (actual
output from this repo):

![Validation matrix CLI run](docs/screenshots/05-validation-cli.png)

Each row maps to a v1 success criterion: `permissive-online` (mounts + toggles +
no console/CSP errors), `github-online (A3)` (strict-CSP isolation), `offline`
(fonts cold-load from `chrome-extension://` with zero network), `z-index/sticky`
(top of the host stacking context), and `shortcut-scoping` (tool keys stay in the
iframe, never leak to the host page).

There are companion harnesses for later phases, all driven the same way:

| Script | Validates |
|--------|-----------|
| `overlay-validate.cjs`     | Overlay mount, strict-CSP (GitHub), offline fonts, z-index, shortcut scoping |
| `persist-validate.cjs`     | Save → restore, extension-origin DB survives host-clear + SW restart, SPA re-key |
| `anchor-mode-validate.cjs` | Scroll/zoom anchoring, browse-mode click/wheel/text pass-through, mode toggle |
| `loop-validate.cjs`        | Full annotate → save → close → reopen → restore loop + badge across real sites |

> **Caveat:** headed Chromium needs a window server (fine on a desktop). Pixel-level
> "renders correctly" judgments are approximated (`document.fonts.load()` +
> request-origin checks); a human glance is still the gold standard for purely
> visual regressions.

---

## Project structure

```
overlay-notes/
├── entrypoints/
│   ├── background.ts        # service worker: per-tab state + badge + relays
│   ├── content.ts           # injects/styles overlay + toolbar iframes; scroll + mode + URL
│   ├── overlay/             # overlay.html → mounts <OverlayApp/> (Excalidraw + DB)
│   ├── toolbar/             # toolbar.html → mounts <ToolbarApp/> (mode pill)
│   └── popup/               # popup.html → mounts <PopupApp/> (toggle/mode/clear)
├── components/
│   ├── OverlayApp.tsx       # Excalidraw wrapper: autosave, restore, scroll-anchor
│   ├── ToolbarApp.tsx       # the always-interactive annotate/browse pill
│   ├── PopupApp.tsx         # the per-page management popup
│   └── messages.ts          # all cross-context message types + runtime type guards
├── lib/
│   ├── db.ts                # Dexie store (iframe-owned), sync-ready schema
│   ├── normalizeUrl.ts      # the single source of truth for the per-page key
│   └── serialize.ts         # Excalidraw scene <-> stored-string wrappers
├── public/fonts/            # self-hosted Excalidraw fonts (offline + CSP-safe)
├── wxt.config.ts            # manifest: activeTab, command, WARs
└── .claude/skills/chrome-extension-dev/   # the Playwright validation harness
```

---

## Status & roadmap

v1 is the **annotate → anchor → persist → restore** loop, built in dependency
order. All four phases are complete:

- [x] **Phase 1 — Excalidraw Overlay Foundation:** transparent, isolated iframe
      overlay with the full sketch toolset, toggle on/off. Proven on permissive +
      strict-CSP, online + offline.
- [x] **Phase 2 — Persistence Layer:** iframe-owned IndexedDB, normalized-URL
      keying, sync-ready schema, autosave + auto-restore (incl. SPA re-key).
- [x] **Phase 3 — Anchoring & Mode Toggle:** drawings pinned to document
      coordinates that scroll with content; annotate/browse mode pill + hotkey.
- [x] **Phase 4 — V1 Loop Closure & Hardening:** badge, popup, clear-all, per-tab
      state, validated across arXiv/MDN/Wikipedia/Notion/GitHub.

---

## Out of scope (v1)

Deferred deliberately to ship the core loop fast:

- Dashboard / list of all annotated pages
- Export to PNG / SVG / `.excalidraw`
- Search across notes
- Cloud sync & accounts (the data model leaves room for it)
- DOM-element anchoring (v1 pins to document coordinates)
- Firefox / Safari (Chromium MV3 first)
- Collaboration / sharing

---

*A personal active-reading tool — a place to think on top of the web.*
