# Tasks

Use the [layer scenarios](specs/page-layers/spec.md) and [design](design.md). Paths and npm commands below are relative to `web/`. Run `npm run check` before starting and after each group. It checks Oxfmt, Oxlint, TypeScript, unit tests and Chromium tests. Mark verified tasks complete and commit the corresponding code, tests, documentation and checklist at each passing checkpoint. Keep unrelated edits out of these commits.

## 1. Add row actions and protect layer contents

- [x] 1.1 Add the required `locked` flag and immutable lock operation in `src/model/page.ts`. Update explicit layer fixtures in `tests/unit/reducer.test.ts` and `tests/browser/navigation.test.tsx`. Verify new layers start unlocked, visibility changes retain locks, and repeated or unknown requests preserve identity in `tests/unit/page.test.ts`. Run `npm run typecheck`.
- [x] 1.2 Add a typed lock action in `src/editor/reducer.ts` and expose the selected row, lock and edit eligibility in `src/editor/selectors.ts`. In `tests/unit/reducer.test.ts` and `tests/unit/selectors.test.ts`, cover all four visibility and lock combinations, no fallback target, unchanged selection and view, and visible locked items included in projection and Fit. Run `npm run test:unit`.
- [x] 1.3 Wire `src/ui/Editor.tsx`, `src/ui/layers/LayersPanel.tsx` and `LayerRow.tsx` to derived rows and narrow actions. Replace the hidden-only status. In `tests/browser/layers.test.tsx`, verify accessible descriptions for visible locked, hidden and combined states, independent selection and eye controls, and a background with no interactive controls.
- [x] 1.4 Add `LayerActionsMenu.tsx`, the panel's single interaction state, icons in `src/ui/Icon.tsx` and styles in `src/ui/layers/layers.css`. Start with working Lock and Unlock actions. In `tests/browser/layerActions.test.tsx`, check keyboard opening, traversal, Escape, focus return and acting on an unselected row without selecting it. Verify Tab order in the existing layer tests.
- [x] 1.5 Use `tests/browser/fixtures/marks.tsx` in the browser tests to verify locking keeps visible marks in Fit and unlocking a hidden layer leaves it hidden. Document row actions and lock behaviour in `README.md` and compare the controls with `npm run test:browser` results.

## 2. Rename layers and avoid name collisions

- [x] 2.1 Create `src/model/layerNames.ts` and use it in `src/model/page.ts` for manual names and automatic allocation. Test trimming, case-only corrections, blank and duplicate names, the reserved background label and the missing number between Layer 1 and Layer 3 in `tests/unit/layerNames.test.ts`. Include hidden and locked names in uniqueness checks.
- [x] 2.2 Connect immutable rename through `src/editor/reducer.ts`. In `tests/unit/page.test.ts` and `tests/unit/reducer.test.ts`, verify unchanged IDs, items, order, lock, visibility, selection and view, including renaming another layer. Check invalid and stale requests return the previous state with `npm run test:unit`.
- [x] 2.3 Add Rename to `LayerActionsMenu.tsx` and an inline `LayerNameEditor.tsx` under `src/ui/layers/`. In `tests/browser/layerActions.test.tsx`, test Enter and Save, Escape and Cancel, validation and correction, focus restoration, updated control labels and dismissal without an unintended save.
- [x] 2.4 Document naming rules and keyboard controls in `README.md`. Verify the examples in Chromium, including a long name at 320 CSS pixels with a readable field, reachable controls and no horizontal page scroll.

## 3. Reorder layers through the row menu

- [x] 3.1 Implement the [ID-based move operation](design.md#2-share-one-move-operation-between-the-menu-and-the-handle) in `src/model/page.ts`. In `tests/unit/page.test.ts`, exercise adjacent and multi-row moves both ways, original item references, unaffected relative order, self, missing and unchanged targets, and attempts to move the background.
- [x] 3.2 Add the move action and derive neighbouring IDs in `src/editor/reducer.ts` and `src/editor/selectors.ts`. In the corresponding unit tests, verify front-to-back rows against back-to-front paint order and preserve selection, coordinates, zoom, visibility and locks. Run `npm run test:unit`.
- [x] 3.3 Add Move up and Move down in `LayerActionsMenu.tsx`. Verify keyboard operation, row focus after moving, boundary commands disabled, and moving a hidden or locked layer without selecting it in `tests/browser/layerActions.test.tsx`.
- [x] 3.4 Extend `tests/browser/layers.test.tsx` with overlapping marks. Verify moving a row changes the actual frontmost mark at the same screen point and moving it back restores the original overlap. Document the two directions in `README.md` and run `npm run test:browser`.

## 4. Reuse the move operation for handle dragging

- [x] 4.1 Add the handle and insertion marker in `LayerRow.tsx` and `layers.css`. Implement pointer capture, gap detection and release in `src/ui/layers/useLayerDrag.ts`, wired through `LayersPanel.tsx`. In `tests/browser/layerDrag.test.tsx`, verify the preview leaves the stack unchanged and dropping D above A in A, B, C, D yields D, A, B, C with B still selected.
- [x] 4.2 Test release above the background, dropping outside the list, Escape, pointer cancellation, lost capture and unrelated pointer IDs in `tests/browser/layerDrag.test.tsx`. Verify cancellation removes the marker and a subsequent drag works. Compare resulting row and paint order with the equivalent menu moves.
- [x] 4.3 Document the handle and menu alternative in `README.md`. Verify mouse and touch interactions on wide and narrow layouts with a scrolled list. Check that dragging the handle leaves the view still, the list scrolls away from the handle, and a canvas drag still pans. Run `npm run test:browser`.

## 5. Confirm deletion and preserve a valid selection

- [x] 5.1 Add the shared removal guard and immutable removal in `src/model/page.ts`. Test rejection of locked, missing, background and final-layer targets, removal of hidden contents, preservation of survivors and adding after deletion without duplicate names in `tests/unit/page.test.ts`.
- [x] 5.2 Derive Delete availability in `src/editor/selectors.ts` and reduce confirmed removal atomically in `src/editor/reducer.ts`. In unit tests, cover selection below, fallback above, a hidden and locked neighbour, unselected removal, stale confirmation after locking, and preserved view and pending Fit. Run `npm run test:unit`.
- [x] 5.3 Add Delete to `LayerActionsMenu.tsx` and mount `DeleteLayerDialog.tsx` from `LayersPanel.tsx`. In `tests/browser/layerDeletion.test.tsx`, verify locked and last-layer commands are disabled and every eligible deletion opens a named dialog, including empty and hidden layers. Verify initial Cancel focus, Escape and Cancel leave contents intact and return focus.
- [x] 5.4 Confirm removal of selected middle and bottom rows and an unselected hidden row in Chromium. Check remaining order, selection, focus and accessible status, removal of the target's marks from Fit and preservation of other marks. Update `README.md` with the verified confirmation, neighbour and last-layer rules and the absence of undo.

## 6. Verify the complete editor

- [x] 6.1 Run `npm run check` and `npm run build`. Review the final component tree against the [state ownership decisions](design.md#4-keep-transient-interactions-in-the-layers-panel). Verify one editor reducer, narrow props, no consecutive hooks for related state, no effects that copy or repair state and no new model or editor dependencies on React or the DOM.
- [x] 6.2 Run `npm run preview` and exercise the built app on desktop and at 320 CSS pixels. Rename, move, lock, hide, show, unlock and delete across multiple rows. Verify the final menu is reachable at both ends of a long list, navigation and the background remain intact, reload starts a blank session and the console stays clean. Stop the preview server.

## Implementation note

The editor moved to Tailwind before implementation. The styles planned for `layers.css` in tasks 1.4 and 4.1 live alongside the controls in `src/ui/layers/` as Tailwind utilities.
