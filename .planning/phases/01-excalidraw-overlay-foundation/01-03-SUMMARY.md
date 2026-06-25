---
phase: 01-excalidraw-overlay-foundation
plan: 03
subsystem: testing
tags: [validation, playwright, chrome-extension, mv3, csp, frame-ancestors, offline, self-hosted-fonts, z-index, keyboard-scoping, de-risk-spike]

# Dependency graph
requires:
  - "01-01: toggleable transparent chrome-extension:// WAR iframe (overlay.html) injected via createIframeUi"
  - "01-02: Excalidraw 0.18.1 mounted in the overlay iframe with self-hosted fonts (EXCALIDRAW_ASSET_PATH = runtime.getURL('/'))"
provides:
  - "VALIDATION.md — empirical cross-site/CSP/offline/z-index/shortcut matrix, ALL ROWS PASS; RESEARCH Assumption A3 settled"
  - ".claude/skills/chrome-extension-dev — reusable Playwright harness that loads the unpacked MV3 build and runs the overlay validation matrix (one scenario per process)"
affects: [phase-02-persistence, phase-03-anchoring-and-mode]

# Tech tracking
tech-stack:
  added:
    - "playwright (dev/validation only — bundled Chromium, not a runtime dependency; resolved from ~/.claude or PLAYWRIGHT_PATH, not added to package.json)"
  patterns:
    - "validate an unpacked MV3 extension with Playwright launchPersistentContext + --load-extension; drive the overlay by replicating the icon-click path from the background service worker (chrome.tabs.sendMessage(activeTab, {type:'TOGGLE_OVERLAY'}))"
    - "test 'offline' by going offline WITHOUT reload (a reload breaks the host page; the content script can't inject on a Chrome error page) — proves chrome-extension:// assets cold-load with zero network"
    - "run one scenario per node process (sequential headed Chromium launches in a single process are slow/flaky); aggregate per-scenario JSON into a matrix"

key-files:
  created:
    - .claude/skills/chrome-extension-dev/SKILL.md
    - .claude/skills/chrome-extension-dev/scripts/overlay-validate.cjs
    - .claude/skills/chrome-extension-dev/scripts/run-matrix.sh
  modified:
    - .planning/phases/01-excalidraw-overlay-foundation/VALIDATION.md

key-decisions:
  - "Automated the human-verify checkpoint with a purpose-built Playwright skill (user-directed) instead of manual Chrome testing — no off-the-shelf skill loads an unpacked MV3 extension; project CLAUDE.md mandates the Playwright CLI/bundled Chromium"
  - "Headed Chromium (not --headless=new): most reliable for MV3 service-worker registration in this environment (feasibility-probed first)"
  - "Visual fidelity asserted via DOM-mount + document.fonts.load() + chrome-extension:// request origin rather than pixel comparison; a human visual spot-check is recommended (non-blocking) before a release build"

patterns-established:
  - "chrome-extension-dev skill is the standing way to E2E-test the overlay across phases (adapt TOGGLE_MSG/OVERLAY_SEL/MOUNT_SEL for new behaviors)"

requirements-completed: [OVL-01, OVL-02, SKETCH-01, SKETCH-02]

# Metrics
duration: ~50min
completed: 2026-06-25
---

# Phase 1 Plan 03: De-risk Validation Spike Summary

**The iframe-over-Shadow-DOM architecture survives the real web: the `chrome-extension://` overlay loads and runs Excalidraw on permissive sites AND strict-CSP GitHub (RESEARCH A3 settled — no `frame-ancestors`/`X-Frame-Options` block), renders offline from self-hosted fonts, sits above sticky host chrome at `z-index 2147483647`, and scopes all keyboard shortcuts to the overlay — verified automatically by a new `chrome-extension-dev` Playwright skill; all 5 matrix rows PASS.**

## Performance

- **Duration:** ~50 min (Task 1 build assertions were quick; the bulk was building + verifying the `chrome-extension-dev` validation skill)
- **Completed:** 2026-06-25
- **Tasks:** 2/2 (Task 1 automated; Task 2 human-verify checkpoint automated via the new skill)
- **Files modified:** 1 (VALIDATION.md) + 3 created (the skill)

## Accomplishments
- **RESEARCH Assumption A3 empirically settled (the whole point of the spike):** on github.com the `chrome-extension://` web-accessible-resource iframe is **not** blocked by the host's CSP / `frame-ancestors` / `X-Frame-Options` — the overlay iframe loads and Excalidraw mounts with **0 CSP violations, 0 console errors**.
- **All 5 validation rows PASS:** permissive-online, GitHub-online (A3), offline, z-index/sticky, shortcut-scoping. OVL-02 closed; OVL-01/SKETCH-01/SKETCH-02 confirmed under adversarial host conditions.
- **Offline self-hosting proven at runtime:** with the network off, the overlay cold-loads 13 `chrome-extension://` assets (overlay.html, JS, CSS, fonts) @ 200, Excalifont loads, **0 failed external requests** — no CDN / system fallback.
- **Shortcut scoping proven at runtime:** with the overlay focused, `r/o/d/a/t/Delete/Ctrl+Z` reach the overlay iframe only; the **host window received zero keydowns** and a host sentinel element survived `Delete`.
- **Built a reusable validation skill** (`.claude/skills/chrome-extension-dev`): a Playwright harness (bundled Chromium, headed) that loads the unpacked build, toggles the overlay via the background SW, and runs the matrix one-scenario-per-process. Verified end-to-end (all rows PASS via `run-matrix.sh`).

## Task Commits

1. **Task 1: Build + config assertions, VALIDATION.md scaffold** — `4e845f4` (docs)
2. **Task 2: Automated cross-site/CSP/offline/z-index/shortcut validation** — committed with this SUMMARY (VALIDATION.md matrix completed, all PASS).

**Tooling (deviation — see below):** the `chrome-extension-dev` skill was committed to enable Task 2's automation.

## Files Created/Modified
- `.planning/phases/01-excalidraw-overlay-foundation/VALIDATION.md` (modified) — Validation Matrix filled in; all 5 rows PASS with per-row evidence + reproduction command.
- `.claude/skills/chrome-extension-dev/SKILL.md` (created) — when/how to load + validate the unpacked extension.
- `.claude/skills/chrome-extension-dev/scripts/overlay-validate.cjs` (created) — the harness (scenario-selectable; `--report` aggregation mode; portable Playwright resolution).
- `.claude/skills/chrome-extension-dev/scripts/run-matrix.sh` (created) — runs each scenario as its own process and prints the combined matrix.

## Decisions Made
- **Automated the human-verify checkpoint (user-directed).** The user asked to "download the chrome extension developer skill"; no off-the-shelf skill loads an unpacked MV3 extension, so — per CLAUDE.md's Playwright mandate — a project-local Playwright skill was built and used to run the matrix. A feasibility probe confirmed headed Chromium loads the extension and reaches the MV3 background SW before any harness work.
- **Headed Chromium, one scenario per process.** `--headless=new` and single-process multi-scenario runs were flaky/slow; plain headed + per-process isolation is reliable.

## Deviations from Plan

**1. [Tooling addition] Built and committed the `chrome-extension-dev` Playwright skill**
- **Found during:** Task 2 (the human-verify checkpoint).
- **Issue:** The plan's Task 2 is a manual human-verify gate. The user redirected to automate it. The plan's `files_modified` declared only `VALIDATION.md`.
- **Fix:** Added a project-local skill (`.claude/skills/chrome-extension-dev/`, 3 files) that loads the unpacked build and asserts the matrix; used it to record the results into `VALIDATION.md`.
- **Verification:** `run-matrix.sh` runs the full matrix end-to-end → all 5 rows PASS; each scenario also verified individually.
- **Impact:** Net-positive — the validation is now reproducible across phases. No product source changed (validation-only plan); the skill is dev tooling, not a runtime dependency.

## Issues Encountered
- **Harness instability while iterating:** a shared browser context + live keyboard interaction closed mid-run, and an all-in-one-process run exceeded its time budget. Resolved by isolating each scenario in its own process with a hard watchdog and testing offline without a reload. Final harness is stable.
- **Excalidraw active-tool selector not matched** in 0.18's DOM (the `aria-pressed` toolbar probe). Non-issue: the scoping claim is proven by keys reaching the iframe and the host receiving none.

## User Setup Required
None — no external service configuration. (To re-run the validation locally: `bun run build` then `bash .claude/skills/chrome-extension-dev/scripts/run-matrix.sh "$(pwd)/.output/chrome-mv3"`.)

## Next Phase Readiness
- The Critical Decision (iframe over Shadow DOM) is **empirically de-risked** — Phase 2 (persistence) and Phase 3 (mode toggle + scroll anchoring) can build on the overlay with confidence.
- `chrome-extension-dev` is available to E2E-test future overlay behaviors (adapt the toggle message / selectors).
- Recommended (non-blocking): a quick human visual spot-check of the hand-drawn aesthetic before a release build.
- No blockers.

## Self-Check: PASSED

`VALIDATION.md` holds the completed matrix (all rows PASS); the `chrome-extension-dev` skill exists with `SKILL.md` + two scripts and ran the full matrix end-to-end (`run-matrix.sh` → 5/5 PASS). Task 1 commit `4e845f4` is in history; the validation + skill are committed with this completion. No STATE.md/ROADMAP.md edits (orchestrator-owned).

---
*Phase: 01-excalidraw-overlay-foundation*
*Completed: 2026-06-25*
