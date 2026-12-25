# Proposal

## Why

NoteSense users can organise a page into layers but cannot yet put notes on it. [Phase 3, issue #1](https://github.com/danielreynolds1/notesense/issues/1) lets someone sketch a diagram on Notes, highlight it on Review and erase a highlight without damaging the diagram.

## What Changes

- Open in Pan and offer Pen, Highlighter and Eraser. Show the active tool, colour and thickness where relevant. Keep the controls usable by keyboard and on a phone.
- Preview lightly smoothed, fixed-width strokes as the user draws. Keep taps as dots. Preserve each stroke's appearance, identity, position and full extent through navigation and later tool changes.
- Give each highlighter stroke an even tint where it crosses itself. Separate passes build up colour in paint order.
- Erase whole strokes on the selected, visible, unlocked layer. Explain why editing is unavailable when the selection is hidden, locked or both. Cancel an interrupted gesture without redirecting it.
- Keep finger input available for Pan. With an ink tool selected, ignore touch on the page until the user enables **Draw with touch**.
- Support temporary panning with the middle mouse button or Space and a left drag. Zoom about the cursor with the wheel and about the view centre with the existing buttons.
- Commit a completed stroke or a sweep that erases several strokes as one content edit. Keep navigation and cancelled previews out of content changes.

## Capabilities

### New Capabilities

- `page-ink` — Draw, highlight and erase individual strokes in layer order, including previews, gesture ownership and cancellation.

### Modified Capabilities

- `editor-viewport` — Distinguish drawing from panning and specify the anchor for each way of zooming.
- `editor-presentation` — Expose tool settings, input hints and reasons editing is unavailable on wide and narrow screens.

## Impact

The change affects the web page model, editor reducer and selectors, viewport input and rendering, tool controls, tests and web documentation. It uses the existing [layer rules](../../../specs/page-layers/spec.md) and Fit behaviour. No new service, storage format or runtime dependency is planned.

Pressure-sensitive widths and partial erasing are outside this change. Text, item selection and undo/redo follow in [Phase 4](https://github.com/danielreynolds1/notesense/issues/2). The page remains in memory until [Phase 5](https://github.com/danielreynolds1/notesense/issues/3).
