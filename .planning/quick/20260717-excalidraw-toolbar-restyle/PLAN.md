---
type: quick
slug: excalidraw-toolbar-restyle
date: 2026-07-17
---

# Quick Task: Excalidraw-style toolbar restyle

Restyle the always-on capture toolbar (`ToolbarApp.tsx`) so its first-paint UI
reads as part of the Excalidraw canvas chrome instead of a bolted-on green
browser widget.

## Problem

On initial overlay activation the toolbar showed a saturated green "Click-through"
pill with a heavy drop shadow and two dark slate icon buttons — visually
disconnected from the Excalidraw aesthetic the extension is built around.

## Changes

- Wrap the controls in an Excalidraw "island": white rounded panel, hairline
  border, soft layered shadow, `Assistant`/system font.
- Recolour the two-state pill to Excalidraw's primary violet (`#6965db`) when
  capturing; soft violet-tinted chip with a dashed border when click-through
  (dashed outline still carries the click-through affordance from 06-UI-SPEC).
- Convert the move (⇅) and help (?) buttons to Excalidraw ghost icon buttons with
  a violet hover wash (via an injected `<style>`, since inline styles can't do
  `:hover`).
- Resize the toolbar iframe box in `content.ts` (372×58) to fit the island +
  margin + shadow bleed.

## Files

- `components/ToolbarApp.tsx`
- `entrypoints/content.ts`
