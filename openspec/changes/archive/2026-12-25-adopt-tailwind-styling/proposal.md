# Proposal

## Why

NoteSense uses three stylesheets for a small editor, with nearby values such as 13px, 14px and 15px text and font weights of 540, 550 and 650. A shared visual scale will make the controls consistent as the editor grows and give contributors one way to style them.

## What Changes

- Adopt Tailwind CSS v4 utilities throughout the web editor. Use the default spacing, typography, font weight and corner radius scales, allowing visible changes to the current measurements.
- Retain the NoteSense palette, white canvas, responsive layout transitions and distinct keyboard, selection, visibility and disabled states.
- Replace the three component stylesheets with one Tailwind entry point for the shared theme. React continues to set only the projected `left`, `top`, `width` and `height` of note items directly.
- Use the same styling pipeline in development, browser tests and production. Sort utility classes with the existing formatter.

## Capabilities

### New Capabilities

- `editor-presentation` — Give equivalent controls a shared visual scale across the header, navigation bar and Layers panel, including their compact layouts.

### Modified Capabilities

## Impact

The change affects the `web/` package, its npm lockfile, Vite and Vitest browser configuration, Oxfmt settings, React UI, browser tests and contributor documentation. It adds Tailwind CSS and its Vite plugin as build dependencies. The existing `editor-viewport` and `page-layers` requirements remain intact. Page data, navigation calculations, layer operations and public interfaces are unchanged.
