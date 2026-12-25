# Phase 4 verification

## Automated checks

At commit `76cc9a5`, the frozen pnpm install and peer check passed. `pnpm run check` passed formatting, lint, strict TypeScript, 115 unit tests and 148 Chromium tests. The production build completed without warnings. The rich text engine is preloaded separately so tapping a box can focus it immediately. `openspec validate --all --strict` passed both changes and all three existing specs.

Regression tests cover changing paragraph styles across differently aligned blocks, switching a whole list between bullets and numbers, pasting named colours and aligned paragraphs, and narrowing a label with a character wider than 48 page units. The measured width keeps that character inside the box through editing, selection, Undo and Redo.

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

- **Simulated input.** Chromium touch emulation with drawing off could create, format, select and delete text. Rectangle and Lasso each enclosed a box and a stroke and Delete selection removed them together. Undo restored both IDs in order. The desktop run used simulated pen strokes and a mouse for controls. Chromium's composition API confirmed 仮名 and then began 未確定. Locking and unlocking the layer retained only the confirmed text, including after Undo and Redo. Browser tests also covered shortcut ownership and late input.
- **Physical input.** A touchscreen, stylus and interactive OS input method were unavailable. On hardware, check the onscreen keyboard opening and dismissal, formatting with a touch selection, capture during a pen drag, and accepting or interrupting an IME candidate while changing layer protection. Only confirmed text should remain.

## Dense mixed page

Run `pnpm run bench:selection` in `web/`. The harness builds in memory and drives production editor code on an 840 × 600 canvas at 100% zoom. The Phase 3 fixture has 3,000 pen strokes on Notes and 25 highlights on Review. One formatted box is inserted every 100 strokes on Notes. All 30 boxes render without a live editor.

Ten runs per shape used 320 movement samples in batches of 16. Three edges wobble in the margins. The fourth edge either cuts the page at x = 0 or encloses all Notes. The final preview and release matched the independently expected IDs in paint order on every run. No Review highlights were selected. Times below are milliseconds, median / 95th percentile, on the machine above.

| Expected items | Preview DOM update | Next frame after input | Release DOM update | Next frame after release |
| --- | --- | --- | --- | --- |
| 1,450 | 18.4 / 21.3 | 33.3 / 35.1 | 1.0 / 1.4 | 16.2 / 18.2 |
| 3,030 | 21.0 / 22.8 | 33.3 / 34.8 | 1.1 / 1.2 | 15.0 / 17.3 |

Preview timing starts with a batch of pointer moves and includes waiting for the scheduled animation frame. Release here repeats the last preview point. A different release point recomputes the enclosure. Frame times measure the next browser animation callback, which may precede physical display.

| Stage | JavaScript heap after garbage collection (MiB) |
| --- | ---: |
| Loaded | 12.1 |
| After lassos and clearing selection | 12.8 |
| After 12 sweeps erasing 1,200 strokes | 11.8 |
| After 12 Undos | 13.6 |
| After removing Notes | 9.7 |
| After Undo restores Notes | 12.8 |
| After drawing a new stroke and discarding Redo | 13.6 |

Both recovery paths restored all 3,055 items in order. The measurements cover the Chromium JavaScript heap only. They exclude native rendering allocations and are observations from this run, with no fixed timing or memory threshold. The separate `pnpm run bench:ink` checks also passed. Compared emitted application scripts with Vite's module lists and checked that neither bundle contains test, fixture or benchmark modules.
