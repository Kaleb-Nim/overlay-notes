---
type: quick
slug: excalidraw-toolbar-restyle
date: 2026-07-17
status: complete
---

# Summary: Excalidraw-style toolbar restyle

Restyled the always-on capture toolbar into an Excalidraw "island" panel.

## What changed

- `components/ToolbarApp.tsx` — added an `EXC` palette token set and a
  `TOOLBAR_CSS` block injected into the toolbar iframe. Controls now render inside
  a white `.on-island` panel (hairline border + soft layered shadow). The pill
  uses Excalidraw violet (`#6965db`) when capturing and a dashed violet-tinted
  chip when click-through. Move/help became ghost `.on-icon-btn` buttons with a
  violet hover wash. Semantics, aria labels, keyboard shortcut, and two-state
  affordance all preserved.
- `entrypoints/content.ts` — toolbar iframe box resized to 372×58 (top/right 8px)
  to fit the island + margin + shadow.

## Verification

- `bunx tsc --noEmit` → exit 0.
- `bun run build` → succeeds.
- Visual confirmation in a real Chrome load is human-verify (MV3 action popup /
  headed overlay not Playwright-addressable per project notes).

## Notes

- Pre-existing `navigator.platform` deprecation hint is unrelated to this change.
