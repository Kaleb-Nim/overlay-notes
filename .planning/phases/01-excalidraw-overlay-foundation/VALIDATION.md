# Phase 01 — Excalidraw Overlay Foundation: Validation Record

> Empirical validation of the iframe-overlay architecture (CLAUDE.md "Critical Decision":
> iframe over Shadow DOM) against the real web. Settles RESEARCH **Assumption A3** — the single
> MEDIUM-confidence claim that a `chrome-extension://` web-accessible-resource iframe is NOT
> blocked by a strict-CSP host's `frame-ancestors` / `X-Frame-Options`.
>
> Closes **OVL-02**; confirms **OVL-01 / SKETCH-01 / SKETCH-02** under adversarial host conditions.

---

## Build & Config Assertions (Task 1 — automated, complete)

Static, pre-flight confirmation of the no-remote-code / self-hosted posture, run on a clean
`bun run build`. These prove the offline-readiness and CSP posture **before** the manual matrix.

| # | Assertion | Result | Evidence |
|---|-----------|--------|----------|
| (0) | `bun run build` exits 0 | **PASS** | `BUILD_EXIT=0`; WXT "Finished" with `.output/chrome-mv3/` populated (Σ 20.88 MB). |
| (a) | `manifest.json` present and declares `web_accessible_resources` incl. `overlay.html` + font globs | **PASS** | `.output/chrome-mv3/manifest.json` exists; WAR = `{"resources":["overlay.html","fonts/*","*.woff2"],"matches":["<all_urls>"]}`. |
| (b) | No `content_security_policy` weakening (no `'unsafe-eval'`, no remote `script-src` host) | **PASS** | Manifest has **no** `content_security_policy` key → Chrome's default MV3 extension CSP applies (`script-src 'self'; object-src 'self'`). No author override, so nothing is weakened. No `'unsafe-eval'` anywhere in `.output/`. |
| (c) | No CDN host (`esm.run` / `unpkg` / `jsdelivr` / `cdn`) or `unsafe-eval` in built output or in `entrypoints/`+`components/` | **PASS** | `grep -riE "unsafe-eval\|esm\.run\|unpkg\|jsdelivr" .output/chrome-mv3 entrypoints components` → no matches (exit 1). Broader source scan for `https?://...(cdn\|unpkg\|jsdelivr\|esm.run)` → none. |
| (d) | Excalidraw `.woff2` fonts shipped under `.output/chrome-mv3/` | **PASS** | 238 `.woff2` files across 9 families: `Assistant, Cascadia, ComicShanns, Excalifont, Liberation, Lilita, Nunito, Virgil, Xiaolai`. |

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

The built bundle references **no remote/CDN origin** and ships **all 238 Excalidraw `.woff2` fonts**
locally, resolved from the `chrome-extension://` origin via `EXCALIDRAW_ASSET_PATH`. Therefore the
overlay is statically offline-ready: with the network disabled, font and asset loading must succeed
from the extension origin and must produce **zero** failed remote requests. The OFFLINE matrix row
below is the runtime confirmation of this static conclusion.

**Build location for manual testing:** `.output/chrome-mv3/` (load unpacked at `chrome://extensions`).

---

## Validation Matrix (Task 2 — human-verify, PENDING)

> To be completed by a human loading `.output/chrome-mv3/` unpacked in Chrome and walking the
> 7-step procedure in `01-03-PLAN.md` Task 2. Record **PASS/FAIL** plus any Console/Network note
> per cell. A FAIL is filed as a gap for a follow-up plan — not silently patched here.
> The **GitHub-online** row is the A3 gate (a FAIL there is HIGH-severity and blocks phase completion).

| # | Row (site × condition) | Checks | Result | Console / Network note |
|---|------------------------|--------|--------|------------------------|
| 1 | **permissive-online** (example.com / plain blog) | Default-off on load; icon + Ctrl/Cmd+Shift+Y toggle; menu / color picker / right-click context menu render; draw pen·rect·ellipse·diamond·line·arrow·text (SKETCH-01); select/move/resize, erase/delete, stroke color+width, undo/redo (SKETCH-02); no overlay Console errors; fonts load `chrome-extension://` 200, no CDN | _PENDING_ | _—_ |
| 2 | **GitHub-online** (github.com — A3 gate) | Toggle + render + draw repeat; **iframe NOT blocked by GitHub CSP / `frame-ancestors` / `X-Frame-Options`**; **no CSP violation** in Console for the `chrome-extension://` iframe or its fonts; GitHub CSS/JS does not break Excalidraw and overlay does not break GitHub | _PENDING_ | _—_ |
| 3 | **offline** | DevTools Network → Offline, reload, toggle; overlay still renders; hand-drawn font still loads from `chrome-extension://` (NOT a system fallback); no failed/CDN font requests | _PENDING_ | _—_ |
| 4 | **z-index / sticky** (github.com header or any sticky-navbar site) | Overlay renders ABOVE sticky/fixed high-z-index host chrome; host page chrome still works after toggling off; host not visually broken | _PENDING_ | _—_ |
| 5 | **shortcut-scoping** (overlay focused) | Tool hotkeys (r/o/d/a/t), Delete, Ctrl/Cmd+Z act inside Excalidraw only; host page does NOT react (no host element deleted, no host undo, no host hotkey fired) | _PENDING_ | _—_ |

### Acceptance (per plan Task 2)

- All five rows recorded PASS/FAIL with notes.
- **GitHub-online** PASS with explicit note that no CSP/`frame-ancestors` violation blocked the
  `chrome-extension://` iframe (RESEARCH A3 empirically settled).
- **offline** PASS with a note that fonts loaded from `chrome-extension://` (no CDN / system-fallback).
- **shortcut-scoping** PASS with a note that Delete / Ctrl+Z / tool hotkeys did not affect the host page.

### Defects / gaps found

_None recorded yet — to be populated during the human-verify pass. Any FAIL is filed here as a
gap for follow-up planning (not patched in this plan)._

---

*Phase: 01-excalidraw-overlay-foundation · Plan: 03 · Build & Config Assertions complete; Validation Matrix awaiting human-verify.*
