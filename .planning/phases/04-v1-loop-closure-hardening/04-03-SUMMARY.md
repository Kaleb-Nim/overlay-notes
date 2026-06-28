---
phase: 04-v1-loop-closure-hardening
plan: 03
subsystem: validation-harness
tags: [playwright, mv3, badge, popup, clear-race, loop, real-sites, persist-03, persist-04]
requires:
  - "entrypoints/background.ts: per-tab badge + GET_TAB_STATE/CLEAR_PAGE router (04-02)"
  - "components/PopupApp.tsx: toggle + read-only mode indicator + two-step clear (04-02)"
  - ".claude/skills/chrome-extension-dev/scripts/persist-validate.cjs: harness skeleton mirrored"
provides:
  - ".claude/skills/chrome-extension-dev/scripts/loop-validate.cjs: real-site loop + badge + popup + clear-race Playwright harness"
affects:
  - .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs
tech-stack:
  added: []
  patterns:
    - "Real-site Playwright matrix (arxiv/mdn/wikipedia/notion/github) — no ctx.route stub; unreachable sites SKIPPED not FAIL"
    - "chrome.action.getBadgeText({ tabId }) in sw.evaluate as the per-tab badge observation (PERSIST-03 proof)"
    - "popup.html opened as a page to assert rendered controls + the two-step Confirm/Cancel (PERSIST-04 proof)"
    - "CLEAR_PAGE sent from sw.evaluate passes the !sender.tab popup-origin gate -> routes to active tab"
    - "Double-wait (> DEBOUNCE_MS + 700, twice) clear-race assertion: record stays deleted, badge stays empty"
    - "Per-tab active-tab juggling (bringToFront + popup.reload) to exercise both Clear disabled/enabled states deterministically"
key-files:
  created:
    - .claude/skills/chrome-extension-dev/scripts/loop-validate.cjs
  modified: []
decisions:
  - "Key derived from the page's ACTUAL location.href post-navigation (robust to real-site redirects), normalized with a port of lib/normalizeUrl.ts"
  - "LOOP clear driven via clearViaSw (CLEAR_PAGE from the SW) with overlay ON so the race-safe iframe-owned delete path (Pitfall 3) is exercised, not the overlay-off SW delete"
  - "Notion SPA re-key driven via history.pushState A->B->A (same monkeypatch a real in-app nav fires) instead of brittle host-DOM nav clicks"
  - "Wikipedia stress = section-anchor hash nav (hash is dropped by normalizeUrl -> same key -> badge must persist, Pitfall 5)"
  - "Popup row run on the GitHub (strict-CSP) context so the popup is also proven under CSP (T-04-04)"
  - "Watchdog sized by mode: 600s for `all`, 200s single-site; per-step withTimeout so no real-site hang blocks the process"
metrics:
  duration: ~12m
  completed: 2026-06-28
status: complete
requirements: [PERSIST-03, PERSIST-04]
---

# Phase 4 Plan 03: Real-Site Loop + Badge Validation Harness Summary

Built `loop-validate.cjs` — a new headed-Chromium Playwright harness (mirroring `persist-validate.cjs`) that drives the full annotate->save->close->reopen->restore loop on five real study sites (arXiv, MDN, Wikipedia, Notion, GitHub) and asserts the Phase-4 badge appear/disappear behavior, the popup render/toggle/two-step-clear controls, and the overlay-ON clear-all autosave race. This is the executable proof of criterion 4 plus the A1 (`getBadgeText` per tab) and A3 (shared extension-origin DB) research flags that only a real browser can close.

## What Was Built

### Task 1 — Harness skeleton + primitives (`17f27b2`)
Copied the `persist-validate.cjs` skeleton verbatim where the plan specified: the portable `loadChromium()` resolver, `launch()` (persistent context, `headless:false`, the `--disable-extensions-except`/`--load-extension` args, `serviceWorkers()[0]`/`waitForEvent('serviceworker')` acquisition, `results.__meta.extId` from the SW url host), the `<RESULT_JSON>` emit, the watchdog + `withTimeout` + `sleep`, the `toggle`/`overlayOn`/`overlayOff`/`overlayFrame`, `drawRectangle`, and `readExtDbRecord` (read from INSIDE the overlay.html iframe). Kept `DEBOUNCE_MS = 600`, `OVERLAY_SEL = iframe[src*="overlay.html"]`, `MOUNT_SEL = .excalidraw`, `DB_NAME = overlay-notes`, `STORE = notes`. Added on top:
- **`readBadge(sw, tabId)`** — `chrome.action.getBadgeText({ tabId })` in `sw.evaluate` (resolves the active tab when no id passed). The only way to OBSERVE the per-tab badge (PERSIST-03).
- **`openPopup(ctx, extId)`** — opens `chrome-extension://<extId>/popup.html` as a page so Playwright reads the rendered popup DOM (popup.html is a directly-navigable extension page; no WAR needed).
- **`clearViaSw(sw)`** — sends `CLEAR_PAGE` from `sw.evaluate` (carries no `sender.tab` -> passes the popup-origin `!sender.tab` gate -> SW routes to the active tab).
- **`activeTabId(sw)`**, the 5-site `SITES` map, a `normalizeKey()` port of `lib/normalizeUrl.ts`, and a `<site>` argv with an `all` mode.

OVERLAY_SEL stays pinned to `overlay.html` (the DB-owning iframe) per the Phase-3 gap-closure note — the loop/DB/badge assertions never target the always-interactive `toolbar.html` iframe; the mode indicator is asserted on the popup surface instead.

### Task 2 — Per-site loop + badge + popup + clear-race assertions (`ff66c82`)
- **`runSiteLoop(env, siteName, siteUrl)`** records one `results.<site>` row:
  - **LOOP save:** goto -> `overlayOn` -> `drawRectangle` -> wait `> DEBOUNCE_MS + 700` -> `readExtDbRecord` (found, count >= 1) AND `readBadge` == `●`.
  - **LOOP restore:** reload -> `overlayOn` -> `readExtDbRecord` restores the same element count AND `readBadge` still `●`.
  - **Site-specific stress:** Wikipedia = section-anchor hash nav (hash dropped by normalize -> same key -> badge persists, Pitfall 5); Notion = `history.pushState` A->B->A (badge clears on the un-noted B, returns + record restores on A — trigger 5 SPA re-key); GitHub = strict-CSP (no CSP violation in the host console — T-04-04).
  - **CLEAR + clear-race:** overlay-ON `clearViaSw` -> wait -> record DELETED + badge empty -> a SECOND `> DEBOUNCE_MS + 700` wait re-checks it STAYS deleted and the badge STAYS empty (Pitfall 3 / T-04-05).
  - The key is derived from the page's ACTUAL `location.href` after navigation (robust to real-site redirects). Unreachable sites are marked `SKIPPED` with the captured network error — never `FAIL`.
- **`popupAssertions(env, siteName)`** (run on GitHub for CSP coverage) records `results.popup`: toggle control present; mode indicator text present (`Mode` + `Annotate`/`Browse`); Clear DISABLED when the active tab has no notes (fresh popup -> neutral GET_TAB_STATE default); Clear ENABLED after a draw (bringToFront the noted site tab + popup.reload so GET_TAB_STATE resolves the noted active tab); the two-step Confirm/Cancel appears on click (no one-click delete); Cancel restores the single Clear button and leaves the record intact.
- **`run()`** drives a single named site or `all` sequentially, surfaces the first reachable site's overlay-ON clear as the dedicated `results.clearRace` row, then runs the popup row once. Emits `<RESULT_JSON>` + the matrix (per-site rows + popup + clearRace) and `process.exit(0)`.

## Verification

- `node -c loop-validate.cjs` reports no syntax error (run after each task).
- Task 1 gate: `node -c … && grep -q getBadgeText … && grep -q popup.html …` -> `HARNESS_OK`.
- Task 2 gate: syntax OK + all required symbols present (`loadChromium`, `launch`, `toggle`, `overlayOn`, `drawRectangle`, `readExtDbRecord`, `getBadgeText`, `popup.html`, `runSiteLoop`, `popupAssertions`, `clearViaSw`, `results.clearRace`, `RESULT_JSON`, `process.exit(0)`).
- The file is CommonJS (`require`, `.cjs`, no `import`), 559 lines.

**Deferred to the end-of-phase human-verify gate (NOT run by this executor):** the full headed `bun run build && node loop-validate.cjs "$(pwd)/.output/chrome-mv3" github` (and the `all` matrix). Per the plan's worktree execution guidance, the harness requires a headed browser + a loaded unpacked extension + real network to 5 sites — that end-to-end run is the human-verify gate, and `node --check` is the sanctioned executor self-check. This fresh worktree also has no `node_modules`/`.output` (both gitignored); a `bun install` + `bun run build` precedes the headed run.

## Human-Verify Checklist (end-of-phase — PENDING)

Run by a human after merge: `bun run build`, load `.output/chrome-mv3` unpacked, and on 2-3 real sites (arXiv abstract, MDN article, GitHub repo) confirm by eye:
1. No notes -> toolbar icon shows NO badge; popup Clear button disabled.
2. Toggle overlay on, draw -> the toolbar badge dot appears within ~1s.
3. Popup shows the toggle, the read-only mode indicator (Annotate/Browse), and an enabled Clear button.
4. Clear -> Confirm/Cancel two-step (no one-click); Cancel keeps notes; Confirm deletes them and the badge disappears and does NOT return after a few seconds.
5. Full reload -> overlay OFF by default (OD-2) but the badge still shows for a noted page; re-summon -> notes restore in place.

Record pass/issues here when run.

## Deviations from Plan

None affecting code. Two execution-environment notes:
1. **[Rule 3 - environment]** The full headed harness run in the plan's Task-2 `<automated>` verify (`bun run build && node … github`) was NOT executed in this parallel worktree — it requires a headed browser, a built+loaded unpacked extension, and live network to five sites. Per the explicit worktree execution guidance, that end-to-end run is the human-verify gate and `node --check` is the sufficient executor self-check. The harness is the deliverable; its green matrix is captured at the human-verify gate.
2. **Notion SPA stress** is driven via `history.pushState` (the same history monkeypatch a real in-app Notion nav triggers) rather than clicking Notion's host-DOM nav controls — host DOM is unstable/rate-limited and the plan mandates asserting only against extension-owned surfaces. The re-key proof is identical.

## Known Stubs

None — the harness is fully implemented (all five site loops, the badge reads, the popup DOM assertions, and the double-wait clear-race are wired to real Playwright/SW/iframe/DB observations). The only un-exercised path is the live headed run, which is intentionally the human-verify gate, not a stub.

## Threat Surface

No new production attack surface — this plan adds test tooling only (a `.cjs` harness under `.claude/skills/`). It VERIFIES the Wave-2 mitigations on real sites: T-04-01 (badge reflects only the active tab's own DB record via `getBadgeText` per tabId across 5 sites), T-04-04 (GitHub popup renders + clears with no CSP violations), T-04-05 (the double-wait clear-race row proves a cleared record stays deleted). No package installs (T-04-SC accept). No threat flags.

## Commits
- `17f27b2`: feat(04-03): add loop-validate.cjs skeleton — real-site matrix + badge/popup/clear primitives
- `ff66c82`: feat(04-03): implement per-site loop + badge + popup + clear-race assertions

## Self-Check: PASSED
- Created file present: `.claude/skills/chrome-extension-dev/scripts/loop-validate.cjs` (559 lines, CommonJS, `node -c` clean).
- Commits verified in git log: `17f27b2`, `ff66c82`.
- All required harness symbols + the `getBadgeText` / `popup.html` / `clearViaSw` / `results.clearRace` markers present.
