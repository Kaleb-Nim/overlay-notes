---
phase: 04-v1-loop-closure-hardening
plan: 02
subsystem: discoverability-and-management-surface
tags: [badge, popup, service-worker, per-tab-state, clear-race, mv3, react]
requires:
  - "components/messages.ts: REPORT_STATE/NOTES_CHANGED/GET_TAB_STATE/TOGGLE_OVERLAY_FROM_POPUP/CLEAR_PAGE triads + TabStateView (04-01)"
  - "lib/db.ts: hasNotes(url), deleteNote(url) (04-01)"
provides:
  - "entrypoints/background.ts: SW per-tab TabState Map + proactive badge + 5-message router (content/popup origin-gated)"
  - "entrypoints/content.ts: reportState() always-on URL reporting + CLEAR_PAGE/NOTES_CHANGED relays"
  - "components/OverlayApp.tsx: NOTES_CHANGED 0<->>0 boundary emit + race-safe CLEAR_PAGE branch"
  - "entrypoints/popup/* + components/PopupApp.tsx: management popup (toggle + read-only mode + clear-with-confirm)"
  - "wxt.config.ts: action.default_popup via popup entrypoint; permissions unchanged"
affects:
  - entrypoints/background.ts
  - entrypoints/content.ts
  - components/OverlayApp.tsx
  - entrypoints/popup/index.html
  - entrypoints/popup/main.tsx
  - components/PopupApp.tsx
  - wxt.config.ts
tech-stack:
  added: []
  patterns:
    - "SW as per-tab state authority via in-memory Map<tabId, TabState> + self-heal (no storage perm, OD-3)"
    - "Proactive DB-backed badge: content REPORT_STATE -> SW hasNotes(url) -> action.setBadgeText({tabId}) (set OR clear every report)"
    - "chrome.runtime sender-origin gate: content senders carry sender.tab?.id; popup commands gate on !sender.tab"
    - "Race-safe clear: iframe-owned (clear scene + reset hash gate + cancel pending THEN delete) when live; SW direct delete when off"
    - "WXT popup entrypoint trio (index.html + main.tsx + React component) mirroring the overlay entrypoint"
key-files:
  created:
    - entrypoints/popup/index.html
    - entrypoints/popup/main.tsx
    - components/PopupApp.tsx
  modified:
    - entrypoints/background.ts
    - entrypoints/content.ts
    - components/OverlayApp.tsx
    - wxt.config.ts
decisions:
  - "OD-1: badge dot '●' + brand indigo #6741d9 (setBadgeBackgroundColor once on install)"
  - "OD-3: in-memory Map + self-heal — no chrome.storage, no `storage` permission"
  - "OD-4: TOGGLE_OVERLAY_FROM_POPUP is distinct from TOGGLE_OVERLAY so the SW audits popup origin separately"
  - "OD-5: popup mode indicator is display-only; the in-page toolbar + Alt+Shift+E remain the only mode switches"
  - "OD-6: SW is the hasNotes authority; GET_TAB_STATE does a live db read for cold-Map self-heal"
  - "Badge reflects the DB (saved notes), not overlay on/off — toggling OFF never clears the badge"
metrics:
  duration: ~6m
  completed: 2026-06-28
status: complete
requirements: [PERSIST-03, PERSIST-04]
---

# Phase 4 Plan 02: Discoverability + Management Surface Summary

Wired the whole Phase-4 UX loop onto the existing annotate/persist machinery: a proactive per-tab badge driven by a service worker that is now the per-tab state authority, a race-safe clear path, and a minimal React popup (overlay toggle + read-only mode indicator + clear-with-two-step-confirm) — all under the unchanged least-privilege `activeTab`-only manifest. No new drawing/persistence/anchoring code; this is the plumbing that makes restored notes discoverable (PERSIST-03) and per-page notes manageable (PERSIST-04).

## What Was Built

### Task 1 — Service worker per-tab authority + badge (`entrypoints/background.ts`)
Rewrote the 29-line relay-only SW into the per-tab state authority:
- `interface TabState { normalizedUrl; hasNotes; overlayOn; mode }` + module-scoped `const state = new Map<number, TabState>()` (OD-3, in-memory, no `storage` perm).
- `runtime.onInstalled` sets the brand-indigo badge background once (`#6741d9`, OD-1).
- A single async `runtime.onMessage` router dispatching on the 04-01 guards:
  - **REPORT_STATE** (content-origin, `sender.tab?.id`): live `db.notes.get(...).elementCount` → `state.set` → `setBadgeText({ tabId, text: has ? '●' : '' })` — ALWAYS set OR clear (Pitfall 5).
  - **NOTES_CHANGED** (content-origin relay): recompute the badge directly from the boolean payload.
  - **GET_TAB_STATE** (popup-origin, `!sender.tab`): resolve the active tab, reply a `TabStateView` from the Map with a live `hasNotes` re-read (Pitfall 4 cold-Map self-heal); neutral default `{ normalizedUrl: null, hasNotes: false, overlayOn: false, mode: 'annotate' }` when no URL is known. The async return is the polyfill reply path.
  - **TOGGLE_OVERLAY_FROM_POPUP** (popup-origin): `toggleActiveTab()` + best-effort `overlayOn` flip (OD-4).
  - **CLEAR_PAGE** (popup-origin, `!sender.tab` gated per T-04-02): route to the live iframe (`tabs.sendMessage(tabId, CLEAR_PAGE)`) when `overlayOn`, else `deleteNote(url)` directly; then clear the badge.
- `tabs.onActivated` re-asserts the badge from the cached Map (no DB hit); `tabs.onRemoved` deletes the entry.
- Removed the dead `action.onClicked` listener (a popup suppresses it, Pitfall 1) and refreshed the head comment; kept `commands.onCommand` as the direct keyboard toggle path. No new permission.

### Task 2 — Content always-on reporting + relays; iframe boundary + clear (`entrypoints/content.ts`, `components/OverlayApp.tsx`)
- **content.ts:** added `reportState()` (posts `REPORT_STATE` over `browser.runtime`, `overlayOn: ui != null`, `mode`). Installed an **always-on** `onRouteChange(reportState)` in `main()` (independent of the overlay lifecycle — the badge driver even when the overlay is off), plus a `reportState()` on inject. Appended `reportState()` to `setMode()` (the single mode choke point) and to **both** `toggle()` branches. Added the SW→iframe `CLEAR_PAGE` relay targeting **only** `currentIframe` (never the mode-only toolbar iframe), and the iframe→SW `NOTES_CHANGED` relay inside the unified `onIframeMessage` listener, gated by `event.source === currentIframe?.contentWindow`.
- **OverlayApp.tsx:** added `hadNotesRef`; in `writePendingSave` posts `NOTES_CHANGED` to the parent only on the notes `0<->>0` boundary (independent of the CR-02 transaction, count read synchronously). Added an `isClearPage` branch (after SCROLL_SYNC, before the `isUrlPush` early-return) implementing the race-safe order: clear scene (`CaptureUpdateAction.NEVER`) → reset `lastHashRef` → drop `pendingSceneRef` + cancel `saveTimerRef` → delete the record → reset `hadNotesRef` → post `NOTES_CHANGED false`.

### Task 3 — WXT popup entrypoint + React popup (`entrypoints/popup/*`, `components/PopupApp.tsx`, `wxt.config.ts`)
- `entrypoints/popup/index.html` (260px panel, system font) + `main.tsx` (createRoot mount, no Excalidraw bits) mirror the overlay entrypoint and make WXT auto-inject `action.default_popup`.
- `components/PopupApp.tsx`: single function component using the `browser.*` polyfill; once-only `GET_TAB_STATE` query (`alive`-guarded); overlay toggle (`TOGGLE_OVERLAY_FROM_POPUP`, optimistic local flip); display-only mode indicator (OD-5, defaults to "Annotate"); inline two-step Confirm/Cancel clear (never `window.confirm`) with the clear button `disabled` when `!hasNotes`. Loading line while `st === null`.
- `wxt.config.ts`: refreshed the stale `action` comment; kept `action: {}`, `permissions: ['activeTab']`, and the exact WAR list (`overlay.html`, `toolbar.html`, `fonts/*`, `*.woff2`) — `popup.html` deliberately NOT added to the WAR list.

## Verification
- `bun run compile` (`tsc --noEmit`) exits **0** after each of the three tasks.
- `bun run build` regenerates `.output/chrome-mv3/manifest.json` successfully.
- Manifest assertion passes: `action.default_popup === 'popup.html'`, `permissions === ["activeTab"]` (no tabs/host/webNavigation/storage), `toolbar.html` present in `web_accessible_resources`, `popup.html` absent from it.
- One-time worktree bootstrap: `bun install` (ran `wxt prepare` + copy-fonts via postinstall) to populate the gitignored `node_modules`/`.wxt` in this fresh worktree — environment setup, not a code change.

## Deviations from Plan
None — the plan executed exactly as written. (Environmental: `bun install` was required to bootstrap the fresh worktree's `node_modules` + `.wxt` generated types before `bun run compile`/`build` could run; no source impact, both gitignored.)

## Threat Surface
No new security-relevant surface beyond the plan's `<threat_model>`: no new permissions (manifest stays `["activeTab"]`), no new network endpoints, the popup is an extension-origin document unreachable from host JS, and CLEAR_PAGE is popup-origin-gated (`!sender.tab`) with the iframe-owned race-safe delete (T-04-02/T-04-05). No threat flags.

## Known Stubs
None — every control is wired to live data: the badge reads the DB via `hasNotes`, the popup renders the SW's per-tab `TabStateView`, and clear deletes the real record.

## Commits
- `35ddda9`: feat(04-02): SW becomes per-tab authority + drives the badge
- `f3f2678`: feat(04-02): content always-on URL reporting + relays; iframe NOTES_CHANGED + race-safe CLEAR_PAGE
- `92e2d9f`: feat(04-02): add WXT popup entrypoint + React popup (toggle, mode readout, clear-with-confirm)

## Self-Check: PASSED
- Created files present: entrypoints/popup/index.html, entrypoints/popup/main.tsx, components/PopupApp.tsx.
- Modified files present: entrypoints/background.ts, entrypoints/content.ts, components/OverlayApp.tsx, wxt.config.ts.
- Commits verified in git log: 35ddda9, f3f2678, 92e2d9f.
- `bun run compile` exits 0; `bun run build` + manifest assertion pass.
