# Design

## Context

See the [proposal](proposal.md#why) and [layer requirements](specs/page-layers/spec.md). Paths below are relative to `web/`.

The page stores note layers back to front. The panel displays the reverse order, and the viewport paints visible items in storage order. The white background lives outside the array. The editor already owns the page, selected ID and view in one reducer.

Two assumptions in the current implementation no longer hold. Counting rows to generate the next name can reuse an existing name after deletion. Treating an absent edit target as evidence that the selection is hidden would mislabel visible locked layers.

## Goals / Non-Goals

**Goals**

- Keep layer identity stable across name, order and state changes. Apply each accepted operation once, with no intermediate invalid selection.
- Share validation and ordering rules across pointer, touch and keyboard input. Keep DOM measurements, focus and draft text out of the page.
- Exercise the real rendering and Fit paths using the existing test marks, even before authoring tools exist.

**Non-goals**

- Introducing a second editor store, a general command framework, a drag library or a persisted document format.
- Implementing an authoring tool to demonstrate locking. The edit target is the contract future tools will consume.

## Decisions

### 1. Give the page model ownership of layer invariants

Extend `NoteLayer` in `src/model/page.ts` with a required `locked` flag initialised to false. Keep the existing page operations as the public interface and put shared name validation and allocation in `src/model/layerNames.ts`. Centralise immutable rename, move, lock and removal operations in the model. Use stable IDs throughout. Return the original page for missing IDs, invalid operations and unchanged results. Copy only the affected array and changed row, preserving item references and coordinates.

Use the same name comparison for manual and automatic names. Trim leading and trailing whitespace, preserve the entered case for display and compare lowercase keys, including hidden and locked layers. Exclude the target ID during rename so a case-only correction works. Reserve the displayed background label. Allocate the lowest free positive `Layer N` using a set of occupied keys. This avoids collisions without a separate counter that could drift from user-entered names.

### 2. Share one move operation between the menu and the handle

Use a single move instruction carrying the moving ID, a different target ID and the side of the target in panel terms, `above` or `below`. Move up targets the row above and places the source above it. Move down does the inverse. Pointer input uses the same instruction for any distance. A stale screen index could target a different layer after a reorder.

Resolve both IDs against current data. Remove the source before finding the destination slot. In the back-to-front array, insert immediately after the target for `above` and immediately before it for `below`. Keep the original array for a no-op. Only note layers can be anchors. No second order or per-layer z-index is needed.

```text
Move D above A          Before       After
Panel, front first      A B C D      D A B C
Paint, back first       D C B A      C B A D
Selected ID             B            B
```

Keep `projectedItems`, `LayerStack` and Fit driven by the existing page. Selection never raises a layer. The viewport has no reorder-specific update.

### 3. Separate selection, editability and deletion

Extend the discriminated actions in `src/editor/reducer.ts` with rename, move, set lock and confirmed removal. Keep ID creation in the existing add handler. Delegate validation to the model and preserve the view, pending Fit and selection for changes that leave the selected layer present.

Derive the following in `src/editor/selectors.ts` and share the removal guard with the model.

| Decision | Rule |
| --- | --- |
| Render and include in Fit | Visible, regardless of lock or selection |
| Receive content edits | Selected, visible and unlocked |
| Allow deletion | Unlocked and at least two note layers exist |
| Allow a move in one direction | A note layer exists on that side, regardless of visibility or lock |
| Report selection | Read the selected row's name, visibility and lock independently |

Replace the panel's `activeName` shortcut with information derived from the selected row. Expose both restrictions when applicable. A hidden or locked selection has no edit target. This keeps all future tools from choosing another visible layer by accident.

On confirmation, check the ID, lock and layer count again. When the target is selected, take the neighbour at index minus one in the original paint array, falling back to index plus one. Commit removal and selection together in the editor reducer. Skipping a hidden or locked neighbour would silently change which row the user lands on. Removing an unselected row leaves the selected ID intact.

### 4. Keep transient interactions in the Layers panel

`src/ui/Editor.tsx` keeps one editor reducer. Pass `LayersPanel` derived rows and a narrowly typed layer action callback. Each `LayerRow` receives its row and the relevant handlers. Keep the background as a separate static row. Retain the import boundaries enforced by Oxlint and strict TypeScript.

Use one discriminated panel interaction value for idle, menu, rename, confirmation or drag, keyed by layer ID. Store a draft only during rename and a proposed drop only during drag. Derive command availability, validation and selected status from the current rows. Independent state flags and effects that copy props or repair selection would allow conflicting interactions. Reserve refs for DOM focus, pointer capture and gesture bookkeeping.

| Component under `src/ui/layers/` | Responsibility |
| --- | --- |
| `LayersPanel.tsx` | Own the current interaction, resolve the target by ID, announce results and coordinate focus |
| `LayerRow.tsx` | Keep selection, visibility, actions and handle separate. Describe lock and visibility without relying on colour |
| `LayerActionsMenu.tsx` | Offer named commands, keyboard traversal, disabled states and dismissal. Keep the popup within the screen and clear of list clipping |
| `LayerNameEditor.tsx` | Focus the inline field, expose errors, support Enter and Escape plus explicit Save and Cancel buttons |
| `DeleteLayerDialog.tsx` | Name the target, explain removal of its contents, initially focus Cancel and dispatch removal only on explicit confirmation |

Open the menu without selecting its row. On dismissal or a completed rename, lock or menu move, restore focus to the originating action button. Let Escape cancel the current interaction. Keep an invalid rename open for correction and never commit on blur. Use a modal dialog for every permitted deletion, including an empty layer. After a successful deletion, focus the resulting selection button. Use the row ID to find the button after the DOM updates. Focus work must never dispatch another selection action.

### 5. Keep the drag preview separate from the page

Handle pointer input in `src/ui/layers/useLayerDrag.ts` at the handle. Capture one primary pointer, scope touch gesture suppression to the handle and leave ordinary list scrolling and canvas panning alone. Compare the pointer with the midpoints of eligible note rows to find the gap. Exclude the moving row, use the nearest note as the anchor and show an insertion marker. Recompute relative to the scrolled list when it moves. Ignore unrelated pointers.

Commit once on a valid release, including a release over the final gap above the background. Clear the gesture before releasing capture. Escape, pointer cancellation, premature capture loss and invalid drops discard the preview. Mutating the page on every pointer move would require rollback and repeatedly repaint overlapping marks. Menu commands remain available when dragging is inconvenient.

## Risks / Trade-offs

- [An action on a different row could change the edit target] → Test all row operations with another ID selected. Verify both selection and actual paint order using overlapping marks.
- [Long names and menus can crowd the narrow panel] → Allow the label to shrink, preserve its full accessible name and test the first and last rows in a scrolling list at desktop and phone widths.
- [A stale command could delete the wrong layer] → Bind the confirmation to an ID, check eligibility again and reject a missing target. There is no undo in this phase.
- [A page has no authored notes in production yet] → Use the existing browser fixtures to verify visible locked marks, hidden contents and deletion. Keep fixtures out of the application.

## Migration Plan

Initialise new in-memory layers and update typed test fixtures together. There are no saved pages, API contracts or database migrations. Deploy the checked static web build. Reverting to the previous build restores the prior controls. Reloading either version clears the session.
