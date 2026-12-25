# Tasks

Work in `web/`. Follow the [design](design.md#decisions) and verify the [presentation scenarios](specs/editor-presentation/spec.md) using rendered behaviour and computed styles. Keep all existing viewport and layer assertions.

## 1. Connect Tailwind to the web package

- [x] 1.1 Run `npm ci`, install Chromium with `npx playwright install chromium` and run `npm run check` to establish the current result. Record any existing failures separately from migration regressions.
- [x] 1.2 Add `tailwindcss@4` and `@tailwindcss/vite@4` as development dependencies, update the npm lockfile and register Tailwind alongside React in `vite.config.ts`. Verify `npm ls tailwindcss @tailwindcss/vite` resolves compatible v4 packages.
- [x] 1.3 Create `src/styles.css` with the Tailwind import, NoteSense theme colours and inclusive responsive variants. Import it from `src/main.tsx` and `tests/browser/setup.ts`. Have the Vitest browser project extend the Vite config and load the setup file. Remove the duplicate React plugin and verify `npm run build`, `npm run test:unit` and `npm run test:browser` run with the existing projects.
- [x] 1.4 Configure Oxfmt class sorting against `./src/styles.css`. Document the stylesheet, default scales, colour tokens and formatting workflow in `README.md`. Check that `npm run format` sorts a JSX class list and `npm run format:check` passes without rewriting files.

## 2. Migrate the editor frame and viewport

- [x] 2.1 Extend `tests/browser/editor.test.tsx` to check the header at 375 and 376px and the panel position at 680 and 681px. Restore the original viewport after each resize test. Verify these transitions and the existing 320 by 700 layout against the current editor with `npm run test:browser`.
- [x] 2.2 Migrate the grid, header, brand and session label in `src/ui/Editor.tsx` to utilities. Preserve named grid areas and the compact panel height. Retire the corresponding rules from `editor.css`. Verify the header stays on one line, the document fits at 320px and the standalone viewport measurement test still passes.
- [x] 2.3 Migrate `src/ui/viewport/PageViewport.tsx` to utilities for relative positioning, clipping, touch input, cursors, the white surface and inset keyboard focus. Remove the old canvas rules. Extend browser checks to confirm visible keyboard focus and touch handling, then run the existing drag, cancellation, blank canvas and resize tests.
- [x] 2.4 In `src/ui/viewport/LayerStack.tsx`, move absolute positioning into a utility and leave only the projected `left`, `top`, `width` and `height` values inline. Use the mark fixture in `tests/browser/navigation.test.tsx` to verify the [125% example](specs/editor-presentation/spec.md#scenario-zoom-a-mark-between-whole-pixels), unchanged control sizes and existing two-layer alignment at 200%. Document the four-property exception in `README.md`.

## 3. Migrate navigation and layer controls

- [x] 3.1 Give icon buttons and labelled actions shared utility styles, including enabled hover, disabled and focus states. Size icons through utilities in `src/ui/Icon.tsx` and its callers while preserving the artwork. Verify the icons inherit the correct control colours and the buttons retain their accessible names.
- [x] 3.2 Convert `src/ui/NavigationBar.tsx` and remove `navigation.css` and its import. Extend navigation browser tests at 740 and 741px for pan help and at 520 and 521px for coordinates and action labels. Verify Fit and Reset remain accessible and the disabled zoom button shows no enabled hover feedback at the zoom limit.
- [x] 3.3 Convert `src/ui/layers/LayersPanel.tsx` and `LayerRow.tsx`, including thumbnails, read-only background, separate selection and visibility states, scrolling and the screen-reader status. Remove `layers.css` and its import. Extend `tests/browser/layers.test.tsx` to verify a hidden selection stays highlighted through keyboard focus and hover, and adding a layer to a scrolled list reveals it without scrolling the page.
- [x] 3.4 Remove the remaining `editor.css` import and file, including legacy resets and shared selectors. In `tests/browser/editor.test.tsx`, compare computed label sizes, weights and gaps, the purple action colour, icon button dimensions and radii, and secondary text against the [wide-screen scenarios](specs/editor-presentation/spec.md#requirement-use-a-consistent-visual-scale-for-equivalent-controls). Verify the complete browser suite passes with only the shared stylesheet.
- [x] 3.5 Check `src/` for residual component CSS, inline styles, dynamically constructed utility names and one-off values that duplicate the old scale. Verify only the shared CSS entry and the four geometry properties remain, and check the documented conventions against the migrated code.

## 4. Verify the complete migration

- [x] 4.1 From the updated lockfile run `npm ci`, `npx playwright install chromium`, `npm run check` and `npm run build`. Confirm both test projects pass, the checks leave source unchanged and the production build emits CSS.
- [x] 4.2 Compare `npm run dev` and `npm run preview` at 1120 by 760 and 320 by 700. Verify the same palette, layout, focus outlines, readable labels, panning, zoom, Fit, Reset and layer controls in both. Check for horizontal overflow, missing styles and browser errors, then stop the servers.
