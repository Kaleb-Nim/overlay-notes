# Phase 01 — Excalidraw Overlay Foundation: Validation Record

> Empirical validation of the iframe-overlay architecture (CLAUDE.md "Critical Decision":
> iframe over Shadow DOM) against the real web. Settles RESEARCH **Assumption A3** — the single
> MEDIUM-confidence claim that a `chrome-extension://` web-accessible-resource iframe is NOT
> blocked by a strict-CSP host's `frame-ancestors` / `X-Frame-Options`.
>
> Closes **OVL-02**; confirms **OVL-01 / SKETCH-01 / SKETCH-02** under adversarial host conditions.

**Status: ALL ROWS PASS — A3 empirically settled, no HIGH-severity blocker. Phase architecture confirmed.**

---

## Build & Config Assertions (Task 1 — automated, complete)

Static, pre-flight confirmation of the no-remote-code / self-hosted posture, run on a clean
`bun run build`. These prove the offline-readiness and CSP posture **before** the manual matrix.

| # | Assertion | Result | Evidence |
|---|-----------|--------|----------|
| (0) | `bun run build` exits 0 | **PASS** | `BUILD_EXIT=0`; WXT "Finished" with `.output/chrome-mv3/` populated (Σ ≈ 20.9 MB). |
| (a) | `manifest.json` present and declares `web_accessible_resources` incl. `overlay.html` + font globs | **PASS** | `.output/chrome-mv3/manifest.json` exists; WAR = `{"resources":["overlay.html","fonts/*","*.woff2"],"matches":["<all_urls>"]}`. |
| (b) | No `content_security_policy` weakening (no `'unsafe-eval'`, no remote `script-src` host) | **PASS** | Manifest has **no** `content_security_policy` key → Chrome's default MV3 extension CSP applies (`script-src 'self'; object-src 'self'`). No author override, so nothing is weakened. No `'unsafe-eval'` anywhere in `.output/`. |
| (c) | No CDN host (`esm.run` / `unpkg` / `jsdelivr` / `cdn`) or `unsafe-eval` in built output or in `entrypoints/`+`components/` | **PASS** | `grep -riE "unsafe-eval\|esm\.run\|unpkg\|jsdelivr" .output/chrome-mv3 entrypoints components` → no matches (exit 1). Broader source scan for `https?://...(cdn\|unpkg\|jsdelivr\|esm.run)` → none. |
| (d) | Excalidraw `.woff2` fonts shipped under `.output/chrome-mv3/` | **PASS** | 234 `.woff2` files emitted under `.output/chrome-mv3/fonts/` across 9 families: `Assistant, Cascadia, ComicShanns, Excalifont, Liberation, Lilita, Nunito, Virgil, Xiaolai`. |

### Recorded manifest facts

- **Built manifest CSP string:** *(none — no `content_security_policy` key emitted)*. WXT/Chrome
  default MV3 extension CSP governs the extension pages, i.e. effectively
  `script-src 'self'; object-src 'self'`. This is the **strict** default; the build does not relax it.
- **`web_accessible_resources`:** `["overlay.html", "fonts/*", "*.woff2"]` matched against `<all_urls>`,
  stable origin (no `use_dynamic_url`).
- **Asset path wiring:** `entrypoints/overlay/main.tsx` sets
  `window.EXCALIDRAW_ASSET_PATH = browser.runtime.getURL('/')` before any Excalidraw import, so
  fonts resolve from `chrome-extension://<id>/fonts/...`.

### Offline-readiness conclusion (static)

The built bundle references **no remote/CDN origin** and ships all Excalidraw `.woff2` fonts
locally, resolved from the `chrome-extension://` origin via `EXCALIDRAW_ASSET_PATH`. Therefore the
overlay is statically offline-ready. The OFFLINE matrix row below is the runtime confirmation.

**Build location for testing:** `.output/chrome-mv3/` (load unpacked at `chrome://extensions`).

---

## Validation Matrix (Task 2 — complete)

### How this matrix was produced

Run automatically via the project-local **`chrome-extension-dev`** skill — a Playwright harness
(bundled Chromium, **headed**, project-mandated; no browser MCP server, no CDN) that loads the
unpacked build, reaches the background service worker to replicate the icon-click toggle
(`chrome.tabs.sendMessage(activeTab, { type: 'TOGGLE_OVERLAY' })`), and asserts each row against the
real DOM / network / console. One fresh extension context per scenario.

- **Reproduce:** `bun run build && bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh "$(pwd)/.output/chrome-mv3"`
- **Extension id (unpacked test profile):** `lomljflijhfjengbkgemfbfipkcbbpfd` (a fresh install gets a different id; the assertions are id-agnostic).
- **Sites:** `https://example.com` (permissive), `https://github.com` (strict-CSP / sticky header).

| # | Row (site × condition) | Result | Evidence (automated) |
|---|------------------------|--------|----------------------|
| 1 | **permissive-online** (example.com) | **PASS** | Default-off on load (no overlay iframe pre-toggle); toggle-on injects `iframe[src*=overlay.html]`, `.excalidraw` + `<canvas>` mount, **Excalifont** loads; toggle-off removes it. **0 console errors, 0 CSP violations.** 4 overlay `woff2` all `chrome-extension://…` @ 200; **0 overlay CDN hits.** |
| 2 | **GitHub-online** (github.com — **A3 gate**) | **PASS** | The `chrome-extension://` overlay iframe **loads and Excalidraw mounts on GitHub** — NOT blocked by GitHub's CSP / `frame-ancestors` / `X-Frame-Options`. **0 CSP violations, 0 console errors** for the overlay. Overlay fonts served from `chrome-extension://`. (GitHub's own `MonaSans` woff2 from `githubassets.com` and an aborted homepage `.mp4` are host-page assets, not overlay defects.) **RESEARCH A3 empirically settled.** |
| 3 | **offline** | **PASS** | With the network forced offline (no reload), toggling the overlay cold-loads **13 `chrome-extension://` assets @ 200** (`overlay.html`, JS chunks, CSS, fonts); Excalidraw mounts, **Excalifont loads**; 4 `woff2` all `chrome-extension://`; **0 failed external requests, no CDN / system-fallback.** |
| 4 | **z-index / sticky** | **PASS** | On both example.com and github.com (sticky header), overlay iframe computed `z-index = 2147483647` and `document.elementFromPoint(center)` resolves to the overlay `IFRAME` (topmost above host chrome); host chrome still works after toggle-off. |
| 5 | **shortcut-scoping** (overlay focused) | **PASS** | With the overlay focused, pressing `r o d a t Delete Ctrl+Z`: the **host window received ZERO keydowns** (`hostKeyLeak=false`), a host sentinel element **survived `Delete` intact**, and **all keys were captured by the overlay iframe document** — keys are fully scoped to the overlay (`handleKeyboardGlobally={false}` + separate `chrome-extension://` browsing context). |

### Acceptance (per plan Task 2) — met

- ✅ All five rows recorded **PASS** with notes.
- ✅ **GitHub-online** PASS with explicit note that **no CSP / `frame-ancestors` violation blocked the
  `chrome-extension://` iframe** (RESEARCH A3 empirically settled).
- ✅ **offline** PASS with note that assets/fonts loaded from `chrome-extension://` (no CDN / system-fallback).
- ✅ **shortcut-scoping** PASS with note that Delete / Ctrl+Z / tool hotkeys did not affect the host page.

### Notes & residual (non-blocking)

- **Visual fidelity** ("renders correctly" / hand-drawn aesthetic / "font is not a system fallback") is
  asserted via DOM-mount + `document.fonts.load('20px "Excalifont"')` success + `chrome-extension://`
  request origin, not pixel comparison. A human glance remains the gold standard for purely visual
  regressions — recommended as a quick spot-check before shipping a release build, but not required to
  pass this de-risk spike.
- **Excalidraw active-tool reflection** after a hotkey was not asserted (the 0.18 toolbar `aria-pressed`
  selector wasn't matched); irrelevant to the scoping claim, since the keys provably reached the iframe
  and not the host.

### Defects / gaps found

**None.** All rows pass; A3 holds. No gap-closure plan required.

---

*Phase: 01-excalidraw-overlay-foundation · Plan: 03 · Build & Config Assertions + Validation Matrix complete (all PASS).*
