# Phase 6 — User Acceptance Test (Seamless Always-On Annotate)

> Records the end-of-phase acceptance for the items that are **NOT Playwright-addressable**
> (project memory: MV3 action popup contents, real-SPA `history.pushState` re-key, and the
> subjective seamless-loop feel). The automated matrix below is the machine-checked half;
> the three human-verify rows require a developer to confirm on a real build.
>
> **Status: PENDING human verification.** The executor does not self-approve human-verify
> items. On developer approval (`approved`), the folded todo
> `.planning/todos/pending/2026-07-05-smart-passthrough-ux-modifications.md` is deleted (its
> SC1/SC2/SC3 items are closed by this phase).

## Automated matrix (Plan 05, `smart-passthrough-validate.cjs`) — PASS

Headed Playwright run against the freshly-built `.output/chrome-mv3` (Plans 02/03/04):

| Scenario | Requirement | Result |
|----------|-------------|--------|
| fresh-clickthrough | D2 — fresh overlay is click-through immediately (`'none'`) | PASS |
| idle-passthrough | SC1 — grab→draw→deselect settles to `'none'` (stable, no oscillation); host click/wheel/text-selection pass through while ink stays painted | PASS |
| capture-on-tool | SC2 — from idle, grab + arm a tool → capture sustained (`'auto'`) | PASS |
| capture-on-selection | SC2/SC3 — double-click an existing drawing while click-through → grab + select | PASS |
| no-flip-mid-drag | Pitfall 1 — click-through never flips mid-stroke (`'auto'` held during drag) | PASS |
| regrab-from-idle | SC3 — re-grab → select → release round-trips with no dead-end | PASS |
| shortcut-hint | MODE-05 — pill copy `Annotate`/`Click-through` (no `Browse`), `aria-keyshortcuts="Alt+Shift+E"`, platform hint present, retired browse-grey absent | PASS |
| wheel-forward | ANCH-03/D1b — wheel over overlay scrolls the host; ink tracks scroll 1:1 (pin error 0px); canvas does not pan independently | PASS |
| midstroke-freeze | D1b — mid-stroke wheel is frozen; scrolls again after pointer up | PASS |
| canvas-lock | ANCH-03 — Ctrl+wheel and keyboard zoom keep canvas zoom locked at 1 (ink bbox size unchanged) | PASS |
| scroll-fidelity | 06-UAT gap — on a `scroll-behavior:smooth` page, forwarded wheel of total D moves the host `>=90%` of D (no attenuation) | PASS |

Run: `bunx wxt prepare && bun run compile && bun run build` then
`PLAYWRIGHT_PATH=$HOME/.claude/node_modules/playwright node .claude/skills/chrome-extension-dev/scripts/smart-passthrough-validate.cjs "$(pwd)/.output/chrome-mv3" all`

`bun run compile` exits 0 (whole-project typecheck green — the Plans 01–04 integration gate).

---

## Gaps found during human-verify

### Gap 1 (step 3, seamless-loop) — forwarded scroll crawled on smooth-scroll pages — **RESOLVED**

- **Reported:** During step-3 human-verify (drawing tool armed, wheel-scroll a long article),
  the page scrolled **far slower than the physical input** — "the scroll becomes a lot slower
  than it actually is." Drawings stayed pinned correctly; only the scroll *speed* was wrong.
- **Root cause:** The wheel-forward consumer in `entrypoints/content.ts` enacted the host scroll
  with the two-arg `window.scrollBy(x, y)`, which inherits the host page's CSS `scroll-behavior`.
  Article sites (MDN, arXiv, etc.) set `html { scroll-behavior: smooth }`, so each per-frame
  `scrollBy` started a fresh **smooth animation** that the next rAF interrupted before it finished —
  only a fraction of each frame's delta ever landed, so the page crawled. The `wheel-forward`
  automated row missed it because it ran on plain `example.com` (no smooth-scroll CSS).
- **Fix:** Use the options form `window.scrollBy({ left, top, behavior: 'instant' })`, which
  bypasses the CSS `scroll-behavior` and applies the full accumulated delta each frame. The rAF
  accumulator + DoS bound are unchanged.
- **Regression guard:** New permanent `scroll-fidelity` scenario in
  `smart-passthrough-validate.cjs` — on a `html{scroll-behavior:smooth}` page, forwarded wheel of
  a known total D must move the host `>=90%` of D. Reproduced headed: **1440px dispatched →
  400.5px landed (fidelity 0.278) before the fix; 1440px (fidelity 1.0) after.** Full matrix
  now **11/11 PASS** headed.
- **Fix commit:** `7027379` (production fix) · `2cef494` (regression scenario).

> The three human-verify rows below remain **PENDING** — the human will re-verify the
> seamless-loop step (and the other two rows) on the rebuilt extension.

---

## Human-verify checklist (NOT Playwright-addressable)

Build + load the unpacked extension first:

```bash
bun run build
# chrome://extensions → Developer mode ON → Load unpacked → select .output/chrome-mv3
```

### 1. MV3 popup (06-UI-SPEC) — Mode row removed

Open the extension popup (toolbar icon) on a normal page.

- [ ] The popup shows exactly **two** controls: **"Turn overlay on/off"** and **"Clear page notes"**.
- [ ] There is **no "Mode" row** and **no "Browse" text** anywhere in the popup.

**Outcome:** _PENDING_

### 2. Real-SPA re-key (pushState)

On a `pushState`-driven SPA (e.g. GitHub file navigation, or a Notion page):

1. Summon the overlay and draw a note.
2. Navigate within the app (no full page reload).
3. Navigate back to the original view.

- [ ] The note **reappears on the original view** and does **not leak** onto the other view.

**Outcome:** _PENDING_

### 3. Seamless-loop feel (the acceptance sentence)

On a long scrollable article (e.g. an MDN or arXiv page):

1. Summon the overlay; draw a note.
2. Click a link / select text on the page — it **passes through** to the page.
3. With a drawing tool armed, scroll down with the wheel/trackpad.

- [ ] The **page** scrolls (not the canvas) and the earlier note stays **pinned** to its paragraph.

4. Draw another note lower down; double-click an existing drawing to re-grab and edit it; press Escape / click empty to release.

- [ ] There is **no state where a drawing is visible but uneditable**.
- [ ] **No "annotate/browse" mode toggling** was ever needed — zero mode management.

> Note (expected, not a failure): the click that commits an in-progress **text** edit lands on
> the canvas (`'auto'`); the *next* click passes through. This is the platform-faithful
> "one motion ends writing, the next resumes browsing" behavior.

**Outcome:** _PENDING_

---

## Sign-off

- [ ] All three human-verify checks pass → reply `approved` (then the folded todo is deleted).
- [ ] If any step fails, describe which step and what happened so it can be routed to gap closure.

**Approval:** pending
