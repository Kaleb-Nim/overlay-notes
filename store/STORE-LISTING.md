# Chrome Web Store Listing — Overlay Notes

Copy/paste source for the Developer Dashboard. Character limits noted inline.

---

## Item name (≤75 chars — listing and manifest `name` share the same 75-char limit)

Source: https://developer.chrome.com/docs/extensions/reference/manifest/name — the
manifest `name` hard limit is 75 characters. (Only ~the first 35 characters stay
visible in a Chrome Web Store search-result card before truncation, which is why the
keywords are front-loaded in the title rather than trailing it.)

```
Annotate & Study on Any Website | Overlay Notes
```

**Note:** the store title is *not editable in the Developer Dashboard*. It is sourced
from the manifest `name`, so changing it means editing `wxt.config.ts`, bumping
`version` in `package.json`, running `bun run build` + `bun run zip`, re-uploading the
zip, and resubmitting for review.

## Category
Productivity (or Tools)

## Language
English (United States)

---

## Summary / short description (≤132 chars — currently 122)

Must stay **byte-identical** to the manifest `description` in `wxt.config.ts`. Copy it
from there rather than retyping — note it uses `&`, not "and". If the count below ever
stops matching, one of the two drifted.

```
Draw, annotate & handwrite notes on any webpage while you study. Notes pin to the content, save per page, stay 100% local.
```

---

## Detailed description (≤16,000 chars)

```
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
```

---

## Privacy practices tab

### Single purpose
```
Draw and save freehand sketch notes on top of web pages.
```

### Permission justifications
- **activeTab** —
```
Used only to send a toggle message to the tab where the user explicitly turns the
overlay on (via the toolbar icon or keyboard shortcut). The extension does not read,
collect, or access content from other tabs or the user's browsing history.
```
- **Host access / content script on all sites (`<all_urls>`)** —
```
The sketch overlay must be available on whatever page the user chooses to annotate,
so the content script needs to be injectable on any site. It does not read page
content and transmits nothing off the device — it only mounts the user's own drawing
canvas and restores notes the user previously saved for that page.
```

### Data usage — certifications (all TRUE)
- ☑ I do not sell or transfer user data to third parties, outside of approved use cases.
- ☑ I do not use or transfer user data for purposes unrelated to my item's single purpose.
- ☑ I do not use or transfer user data to determine creditworthiness or for lending purposes.

### Data collection disclosure
```
This extension does NOT collect any user data. All sketch data is stored locally in
the user's browser via IndexedDB and never leaves the device.
```

### Privacy policy URL
```
https://kaleb-nim.github.io/overlay-notes/
```
(Served by GitHub Pages from the repo's docs/ folder — see docs/index.html.)

---

## Distribution

> **ACTION REQUIRED — switch visibility to Public.**
> The item is currently not public. A non-public item is excluded from Chrome Web
> Store search and category browsing *entirely*, so none of the title, summary, or
> detailed-description optimization in this document has any effect on discoverability
> until visibility is changed in the Developer Dashboard and the item passes review.
> This is the blocking issue, not the copy.

- Visibility: **Public**
- Regions: All
