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
Overlay Notes turns passive web reading into active annotation.

WHAT IT IS
Overlay Notes drops a transparent, Excalidraw-style sketch canvas on top of any
website. Use the full Excalidraw toolset — freehand pen, shapes, arrows, and
hand-drawn text — to mark up a page directly over the content. Your sketches are
pinned to the page so they scroll with it, and they're saved per page locally,
reappearing automatically whenever you return to that URL.

WHAT IT SOLVES
When you study articles and docs on the web, the page is passive — you can read it
but you can't think on top of it. Most annotation extensions only give you a sticky
note off to the side, or a clunky drawing tool that fights you. Overlay Notes lets
you highlight, circle, arrow, and write in the margins directly on the words
themselves — the way you'd annotate a printed page.

WHY I BUILT IT
I read a lot of articles to learn, and I wanted to highlight and write notes
directly on the text — not on a sticky note off to the side. The drawing UIs in the
extensions I tried felt unfriendly, while I'd been using Excalidraw for mind-mapping
and ideating and loved its quick, sketchy feel. Excalidraw is open source, so I
combined the two: its canvas, anchored over any webpage.

HOW TO USE
• Toggle the overlay with the toolbar icon or Ctrl+Shift+Y (Cmd+Shift+Y on Mac).
• The canvas is click-through by default — you use the page normally while your
  notes stay visible on top. Grab the canvas to draw: click the green pill (or
  press Alt+Shift+E), and release it the same way to click through to the page
  again. Picking any drawing tool grabs automatically.
• Hover any toolbar tool to see a tooltip describing it and its shortcut.
• Double-click an empty spot on the canvas to add a text label.
• Notes save automatically and reappear when you revisit the same page.
• Clear a page's notes anytime from the popup.
• A built-in how-to guide opens automatically the first time you turn the overlay
  on, and you can reopen it anytime from the "?" on the toolbar.

PRIVACY
Everything stays on your device. Notes are stored locally in your browser
(IndexedDB). Nothing is collected, transmitted, sold, or shared. No account, no
backend — it works offline.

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
