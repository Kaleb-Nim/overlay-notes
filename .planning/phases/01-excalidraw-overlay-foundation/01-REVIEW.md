---
phase: "01"
reviewed: "2026-06-25T06:00:00Z"
depth: deep
files_reviewed: 8
files_reviewed_list:
  - entrypoints/background.ts
  - entrypoints/content.ts
  - entrypoints/overlay/main.tsx
  - entrypoints/overlay/index.html
  - components/OverlayApp.tsx
  - components/messages.ts
  - wxt.config.ts
  - package.json
findings:
  critical: 0
  warning: 3
  info: 2
  total: 5
status: issues_found
---

# Phase 01: Code Review Report

**Reviewed:** 2026-06-25T06:00:00Z
**Depth:** deep
**Files Reviewed:** 8
**Status:** issues_found

## Summary

Reviewed all eight source files introduced by phase 01 (excalidraw-overlay-foundation).
The architecture is sound: the iframe isolation model is correctly applied, the
`EXCALIDRAW_ASSET_PATH` assignment precedes every import, `createRoot` is used correctly
inside the iframe document, and the `isToggleOverlay` type guard provides proper runtime
input validation. No data-loss or authentication-bypass class bugs were found.

Three issues require attention before phase 2 builds on this foundation. Two relate to
operational correctness (an unhandled promise rejection in the service worker that fires
on every chrome:// page click, and a WAR glob entry that is dead and misleading). One is
a forward-looking security gap: the overlay iframe is embeddable by any web page, which
is harmless today but becomes a real attack surface once phase 2 adds IndexedDB
persistence to the iframe context.

---

## Warnings

### WR-01: Unhandled Promise Rejection in Service Worker on Non-Injectable Pages

**File:** `entrypoints/background.ts:13-19`

**Issue:** `browser.tabs.sendMessage` rejects with `"Could not establish connection.
Receiving end does not exist."` whenever the active tab is a page where the content
script cannot run — `chrome://`, `about:`, `chrome-extension://`, the Chrome Web Store,
or any PDF viewer. The rejection propagates through the outer `.then(...)` chain with no
`.catch()`, leaving an unhandled promise rejection in the service worker. In Chrome MV3
service workers, unhandled promise rejections are logged as errors and can, under some
Chrome versions and flag combinations, contribute to the service worker being killed
sooner than expected. More practically, every user click on the toolbar icon while on a
`chrome://` page silently fails with a console error, and there is no fallback signal
that the action was ignored.

**Fix:** Add a `.catch()` to swallow the expected "no receiving end" error while
re-throwing genuinely unexpected errors:

```typescript
function toggleActiveTab() {
  browser.tabs
    .query({ active: true, currentWindow: true })
    .then(([tab]) => {
      if (tab?.id != null) {
        return browser.tabs.sendMessage(tab.id, { type: TOGGLE_OVERLAY });
      }
    })
    .catch((err: unknown) => {
      // Expected on chrome://, about://, Web Store, PDF viewer pages where
      // the content script cannot be injected.
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('Receiving end does not exist')) {
        console.error('[overlay] unexpected sendMessage failure:', err);
      }
    });
}
```

---

### WR-02: Dead / Misleading WAR Glob `*.woff2` Does Not Cover Any Font Files

**File:** `wxt.config.ts:33`

**Issue:** The `web_accessible_resources` entry includes `'*.woff2'` as a top-level
glob. All Excalidraw font files live under `fonts/<Family>/<file>.woff2` (e.g.,
`fonts/Virgil/Virgil-Regular.woff2`). In Chrome MV3, a bare `*.woff2` pattern is
evaluated relative to the extension root and does not match files inside subdirectories
because there is no path prefix. The pattern is therefore completely dead — it matches
no file that exists in the built extension. This is misleading to future maintainers
(implies fonts are served from root), and if `fonts/*` ever stops covering the nested
paths the font loader will fail silently with no obvious WAR diagnostic.

The `fonts/*` entry, where `*` in Chrome WAR globs does match across `/` separators
(unlike content-script `matches` globs), does cover the nested font files. So font
loading is functionally correct today — but only by relying on the more permissive
`fonts/*` entry alone.

**Fix:** Remove the redundant `*.woff2` entry and replace it with an explicit recursive
pattern that communicates intent unambiguously:

```typescript
web_accessible_resources: [
  {
    // overlay.html: the iframe page loaded by createIframeUi.
    // fonts/**:     self-hosted Excalidraw fonts at fonts/<Family>/<file>.woff2
    //               resolved via EXCALIDRAW_ASSET_PATH = runtime.getURL('/').
    resources: ['overlay.html', 'fonts/**'],
    matches: ['<all_urls>'],
  },
],
```

---

### WR-03: WAR `matches: ['<all_urls>']` Allows Any Web Page to Embed `overlay.html`

**File:** `wxt.config.ts:32-35`

**Issue:** Declaring `overlay.html` as a web-accessible resource with
`matches: ['<all_urls>']` means any web page can load the extension's overlay as an
`<iframe src="chrome-extension://<id>/overlay.html">`. In phase 1 this is low-severity
(the iframe is a stateless canvas). However, phase 2 will add IndexedDB persistence
(Dexie) to this same iframe origin. At that point, a malicious page that embeds
`overlay.html` gains a fully-functional Excalidraw instance running under
`chrome-extension://<id>`, with read-write access to the same IndexedDB database where
the user's notes are stored. The threat is realistic: an attacker can exfiltrate all
saved notes by loading the extension's iframe and using `postMessage` or shared storage
to read data back.

This is architectural debt that is explicitly safe to defer to phase 2, but it must be
fixed before the persistence layer lands.

**Fix (to apply before phase 2):** Restrict WAR `matches` to the extension's own origin,
so only the content script's injected iframe (loaded from the extension origin) can load
`overlay.html` — not arbitrary web pages:

```typescript
web_accessible_resources: [
  {
    resources: ['overlay.html', 'fonts/**'],
    // Restrict to the extension's own origin.
    // The content script injects the iframe from the extension context, so
    // chrome-extension://<id>/* is the only origin that needs this resource.
    matches: [`chrome-extension://${chrome.runtime.id}/*`],
  },
],
```

Note: `chrome.runtime.id` is not available at manifest-declaration time in
`wxt.config.ts`. The standard approach is to use `use_dynamic_url: false` (the default)
and keep the extension ID stable via the `key` field in the manifest, then declare the
specific extension ID in `matches`. Alternatively, add a `frameAncestors` CSP directive
to `overlay.html`'s meta tag pointing to the extension origin — this is defense-in-depth
regardless of WAR matches:

```html
<!-- entrypoints/overlay/index.html -->
<meta http-equiv="Content-Security-Policy"
      content="frame-ancestors chrome-extension://YOUR_EXTENSION_ID; default-src 'self'; ...">
```

The correct long-term fix depends on project decisions about the extension ID; flag this
for the phase 2 planning pass.

---

## Info

### IN-01: `createRoot` Return Value Not Stored — React Root Cannot Be Unmounted

**File:** `entrypoints/overlay/main.tsx:24`

**Issue:** `createRoot(rootEl).render(<OverlayApp />)` discards the `Root` object
returned by `createRoot`. React 19 expects `root.unmount()` to be called when tearing
down a React tree. For phase 1, this is functionally harmless because `ui.remove()` in
`content.ts` destroys the entire iframe document (and therefore the underlying DOM), so
React's internal tree is garbage-collected without going through the orderly unmount
path. React may emit a dev-mode warning about this. In phase 3+ when the overlay
persists across browse-mode toggles (only `pointerEvents` changes), this pattern will
need to change regardless, but the teardown path will be different.

**Fix:** Store the root for cleanliness and future use:

```typescript
const root = createRoot(rootEl);
root.render(<OverlayApp />);
// root is available for future root.unmount() if needed
```

---

### IN-02: Optional Chaining on `rootEl.focus?.()` Is Unnecessary

**File:** `entrypoints/overlay/main.tsx:33`

**Issue:** `rootEl` is typed as `HTMLElement` (returned by `getElementById`), and
`HTMLElement` always has `.focus()`. The optional chaining `?.` implies the method might
be absent, which is not accurate for a concrete DOM element and adds noise to the
non-null check story established just above.

**Fix:**

```typescript
window.focus();
rootEl.focus();
```

---

_Reviewed: 2026-06-25T06:00:00Z_
_Reviewer: Claude (gsd-code-reviewer)_
_Depth: deep_
