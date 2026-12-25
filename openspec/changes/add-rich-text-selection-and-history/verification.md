# Phase 4 verification

## Production walkthrough

Ran `pnpm run build` and served the output with `pnpm run preview` from `web/`. Drove headless Chromium 161.0.8219.4 with Playwright on macOS (Apple M2, 16 GiB) and stopped the server after the checks.

At 1366 × 900 and 320 × 700, the [issue #2](https://github.com/danielreynolds1/notesense/issues/2) sequence passed.

1. Draw one stroke, add and bold a label in one session, move it by (20, 30) and erase across both. Only the stroke disappears.
2. Undo four times. The stroke returns, the label moves back, the entire label disappears, then the page is blank. Redo four times and verify the original item IDs, positions, paint order and bold text at each step.
3. Undo the erasure and draw another stroke. Redo becomes unavailable.
4. Put a highlighter over the label on Layer 2. Hide and show it, move the layer below the label, then undo the reorder. Check the rendered items in paint order each time.
5. Hide and lock Layer 2, select Layer 1 and try Undo. The message names Layer 2 and both remedies. Showing it leaves the lock warning. Unlocking keeps the ink and Layer 1 selected. Explicit Undo selects Layer 2 and removes just its stroke. Redo restores it.
6. Compare Fit with the centre of the rendered bounds, including stroke radii, first for both layers and then just the highlight. Hiding both resets the fitted view. Reload returns to one blank note layer at the origin with Pan selected and empty histories.

## Input and accessibility

| Screen (CSS px) | Canvas (CSS px) | Layers |
| --- | --- | --- |
| 320 × 700 | 320 × 264 | Below |
| 680 × 700 | 680 × 255 | Below |
| 681 × 700 | 401 × 471 | Beside |

At each size, used Tab, Shift+Tab, Enter, Space and Escape to reach Pan, format a selection in bold, resume editing, finish, reopen with Edit, undo and redo the box, add and select layers, open and close the layer menu, Fit and Reset. The page had no horizontal scrolling. The canvas stayed above 200 px with popups closed. Checked the touch switch and Select separately on both sides of the 520 px toolbar breakpoint.

- **Simulated input.** Chromium touch emulation with drawing off could create, format, select and delete text. Rectangle and Lasso each enclosed a box and a stroke and Delete selection removed them together. Undo restored both IDs in order. The desktop run used simulated pen strokes and a mouse for controls. Browser tests exercised composition events, shortcut ownership, interrupted editing and late input.
- **Physical input.** A touchscreen, stylus and interactive OS input method were unavailable. On hardware, check the onscreen keyboard opening and dismissal, formatting with a touch selection, capture during a pen drag, and accepting or interrupting an IME candidate while changing layer protection. Only confirmed text should remain.
