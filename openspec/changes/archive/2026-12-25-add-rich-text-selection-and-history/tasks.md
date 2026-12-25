# Tasks

Paths and commands are relative to `web/`. Use the [web setup instructions](../../../../web/README.md#development) and [design](design.md). Mixed-item work builds on [Phase 3](https://github.com/danielreynolds1/notesense/issues/1), whose ink implementation is absent from the proposal baseline. Integrate with its stroke, gesture and tool contracts without introducing a second drawing system.

## 1. Represent and render ordered mixed content

- [x] 1.1 Check the Phase 3 integration points in the target checkout. Run the ink and layer tests and confirm one completed stroke and one sweep touching several strokes produce exactly two accepted edits with stable IDs and original ordering.
- [x] 1.2 Add the ProseMirror modules needed for model, state, view, commands, lists, keymaps and local history, plus DOMPurify, using the pinned pnpm. Verify the manifest and lockfile with `pnpm install --frozen-lockfile` and `pnpm peers check`.
- [x] 1.3 Extend `src/model/page.ts` and the item constructors with versioned [rich text](specs/page-text/spec.md) and page bounds. Restrict ink geometry and erasing to stroke items. Unit test mixed item ordering, normalised formatting, blank content, rejected invalid attributes and unchanged sibling references. Run `pnpm run typecheck`.
- [x] 1.4 Give `LayerStack` a static text renderer alongside the Phase 3 stroke renderer. Use the same typography for display and unit-scale measurement. In Chromium verify interleaved stroke, box and highlight order at 125% zoom, across layer moves and after hide/show.
- [x] 1.5 Extend projection and [Fit](specs/editor-viewport/spec.md) tests with clipped text, a locked off-screen box and a hidden outlier. Assert the specified (40, 45) centre, full last line and stable fractional dimensions across zoom and browser resize.
- [x] 1.6 Add a mixed-page data fixture with hidden and distant items. Round-trip its committed data through plain JSON in tests and verify identity, formatting, stroke geometry, order and layout survive without selection, UI objects or history. Describe the Phase 5 handoff in the README's state and rendering section.

## 2. Build page history and layer recovery

- [x] 2.1 Add reversible item changes and chronological Undo and Redo stacks to the editor reducer. Unit test stack transfer, replay on the same initial state, no partial application for missing targets, empty stacks on initialisation and a fresh edit invalidating Redo across layers.
- [x] 2.2 Record each accepted draw and erasure once. Test a sweep over nonadjacent strokes with text between them, repeated hits and an empty sweep. Verify one Undo restores exact IDs and paint slots and one Redo repeats the removal.
- [x] 2.3 Add the [content replay guard](specs/page-history/spec.md) and derived availability to the reducer and selectors. Verify both directions automatically select an eligible target, retain the view, stop on hidden or locked targets and succeed only on explicit retry after protection clears.
- [x] 2.4 Record accepted layer additions, removals, renames and moves by ID. Test restoring a hidden mixed layer, deleting and reusing a layer name, undoing those operations in sequence, and replaying rename and move without reverting later visibility or locks.
- [x] 2.5 Exclude navigation, selection, tool settings, visibility, locks, invalid edits and cancelled previews. Use reducer tests to verify each preserves an existing Redo entry and an unchanged page when the action is ineffective.
- [x] 2.6 Share [layer removal confirmation](specs/page-layers/spec.md) between direct deletion, Undo of Add and Redo of Delete. Update the recovery message. In reducer and Chromium tests check named target, Cancel focus, return focus, neighbour selection, stale step, final layer, new lock and latest visibility on restoration.
- [x] 2.7 Add page Undo and Redo buttons, shortcut routing and accessible feedback. Exercise Control or Command with Z and Shift+Z, Control+Y and keyboard button activation. Verify a blocked step names the action, layer and both restrictions, and rename fields and dialogs keep their own keys.
- [x] 2.8 Replace obsolete undo guidance in `README.md`. Follow the documented example of deleting, restoring, locking and retrying deletion of a layer. Verify the instructions distinguish session history from persistent storage.

## 3. Edit and finish rich text

- [x] 3.1 Add Text to the existing tools, resolve box hits in reverse paint order on the editable layer and mount one editor at the active box's paint position. Test click and touch placement at negative coordinates and non-default zoom, reopening the foremost matching box beneath ink and refusing a protected target without redirection.
- [x] 3.2 Implement heading, paragraph, bullet, numbered list, alignment, size, colour, bold, italic, underline and break commands. In Chromium format a selected phrase by keyboard and pointer, finish and reopen. Check mixed runs, retained range, list numbering, Enter and Shift+Enter.
- [x] 3.3 Sanitise rich paste before schema conversion and provide plain-text paste. Verify supported pasted formatting remains editable, plain text keeps its line breaks and destination style, and unsupported styling, active markup and embedded media are absent from output and saved content.
- [x] 3.4 Connect the unscaled box measurement to typing and commit. Test wrapping a long word, explicit trailing breaks, a heading and list markers. Compare active and committed layout at two zooms, after resize and after the editor temporarily leaves the projected frame.
- [x] 3.5 Route caret, text range and composition input to the editor and preserve the range across toolbar visits. Track the finished box by layer and item ID. Verify arrow keys, Space, Delete and dragging text leave the page still, Escape retains the edit and selects the box, and canvas arrows then pan again.
- [x] 3.6 Route history buttons and shortcuts to local text history throughout the session. Test local exhaustion without page replay, one page step after typing and formatting, a separate step after reopening, blank new drafts, unchanged edits and reversible clearing of an existing box.
- [x] 3.7 Finish the settled draft once on Done, outside focus, tool change or a layer transition. Test hide/show, lock/unlock, switching away and back and deletion with late input, blur and composition completion. Verify Undo of deletion restores the last accepted text and the following Undo reverses the edit.
- [x] 3.8 Add the compact formatting controls and Done action. At 320 by 700 verify keyboard and touch access, visible focus, announced formatting states and retained text selection through popup dismissal. Confirm closing the controls leaves more than 200 CSS pixels of canvas height.
- [x] 3.9 Document Text mode, paste, focus and session boundaries in `README.md`. Use the instructions to create a two-line label, edit the first line and restore the old wording and styling in one page Undo.

## 4. Select complete items on one layer

- [x] 4.1 Extend box targeting to pick the foremost hit of either kind in Select. Unit test overlapping layers, a newer stroke over a box, a gap inside a stroke's bounds, round dots and the different Text and Select hit rules.
- [x] 4.2 Implement [rectangle and lasso enclosure](specs/item-selection/spec.md) in page units. Test both drag directions, closure, retraced edges, a zero-area trace, a U-shaped stroke, a crossing between samples, a notch cutting a box and a dot of radius two at distances 2 and 1.9 from the boundary.
- [x] 4.3 Extend the single-box selection to a temporary set of item IDs on one layer. Test choosing one, replacing a set, clearing on empty tap, preserving it across layer reorder and clearing it on hide, lock, switch and deletion. Verify selection creates no history entry.
- [x] 4.4 Add Select, Rectangle and Lasso controls and live enclosure feedback. Verify the preview and released set match in Chromium for the connected sketches, including the excluded arrow and coincident item on another layer. Check touch with ink touch disabled and a second pointer during selection.
- [x] 4.5 Provide individual highlights, one shared outline, a selection count and an accessible Edit control. Verify keyboard entry into one selected box, announcement of the count and differentiation of an unselected item inside the outline. Check that Select explains hidden and locked states independently.
- [x] 4.6 Explain full enclosure, overlap targeting and temporary selections in `README.md`. Follow the connected-sketch example with both tools and verify the crossing arrow stays out of the selection.

## 5. Move, resize and delete selections

- [x] 5.1 Add immutable whole-set translation and deletion to the page model. Unit test interleaved items, stable IDs, unchanged stroke widths, relative spacing, missing IDs, invalid targets and rejection of a partially stale set. Verify one step restores all original slots.
- [x] 5.2 Connect item and handle drags to the existing pointer owner. Preview each item in its own paint slot, including at the viewport edge. At 200% zoom verify (80, -30) screen pixels move all selected items by (40, -15) page units with no drift, pan or promotion above another layer.
- [x] 5.3 Add width resizing for one box, including remeasurement, clamping and history. Verify the top left stays fixed, minimum width is positive, height shrinks and grows, handles keep screen size and mixed selections offer no group resize.
- [x] 5.4 Connect the Delete key and a named selection button to one deletion step. Test touch and keyboard deletion, restoring interleaved items in order, clearing selection after deletion, ignoring Delete in text fields and sweeping the eraser through a label without affecting it.
- [x] 5.5 Invalidate active selection and transform gestures on Escape, cancellation, lost capture, blur, tool switch, resize or target loss. Check stale frames and late releases after hide/show, lock/unlock, select away/back or delete/restore. Verify no new entry and that the next drag works.
- [x] 5.6 Verify gesture routing in Chromium. Cover ignored wheel and arrow input during gestures, middle-button and Space-drag Pan between gestures, no-op moves and a single Undo per group move or resize despite many preview events.
- [x] 5.7 Document moving and resizing, cancellation and deletion in `README.md`. Follow the example to resize a label and move it with a sketch, then check two Undos restore the positions followed by the original layout.

## 6. Verify the complete editor

- [x] 6.1 Run `pnpm run check` and `pnpm run build` from `web/`. Confirm formatting, lint, strict types, unit tests, Chromium tests and the production build all pass.
- [x] 6.2 Exercise the built editor with `pnpm run preview`. Complete [issue #2](https://github.com/danielreynolds1/notesense/issues/2) at desktop and phone sizes. Draw, type, move and erase, step backward and forward four times, then branch after Undo. Verify visibility, overlap, Fit, protected layer recovery and an empty session on reload. Stop the preview server.
- [x] 6.3 Check [accessible controls](specs/editor-presentation/spec.md) at 320 by 700 and the 680/681 layout transition. Verify no horizontal page scrolling, a canvas taller than 200 CSS pixels with popups closed and keyboard access to formatting, history, Layers and Pan. Record real touch, pen and composition checks separately from simulations and identify unavailable hardware.
- [x] 6.4 Exercise the Phase 3 dense stroke fixture with interleaved boxes. Record lasso preview and release times, selection accuracy and memory use across sweeps, layer recovery and replacing Redo. Check that idle boxes have no live editor and no test data ships in the app.
