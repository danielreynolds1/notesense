# Proposal

## Why

People need to label a hand-drawn diagram, move the sketch and its explanation together, then correct a mistake without redrawing the work. [Phase 4, issue #2](https://github.com/danielreynolds1/notesense/issues/2) lets ink and editable text share an Answers layer that users can hide and reveal in one action.

## What Changes

- Add rich text boxes with headings, alignment, lists and mixed formatting. Let users place, edit, wrap, resize and move each box in page coordinates. Escape keeps the edit.
- Select one item or enclose several with a rectangle or freehand lasso. Move or delete the fully enclosed strokes and boxes together on the selected editable layer. Keep their relative positions and paint order.
- Provide Undo and Redo controls and shortcuts for one chronological page history. Each drawing, erasure, move, resize, selection deletion or completed text editing session takes one step.
- Include layer creation, deletion, renaming and reordering. Keep confirmation on removal and allow recovery of the entire layer during the session. Visibility, locking, navigation and selection stay outside history.
- When replaying a content edit, select its layer automatically if editable. If hidden or locked, explain what blocks the operation and keep the step available for retry.

## Capabilities

### New Capabilities

- `page-text` — Place, format and finish editable rich text boxes alongside ink.
- `item-selection` — Target overlapping items, enclose a set and move or delete that set as one action.
- `page-history` — Undo and redo content and layer structure across a page while respecting current protections.

### Modified Capabilities

- `page-layers` — Explain recoverable deletion and preserve confirmation and selection rules when history removes a layer.
- `editor-viewport` — Route navigation, text input and item gestures independently and include complete text layouts in Fit.
- `editor-presentation` — Expose editing, selection and history controls with accessible feedback on desktop and compact screens.

## Impact

This extends the web page model, editor reducer and selectors, viewport input and rendering, tool controls, Layers panel, tests and documentation. The design proposes [ProseMirror](https://prosemirror.net/docs/guide/) for the active box and [DOMPurify](https://github.com/cure53/DOMPurify) for rich paste. The web package and pnpm lockfile will need updates during implementation.

[Phase 3, issue #1](https://github.com/danielreynolds1/notesense/issues/1) supplies stroke geometry, ordered items and whole-gesture ink edits. This change consumes that work. The page and its history remain in memory. [Phase 5, issue #3](https://github.com/danielreynolds1/notesense/issues/3) owns local storage. Permanent grouping, cross-layer movement and embedded media are outside Phase 4.
