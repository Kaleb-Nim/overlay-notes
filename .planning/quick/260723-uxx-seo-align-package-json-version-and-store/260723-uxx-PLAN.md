---
phase: quick-260723-uxx
plan: 01
type: execute
wave: 1
depends_on: []
files_modified:
  - package.json
  - store/STORE-LISTING.md
autonomous: true
requirements: [QUICK-260723-uxx]
quick_task: true

must_haves:
  truths:
    - "package.json version is 1.2.0, so a fresh zip can be uploaded to CWS without a version-conflict rejection."
    - "The built manifest.json carries version 1.2.0 (WXT sources it from package.json)."
    - "store/STORE-LISTING.md Item name matches the shipped manifest name, with corrected 'Study' casing."
    - "store/STORE-LISTING.md Summary is byte-identical to the manifest description and is under 132 chars."
    - "The Detailed description opens with search-intent keywords (draw / annotate / highlight / notes / any webpage / study / Chrome extension) inside the first ~200 characters."
    - "The doc records the correct Chrome manifest `name` limit (75 chars) instead of the incorrect 45."
    - "The doc states that the store title is not editable in the Developer Dashboard and requires a manifest change + version bump + re-upload."
    - "Distribution visibility is flagged as a blocking ACTION REQUIRED item, not a passive field."
  artifacts:
    - package.json
    - store/STORE-LISTING.md
  key_links:
    - "package.json `version` -> .output/chrome-mv3/manifest.json `version` (WXT build)"
    - "wxt.config.ts manifest `description` -> STORE-LISTING.md Summary block (must stay byte-identical)"
    - "wxt.config.ts manifest `name` -> STORE-LISTING.md Item name block (casing intentionally diverges; see follow-up note)"
---

<objective>
Align the project's shipping metadata with the new SEO-oriented extension identity the user already committed to `wxt.config.ts`, and rewrite the Chrome Web Store listing doc so it is factually correct and optimized for CWS search.

Purpose: The manifest `name`/`description` were changed for discoverability, but (a) the version was not bumped so CWS will reject the re-upload, (b) the listing doc still advertises the old title/summary and contains a wrong character-limit fact, and (c) the item is set to Unlisted, which excludes it from CWS search entirely and nullifies every other SEO change.

Output: `package.json` at version 1.2.0, and a rewritten `store/STORE-LISTING.md` that is a correct, keyword-forward copy/paste source for the Developer Dashboard.
</objective>

<execution_context>
@$HOME/.claude/gsd-core/workflows/execute-plan.md
@$HOME/.claude/gsd-core/templates/summary.md
</execution_context>

<context>
@.planning/STATE.md
@CLAUDE.md
@package.json
@store/STORE-LISTING.md
@wxt.config.ts
@README.md
</context>

<scope_boundaries>
STRICTLY OUT OF SCOPE — do not modify these files in this plan:

- `wxt.config.ts` — the user edited it deliberately. Read it for reference only. The lowercase `study` casing in its `name` is handled by a follow-up note to the user (Task 3), NOT by an edit.
- `README.md` — read-only source material for the listing copy.
- `docs/index.html` — the privacy-policy page; separate follow-up work.
- Any file under `entrypoints/`, `components/`, `lib/`, `public/` — no source code changes.

Only `package.json` and `store/STORE-LISTING.md` may be written.
</scope_boundaries>

<tasks>

<task type="auto">
  <name>Task 1: Bump package.json to 1.2.0 so the rebuilt manifest is uploadable</name>
  <files>package.json</files>
  <action>
    Change the top-level `version` field in package.json from `1.1.1` to `1.2.0`. Change nothing else in the file — not `name`, not `description`, not dependencies.

    Rationale to carry into the SUMMARY: WXT copies package.json `version` into the generated MV3 manifest, and the Chrome Web Store rejects an upload whose version already exists for the item. The manifest `name` and `description` both changed, which is a user-visible identity change, so this is a minor bump rather than a patch.

    Do not edit wxt.config.ts. WXT injects the version automatically; adding an explicit manifest `version` key would create a second source of truth.
  </action>
  <verify>
    <automated>cd /Users/kalebnim/Documents/GitHub/overlay-notes && node -e "const v=require('./package.json').version; if(v!=='1.2.0'){console.error('FAIL package.json version='+v);process.exit(1)} console.log('OK package.json 1.2.0')" && bun run compile && bunx wxt prepare && bun run build && node -e "const m=require('./.output/chrome-mv3/manifest.json'); const errs=[]; if(m.version!=='1.2.0')errs.push('manifest.version='+m.version); if(m.name!=='Annotate & study on Any Website | Overlay Notes')errs.push('manifest.name='+m.name); if(!m.description.startsWith('Draw, annotate & handwrite notes'))errs.push('manifest.description='+m.description); if(errs.length){console.error('FAIL '+errs.join(' | '));process.exit(1)} console.log('OK built manifest 1.2.0 + name/description intact')"</automated>
  </verify>
  <done>
    package.json `version` is `1.2.0`; `bun run compile` passes with no type errors; a fresh `bun run build` produces `.output/chrome-mv3/manifest.json` with `version: "1.2.0"` and the user's unmodified `name` and `description` strings.
  </done>
</task>

<task type="auto">
  <name>Task 2: Correct the STORE-LISTING.md metadata blocks (name, limits, editability, summary, distribution)</name>
  <files>store/STORE-LISTING.md</files>
  <action>
    Edit `store/STORE-LISTING.md` in place. Apply five scoped corrections to the metadata blocks; leave the Detailed description block alone (Task 3 owns it) and leave the entire "Privacy practices tab" section untouched.

    (a) ITEM NAME HEADING (currently line 7). The parenthetical asserts a manifest `name` cap of 45 characters, which is wrong — per https://developer.chrome.com/docs/extensions/reference/manifest/name the manifest `name` limit is 75 characters. The 45 figure is a display-truncation rule of thumb, not a hard limit. Rewrite the heading to state 75 for both the listing and the manifest, and append a short parenthetical noting that roughly the first 35 characters are what stay visible in CWS search results before truncation, which is the reason keywords are front-loaded in the title. Include the developer.chrome.com URL as the citation so the correction is auditable.

    (b) ITEM NAME VALUE. Replace the fenced value `Overlay Notes — Sketch on any page` with exactly:
    Annotate & Study on Any Website | Overlay Notes
    Note the capital S in Study — this is the corrected casing. Keep it inside the existing triple-backtick fence.

    (c) TITLE-EDITABILITY NOTE. Immediately under the Item name fenced block, add a short note (plain markdown, outside the fence) stating that the store title is NOT editable in the Developer Dashboard: it is sourced from the manifest `name`, so changing it requires editing `wxt.config.ts`, bumping the version in `package.json`, running `bun run build` + `bun run zip`, re-uploading the zip, and resubmitting for review.

    (d) SUMMARY BLOCK. Replace the fenced summary value with the manifest description, byte-identical:
    Draw, annotate & handwrite notes on any webpage while you study. Notes pin to the content, save per page, stay 100% local.
    Update the heading's character-count annotation so the stated limit stays 132 and add the actual length (122 chars — verified, not the 123 estimated in the request) so drift is visible on the next edit. Copy the string from `wxt.config.ts` rather than retyping it, so the two cannot diverge — note that it uses `&`, not "and".

    (e) DISTRIBUTION SECTION (near the end of the file). The visibility line currently carries the non-public setting. Rewrite this section as an explicit, prominent action item: mark it ACTION REQUIRED, set the target value to Public, and state plainly that a non-public item is excluded from Chrome Web Store search and category browsing entirely, so none of the title, summary, or description optimization in this document has any effect until visibility is switched in the Developer Dashboard. Keep the Regions line as All.
  </action>
  <verify>
    <automated>cd /Users/kalebnim/Documents/GitHub/overlay-notes && F=store/STORE-LISTING.md && node -e "
const fs=require('fs');const t=fs.readFileSync('$F','utf8');const e=[];
const NAME='Annotate & Study on Any Website | Overlay Notes';
const SUM='Draw, annotate & handwrite notes on any webpage while you study. Notes pin to the content, save per page, stay 100% local.';
const wxt=fs.readFileSync('wxt.config.ts','utf8');
if(!t.includes(NAME))e.push('item name missing');
if(NAME.length>75)e.push('item name '+NAME.length+' > 75');
if(t.includes('Overlay Notes — Sketch on any page'))e.push('old item name still present');
if(!t.includes(SUM))e.push('summary missing');
if(SUM.length>132)e.push('summary '+SUM.length+' > 132');
if(!wxt.includes(SUM))e.push('summary not byte-identical to wxt.config.ts description');
if(t.includes('Sketch freehand Excalidraw-style notes over any webpage'))e.push('old summary still present');
if(/manifest .name. .?45/.test(t))e.push('stale 45-char manifest limit still present');
if(!t.includes('developer.chrome.com/docs/extensions/reference/manifest/name'))e.push('limit citation missing');
if(!/not editable in the Developer Dashboard/i.test(t))e.push('title-editability note missing');
if(!t.includes('Visibility: **Public**'))e.push('visibility not set to Public');
if(!/ACTION REQUIRED/.test(t))e.push('distribution action item not flagged');
if(e.length){console.error('FAIL: '+e.join(' | '));process.exit(1)}
console.log('OK metadata blocks: name '+NAME.length+'/75, summary '+SUM.length+'/132');
"</automated>
  </verify>
  <done>
    Item name block reads `Annotate & Study on Any Website | Overlay Notes` (47 chars, under 75); the heading cites the correct 75-char manifest limit with its source URL plus the ~35-char search-result truncation note; a title-editability note sits under the name block; the Summary block is byte-identical to the `wxt.config.ts` description (122 chars, under 132); the Distribution section is an ACTION REQUIRED item targeting Public visibility with the search-exclusion rationale stated.
  </done>
</task>

<task type="auto">
  <name>Task 3: Rewrite the Detailed description for CWS search relevance</name>
  <files>store/STORE-LISTING.md</files>
  <action>
    Replace the entire body inside the `## Detailed description (≤16,000 chars)` fenced block with the text supplied verbatim in the `<listing_copy id="detailed-description">` block of this plan. Write it inside the existing triple-backtick fence — do not add or remove the fence, and do not alter any other section of the file.

    Why this exact copy (do not improvise substitutes):
    - The opening sentence is keyword-forward by design. Every term real users search for — draw, annotate, highlight, notes, any webpage, study, Chrome extension — lands inside the first ~200 characters, which is the span CWS weighs most and the span a browsing user actually reads. The previous opening was an abstract thesis sentence carrying no search terms; it is removed.
    - `WHO IT'S FOR` is where study/research intent terms (students, researchers, self-learners, developers reading documentation) appear as natural prose rather than as a keyword list. CWS program policy prohibits keyword stuffing, so these appear once each, in sentences.
    - `HOW IT'S DIFFERENT` is derived from the three competitor categories enumerated in README.md's "Why I built this" section: highlighter-only extensions, Excalidraw-as-a-blank-tab, and screenshot-then-annotate tools.
    - `HOW TO USE`, `PRIVACY`, and the open-source Excalidraw (MIT) attribution are carried over from the existing listing essentially unchanged because they are already accurate and describe shipped behavior (click-through-by-default canvas, the green grab pill, Alt+Shift+E, the "?" help guide, Ctrl/Cmd+Shift+Y).

    Claim discipline: every statement in the supplied copy is traceable to README.md's Features section or to the existing listing text. Do not add features, do not add platform claims (no PDF viewer, no Firefox, no sync, no export, no dashboard, no search-across-notes — those are explicitly out of scope per README), and do not soften the privacy claims.
  </action>
  <verify>
    <automated>cd /Users/kalebnim/Documents/GitHub/overlay-notes && node -e "
const fs=require('fs');const t=fs.readFileSync('store/STORE-LISTING.md','utf8');const e=[];
const m=t.match(/## Detailed description[^\n]*\n+\`\`\`\n([\s\S]*?)\n\`\`\`/);
if(!m){console.error('FAIL: detailed description fenced block not found');process.exit(1)}
const d=m[1];
if(d.length>16000)e.push('detailed description '+d.length+' > 16000');
const head=d.slice(0,200).toLowerCase();
for(const k of ['draw','annotate','highlight','notes','any webpage','study','chrome extension'])
  if(!head.includes(k))e.push('lead-200 missing keyword: '+k);
if(/turns passive web reading/.test(d))e.push('old abstract opening line still present');
for(const s of ['WHO IT\'S FOR','HOW IT\'S DIFFERENT','HOW TO USE','PRIVACY'])
  if(!d.includes(s))e.push('missing section: '+s);
if(!d.includes('Built on the open-source Excalidraw (MIT).'))e.push('Excalidraw MIT attribution missing');
for(const p of ['Alt+Shift+E','Ctrl+Shift+Y','green pill','IndexedDB'])
  if(!d.includes(p))e.push('preserved mechanic dropped: '+p);
for(const bad of ['PDF','Firefox','Safari','cloud sync','export to PNG'])
  if(new RegExp(bad,'i').test(d))e.push('out-of-scope claim introduced: '+bad);
if(e.length){console.error('FAIL: '+e.join(' | '));process.exit(1)}
console.log('OK detailed description '+d.length+'/16000 chars, lead-200 keyword coverage complete');
"</automated>
    <human-check>Paste the Item name, Summary, and Detailed description blocks into the CWS Developer Dashboard preview and confirm the title renders without mid-word truncation in the search-result card, and that the first two lines of the description read naturally rather than as a keyword list.</human-check>
  </verify>
  <done>
    The Detailed description block contains the supplied copy verbatim; it is under 16,000 chars; the first 200 characters contain draw / annotate / highlight / notes / any webpage / study / Chrome extension; `WHO IT'S FOR` and `HOW IT'S DIFFERENT` sections exist; `HOW TO USE`, `PRIVACY`, and the Excalidraw MIT attribution are preserved with the green-pill, Alt+Shift+E, Ctrl+Shift+Y, and IndexedDB specifics intact; no out-of-scope feature claims were introduced.
  </done>
</task>

</tasks>

<listing_copy id="detailed-description">
The text below is the exact replacement body for the `## Detailed description` fenced block in `store/STORE-LISTING.md`. Write it INSIDE the existing triple-backtick fence. Copy verbatim, preserving the bullet character and blank lines.

Draw, annotate, and highlight notes on any webpage while you study. Overlay Notes is a Chrome extension that puts a transparent, Excalidraw-style sketch canvas on top of any website, so you can handwrite, circle, and draw arrows directly on the page.

Your notes pin to the content and scroll with it, save automatically per page, and reappear the next time you open that URL. Everything stays on your device.

WHAT YOU CAN DO
• Draw freehand on any webpage — pen, rectangles, ellipses, diamonds, lines, and arrows.
• Handwrite text notes anywhere on the page, in Excalidraw's hand-drawn style.
• Circle a claim, arrow one paragraph to another, and scribble in the margin — directly on the words.
• Change stroke color and width, select, move, resize, erase, undo, and redo.
• Keep reading and clicking the site normally — the canvas is click-through until you grab it.
• Come back later and your notes are still there, in the same place on the page.

WHO IT'S FOR
• Students annotating course readings, lecture notes, and articles.
• Researchers marking up papers and long-form writing as they read.
• Self-learners working through online books, blog posts, and tutorials.
• Developers reading API docs who want to trace a flow or leave a note on the page itself.

HOW IT'S DIFFERENT
• Highlighter extensions only let you highlight existing text. Overlay Notes lets you draw — freehand, shapes, arrows — anywhere on the page, including the margins and whitespace.
• Excalidraw itself is a great whiteboard, but it's a blank canvas in its own tab with no idea what page you're reading. This puts that same canvas directly on the page.
• Screenshot-then-annotate tools break the link to the live page — you can't scroll, click through, or come back to the same annotated page later. Overlay Notes keeps the page live and your notes attached to it.

HOW TO USE
• Toggle the overlay with the toolbar icon or Ctrl+Shift+Y (Cmd+Shift+Y on Mac).
• The canvas is click-through by default — you use the page normally while your notes stay visible on top. Grab the canvas to draw: click the green pill (or press Alt+Shift+E), and release it the same way to click through to the page again. Picking any drawing tool grabs automatically.
• Hover any toolbar tool to see a tooltip describing it and its shortcut.
• Double-click an empty spot on the canvas to add a text label.
• Notes save automatically and reappear when you revisit the same page.
• Clear a page's notes anytime from the popup.
• A built-in how-to guide opens automatically the first time you turn the overlay on, and you can reopen it anytime from the "?" on the toolbar.

WHY I BUILT IT
I read a lot of articles to learn, and I wanted to highlight and write notes directly on the text — not on a sticky note off to the side. The drawing UIs in the extensions I tried felt unfriendly, while I'd been using Excalidraw for mind-mapping and ideating and loved its quick, sketchy feel. Excalidraw is open source, so I combined the two: its canvas, anchored over any webpage.

PRIVACY
Everything stays on your device. Notes are stored locally in your browser (IndexedDB). Nothing is collected, transmitted, sold, or shared. No account, no backend — it works offline.

Built on the open-source Excalidraw (MIT).
</listing_copy>

<follow_ups_for_user>
Report these in the SUMMARY as items requiring the user's own action. Do NOT act on them in this plan.

1. **Casing typo in `wxt.config.ts`.** The manifest `name` is `Annotate & study on Any Website | Overlay Notes` — lowercase `study` among otherwise title-cased words. The listing doc now carries the corrected `Annotate & Study on Any Website | Overlay Notes`. `wxt.config.ts` is the user's file and is out of scope here; the user should fix the casing themselves, then rebuild. Because the store title is sourced from the manifest, the doc and the shipped title will not match until they do.

2. **Visibility is the blocking issue.** The item is currently non-public in the Developer Dashboard. Non-public items are excluded from Chrome Web Store search and category browsing, so none of this SEO work changes discoverability until visibility is switched to Public and the item passes review.

3. **Ship sequence.** Fix the casing → `bun run build` → `bun run zip` → upload the new zip (version 1.2.0) → paste the updated name/summary/description from `store/STORE-LISTING.md` → set visibility to Public → submit for review.
</follow_ups_for_user>

<threat_model>
## Trust Boundaries

| Boundary | Description |
|----------|-------------|
| repo -> Chrome Web Store review | Listing copy and manifest metadata leave the repo and become public, reviewer-audited claims. |
| repo -> end user | The listing's privacy and capability claims are what a user relies on before installing. |

## STRIDE Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation Plan |
|-----------|----------|-----------|----------|-------------|-----------------|
| T-quick-260723-01 | Repudiation | store/STORE-LISTING.md detailed description | medium | mitigate | Every listing claim must be traceable to README.md Features or the existing listing text; Task 3's verify gate fails the build if out-of-scope claims (PDF, Firefox, Safari, cloud sync, export) appear. A listing that overstates capability is a CWS policy violation and grounds for takedown. |
| T-quick-260723-02 | Information disclosure | store/STORE-LISTING.md privacy section | high | mitigate | The PRIVACY block and the entire "Privacy practices tab" section are preserved verbatim; the plan's scope boundaries forbid softening or editing them. The no-collection claim must stay exactly as certified in the Dashboard. |
| T-quick-260723-03 | Tampering | package.json version / manifest identity | low | accept | Version bump is a single integer-field edit verified against the built manifest. No dependency changes, so no package-legitimacy audit is required — this plan installs nothing. |
</threat_model>

<verification>
1. `bun run compile` passes (no type errors introduced).
2. `bun run build` succeeds and `.output/chrome-mv3/manifest.json` reports `version: "1.2.0"` with the user's `name` and `description` unchanged.
3. `git diff --name-only` lists exactly `package.json` and `store/STORE-LISTING.md` — no other file was touched.
4. Item name is 47 chars (<= 75); Summary is 122 chars (<= 132) and byte-identical to the `wxt.config.ts` description; Detailed description is well under 16,000 chars.
5. The stale 45-character manifest-limit claim is gone and replaced with the cited 75-char limit.
6. Distribution is an ACTION REQUIRED item targeting Public visibility.
</verification>

<success_criteria>
- `package.json` version is `1.2.0` and the rebuilt MV3 manifest carries it.
- `store/STORE-LISTING.md` Item name and Summary match the shipped manifest identity (Summary byte-identical; Item name with corrected `Study` casing plus a note explaining the divergence).
- The Detailed description leads with search-intent keywords in its first ~200 characters and gains `WHO IT'S FOR` and `HOW IT'S DIFFERENT` sections, while preserving the accurate HOW TO USE, PRIVACY, and Excalidraw MIT attribution content.
- The doc's own character-limit facts are correct and cited.
- Visibility is flagged as the blocking action item.
- `wxt.config.ts`, `README.md`, `docs/index.html`, and all source code are untouched.
- The three follow-up items (casing fix, visibility switch, ship sequence) are reported to the user in the SUMMARY.
</success_criteria>

<output>
Create `.planning/quick/260723-uxx-seo-align-package-json-version-and-store/260723-uxx-SUMMARY.md` when done.
</output>
