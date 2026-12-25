# NoteSense web editor

The editor opens one blank, unbounded page. **The session lives in memory. Reloading or closing the tab clears it.** No account or note service is required.

The editor supports navigation and layer management. Ink, text entry and saving are future work. The application starts without sample content.

## Development

Use Node.js 22.12+ on the 22.x line, 24.x, or 26+ with npm. Run these commands from `web/`.

```sh
npm ci
npx playwright install chromium
npm run dev
```

Open the local URL printed by Vite. Stop the server with Ctrl+C.

## Styling

Use Tailwind CSS v4 utilities in the React components. [The shared stylesheet](src/styles.css) loads Tailwind, defines the NoteSense colour palette and checkerboard, and names the responsive variants. Both the app and the Chromium test project load this entry through the same Vite configuration.

- Use the default spacing, type, weight and radius scales. Use theme colours such as `bg-accent`, `text-muted` and `border-line` for shared roles.
- Use `compact-nav` at 740px, `stacked` at 680px, `icon-nav` at 520px and `compact-header` at 375px. Each variant includes its boundary and all narrower widths.
- Keep class names complete so Tailwind can detect them at build time. Share repeated treatments in React. Oxfmt sorts classes against the shared stylesheet with `npm run format`. Use `npm run format:check` to check the order without rewriting files.
- Only [LayerStack](src/ui/viewport/LayerStack.tsx) uses inline styles in the app. React sets `left`, `top`, `width` and `height` directly from the projection so notes retain fractional CSS pixels at any zoom. Tailwind handles absolute positioning and all other presentation.

## Controls

| Action                                           | Result                                                                                        |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| Drag the page with a mouse, pen or finger        | Pan in any direction                                                                          |
| Focus the canvas with Tab and use the arrow keys | Move the view by 64 screen pixels per key press                                               |
| Use the minus and plus buttons                   | Zoom around the current centre                                                                |
| Fit                                              | Show all visible notes, including those off screen. An empty page returns to the initial view |
| Reset                                            | Return to (0, 0) at 100% without changing layers                                              |
| Add layer                                        | Create and select a visible layer on top                                                      |
| Select a layer by name                           | Change the selection without reordering or showing it                                         |
| Toggle the eye button                            | Hide or show the layer without losing its contents                                            |

The navigation bar shows the page coordinates under the centre of the view. X increases to the right and Y increases downwards. The Layers panel lists the frontmost layer first. The white background is permanent and read-only.

## Managing layers

Open the **…** menu on a note layer to act on that row without changing the selection. Use Enter or Space to open it, the arrow keys to navigate and Escape to dismiss.

**Rename** edits the name in place. Press Enter or choose Save to commit. Press Escape, choose Cancel or leave the editor field and its buttons to discard the draft. Names must be non-empty and unique after trimming spaces and ignoring case. The name Background is reserved. New layers take the first available number. For example, with Layer 1 and Layer 3 present, Add layer creates Layer 2.

**Lock** protects the contents of a layer. **Unlock** removes that protection. Visible locked layers still appear in Fit. You can select, hide or show a locked layer, and unlocking a hidden layer leaves it hidden. A hidden or locked selection has no edit target. The editor never redirects edits to another layer.

**Move up** brings a layer one place towards the front. **Move down** sends it one place towards the back. Where notes overlap, the higher layer appears on top. Both commands work on hidden and locked layers and preserve the selection and view.

**Drag the dotted handle** to move several places at once, or use the menu commands for keyboard control. Release at the purple line to move the layer. Hold near the top or bottom of the list to scroll during a drag. Escape or releasing outside the list cancels. On touch screens, swipe elsewhere in the list to scroll and drag the white canvas to pan.

**Delete** asks for confirmation by name every time, even for hidden or empty layers. Cancel has initial focus. Choose Delete layer to remove the layer and all its notes. **There is no undo.** Locked layers and the last note layer cannot be deleted.

Deleting the selection selects the row directly below it, or the row above when deleting the lowest note layer. This preserves the neighbour's lock and visibility. Deleting another row keeps the current selection.

## Verification

`npm run check` runs the following commands in order. It stops at the first failure and leaves source files unchanged.

| Command                | Check                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `npm run format:check` | Oxfmt formatting                                                                                 |
| `npm run lint`         | Oxlint rules, including React hooks, accessibility and import direction. Warnings fail the check |
| `npm run typecheck`    | Strict TypeScript for source, tests and configuration                                            |
| `npm run test:unit`    | Geometry, page operations, reducer and selectors in Node                                         |
| `npm run test:browser` | Controls, focus, layout and rendering in headless Chromium                                       |

Use `npm run format` to rewrite formatting and `npm run lint:fix` to apply automatic lint fixes. Run `npm run build` to generate static assets in `dist/`, then `npm run preview` to serve them locally.

## State and rendering

- [The model](src/model/) owns immutable page data and viewport maths. Background content stays separate from the ordered note layers. Page coordinates survive changes to the view.
- [The editor reducer](src/editor/reducer.ts) applies typed actions to the page and view session. IDs enter with actions so updates are deterministic. [Selectors](src/editor/selectors.ts) derive the panel, edit target, navigation readout and visible items.
- [Editor](src/ui/Editor.tsx) binds the reducer once. The panel, viewport and navigation bar receive their own inputs and actions. Keep related changes together in the reducer and compute derived values directly.
- [LayersPanel](src/ui/layers/LayersPanel.tsx) owns one interaction at a time. A menu, rename draft, drag preview or deletion prompt targets a layer by ID. The menu and [drag handle](src/ui/layers/useLayerDrag.ts) share the same move action. Previewing a drop leaves the page unchanged.
- [Viewport input](src/ui/viewport/useViewportInput.ts) keeps the drag start in a ref. Its effect observes the size of the page surface and disconnects on unmount.
- [LayerStack](src/ui/viewport/LayerStack.tsx) places items in paint order. The browser tests supply a renderer and [overlapping marks](tests/browser/fixtures/marks.tsx) through the same interface. Only on-screen items are rendered. Fit uses the bounds of every visible layer before clipping.
