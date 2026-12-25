# Tasks

Work in `web/` throughout. Paths below are relative to that package. Follow the [module interfaces and npm scripts](design.md#decisions). Keep every step runnable without a notes backend. Run the relevant checks with each step and `npm run check` after every group. Add each test suite to that command when it has a real test.

## 1. Install Oxfmt and Oxlint before writing editor code

- [x] 1.1 Create the private npm package and run `npm install --save-dev oxfmt oxlint` first. Keep `package-lock.json` and a package-local `.gitignore`. Verify `npm ci` and `npm ls oxfmt oxlint` resolve both tools locally.
- [x] 1.2 Add `.oxfmtrc.json`, `.oxlintrc.json` and the four format and lint scripts. Apply the design's React, TypeScript and import rules. Use temporary probes to confirm `npm run format:check` rejects misformatted TSX and `npm run lint` rejects a conditional hook, a missing effect dependency and a React import in `src/model/`. Check each diagnostic and remove the probes.
- [x] 1.3 Add React, React DOM, Vite, `@vitejs/plugin-react`, TypeScript and matching types. Create `index.html`, `src/main.tsx`, `vite.config.ts` and strict `tsconfig.json`. Mount a blank root in Strict Mode. Start `npm run check` with `format:check`, `lint` and `typecheck` in that order. Verify a clean check, development startup and production build without sample content or competing lint tools.
- [x] 1.4 Install `vitest`, `@vitest/browser-playwright`, `playwright` and `vitest-browser-react`. Configure `vitest.config.ts` with disjoint Node and headless Chromium projects for `tests/unit/` and `tests/browser/`. Add the test scripts and verify `npx playwright install chromium` and `npm run check`. Add each suite to `check` with its first real test below.
- [x] 1.5 Document the supported Node version, clean install, browser setup, `npm run dev`, `npm run build` and write versus check commands in `README.md`. Follow the instructions and verify `npm run format` followed by `npm run check` is clean.

## 2. Implement the plain TypeScript model

- [x] 2.1 Add readonly points, sizes and bounds operations in `src/model/geometry.ts`. Cover negative coordinates, partial intersections, disjoint bounds and zero-size points in `tests/unit/geometry.test.ts`. Append `test:unit` to `check` and verify `npm run test:unit` and `npm run check` both run the tests.
- [x] 2.2 Define the page, read-only white background, note layers and bounded items in `src/model/page.ts`. In `tests/unit/page.test.ts` verify one initially visible empty layer, stable IDs and a background outside the editable stack.
- [x] 2.3 Add immutable append and visibility operations to `src/model/page.ts`. Test distinct names, back-to-front order, hiding all layers, restoration of overlapping items and unchanged input data.
- [x] 2.4 Implement projection, inverse projection, pan, zoom, resize and reset in `src/model/viewport.ts`. In `tests/unit/viewport.test.ts` verify fractional round trips, viewport offsets, repeated zoom cycles and the [200% drag example](specs/editor-viewport/spec.md#scenario-drag-across-the-origin-at-a-magnified-scale).
- [x] 2.5 Add visible rectangle and fit calculations to `src/model/viewport.ts`. Test the fit centre of (-100, 50), positive finite zoom for a single point or line, deferred fit at zero viewport size and reset for empty bounds.

## 3. Make editor state transitions explicit

- [x] 3.1 Define page and session state, a discriminated action union and an exhaustive pure reducer in `src/editor/reducer.ts`. Test initial selection and add, select and toggle actions in `tests/unit/reducer.test.ts`. Replay the same action against the same input to verify deterministic IDs and atomic add-and-select behaviour.
- [x] 3.2 Connect navigation actions to the viewport model. Test that panning, zooming, resizing, reset and fit preserve the page reference and selection. Fit must include visible items beyond the screen and ignore hidden outliers.
- [x] 3.3 Add `src/editor/selectors.ts` for front-to-back panel rows, edit target, readout and clipped items in paint order. In `tests/unit/selectors.test.ts` verify hidden selection yields no target, showing restores it, and computing rows never reorders the page.
- [x] 3.4 Temporarily import an editor module in `src/model/` and a UI module in `src/editor/`. Verify Oxlint reports `no-restricted-imports` for each forbidden direction, remove the probes and confirm `npm run check` passes.

## 4. Compose the React editor

- [x] 4.1 Initialise the page in `src/main.tsx` and bind one `useReducer` in `src/ui/Editor.tsx`. Render a white `src/ui/viewport/PageViewport.tsx` and a fixed readout in `src/ui/NavigationBar.tsx`. In `tests/browser/editor.test.tsx` verify the blank initial view, centre (0, 0) and 100% zoom. Append `test:browser` to `check` and confirm both suites run once.
- [x] 4.2 In `src/ui/viewport/useViewportInput.ts` observe the page surface with `ResizeObserver` and report size changes to the reducer. In the browser, verify the measured area excludes the toolbar, resizing preserves the centre and unmounting disconnects the observer. Confirm repeated measurements of the same size leave state unchanged.
- [x] 4.3 Build `src/ui/layers/LayersPanel.tsx` and `src/ui/layers/LayerRow.tsx` using typed row data and named callbacks. In `tests/browser/layers.test.tsx` verify the protected background, adding a third layer above a hidden one, selecting a lower or hidden row, and independent visibility by keyboard and pointer.
- [x] 4.4 Render projected items in `src/ui/viewport/LayerStack.tsx` through a typed `renderItem` slot. Supply overlapping marks from `tests/browser/fixtures/` only. Verify actual paint order, revealing the lower mark, restoring the upper one and unchanged stacking after selection.

## 5. Connect navigation and test the complete editor

- [ ] 5.1 Extend `src/ui/viewport/useViewportInput.ts` with pointer capture, a drag ref and focused arrow keys. In `tests/browser/navigation.test.tsx` test all four directions, pointer release, cancellation, lost capture and focus outside the page. Verify movement stops on cancellation or loss of capture.
- [ ] 5.2 Connect `src/ui/NavigationBar.tsx` to the derived readout and zoom, reset and fit callbacks. Verify the controls stay fixed, a blank view stays white at distant positions, reset preserves hidden layers, and empty fit returns to (0, 0) at 100%.
- [ ] 5.3 Exercise both layers through hide, pan, zoom, resize, show and fit in the browser. Check coincident marks remain 20 CSS pixels right of centre at 200% in the [alignment scenario](specs/editor-viewport/spec.md#scenario-zoom-and-resize-over-two-layers) and fit recovers off-screen marks without including hidden ones.
- [ ] 5.4 Check the React tree for one editor reducer, narrow props and no runs of related `useState` calls, including inside custom hooks. Verify effects only synchronise with external systems. Document state ownership, controls, in-memory lifetime and the full `check` sequence in `README.md`. Verify a failed check stops the sequence without rewriting source, and reload returns to a blank page.

## 6. Verify a clean production build

- [ ] 6.1 Run `npm ci`, `npx playwright install chromium`, `npm run check` and `npm run build` from a clean install. Start `npm run preview` and verify startup, navigation, layer selection and visibility without a note service, fixture content, false save indicators or browser errors.
