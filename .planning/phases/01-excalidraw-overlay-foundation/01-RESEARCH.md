# Phase 1: Excalidraw Overlay Foundation - Research

**Researched:** 2026-06-25
**Domain:** Chrome MV3 extension (WXT) + iframe-hosted Excalidraw React app
**Confidence:** HIGH

## Summary

The stack for this phase is already chosen and locked in `CLAUDE.md` (WXT 0.20.27, `@excalidraw/excalidraw` 0.18.1, React/ReactDOM 19.2.7, iframe overlay via `createIframeUi` — **not** Shadow DOM). This research does **not** re-derive the stack. It produces the concrete integration mechanics the planner needs to write executable tasks for the de-risking spike: how to scaffold the WXT project, how `createIframeUi` injects a `web_accessible_resources` HTML page, how to mount Excalidraw with `createRoot` inside that iframe's own document, how to self-host fonts/assets so the overlay works offline and on strict-CSP sites, how the per-tab toggle (action click + `chrome.commands`) works, and how Excalidraw's keyboard shortcuts stay scoped to the iframe.

The single load-bearing architectural fact, **verified this session**, is that a content-script-injected iframe whose `src` is a `chrome-extension://…` `web_accessible_resource` runs in the **extension's** security context, not the host page's. The host page's `Content-Security-Policy: frame-ancestors` and `X-Frame-Options` do **not** apply to it (those headers govern embedding of *web-server-served* content only). This is precisely why the iframe approach survives GitHub's strict CSP where Shadow DOM (excalidraw#7322) and direct-DOM mounting fail. Phase 1's job is to *demonstrate* this on a permissive blog and on GitHub, online and offline.

**Primary recommendation:** Scaffold a WXT React project with `bunx wxt@latest init`, create one content script that calls `createIframeUi` to inject a full-page transparent fixed iframe pointing at an `entrypoints/overlay/index.html` page; in that page mount `<Excalidraw>` via `createRoot` after setting `window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')`; copy Excalidraw's font dir into WXT's `public/`; wire toggle via `chrome.action.onClicked` + a `chrome.commands` shortcut that messages the content script to `ui.mount()`/`ui.remove()`. Default off. Keep `handleKeyboardGlobally` at its default `false` so shortcuts stay inside the iframe.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Toggle overlay on/off per tab | Background service worker (action click + commands) | Content script (receives message, mounts/removes UI) | `chrome.action.onClicked` and `chrome.commands.onCommand` only fire in the background context; it relays to the active tab's content script. |
| Inject + position the iframe overlay | Content script | — | Only the content script runs in the host page's frame and can inject DOM via `createIframeUi`. |
| Render the Excalidraw canvas + toolbar | Iframe document (React app) | — | The iframe is its own `document`; Excalidraw mounts unmodified into a normal DOM, isolated from host CSS/JS. |
| Capture sketch keyboard shortcuts | Iframe document | — | Excalidraw binds key handlers to its own component (not `document`) when `handleKeyboardGlobally=false`; events fire inside the iframe and never reach the host. |
| Self-host fonts/assets | Iframe page + WXT `public/` (build) | — | `EXCALIDRAW_ASSET_PATH` must point at a `chrome-extension://` URL so assets load offline and bypass host CSP. |
| Per-page default-off state | Content script (no persisted "on" flag in Phase 1) | — | Off by default = the content script does nothing until toggled; no storage read needed in Phase 1. |

## Standard Stack

The stack is **locked by `CLAUDE.md`**; this section confirms versions verified against the npm registry this session and lists the install command. Do not substitute alternatives.

### Core
| Library | Version (verified) | Purpose | Why Standard |
|---------|--------------------|---------|--------------|
| `wxt` | 0.20.27 (published 2026-06-23) `[VERIFIED: npm registry]` | MV3 build framework; `createIframeUi` helper, manifest gen, HMR | Locked in CLAUDE.md. |
| `@excalidraw/excalidraw` | 0.18.1 `[VERIFIED: npm registry]` | Drawing canvas + hand-drawn toolset | Locked in CLAUDE.md; mandated by PROJECT.md (reuse, don't rebuild). |
| `react` | 19.2.7 `[VERIFIED: npm registry]` | Runtime for Excalidraw component | Excalidraw 0.18.1 peer range `^17.0.2 \|\| ^18.2.0 \|\| ^19.0.0` `[VERIFIED: npm peerDependencies]`. |
| `react-dom` | 19.2.7 `[VERIFIED: npm registry]` | `createRoot` mount inside the iframe document | Must match React major exactly. |
| `@types/chrome` | 0.2.0 `[VERIFIED: npm registry]` | Types for `chrome.*` APIs | Locked in CLAUDE.md. |
| `typescript` | 5.x (scaffolded by WXT) `[CITED: wxt.dev]` | Type safety | WXT scaffolds a TS project. |

Vite 7.x is managed transitively by WXT — **do not install or configure Vite directly** (CLAUDE.md).

### Supporting / Out of Scope for Phase 1
| Library | Version | Purpose | Phase 1 status |
|---------|---------|---------|----------------|
| `dexie` | 4.4.x | IndexedDB per-URL note store | **OUT OF SCOPE** — Phase 2. Do NOT install or import in Phase 1. |

### Alternatives Considered
Already resolved in CLAUDE.md ("Alternatives Considered" + "What NOT to Use"). Do not re-evaluate: Shadow DOM (blocked by excalidraw#7322), Plasmo (auto Shadow DOM), CRXJS (maintenance slowed), `Bun.build` as bundler (no MV3 awareness), CDN fonts (CSP + offline failure).

**Installation:**
```bash
# Scaffold interactively, choosing the "react" template and "bun" package manager:
bunx wxt@latest init overlay-notes
cd overlay-notes && bun install

# Add the canvas engine + React 19 + chrome types:
bun add @excalidraw/excalidraw@0.18.1 react@19.2.7 react-dom@19.2.7
bun add -d @types/chrome@0.2.0
# (dexie is Phase 2 — do NOT add it now)
```
> `bunx wxt@latest init` is the Bun equivalent of the documented `pnpm dlx wxt@latest init` flow `[CITED: github.com/wxt-dev/examples]`. The WXT React template already includes `react`/`react-dom`; pin them to 19.2.7 to match Excalidraw's tested range.

## Package Legitimacy Audit

> slopcheck 1.x is installed locally but its `install` subcommand *installs* packages (no dry-run flag), and there is no project to install into yet. Legitimacy was instead verified directly against the npm registry: every package has a multi-year history, an official source repo, and very high weekly downloads — none are plausible hallucinations or slopsquats. The planner should still gate the actual `bun add` behind the normal phase-execution flow.

| Package | Registry | Age | Weekly Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|------------------|-------------|---------|-------------|
| `wxt` | npm | since 2023-06-26 | ~883k | github.com/wxt-dev/wxt | OK (registry-verified) | Approved |
| `@excalidraw/excalidraw` | npm | since 2020-12-06 | ~359k | github.com/excalidraw/excalidraw | OK | Approved |
| `react` | npm | since 2011-10-26 | ~150M | github.com/facebook/react | OK | Approved |
| `react-dom` | npm | since 2014-05-06 | ~141M | github.com/facebook/react | OK | Approved |
| `@types/chrome` | npm | since 2016-05-17 | ~3.8M | github.com/DefinitelyTyped/DefinitelyTyped | OK | Approved |

**Packages removed due to [SLOP] verdict:** none.
**Packages flagged [SUS]:** none.

## Architecture Patterns

### System Architecture Diagram

```
                          ┌──────────────────────────────────────────┐
   user clicks icon  ───▶ │  BACKGROUND (service worker)             │
   or presses        ───▶ │  chrome.action.onClicked                 │
   Ctrl+Shift+Y          │  chrome.commands.onCommand("toggle")     │
                          └───────────────┬──────────────────────────┘
                                          │ chrome.tabs.sendMessage
                                          │ { type: "TOGGLE_OVERLAY" }
                                          ▼
   ┌───────────────────────── HOST PAGE (any website, any CSP) ──────────────────────────┐
   │                                                                                       │
   │   ┌────────────────────────────────────────────────────────────────────────────┐    │
   │   │  CONTENT SCRIPT  (runs in host frame, isolated world)                        │    │
   │   │  • receives TOGGLE_OVERLAY                                                    │    │
   │   │  • const ui = createIframeUi(ctx, { page:'/overlay.html', position:'overlay',│    │
   │   │      anchor:'html', onMount })                                                │    │
   │   │  • first toggle → ui.mount();  next toggle → ui.remove()                      │    │
   │   │  • injects <iframe> as web_accessible_resource (chrome-extension:// URL)      │    │
   │   └───────────────────────────────┬─────────────────────────────────────────────┘    │
   │                                    │ injects                                           │
   │   ┌────────────────────────────────▼────────────────────────────────────────────┐    │
   │   │  IFRAME  (its OWN document; extension CSP, NOT host CSP)                       │   │
   │   │  position:fixed; inset:0; width/height:100vw/vh; background:transparent;       │   │
   │   │  border:0; z-index: max                                                        │   │
   │   │   ┌──────────────────────────────────────────────────────────────────────┐   │   │
   │   │   │ overlay.html  →  main.tsx                                             │   │   │
   │   │   │  window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')          │   │   │
   │   │   │  createRoot(#root).render(<Excalidraw                                │   │   │
   │   │   │      handleKeyboardGlobally={false}  // shortcuts stay in iframe      │   │   │
   │   │   │      ... />)                                                          │   │   │
   │   │   │  Excalidraw stylesheet → THIS iframe's <head> (zero host collisions)  │   │   │
   │   │   │  fonts/assets fetched from chrome-extension://<id>/  (offline-safe)   │   │   │
   │   │   └──────────────────────────────────────────────────────────────────────┘   │   │
   │   └───────────────────────────────────────────────────────────────────────────────┘   │
   └───────────────────────────────────────────────────────────────────────────────────────┘

   host CSP frame-ancestors / X-Frame-Options  ──✗──▶  do NOT block this iframe
   (they govern web-server-served frames only; this src is chrome-extension://)
```

The diagram traces the primary use case (toggle → inject → draw) from input to output by following the arrows. File mapping is in the Project Structure section, not the diagram.

### Recommended Project Structure (WXT conventions)
```
overlay-notes/
├── wxt.config.ts              # manifest: action, commands, web_accessible_resources
├── package.json               # bun scripts: dev / build (run WXT, not Bun.build)
├── public/
│   └── (Excalidraw fonts copied from node_modules/@excalidraw/excalidraw/dist/prod/fonts)
├── entrypoints/
│   ├── background.ts          # service worker: action.onClicked + commands.onCommand → sendMessage
│   ├── content.ts             # content script: createIframeUi, mount/remove on TOGGLE_OVERLAY
│   └── overlay/               # the iframe HTML page entrypoint
│       ├── index.html         # <div id="root">; sets EXCALIDRAW_ASSET_PATH (or in main.tsx)
│       └── main.tsx           # createRoot → <Excalidraw .../>
└── components/
    └── OverlayApp.tsx         # thin wrapper around <Excalidraw> (Phase-1 props only)
```
> WXT uses **file-based entrypoints** under `entrypoints/`. An HTML page entrypoint becomes a buildable, HMR-capable page; the directory form (`overlay/index.html`) keeps its JS/TS siblings together `[CITED: wxt.dev/guide/essentials/content-scripts]`.

### Pattern 1: Inject a full-page transparent overlay iframe via `createIframeUi`
**What:** The content script defines the iframe UI, points it at the `web_accessible_resources` HTML page, and styles it full-page transparent in `onMount`.
**When to use:** On TOGGLE_OVERLAY (first time).
**Example:**
```typescript
// entrypoints/content.ts
// Source: https://wxt.dev/guide/essentials/content-scripts  [CITED]
export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'manifest',
  main(ctx) {
    let ui: ReturnType<typeof createIframeUi> | null = null;

    function toggle() {
      if (ui) { ui.remove(); ui = null; return; }     // off
      ui = createIframeUi(ctx, {
        page: '/overlay.html',          // resolves to the overlay entrypoint
        position: 'overlay',            // 'inline' | 'overlay' | 'modal'  [VERIFIED: wxt docs]
        anchor: 'html',
        onMount: (wrapper, iframe) => {
          Object.assign(iframe.style, {
            position: 'fixed', inset: '0',
            width: '100vw', height: '100vh',
            border: '0', margin: '0',
            background: 'transparent',
            zIndex: '2147483647',          // top of host stacking context
            colorScheme: 'normal',
          });
          // Phase 1: overlay always captures input when on.
          // (pointerEvents auto/none browse-mode toggle is PHASE 3 — do not build here.)
          iframe.style.pointerEvents = 'auto';
        },
      });
      ui.mount();
    }

    browser.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'TOGGLE_OVERLAY') toggle();
    });
  },
});
```
> `position` valid values are `'inline' | 'overlay' | 'modal'` (renamed from the old `type` option) `[VERIFIED: wxt.dev upgrading guide]`. `'overlay'` positions the iframe over the page without affecting layout; final full-page fixed sizing is set explicitly in `onMount`.

### Pattern 2: Mount Excalidraw with `createRoot` inside the iframe document
**What:** The overlay page's `main.tsx` sets the asset path, then mounts `<Excalidraw>` via React 19 `createRoot`.
**Example:**
```tsx
// entrypoints/overlay/main.tsx
import { createRoot } from 'react-dom/client';
import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';   // Excalidraw stylesheet → THIS iframe's <head>

// MUST run before <Excalidraw> first renders so fonts resolve to the extension origin.
// Source: https://github.com/excalidraw/excalidraw README "Self-hosting fonts"  [CITED]
(window as any).EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/');

createRoot(document.getElementById('root')!).render(
  <div style={{ position: 'fixed', inset: 0 }}>
    <Excalidraw
      handleKeyboardGlobally={false}   // default; keeps shortcuts scoped to the iframe
      // viewBackgroundColor transparent so the host page shows through:
      initialData={{ appState: { viewBackgroundColor: 'transparent' } }}
    />
  </div>
);
```
> The full hand-drawn toolset (pen, rectangle/ellipse/diamond, line, arrow, text, selection/move/resize, eraser/delete, stroke color + width, undo/redo) is **default Excalidraw UI** — no extra props are required to enable it. `UIOptions.canvasActions` can *hide* actions but you want them all, so leave `UIOptions` unset `[VERIFIED: /excalidraw/excalidraw props table]`.

### Pattern 3: Per-tab toggle from background → content script
**What:** Background owns the action click and command; relays a message to the active tab.
**Example:**
```typescript
// entrypoints/background.ts
// Source: wxt.dev manifest + chrome.action/commands  [CITED]
export default defineBackground(() => {
  function toggleActiveTab() {
    browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      if (tab?.id != null) browser.tabs.sendMessage(tab.id, { type: 'TOGGLE_OVERLAY' });
    });
  }
  browser.action.onClicked.addListener(() => toggleActiveTab());          // icon click
  browser.commands.onCommand.addListener((cmd) => {                        // keyboard
    if (cmd === 'toggle-overlay') toggleActiveTab();
  });
});
```
```typescript
// wxt.config.ts — manifest wiring
// Source: wxt.dev/guide/essentials/config/manifest  [CITED]
export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifest: {
    action: {},                          // browser action with NO popup → onClicked fires
    permissions: ['activeTab'],          // scripting/tabs as needed for messaging
    commands: {
      'toggle-overlay': {
        suggested_key: { default: 'Ctrl+Shift+Y' /* Mac: 'Command+Shift+Y' */ },
        description: 'Toggle the Overlay Notes sketch canvas',
      },
    },
    web_accessible_resources: [
      { resources: ['overlay.html', '*.woff2', 'fonts/*'], matches: ['<all_urls>'] },
    ],
  },
});
```
> **Important pitfall:** an `action` with a `default_popup` will NOT fire `chrome.action.onClicked` — leave the popup unset in Phase 1 (popup is Phase 4) `[CITED: developer.chrome.com chrome.action]`. The `commands` keyboard shortcut is the robust path; a *fallback* in-page `keydown` listener in the content script is allowed but `chrome.commands` is preferred because it works even when the host page has focus traps.

### Anti-Patterns to Avoid
- **Mounting Excalidraw into the host `document` or a Shadow root.** Both fail (host CSS collisions; excalidraw#7322 — styles attach to `document.head`, `event.target` breaks across the shadow boundary). The iframe **already resolves** this — treat #7322 as closed-by-architecture, not an open question.
- **Letting `handleKeyboardGlobally` be `true`.** It would bind Excalidraw key handlers to `document` and risk leaking to the host. Keep it `false` (the default).
- **Setting `EXCALIDRAW_ASSET_PATH` after first render**, or to a CDN/host-relative path — fonts fail to load (offline + CSP). Set it to `browser.runtime.getURL('/')` before render.
- **Using `Bun.build`** as the bundler, or installing Vite manually. Use `bun run dev` / `bun run build` which invoke WXT.
- **Adding `dexie`, scroll listeners, or a pointer-events browse mode in Phase 1.** Those are Phases 2/3.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| CSS/JS isolation from host page | Custom Shadow DOM + style scoping | iframe via `createIframeUi` (own document) | Shadow DOM is blocked by excalidraw#7322; iframe gives total isolation for free. |
| Drawing engine / hand-drawn toolset | Canvas pen/shape/arrow/text logic | `<Excalidraw>` default UI | PROJECT.md mandates reuse; the toolset is all default. |
| Undo/redo, select/move/resize, eraser, color/width | Custom history + selection model | Excalidraw built-ins | All default Excalidraw behavior — zero extra code. |
| Font/asset loading | Inlining base64 or fetching from CDN | Copy fonts to `public/`, set `EXCALIDRAW_ASSET_PATH` | Offline-safe + CSP-safe; the documented self-host path. |
| Manifest / `web_accessible_resources` / HMR | Hand-written manifest.json | WXT manifest gen + entrypoints | WXT wires all of it; manual maintenance is error-prone. |

**Key insight:** Phase 1 is almost entirely *integration glue*. The only original code is the toggle plumbing and the transparent-overlay CSS. Everything visual is Excalidraw's defaults.

## Common Pitfalls

### Pitfall 1: `EXCALIDRAW_ASSET_PATH` set too late or to the wrong origin
**What goes wrong:** Fonts render as fallback/system fonts, or fail entirely; offline test breaks; on strict-CSP sites the host CSP blocks a CDN fetch.
**Why it happens:** Excalidraw resolves the asset path at module/first-render time; a host-relative or CDN path is wrong inside an extension iframe.
**How to avoid:** Set `window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')` at the very top of `main.tsx`, before importing/rendering `<Excalidraw>`. Copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts` into WXT `public/` and declare font globs in `web_accessible_resources`.
**Warning signs:** Network tab shows requests to `esm.run`/a CDN, or 404s on `*.woff2`; hand-drawn font looks like Arial.

### Pitfall 2: `use_dynamic_url` breaks `runtime.getURL('/')` asset paths
**What goes wrong:** If `web_accessible_resources` entries set `use_dynamic_url: true`, the extension origin/path rotates per session and font URLs computed once can mismatch.
**Why it happens:** Dynamic URL regenerates the resource ID on reload/restart `[CITED: developer.chrome.com web_accessible_resources]`.
**How to avoid:** Leave `use_dynamic_url` unset (default `false`) in Phase 1. Compute `EXCALIDRAW_ASSET_PATH` fresh at runtime via `browser.runtime.getURL('/')` rather than hardcoding an ID.
**Warning signs:** Assets 404 only after a browser restart or extension reload.

### Pitfall 3: Action popup silently swallows `onClicked`
**What goes wrong:** Clicking the icon does nothing; only the keyboard shortcut toggles.
**Why it happens:** A `default_popup` on the action suppresses `chrome.action.onClicked`.
**How to avoid:** In Phase 1 use `action: {}` with no popup. (Popup is Phase 4.)
**Warning signs:** `onClicked` listener never fires but command does.

### Pitfall 4: Keyboard shortcuts leak to / collide with the host page
**What goes wrong:** Pressing Delete deletes a host element, or undo triggers the host app; or the host's own hotkeys steal events from Excalidraw.
**Why it happens:** `handleKeyboardGlobally={true}` binds to `document`; or focus is not inside the iframe.
**How to avoid:** Keep `handleKeyboardGlobally={false}` (default). Because the iframe is a separate browsing context, key events dispatched while the iframe is focused stay inside it and never reach the host `document`. Ensure the overlay grabs focus on mount (e.g. focus the iframe/canvas) so the first keystroke lands in Excalidraw.
**Warning signs:** Host page reacts to Delete/Ctrl+Z while drawing; or tool hotkeys (r, o, a, t) don't switch tools.

### Pitfall 5: z-index / fixed host elements cover the overlay
**What goes wrong:** A sticky navbar or a `z-index`-maxed host element renders above the overlay; or the host sets `position: fixed` ancestors that affect stacking.
**Why it happens:** The injected iframe lives in the host stacking context.
**How to avoid:** Set `z-index: 2147483647` and `position: fixed; inset: 0` on the iframe. The STATE.md blocker explicitly calls out "fixed navbars, extreme z-index" as a Phase-1 validation target — verify on a real site with a sticky header.
**Warning signs:** Overlay partially hidden behind page chrome.

### Pitfall 6: Host CSS bleeds into the iframe wrapper (not the iframe content)
**What goes wrong:** Rare host global CSS (e.g. `iframe { ... }` or `* { all: ... }`) restyles the injected iframe element.
**Why it happens:** The iframe *element* lives in the host DOM even though its *content* is isolated.
**How to avoid:** Set explicit inline styles on the iframe (Pattern 1) so host rules can't win; the iframe's internal document is already fully isolated.
**Warning signs:** Iframe has unexpected border/margin/size on some sites.

## Code Examples

### Copy Excalidraw fonts into the WXT public dir (build-time)
```bash
# Run after install; re-run if the excalidraw version changes.
mkdir -p public/fonts
cp -R node_modules/@excalidraw/excalidraw/dist/prod/fonts/. public/fonts/
# Then EXCALIDRAW_ASSET_PATH = runtime.getURL('/')  → fonts resolve at chrome-extension://<id>/fonts/...
# Source: @excalidraw/excalidraw README "Self-hosting fonts"  [CITED]
```
> Verify the exact subdirectory layout after install (`dist/prod/fonts`) — set `EXCALIDRAW_ASSET_PATH` so that `${ASSET_PATH}fonts/...` resolves correctly. If Excalidraw expects fonts directly under the asset root, copy into `public/` root instead of `public/fonts/`. **The plan must verify the resolved font URLs in the Network tab.**

### Compute the asset path (offline + CSP-safe)
```ts
// Source: excalidraw installation docs + wxt assets guide  [CITED]
window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/'); // → "chrome-extension://<id>/"
```

## Runtime State Inventory

Not applicable — Phase 1 is **greenfield** (no existing code, no rename/refactor/migration). Verified: the repo contains only `CLAUDE.md` and `.planning/`; no source, datastores, or registered services exist yet.

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `createContentScriptIframe` / `type` option | `createIframeUi` / `position` option | WXT v0.14.0 | Use `createIframeUi` + `position: 'overlay'` (CLAUDE.md's 0.20.x is well past this). `[VERIFIED: wxt upgrading guide]` |
| React 18 `ReactDOM.render` | React 19 `createRoot` | React 18+ | Mount via `createRoot(el).render(...)`. |
| Excalidraw fonts from CDN (`esm.run`) | Self-host + `EXCALIDRAW_ASSET_PATH` | ongoing | Required for offline + CSP; CDN fonts are an explicit "What NOT to Use". |

**Deprecated/outdated:** `ReactDOM.render` (use `createRoot`); old WXT CS-UI API names.

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | Excalidraw 0.18.1 ships fonts at `dist/prod/fonts` and `EXCALIDRAW_ASSET_PATH` resolves `${path}fonts/...` | Code Examples / Pitfall 1 | Low — verifiable in one Network-tab check; plan includes a verify step. Context7 docs reference `dist/prod/fonts` for 0.18.x but the precise sub-path must be confirmed against the installed package. |
| A2 | `Ctrl+Shift+Y` is a free default shortcut not reserved by Chrome | Pattern 3 | Low — if reserved, user reassigns in `chrome://extensions/shortcuts`; pick any unused combo. `chrome.commands` non-media shortcuts must include Ctrl/Alt/Command. |
| A3 | Host `frame-ancestors`/`X-Frame-Options` do not block a `chrome-extension://` WAR iframe | Summary / Isolation | Low/Medium — strongly supported by multiple sources and the extension security model, but the canonical Chrome doc page did not state it verbatim. **Plan MUST empirically verify on GitHub (strict CSP).** This is the core spike validation. |
| A4 | `position: 'overlay'` is the right `createIframeUi` mode for a full-page fixed overlay (vs `'modal'`/`'inline'`) | Pattern 1 | Low — final sizing is forced in `onMount` regardless; if `'overlay'` misbehaves, `'modal'` is the fallback. |

## Open Questions (RESOLVED)

Both questions were carried into Phase 1 planning and resolved in plan task actions; recorded here so the research artifact is closed before execution begins.

1. **Exact font sub-path + `EXCALIDRAW_ASSET_PATH` value for 0.18.1**
   - What we know: copy `dist/prod/fonts` to a served static dir; set the global to that dir.
   - What's unclear: whether to set it to `runtime.getURL('/')` (fonts at root) vs `runtime.getURL('/fonts/')`, depending on where the package looks.
   - Recommendation: Plan a task that copies fonts, sets the path, and **verifies font requests resolve to `chrome-extension://…` 200s in the Network tab**, online and offline. Adjust copy target if 404.
   - **RESOLVED (plan 01-02 Task 1):** the task adds an explicit on-disk inspection step (`ls node_modules/@excalidraw/excalidraw/dist/prod/fonts`) to confirm the real sub-path at install time and adapt the copy target, plus acceptance criteria verifying `chrome-extension://…` 200s online and offline. Resolved-at-execution, not assumed.

2. **Focus acquisition on mount so the first keystroke lands in the iframe**
   - What we know: iframe isolation keeps key events inside once focused.
   - What's unclear: whether to programmatically focus the iframe/canvas on mount or rely on first click.
   - Recommendation: focus the iframe in `onMount`; verify tool hotkeys + Delete + Ctrl+Z work immediately and do NOT affect the host.
   - **RESOLVED (plan 01-02 Task 2):** the task calls `window.focus()` after the `createRoot` render so the first keystroke lands in Excalidraw; validation (plan 01-03 Task 2) confirms tool hotkeys / Delete / Ctrl+Z act inside the overlay and not the host.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Bun | install + run WXT/Vite | ✓ | 1.3.5 | — |
| Node | — (not required; Bun runs WXT) | ✗ | — | `bunx` escape hatch per CLAUDE.md if a WXT command misbehaves |
| Chrome / Chromium | load unpacked + manual test | assumed ✓ (dev machine) | — | — |
| WXT CLI | scaffold + build | ✗ (not yet) | — | `bunx wxt@latest init` fetches it |
| npm registry access | install packages, fetch fonts at build | ✓ | — | — |

**Missing dependencies with no fallback:** none blocking — WXT is fetched via `bunx`, Chrome assumed present on the dev machine.
**Missing dependencies with fallback:** Node absent but unneeded; CLAUDE.md authorizes `bunx <cmd>` if a specific WXT/Vite command requires Node semantics.

## Security Domain

> `security_enforcement: true`, ASVS level 1. Phase 1 is a local browser-extension UI spike with **no network, no auth, no persistence, no user-supplied server data**. Most ASVS categories are N/A; the relevant surface is extension-permission hygiene and CSP/isolation.

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | No accounts/auth in v1 (local-first). |
| V3 Session Management | no | No sessions. |
| V4 Access Control | partial | Least-privilege MV3 permissions — request only `activeTab` + the host matches actually needed; avoid broad `<all_urls>` host permissions beyond what `web_accessible_resources`/content-script matching requires. |
| V5 Input Validation | minimal | Only message inputs (`{type:'TOGGLE_OVERLAY'}`) — validate message shape/type before acting; ignore unknown messages. |
| V6 Cryptography | no | None in Phase 1. |
| V14 Config (CSP) | yes | Use the extension's own strict CSP; never load remote code/assets (fonts are self-hosted). No `'unsafe-eval'`; Excalidraw runs from bundled assets. |

### Known Threat Patterns for MV3 extension + injected iframe
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Untrusted `postMessage`/`runtime` messages triggering toggle | Tampering/Spoofing | Check `msg.type` allowlist; in Phase 1 only the background sends messages — ignore others. (Cross-origin `window.postMessage` to the iframe is a Phase-3 concern when the scroll bridge lands — validate `origin` there.) |
| Remote code/asset loading (CDN fonts) | Tampering | Self-host all fonts/assets; no remote fetch — also satisfies the offline requirement. |
| Over-broad host permissions | Elevation of Privilege | Request minimal permissions; `activeTab` + explicit `matches`. |
| Host page reading/altering the canvas | Information Disclosure/Tampering | iframe isolation — host scripts cannot reach the iframe's `document` (cross-context). |

## Out of Scope for Phase 1 (do NOT pull forward)

| Capability | Belongs to | Why excluded here |
|------------|-----------|-------------------|
| Persistence / IndexedDB / Dexie | **Phase 2** | No save/load in Phase 1; do not install `dexie`. |
| Service-worker-owned storage | **Phase 2** | Persistence ownership decision is Phase 2. |
| Scroll/document-coordinate anchoring; `postMessage` scroll bridge; `ResizeObserver`/`IntersectionObserver` | **Phase 3** | ANCH-01/02; not in OVL/SKETCH. |
| Annotate ↔ browse mode (`pointerEvents` auto/none click-through) + mode hotkey/visual indicator | **Phase 3** | MODE-01/02/03. Phase 1 is **on/off visibility only**; iframe stays `pointerEvents:'auto'` when on. Flag the boundary; don't build the toggle. |
| Badge "page has notes" indicator, popup UI, clear-all-with-confirmation | **Phase 4** | PERSIST-03/04. Keep `action` popup-less in Phase 1. |
| Firefox/Safari targets | v2 | Chrome-only in v1. |

## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| OVL-01 | Toggle overlay on/off per tab via icon + keyboard shortcut, off by default | Pattern 3 (background `action.onClicked` + `chrome.commands` → message → content script `mount`/`remove`); default-off = content script idle until toggled. Pitfall 3 (no popup so `onClicked` fires). |
| OVL-02 | Overlay isolated from host CSS/JS, neither breaks the other, across diverse sites incl. strict-CSP GitHub, online + offline | The Critical Decision (iframe in its own document); Summary + A3 (WAR `chrome-extension://` iframe not subject to host `frame-ancestors`/`X-Frame-Options`); Pitfalls 5 & 6 (z-index, host CSS on iframe element); self-hosted fonts for offline/CSP. **Spike must empirically verify on GitHub + a blog, online + offline.** |
| SKETCH-01 | Full Excalidraw toolset (pen, rectangle/ellipse/diamond, line, arrow, text) in hand-drawn aesthetic | Pattern 2 — `<Excalidraw>` default UI provides the entire toolset; no extra props; `viewBackgroundColor: 'transparent'`. |
| SKETCH-02 | Edit (select/move/resize/erase/delete, stroke color+width, undo/redo) with shortcuts scoped to the overlay | Pattern 2 + Pitfall 4 — all editing is Excalidraw default; `handleKeyboardGlobally={false}` + iframe context keeps shortcuts scoped; Open Question 2 (focus on mount). |

## Sources

### Primary (HIGH confidence)
- Context7 `/websites/wxt_dev_guide` — `createIframeUi` (page/position/anchor/onMount), `web_accessible_resources` manifest shape, content-script UI API renames (`position`, `onMount`), assets via `browser.runtime.getURL()`, `action: {}` manifest.
- Context7 `/excalidraw/excalidraw` (indexed v0.18.0) — Excalidraw props table (`handleKeyboardGlobally` default `false`, `UIOptions`, `detectScroll`, `initialData`), self-hosting fonts (`EXCALIDRAW_ASSET_PATH`, copy `dist/prod/fonts`).
- Context7 `/wxt-dev/examples` — `wxt@latest init` flow + React template (Bun analog: `bunx wxt@latest init`).
- npm registry (`registry.npmjs.org` / `api.npmjs.org`) — verified versions wxt 0.20.27 (2026-06-23), `@excalidraw/excalidraw` 0.18.1 + peer range `^17.0.2 || ^18.2.0 || ^19.0.0`, react/react-dom 19.2.7, `@types/chrome` 0.2.0; downloads/age for legitimacy audit.
- `CLAUDE.md` (project) — locked stack, the iframe-not-Shadow-DOM Critical Decision, "What NOT to Use", excalidraw#7322.

### Secondary (MEDIUM confidence)
- WebFetch wxt.dev/guide/essentials/config/manifest — `commands`/`suggested_key`, `action: {}`, `web_accessible_resources` with `matches`.
- WebSearch (usamaejaz.com, MDN frame-ancestors/X-Frame-Options, content-security-policy.com, w3c/webextensions#483) — host framing headers do not govern extension-served WAR iframes; CSP applies in the extension context. Cross-verified across multiple sources; flagged A3 for empirical confirmation in the spike.

### Tertiary (LOW confidence)
- developer.chrome.com web_accessible_resources `use_dynamic_url` semantics (page did not directly confirm framing behavior — drove Pitfall 2 and A3's "verify empirically" note).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — versions + peer range verified against npm this session; stack pre-locked.
- Integration mechanics (createIframeUi, createRoot, asset path, toggle): HIGH — from WXT + Excalidraw official docs via Context7.
- Strict-CSP/framing isolation (A3): MEDIUM — strong multi-source support + extension security model, flagged for empirical spike verification (this IS the de-risk).
- Pitfalls: HIGH — derived from official docs + STATE.md-called-out risks.

**Research date:** 2026-06-25
**Valid until:** ~2026-07-25 (stable libs; re-verify if WXT or Excalidraw minor bumps before planning).

## RESEARCH COMPLETE

**Phase:** 1 - Excalidraw Overlay Foundation
**Confidence:** HIGH (integration mechanics); MEDIUM on the one claim the spike exists to prove (strict-CSP iframe isolation — A3)

### Key Findings
- **Iframe wins the isolation fight by construction:** a content-script-injected `chrome-extension://` WAR iframe runs in the extension's context; host `frame-ancestors`/`X-Frame-Options` don't apply — this is why it survives GitHub where Shadow DOM (excalidraw#7322) fails. The spike must *demonstrate* this online + offline (A3).
- **Concrete API surface is settled:** `createIframeUi(ctx, { page, position:'overlay', anchor, onMount })` → full-page fixed transparent iframe; `createRoot` mounts `<Excalidraw>` in the iframe's own document; the entire toolset is Excalidraw default UI (no extra props).
- **Shortcut scoping is free:** keep `handleKeyboardGlobally={false}` (default) + iframe browsing-context isolation → Excalidraw hotkeys/undo/delete never leak to the host.
- **Offline/CSP fonts:** copy `node_modules/@excalidraw/excalidraw/dist/prod/fonts` → WXT `public/`, set `window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')` before first render; declare font globs as `web_accessible_resources`. Verify URLs in Network tab.
- **Toggle:** background `action.onClicked` + `chrome.commands` ('toggle-overlay', `Ctrl+Shift+Y`) → `tabs.sendMessage` → content script `ui.mount()`/`ui.remove()`. No popup in Phase 1 (or `onClicked` won't fire). Off by default.
- **Scope boundaries flagged:** no Dexie/persistence (Phase 2), no scroll-anchoring or browse/annotate pointer-events mode (Phase 3), no badge/popup/clear-all (Phase 4).

### File Created
`/Users/kalebnim/Documents/GitHub/overlay-notes/.planning/phases/01-excalidraw-overlay-foundation/01-RESEARCH.md`

### Confidence Assessment
| Area | Level | Reason |
|------|-------|--------|
| Standard Stack | HIGH | Versions + peer range verified on npm; pre-locked in CLAUDE.md. |
| Architecture / integration mechanics | HIGH | WXT + Excalidraw official docs via Context7. |
| Strict-CSP iframe isolation (the de-risk) | MEDIUM | Strong multi-source + security-model support; flagged A3 for empirical spike verification. |
| Pitfalls | HIGH | Official docs + STATE.md-identified risks. |

### Open Questions
1. Exact font sub-path / `EXCALIDRAW_ASSET_PATH` value for 0.18.1 — verify font requests are `chrome-extension://` 200s (online + offline).
2. Whether to programmatically focus the iframe on mount so the first keystroke reaches Excalidraw.

### Ready for Planning
Research complete. The planner can write executable tasks: scaffold WXT → wire manifest (action/commands/WAR) → content script `createIframeUi` overlay → iframe `createRoot` `<Excalidraw>` → self-host fonts + asset path → toggle plumbing → verification matrix (blog + GitHub, online + offline, z-index/sticky-nav, shortcut scoping).
