---
name: chrome-extension-dev
description: >-
  Load and validate an unpacked Chrome MV3 extension in a real (headed) Chromium via
  Playwright. Use when testing this project's overlay extension end-to-end — toggling the
  overlay, and asserting cross-site rendering, strict-CSP (GitHub) isolation, offline
  self-hosted-font loading, z-index/topmost stacking, and keyboard-shortcut scoping.
  Triggers: "test the extension", "run the validation matrix", "validate the overlay",
  "does it work on GitHub / offline", "load the unpacked extension".
---

# chrome-extension-dev

Drives the built MV3 extension (`.output/chrome-mv3/`) in a headed Chromium with Playwright
and asserts the Phase-01 validation matrix automatically. Built because no off-the-shelf skill
loads an unpacked MV3 extension; this one does, using the project-mandated Playwright CLI/SDK
with the bundled Chromium (no browser MCP server, no CDN).

## Prerequisites

- A production build exists: `bun run build` → `.output/chrome-mv3/manifest.json`.
- Playwright + a Chromium build are available. Resolution order (no install needed if any exists):
  `PLAYWRIGHT_PATH` env → project `node_modules/playwright` → `~/.claude/node_modules/playwright` → global.
  If missing: `bunx playwright install chromium`.

## Run the full matrix (recommended)

```bash
bun run build                                   # produce .output/chrome-mv3
bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh "$(pwd)/.output/chrome-mv3"
```

`run-matrix.sh` runs **one scenario per process** (sequential headed Chromium launches in a single
process are slow/flaky), then prints a combined PASS/FAIL matrix. Scenarios: `permissive` (example.com),
`github` (strict-CSP A3 gate), `offline`, `shortcut`. The `z-index/sticky` verdict is derived from the
permissive + github rows.

## Run one scenario

```bash
node .claude/skills/chrome-extension-dev/scripts/overlay-validate.cjs "$(pwd)/.output/chrome-mv3" github
# scenarios: permissive | github | offline | shortcut | all
# aggregate prior runs:  overlay-validate.cjs --report <dir-of-*.json>
```

Each run prints a `<RESULT_JSON>…</RESULT_JSON>` block with per-row evidence (overlay appeared,
Excalidraw mounted, fonts loaded + their origin, z-index, console errors, CSP violations, host
key-leak, etc.).

## How it drives the overlay

- Launches `chromium.launchPersistentContext(..., args:['--load-extension=<ext>', '--disable-extensions-except=<ext>'])`
  (extensions require a persistent context; plain headed is most reliable for MV3 service workers).
- Reaches the background **service worker** to replicate the icon-click path:
  `chrome.tabs.sendMessage(activeTabId, { type: 'TOGGLE_OVERLAY' })`.
- Asserts against `iframe[src*="overlay.html"]` and the `.excalidraw` mount inside its content frame.
- **Offline** is tested by going offline *without* reloading (a reload breaks the host page and the
  content script can't inject on a Chrome error page) — proving the overlay's `chrome-extension://`
  assets cold-load with zero network.

## Adapting to another overlay extension

Edit the constants at the top of `scripts/overlay-validate.cjs`: `TOGGLE_MSG`, `OVERLAY_SEL`,
`MOUNT_SEL`, `FONT_FAMILIES`. Everything else is generic.

## Caveats

- Headed Chromium needs a window server (fine on macOS desktop; in a headless CI sandbox you may
  need `xvfb` or a non-extension test path).
- Pixel-level "renders correctly" / "font is not a system fallback" judgments are approximated
  (font `document.fonts.load()` + request-origin checks); a human glance is still the gold standard
  for purely visual regressions.
