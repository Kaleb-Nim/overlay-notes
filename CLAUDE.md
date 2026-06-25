<!-- GSD:project-start source:PROJECT.md -->

## Project

**Overlay Notes**

A Chrome extension (Manifest V3) that overlays a transparent, Excalidraw-style sketch canvas on any website you visit — freehand pen, shapes, arrows, and hand-drawn text — so you can mark up and annotate pages as you study. Sketches are pinned to the page content (they scroll with it) and saved per page locally, so they reappear whenever you return to that URL. It is a personal active-reading tool: a place to think on top of the web while you digest information.

**Core Value:** Sketch freehand, Excalidraw-style notes over any webpage that stay anchored to the content as you scroll and reappear when you come back — turning passive reading into active annotation.

### Constraints

- **Tech stack**: Chrome Extension Manifest V3 (content scripts + service worker) — required target platform.
- **Tech stack**: Reuse `@excalidraw/excalidraw` for the canvas/aesthetic rather than rebuilding a drawing engine — fastest path to the Excalidraw feel and toolset.
- **Build tooling**: Use Bun for install/build/bundling — author preference; no npm.
- **Storage**: Local-first via IndexedDB; no backend in v1 — must work offline with no account.
- **Compatibility**: Chrome / Chromium first — other browsers explicitly deferred.
- **Performance**: The overlay must not noticeably degrade page scrolling/interaction; content-anchored drawings must track scroll smoothly.
- **Isolation**: Overlay must not be broken by or break the host page's CSS/JS (Shadow DOM or equivalent isolation expected).

<!-- GSD:project-end -->

<!-- GSD:stack-start source:research/STACK.md -->

## Technology Stack

## TL;DR — The Prescriptive Stack

- **Framework:** WXT (Vite-based extension framework) — not raw CRXJS, not raw Vite, not Bun.build.
- **Canvas engine:** `@excalidraw/excalidraw@0.18.1` + React 19 + ReactDOM 19.
- **Embedding strategy (THE riskiest choice):** Mount Excalidraw inside an **iframe overlay** (`createIframeUi`), **NOT** a Shadow DOM. This is the single most important decision in this document — see "The Critical Decision" below.
- **Persistence:** `dexie@4` (IndexedDB wrapper) for the per-URL note store; `chrome.storage.local` only for small settings/flags.
- **Package manager / runner:** Bun for install + scripts. The actual bundler under the hood is Vite/Rolldown (invoked by WXT) — Bun runs it fine; you do **not** use `Bun.build` as the extension bundler.

## The Critical Decision: iframe overlay, NOT Shadow DOM

- Render the Excalidraw React app into a full-page, fixed-position, transparent `<iframe>` injected by the content script and declared as a `web_accessible_resource`. The iframe is its own `document`, so Excalidraw mounts into a normal DOM with its stylesheet in *that* iframe's head — zero host-CSS collisions, zero portal/`event.target` breakage, and the host page's scripts cannot touch the canvas.
- **Pointer routing (the mode toggle):** Toggle `iframe.style.pointerEvents` between `'auto'` (annotate mode — iframe captures pen/clicks) and `'none'` (browse mode — clicks pass straight through to the page while drawings stay visible). This is the clean, well-known click-through pattern and maps 1:1 onto the PROJECT.md annotate/browse requirement.
- **Scroll anchoring:** The content script owns scroll/resize listeners on the *host* page and posts the scroll offset (and, later, element anchors) to the iframe via `postMessage`; the iframe translates the Excalidraw scene accordingly. Keeping the listeners in the lightweight content script (not the heavy iframe) protects scroll performance (PROJECT.md performance constraint).

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended |
|------------|---------|---------|-----------------|
| WXT | 0.20.27 | MV3 extension build framework (Vite-based) | Actively maintained in 2026 (CRXJS has slowed); first-class content-script UI helper `createIframeUi`, manifest generation, MV3 service-worker handling, HMR. Vite under the hood → Bun-friendly. |
| @excalidraw/excalidraw | 0.18.1 | The drawing canvas + hand-drawn aesthetic + toolset | Mandated by PROJECT.md (reuse, don't rebuild). 0.18.x is the current line; latest 0.18.1 (Apr 2026). Ships as an embeddable React component. |
| React | 19.2.x | Runtime for the Excalidraw component | Excalidraw 0.18 peer range is `^17 || ^18 || ^19`; use 19 (current, and what Excalidraw's own docs/examples now target). |
| ReactDOM | 19.2.x | DOM renderer for React 19 | Must match React major exactly. `createRoot` mount inside the iframe document. |
| Vite | 7.x (managed by WXT) | Bundler/dev server | You don't install or configure Vite directly — WXT pins a compatible version. Listed for awareness. |
| TypeScript | 5.x | Type safety across content script / iframe / service worker | Standard; WXT scaffolds a TS project. Pair with `@types/chrome`. |

### Supporting Libraries

| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| dexie | 4.4.x | IndexedDB wrapper — the per-URL note store | The persistence layer. One table keyed by normalized URL, value = serialized Excalidraw scene (`elements` + `appState` subset + `files`). Dexie's schema/versioning makes the "leave room for cloud sync" requirement clean. |
| @types/chrome | 0.2.x | Types for `chrome.*` APIs | Always (content script, service worker, storage, messaging). |
| (built-in) `chrome.storage.local` | — | Small settings: global on/off, default tool, last-used color | Use for tiny config only — NOT for note data (see "What NOT to Use"). |
| (built-in) `postMessage` / `chrome.runtime` messaging | — | Content-script ↔ iframe ↔ service-worker bridge | Scroll offsets, save/load triggers, mode toggle. No library needed. |

### Development Tools

| Tool | Purpose | Notes |
|------|---------|-------|
| Bun | Install + task runner | `bun install`, `bun run dev`, `bun run build`. Bun executes WXT/Vite/Rolldown via Node-compatible APIs — works today. Do **not** use `Bun.build` as the extension bundler (no MV3/manifest/HMR awareness, no chunk-split control). |
| WXT dev server | `bun run dev` → loads unpacked extension with HMR | Content-script + iframe HMR is WXT's strong suit. |
| Chrome (Chromium) | Target + manual test surface | MV3 only for v1 per PROJECT.md. |

## Installation

# Scaffold (interactive) — pick the React template

# Or add to an existing project:

# Core framework + types

# Canvas engine + React 19

# Persistence

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| WXT | CRXJS (`@crxjs/vite-plugin` 2.7.0) | CRXJS is a fine, mature Vite plugin and supports Vite 3–8. Choose it if you want a thinner, config-first plugin with no framework conventions. Downside: community reports CRXJS maintenance has slowed in 2025–2026 (MEDIUM confidence, from comparison articles). For a greenfield personal project, WXT's `createIframeUi` does exactly what this project needs out of the box. |
| WXT | Plasmo | Plasmo's CSUI auto-mounts React into Shadow DOM — which is the *wrong* isolation model for Excalidraw here (see Critical Decision). Also Parcel-based (slower) and heavier conventions. Avoid for this project. |
| WXT (Vite) | Raw Vite + manual manifest | Only if you want zero framework magic. You'd re-implement manifest generation, web_accessible_resources wiring, and content-script HMR by hand — no benefit for this scope. |
| dexie | `idb@8` | `idb` (8.0.x) is a thinner Promise wrapper over raw IndexedDB. Use it if you want minimal abstraction and will hand-write the schema-migration logic. Dexie is recommended here because its versioned schema + query API make the future-sync data model and per-URL lookups cleaner with less code. |
| iframe overlay | Shadow DOM overlay | Only viable if you drop Excalidraw. Blocked by excalidraw#7322. |
| React 19 | React 18 | Use 18 only if a transitive dep forces it. Excalidraw 0.18 supports both; 19 is current and the path Excalidraw documents. |

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| Excalidraw inside a Shadow DOM | Open bug excalidraw#7322 — styles attach to document head (renders unstyled in shadow root); menus/dialogs break because `event.target` ≠ inner element across the shadow boundary. Unresolved since 2023. | iframe overlay (`createIframeUi`) — full isolation, Excalidraw runs in its own document unmodified. |
| `Bun.build` as the extension bundler | No MV3/manifest awareness, no `web_accessible_resources` wiring, no content-script HMR, no chunk-splitting control (matters for the heavy Excalidraw bundle). | WXT/Vite (run *via* Bun: `bun run build`). Bun stays as installer + runner. |
| `chrome.storage.local` for note data | ~10 MB quota and not built for large/structured blobs; Excalidraw scenes (with embedded image `files`) blow past it and serialize poorly. | IndexedDB via Dexie — large, structured, indexed by URL. |
| `localStorage` for notes | Synchronous, ~5 MB cap, string-only, not available in service workers, blocks the main thread. | IndexedDB via Dexie. |
| Plasmo CSUI (auto Shadow DOM) | Same Shadow-DOM trap as above, plus Parcel build. | WXT `createIframeUi`. |
| CDN-loaded Excalidraw fonts/assets in the extension | CSP violations + breaks offline; extensions shouldn't pull remote code/assets. | Self-host fonts and set `window.EXCALIDRAW_ASSET_PATH` to the packaged `chrome-extension://` path. |
| Firefox/Safari build targets in v1 | PROJECT.md scopes v1 to Chromium MV3; adds complexity now. | Chrome only (note: WXT *can* add Firefox later cheaply if desired). |

## Stack Patterns by Variant

- Keep Bun for `install` and scripts; if a specific dev command misbehaves, run that one command under Node via `bunx`. The toolchain is Node-API-based, so this is the escape hatch, not a stack change.
- The iframe cannot read host DOM directly. Keep a `ResizeObserver`/`IntersectionObserver` map in the *content script* and stream anchor rects to the iframe over `postMessage`. No new core library — this is the planned robustness upgrade in PROJECT.md, and the iframe architecture already supports it via the messaging bridge.
- Lazy-load the Excalidraw iframe app only when the user first enters annotate mode on a page; the content script (scroll listeners + iframe shell) stays tiny. Vite/WXT handles the dynamic import + chunk split.

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| @excalidraw/excalidraw@0.18.1 | react@17/18/19, react-dom matching | Peer range `^17.0.2 \|\| ^18.2.0 \|\| ^19.0.0`. Use 19.x. Verified against npm `peerDependencies`. |
| react@19.2.x | react-dom@19.2.x | Majors/minors must match. Mount via `createRoot` inside the iframe document. |
| WXT@0.20.x | Vite 7.x (pinned by WXT) | Don't install Vite yourself; let WXT manage it. |
| @crxjs/vite-plugin@2.7.0 | Vite 3–8 | Peer range `^3 \|\| ^4 \|\| ^5 \|\| ^6 \|\| ^7 \|\| ^8.0.0-beta.0` — relevant only if you pick CRXJS over WXT. Verified via WebSearch + npm. |
| dexie@4.4.x | Any modern Chromium IndexedDB | No peer constraints; framework-agnostic. |

## Sources

- npm registry API (`registry.npmjs.org`) — verified current versions: `@excalidraw/excalidraw` 0.18.1, `wxt` 0.20.27, `@crxjs/vite-plugin` 2.7.0, `vite` 8.1.0, `react`/`react-dom` 19.2.7, `dexie` 4.4.4, `idb` 8.0.3, `@types/chrome` 0.2.0. Also confirmed Excalidraw peerDependencies (`^17 || ^18 || ^19`) and 0.18.1 publish date. — HIGH
- Context7 `/excalidraw/excalidraw` — embedding HTML, `EXCALIDRAW_ASSET_PATH` font self-hosting, onPointerDown/Up API. — HIGH
- Context7 `/crxjs/chrome-extension-tools` — content-script manifest shape, web_accessible_resources, content-script CSS isolation, Vite plugin config. — HIGH
- GitHub issue excalidraw/excalidraw#7322 "Support for Shadow DOM" (open since 2023, PR #11426 pending) — the load-bearing evidence that Excalidraw does NOT work in Shadow DOM; styles in head + `event.target` portal breakage. — HIGH
- WXT docs (wxt.dev) content-scripts guide — `createIframeUi` / `createShadowRootUi` / `createIntegratedUi`; iframe loads an HTML page; web_accessible_resources must be declared manually. — HIGH
- Comparison articles (dev.to "Plasmo vs CRXJS vs WXT 2026", trybuildpilot, redreamality 2025 state-of-frameworks) — WXT actively maintained / CRXJS slowing; Plasmo CSUI uses Shadow DOM. — MEDIUM (multiple sources agree; recommendation not based on a single article)
- Bun vs Vite 2026 guides (pkgpulse, bun.com/docs/bundler) — Bun.build lacks chunk-split control + dev server; recommended pattern is Bun-as-runner + Vite-as-bundler. — MEDIUM

<!-- GSD:stack-end -->

<!-- GSD:conventions-start source:CONVENTIONS.md -->

## Conventions

Conventions not yet established. Will populate as patterns emerge during development.
<!-- GSD:conventions-end -->

<!-- GSD:architecture-start source:ARCHITECTURE.md -->

## Architecture

Architecture not yet mapped. Follow existing patterns found in the codebase.
<!-- GSD:architecture-end -->

<!-- GSD:skills-start source:skills/ -->

## Project Skills

No project skills found. Add skills to any of: `.claude/skills/`, `.agents/skills/`, `.cursor/skills/`, `.github/skills/`, or `.codex/skills/` with a `SKILL.md` index file.
<!-- GSD:skills-end -->

<!-- GSD:workflow-start source:GSD defaults -->

## GSD Workflow Enforcement

Before using Edit, Write, or other file-changing tools, start work through a GSD command so planning artifacts and execution context stay in sync.

Use these entry points:

- `/gsd-quick` for small fixes, doc updates, and ad-hoc tasks
- `/gsd-debug` for investigation and bug fixing
- `/gsd-execute-phase` for planned phase work

Do not make direct repo edits outside a GSD workflow unless the user explicitly asks to bypass it.
<!-- GSD:workflow-end -->

<!-- GSD:profile-start -->

## Developer Profile

> Profile not yet configured. Run `/gsd-profile-user` to generate your developer profile.
> This section is managed by `generate-claude-profile` -- do not edit manually.
<!-- GSD:profile-end -->
