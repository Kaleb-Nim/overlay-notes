---
phase: quick-260723-uxx
plan: 01
subsystem: release-metadata
tags: [chrome-web-store, seo, listing, versioning]
status: complete
requires: []
provides:
  - "package.json version 1.2.0 (uploadable MV3 manifest)"
  - "store/STORE-LISTING.md as a correct, keyword-forward CWS copy/paste source"
affects:
  - package.json
  - store/STORE-LISTING.md
tech-stack:
  added: []
  patterns:
    - "package.json `version` is the single source of truth for the MV3 manifest version (WXT injects it); never add an explicit manifest `version` key."
    - "STORE-LISTING.md Summary must stay byte-identical to the wxt.config.ts manifest `description`."
key-files:
  created:
    - .planning/quick/260723-uxx-seo-align-package-json-version-and-store/260723-uxx-SUMMARY.md
  modified:
    - package.json
    - store/STORE-LISTING.md
decisions:
  - "Minor bump (1.1.1 -> 1.2.0), not patch: the manifest `name` and `description` both changed, which is a user-visible identity change."
  - "The manifest `name` limit documented in the listing is 75 chars (cited to developer.chrome.com), not the 45 previously claimed; 45 was a display-truncation rule of thumb mistaken for a hard cap."
  - "The listing doc carries the corrected `Study` casing while wxt.config.ts keeps lowercase `study` — the divergence is deliberate and documented, because wxt.config.ts is out of scope for this task."
metrics:
  duration: ~12 min
  completed: 2026-07-23
---

# Quick Task 260723-uxx: SEO — Align package.json Version and Store Listing Summary

Bumped the extension to 1.2.0 so the re-identified build is uploadable, and rewrote the Chrome Web Store listing doc to be factually correct and lead with the keywords real users search for.

## What Was Built

**Task 1 — `package.json` version 1.2.0.** WXT copies `package.json` `version` straight into the generated MV3 manifest, and the Chrome Web Store rejects an upload whose version already exists for the item. The manifest `name` and `description` had already been changed in `wxt.config.ts` without a bump, so a fresh zip would have been rejected. Bumped minor (not patch) because the identity change is user-visible. No explicit manifest `version` key was added — that would create a second source of truth.

**Task 2 — corrected `store/STORE-LISTING.md` metadata blocks.**
- Item name is now `Annotate & Study on Any Website | Overlay Notes` (47/75 chars), matching the shipped manifest identity with corrected `Study` casing.
- The heading's character-limit fact was wrong: it claimed a manifest `name` cap of 45. The real hard limit is 75, now stated with its source URL (`developer.chrome.com/docs/extensions/reference/manifest/name`). Added the note that only ~the first 35 characters survive truncation in a search-result card — which is the actual reason keywords are front-loaded in the title.
- Added a note that the store title is **not editable in the Developer Dashboard**: it is sourced from the manifest, so changing it requires a `wxt.config.ts` edit, a version bump, `bun run build` + `bun run zip`, re-upload, and resubmission.
- Summary replaced with the manifest description, byte-identical (122/132 chars), plus a drift-check annotation and a reminder that it uses `&`, not "and".
- Distribution rewritten as an **ACTION REQUIRED** block targeting Public visibility, stating plainly that a non-public item is excluded from CWS search and category browsing entirely.

**Task 3 — rewrote the Detailed description for CWS search relevance.** The previous opener was an abstract thesis sentence carrying zero search terms. The new lead puts draw / annotate / highlight / notes / any webpage / study / Chrome extension inside the first ~200 characters, which is the span CWS weighs most and the span a browsing user actually reads. Added `WHAT YOU CAN DO`, `WHO IT'S FOR` (study/research intent as natural prose, not a keyword list — CWS program policy prohibits keyword stuffing), and `HOW IT'S DIFFERENT` (derived from the three competitor categories in README's "Why I built this": highlighter-only extensions, Excalidraw-as-a-blank-tab, screenshot-then-annotate tools). `HOW TO USE`, `WHY I BUILT IT`, `PRIVACY`, and the Excalidraw MIT attribution were carried over — the click-through-by-default canvas, green grab pill, Alt+Shift+E, `Ctrl/Cmd+Shift+Y`, the "?" help guide, and IndexedDB specifics are all intact. Final length 3,262/16,000 chars.

Claim discipline held: every statement traces to README's Features section or the prior listing text. No PDF, Firefox, Safari, cloud-sync, or export claims were introduced (the verify gate fails the task if any appear), and the privacy claims were not softened.

## Verification Gate Output

Task 1:
```
OK package.json 1.2.0
WXT 0.20.27  ℹ Generating types... ✔ Finished in 182 ms
$ tsc --noEmit
$ wxt build   ✔ Built extension in 879 ms  (Σ 21.13 MB)  ✔ Finished in 905 ms
OK built manifest 1.2.0 + name/description intact
```

Task 2:
```
OK metadata blocks: name 47/75, summary 122/132
```

Task 3:
```
OK detailed description 3262/16000 chars, lead-200 keyword coverage complete
```

Scope check (`git diff --name-only d38e344 HEAD`):
```
package.json
store/STORE-LISTING.md
```
`wxt.config.ts`, `README.md`, `.gitignore`, `docs/index.html`, and all source code are untouched. The user's pre-existing uncommitted edits to `wxt.config.ts`, `README.md`, and `.gitignore` were left in the working tree and were never staged.

## Commits

| Task | Commit | Message |
|------|--------|---------|
| 1 | `3eb8838` | chore(quick-260723-uxx): bump version to 1.2.0 for CWS re-upload |
| 2 | `9cfae38` | docs(quick-260723-uxx): correct STORE-LISTING metadata blocks |
| 3 | `3c8025c` | docs(quick-260723-uxx): rewrite Detailed description for CWS search relevance |

## Deviations from Plan

None — plan executed exactly as written. No auto-fixes were required; all three verification gates passed on first run.

## Follow-Ups Requiring Your Action

These were deliberately NOT acted on in this task.

1. **Casing typo in `wxt.config.ts`.** The manifest `name` is `Annotate & study on Any Website | Overlay Notes` — lowercase `study` among otherwise title-cased words. The listing doc now carries the corrected `Annotate & Study on Any Website | Overlay Notes`. `wxt.config.ts` is your file and was out of scope here, so you should fix the casing yourself and then rebuild. Because the store title is sourced from the manifest, the doc and the shipped title will not match until you do.

2. **Visibility is the blocking issue.** The item is currently non-public in the Developer Dashboard. Non-public items are excluded from Chrome Web Store search and category browsing, so none of this SEO work changes discoverability until visibility is switched to Public and the item passes review.

3. **Ship sequence.** Fix the casing → `bun run build` → `bun run zip` → upload the new zip (version 1.2.0) → paste the updated name/summary/description from `store/STORE-LISTING.md` → set visibility to Public → submit for review.

## Pending Human Verification

Paste the Item name, Summary, and Detailed description blocks into the CWS Developer Dashboard preview and confirm the title renders without mid-word truncation in the search-result card, and that the first two lines of the description read naturally rather than as a keyword list.

## Known Stubs

None.

## Self-Check: PASSED

All modified/created files exist on disk; all three commit hashes resolve in `git log`.
