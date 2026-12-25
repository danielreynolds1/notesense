# NoteSense web editor

The editor opens one blank, unbounded page. **The session lives in memory. Reloading or closing the tab clears it.** No account or note service is required.

Draw a diagram on one layer and highlight it on another. You can erase whole strokes, hide a layer or change the order of the layers. The editor starts in **Pan** with no sample content. Text entry and saving are future work.

## Development

Use Node.js 22.12+ on the 22.x line, 24.x, or 26+. [Install pnpm](https://pnpm.io/installation) and run all commands from `web/`. Check that `pnpm --version` matches the version pinned in [package.json](package.json) under `packageManager`.

If you're switching an existing checkout to pnpm, remove its old `web/node_modules/` directory once before installing. Keep the committed `pnpm-lock.yaml`.

```sh
pnpm install --frozen-lockfile
pnpm peers check
pnpm exec playwright install chromium
pnpm run dev
```

Open the local URL printed by Vite. Stop the server with Ctrl+C.

## Styling

Use Tailwind CSS v4 utilities in the React components. [The shared stylesheet](src/styles.css) loads Tailwind, defines the NoteSense colour palette and checkerboard, and names the responsive variants. Both the app and the Chromium test project load this entry through the same Vite configuration.

- Use the default spacing, type, weight and radius scales. Use theme colours such as `bg-accent`, `text-muted` and `border-line` for shared roles.
- Use `compact-tools` at 800px, `compact-nav` at 740px, `stacked` at 680px, `icon-nav` at 520px and `compact-header` at 375px. Each variant includes its boundary and all narrower widths.
- Keep class names complete so Tailwind can detect them at build time. Share repeated treatments in React. Oxfmt sorts classes against the shared stylesheet with `pnpm run format`. Use `pnpm run format:check` to check the order without rewriting files.
- [LayerStack](src/ui/viewport/LayerStack.tsx) uses one SVG view box for the visible page. The optional fixture renderer sets `left`, `top`, `width` and `height` directly from the projection to test fractional CSS pixels. Tailwind handles positioning and all other presentation.

## Controls

| Action                                                               | Result                                                                                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Select Pan and drag with a mouse, stylus or finger                   | Move around the page in any direction                                                         |
| Select Pen or Highlighter, then press and drag                       | Draw on the selected visible, unlocked layer. Tap to make a dot                               |
| Tap with Eraser                                                      | Remove the frontmost stroke under the circle on the selected layer                            |
| Drag with Eraser                                                     | Remove every stroke the circle touches on that layer                                          |
| Choose a colour or width                                             | Change the next stroke for that tool. Widths are in page units                                |
| Turn on Draw with touch                                              | Allow a finger to use the active ink tool                                                     |
| Press Escape before release                                          | Cancel the current edit                                                                       |
| Drag with the middle mouse button                                    | Pan temporarily                                                                               |
| Hold Space with the page focused and drag with the left mouse button | Pan temporarily until you release the mouse button                                            |
| Turn the mouse wheel over the page                                   | Zoom towards or away from the point under the cursor                                          |
| Focus the canvas with Tab and use the arrow keys                     | Move the view by 64 screen pixels per key press                                               |
| Use the minus and plus buttons                                       | Zoom around the current centre                                                                |
| Fit                                                                  | Show all visible notes, including those off screen. An empty page returns to the initial view |
| Reset                                                                | Return to (0, 0) at 100% without changing layers                                              |
| Add layer                                                            | Create and select a visible layer on top                                                      |
| Select a layer by name                                               | Change the selection without reordering or showing it                                         |
| Toggle the eye button                                                | Hide or show the layer without losing its contents                                            |

The navigation bar shows the page coordinates under the centre of the view. X increases to the right and Y increases downwards. To zoom into a detail, point at it and turn the wheel. The detail stays under the cursor as the centre changes. The plus and minus buttons keep the centre fixed.

The Layers panel lists the frontmost layer first. The white background is permanent and read-only.

## Drawing and highlighting

Use the left mouse button or a stylus tip. Each stroke has a fixed width regardless of pressure. Light smoothing preserves sharp corners and the start and end of your stroke. The Pen and Highlighter remember their own settings until reload. Tab to a control and press Space or Enter to select a tool. The colour and width lists also accept the first letters or digits of an option.

**Draw with touch** starts off. With Pen, Highlighter or Eraser selected, the editor ignores contacts the browser identifies as touch. Turn the switch on to draw or erase with a finger. Choose Pan to move the page with a finger in either mode. Only the pointer that started a gesture can finish it.

Try annotating a diagram in a new session.

1. Rename Layer 1 to **Notes**. Select Pen, choose Blue and 4 units, then draw a box and an arrow.
2. Choose Add layer and rename the new layer to **Review**. Select Highlighter and draw across the arrow. Retrace part of the stroke before releasing. The tint stays even. Lift and draw again to deepen it.
3. Hide Review to see the original diagram. Show Review to restore both highlights in the same place.
4. Keep Review selected. Tap the overlap with Eraser to remove the second highlight. The original tint returns and the drawing on Notes stays intact.

If a layer is hidden or locked, the Layers panel explains how to make it editable. Panning still works. Switching tools, losing the target, resizing the canvas or switching away from the window during a stroke cancels the preview. Wait for release before zooming or navigating.

## Erasing

The eraser circle stays the same size on screen as you zoom. A tap removes one whole stroke, including a dot. Move more than three screen pixels from the press to sweep across several strokes. The proposed removals disappear as you move. Press **Escape before releasing** to bring them all back, or release to confirm. **There is no undo after release.**

## Managing layers

Open the **…** menu on a note layer to act on that row without changing the selection. Use Enter or Space to open it, the arrow keys to navigate and Escape to dismiss.

**Rename** edits the name in place. Press Enter or choose Save to commit. Press Escape, choose Cancel or leave the editor field and its buttons to discard the draft. Names must be non-empty and unique after trimming spaces and ignoring case. The name Background is reserved. New layers take the first available number. For example, with Layer 1 and Layer 3 present, Add layer creates Layer 2.

**Lock** protects the contents of a layer. **Unlock** removes that protection. Visible locked layers still appear in Fit. You can select, hide or show a locked layer, and unlocking a hidden layer leaves it hidden. A hidden or locked selection has no edit target. The editor never redirects edits to another layer.

**Move up** brings a layer one place towards the front. **Move down** sends it one place towards the back. Where notes overlap, the higher layer appears on top. Both commands work on hidden and locked layers and preserve the selection and view.

**Drag the dotted handle** to move several places at once, or use the menu commands for keyboard control. Release at the purple line to move the layer. Hold near the top or bottom of the list to scroll during a drag. Escape or releasing outside the list cancels. On touch screens, swipe elsewhere in the list to scroll and select Pan to drag the white canvas.

**Delete** asks for confirmation by name every time, even for hidden or empty layers. Cancel has initial focus. Choose Delete layer to remove the layer and all its notes. **There is no undo.** Locked layers and the last note layer cannot be deleted.

Deleting the selection selects the row directly below it, or the row above when deleting the lowest note layer. This preserves the neighbour's lock and visibility. Deleting another row keeps the current selection.

## Verification

`pnpm run check` runs the following commands in order. It stops at the first failure and leaves source files unchanged.

| Command                 | Check                                                                                            |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm run format:check` | Oxfmt formatting                                                                                 |
| `pnpm run lint`         | Oxlint rules, including React hooks, accessibility and import direction. Warnings fail the check |
| `pnpm run typecheck`    | Strict TypeScript for source, tests and configuration                                            |
| `pnpm run test:unit`    | Geometry, page operations, reducer and selectors in Node                                         |
| `pnpm run test:browser` | Controls, focus, layout and rendering in headless Chromium                                       |

Use `pnpm run format` to rewrite formatting and `pnpm run lint:fix` to apply automatic lint fixes. Run `pnpm run build` to generate static assets in `dist/`, then `pnpm run preview` to serve them locally.

Run `pnpm run bench:ink` to compare the SVG renderer and a Canvas 2D reference in headless Chromium. The [benchmark](tests/benchmark/run.mjs) builds a test editor in memory and drives the same inputs on both renderers. It checks colours, taps and the final curve endpoint. Times are in milliseconds and vary with the machine and browser load. No timing thresholds gate `pnpm run check`.

## Updating dependencies

Use `pnpm install --frozen-lockfile` to reproduce the committed versions. For an upgrade, run `pnpm outdated` and check the latest stable releases against the supported Node.js versions and peer requirements.

Update related packages together. For example, `pnpm update react react-dom` stays within the declared ranges. Keep Tailwind and its Vite plugin aligned, and match Vitest to the exact version required by `@vitest/browser-playwright`. If Playwright changes, run `pnpm exec playwright install chromium` again.

Run `pnpm peers check`, `pnpm run check` and `pnpm run build`. Review the lockfile diff and commit it with any manifest changes. If a release has to wait, record the blocking dependency or failing check.

## State and rendering

- [The model](src/model/) owns immutable page data and viewport maths. Background content stays separate from the ordered note layers. Page coordinates survive changes to the view.
- [The editor reducer](src/editor/reducer.ts) applies typed actions to the page and view session. IDs enter with actions so updates are deterministic. [Selectors](src/editor/selectors.ts) derive the panel, edit target, navigation readout and visible items.
- Each edit starts with a unique gesture ID, the selected editable layer and the current tool settings. A preview leaves the page untouched. A matching release appends a stroke or removes the hit strokes in one page update. A miss, cancellation or late release leaves the page unchanged. Prior item arrays remain intact, but the editor keeps no undo history and saves nothing on reload.
- A change of tool, target or view cancels the edit, even if the original selection becomes editable again before release. Renaming or moving the same layer preserves the edit. Colour and width changes apply to the next stroke.
- [Editor](src/ui/Editor.tsx) binds the reducer once. The panel, viewport and navigation bar receive their own inputs and actions. Keep related changes together in the reducer and compute derived values directly.
- [LayersPanel](src/ui/layers/LayersPanel.tsx) owns one interaction at a time. A menu, rename draft, drag preview or deletion prompt targets a layer by ID. The menu and [drag handle](src/ui/layers/useLayerDrag.ts) share the same move action. Previewing a drop leaves the page unchanged.
- [Viewport input](src/ui/viewport/useViewportInput.ts) captures one pointer, measures the surface and collects page points at the starting zoom. It updates the local preview at most once per frame and processes the release synchronously. Cancellation and unmount release capture and discard any pending frame.
- [Ink](src/model/ink.ts) keeps each stroke's ID, brush (tool, colour, width and opacity), smoothed page points and bounds in memory. A dot is a single point. The bounds include the round ends and half the width on each side. Screen positions and temporary previews stay outside the page.
- [The eraser](src/model/eraser.ts) checks every segment of the sweep against the original strokes on the selected layer. It converts the eight-pixel radius to page units and includes the painted edges. The preview omits matching IDs only on that layer.
- [LayerStack](src/ui/viewport/LayerStack.tsx) renders each stroke once as an SVG path or circle in page coordinates. Panning and zooming change the shared view box. A draft draws above the earlier strokes on its own layer and below higher layers. The browser tests also supply a renderer for [overlapping marks](tests/browser/fixtures/marks.tsx). Only on-screen items are rendered. Fit uses the bounds of every visible layer before clipping.
