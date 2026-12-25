# Design

## Context

See the [proposal](proposal.md#why). Paths below are relative to `web/`. At this worktree's baseline, `NoteItem` has only an ID and bounds. `Editor` binds one reducer. `editTarget` enforces layer permissions, `projectedItems` clips in paint order and `visibleBounds` sees the complete visible page. The browser tests supply overlapping marks. The canvas captures primary drags for Pan. Both the deletion dialog and README still describe removal as irreversible.

The separate [Phase 3 ink plan](https://github.com/danielreynolds1/notesense/issues/1) (`draw-layer-ink`) supplies ordered stroke items, fixed-width paths with round caps and joins, tools, temporary Pan, gesture invalidation and one commit per stroke or eraser sweep. Its implementation is absent from this baseline. Integrate against that work before exercising mixed content. Keep its tool and input ownership in one place.

## Goals / Non-Goals

**Goals**

- Use one page-space layout for rendering, picking, enclosing, moving and fitting an item.
- Make text focus and pointer ownership explicit so a single input has one effect.
- Reverse edits without rolling back the view or a user's later protection choices.

**Non-goals**

- Replacing the ink engine, making a selection a persistent group, transforming ink scale or defining a storage service. See the [phase boundaries](proposal.md#impact).

## Decisions

### 1. Keep editable content in the ordered page model

Extend the Phase 3 item union in `src/model/page.ts` with a text kind. Keep the array as the sole source of stacking order. A separate text plane would put lower labels above higher ink. Issue IDs once through `newId` in the initiating handler. Apply immutable model operations by layer and item ID and preserve references for unchanged items.

The [Phase 5 handoff](https://github.com/danielreynolds1/notesense/issues/3) is the complete committed page, including hidden and off-screen content.

| Owner | Values to retain |
| --- | --- |
| Page and layers | Page ID, background kind, back-to-front layer IDs, names, visibility, locks and each ordered item sequence |
| Each stroke | ID, kind, final page points, brush, width, colour and opacity. Rebuild painted bounds from those values |
| Each box | ID, kind, top left, width, measured height, text layout version and structured content, including block types, alignment, lists, line breaks and styled text runs |
| Editor session only | View, selected layer and item IDs, tool and settings, draft, composition, caret, focus, pointer samples, previews, pending confirmation and both histories |

Use the box's bounds as the single representation of its position and dimensions. A resize changes its right and bottom edges. A translation offsets every edge. Moving ink translates the final points and bounds equally without smoothing again. Keep the model and reducer free of DOM measurements, React and live rich text objects. Phase 5 can decide separately whether to remember view preferences.

### 2. Use one rich text editor for the active box

Implement [page text](specs/page-text/spec.md) through a UI adapter using [ProseMirror's document schema and transactions](https://prosemirror.net/docs/guide/). A raw editable HTML field would make list handling, caret preservation and undo depend on browser markup. An editor instance per box would add work for every visible note. Mount one view for the active draft and render other boxes from the same constrained document.

- Define a small versioned set of JSON values for paragraphs, headings, ordered and bullet lists, list items, hard breaks and runs. Keep alignment on blocks and bold, italic, underline, size and colour on runs. Validate and normalise the data at the adapter boundary. Use the same ordering and defaults when comparing documents so an unchanged session has no history cost.
- Use the [clipboard hooks](https://prosemirror.net/docs/ref/#view.EditorProps.transformPastedHTML) and [DOMPurify](https://github.com/cure53/DOMPurify) to restrict imported markup to supported structures. Extract only recognised formatting values into validated fields, including finite positive sizes, permitted colours and alignments. Discard links' destinations, event attributes, embedded objects and arbitrary CSS. Render only from the validated document. A plain-text paste uses the destination style and preserves line breaks. Fall back to readable plain text if rich conversion fails.
- Use a shared layout stylesheet for the active view, read-only display and measurement. Explicitly set the font stack, line height, paragraph spacing, list markers and indents so Tailwind resets and editor decorations cannot change wrapping. Start with a 240 page-unit width, a 48-unit minimum, 16-unit body text and 1.4 line height. These are proposed defaults for review.
- Measure at the chosen width at unit scale in the UI, including list markers, wrapped words and trailing lines. A dedicated unscaled measurement surface can measure the final document synchronously when finishing or resizing. Include its full height in the accepted action. Scale the resulting layout once, from its top left, inside the projected wrapper. Measuring a zoomed screen rectangle on every frame would cause rounding and reflow to accumulate. Validate matching wrapping between editing and display.

### 3. Give each interaction one owner

Keep the selected layer ID separate from the temporary item set (layer ID and item IDs) and the text range. Extend the existing reducer's interaction state with the editing session or captured gesture, its unique ID, original target and affected item IDs. Keep the actual editor view, DOM refs and pointer samples local to the UI. A fresh session ID prevents stale input reaching the same layer after a hide/show cycle.

| Input | Owner and result |
| --- | --- |
| Tap in Text | Open the uppermost matching box on the editable layer or begin a new top-left anchored draft. Finish the previous box before switching |
| Tap in Select | Pick the foremost matching item. A drag from empty space starts the chosen enclosure. A drag on a selected item or move handle translates the set |
| Enter or Edit on one selected box | Enter text editing. A single click in Select remains item selection |
| Typing, composing, selecting text or using formatting controls | The active box owns input. Enter splits a block or list item. Shift+Enter inserts a hard break |
| Escape in the box | Let an open popup or composing input method handle Escape first. Otherwise finish, select the surviving box and focus the canvas |
| Escape during a gesture | Discard the preview. Restore the previous item set only while it is still eligible |
| Outside click, tool change or layer action | Finish text once before applying the requested action. Preserve the destination control's focus |
| Delete with canvas focus | Delete the selected items in one edit. Text fields, layer menus and dialogs keep their own key handling |

Treat the editing surface, formatting popovers and local history controls as one focus region. Preserve the range across pointer and keyboard visits to controls. Route shortcuts through the focused owner first. Use [local text history](https://prosemirror.net/docs/ref/#history) for corrections and never fall through to page Undo when it runs out. Handle each shortcut or browser history input once. Expose the active history scope on the buttons.

Hold an initial item and a last accepted draft. During composition retain the last settled document until the input method confirms the change. On exit capture the settled document and layout before the editor unmounts. Reduce the finish and the triggering action in order, guarding the session and original edit target. A changed box and a following layer deletion are two chronological steps. Handle a subsequent blur or delayed input as a no-op. A new blank draft disappears. Clearing an existing box removes it reversibly. Whitespace and empty formatting alone count as blank.

Override the canvas's blanket pointer capture and text-selection suppression for editing surfaces. Resolve [navigation](specs/editor-viewport/spec.md) before a canvas edit using Phase 3's temporary pan rules. Apply Draw with touch only to ink tools. Pin the active editor at its normal position through temporary viewport clipping so resizing cannot destroy its draft.

### 4. Test the whole shape and preview in place

Implement [selection geometry](specs/item-selection/spec.md) as pure page operations. Convert each pointer sample from the canvas origin with `unproject` and the starting view. Use layer paint order in reverse for single hits. Text uses the full box and ink uses distance to its final segments or dot within the painted radius. Text mode filters to boxes. Keep the eraser limited to strokes.

For enclosures, reject candidates outside the shape's outer bounds first. A rectangle can compare inclusive painted bounds directly. For a lasso, connect the last sample to the first. Use the even-odd interior, with boundary contact included. Ignore zero-area traces. Treat duplicate retraced edges according to their crossing parity. Bounding boxes alone would reject a tightly enclosed curve and checking only sample points would accept strokes that cross a concave edge.

- A stroke is the union of its round-ended segments, or one disc. Check that the centreline lies inside and that its shortest distance to the lasso boundary is at least half the stroke width. Include segment intersections between samples and endpoint caps. Reuse the Phase 3 distance primitives. A dot of radius two centred two units from an inside edge qualifies. At 1.9 units it fails.
- For a text rectangle, test the complete area. Require an interior point inside and exclude any effective polygon boundary entering the open rectangle, including a concave notch or an inner loop. Boundary overlap alone is allowed. Test without depending on winding direction or screen rounding.

Process preview changes at most once per animation frame. On release include the final sample synchronously. Keep the original selection until an enclosure completes. Use the original items plus the displacement from press for each move preview. One drag by (80, -30) CSS pixels at 200% translates every selected item by (40, -15) page units. Apply the same calculation to a width handle with the left edge fixed. A zero delta or unchanged clamped width has no effect.

Render replacements in their original slots in `LayerStack`, including previews moving across the viewport edge. Insert new drafts at the front of their own layer. If the Phase 3 renderer batches strokes, split runs where a box intervenes. Keep outlines, handles and enclosure paths in a separate interaction overlay with pointer events restricted to actual controls. Only committed items contribute to Fit.

Keep Phase 3's pointer and gesture ID checks. Invalidate immediately on target loss, cancellation, tool change, premature capture loss, blur or a changed transform. Cancel outstanding frames and clear ownership before releasing capture. Ignore wheel and arrow navigation during gestures. A release after invalidation must fail even if the layer has become editable again.

### 5. Record reversible changes in the page session

Use one pair of chronological stacks in the editor reducer. Store only the changed parts plus an action label and stable target IDs. Restoring a whole editor snapshot would undo navigation and later protection choices. Replaying pointer samples would depend on the current view and tools.

| Accepted edit | Information needed for both directions |
| --- | --- |
| Draw, erase, finish text, move, resize, delete items | Layer ID and affected items with their before and after slots. Omit the absent side of an addition or removal |
| Rename | Layer ID and previous and next names |
| Reorder | Layer ID and previous and next stack slots or neighbour IDs |
| Add or delete a layer | Complete layer and stack slot at removal, with the operation direction |

Capture a single item change set at the accepted Phase 3 commit, including every stroke in a sweep. For multi-item operations, validate the entire expected source set before changing anything. Remove affected slots from highest to lowest and insert the destination items in ascending order. Reuse immutable data for untouched items. Record a normal change once and clear Redo only if it changed content or structure. A no-op, a preview and a protection toggle leave both stacks alone.

For [page history](specs/page-history/spec.md), inspect the next entry without popping it. Check the page, target and expected items. For content, resolve the layer by ID. If eligible, select it and apply the change atomically, clearing stale item selection. A hidden or locked target leaves the entire step in place with a visible, announced reason. Show and unlock only change availability. Require an explicit retry. Transfer the entry to the other stack only on success, preserving centre and zoom.

Structural edits retain panel semantics. Rename and reorder touch only their own fields and work on protected rows. Reinsert a removed layer with its original ID, slot, contents and flags. Redo of Add selects the reinstated layer. Undo of Delete keeps the surviving selection. Refresh the saved layer from its current state on each actual removal so a later visibility choice survives another cycle. Never resolve a reused name as the original identity.

Share the [layer removal dialog](specs/page-layers/spec.md) across direct deletion, Undo of Add and Redo of Delete. The current `LayersPanel` owns the direct prompt. Lift the pending removal to the common editor boundary with its origin, target ID and expected history entry. Keep the focus return reference in the UI. Confirm only after checking the entry, permission, name and layer count again. Cancel returns focus to the initiator and leaves the step intact. On removal use the reducer's existing neighbour rule and focus the resulting selection. Update the irreversible warning in both the dialog and README.

### 6. Extend the tool controls and explain blocked actions

Use the Phase 3 tool group and the shared button and focus styles. Keep Text and Select as modes, with Rectangle and Lasso as Select choices. Show a selection count, individual highlights and one shared move handle. Show a width grip for a single box. Expose Edit, Delete, Done, Undo and Redo through named controls so users can leave text editing and use history without keyboard shortcuts. Keep the formatting controls in a compact popover on narrow screens. A second permanent navigation row would compete with the measured canvas and Layers panel.

Derive available actions and labels from the interaction and next history entry. For example, “Show and unlock Answers to undo Move text box.” Give a blocked command a discoverable reason and announce changes through the existing status area. Keep an empty stack distinguishable from a blocked step. Follow the [presentation scenarios](specs/editor-presentation/spec.md) for focus, screen sizes and shortcuts.

## Risks / Trade-offs

- [Editor and display layout differ] → Compare a mixed-format list, long word and trailing break before and after commit at several zooms. Keep typography and measurement shared. Record the layout version for future remeasurement when font metrics change.
- [Long freehand traces stall pointer feedback] → Reject by bounds first, retain original samples and measure preview and release on the Phase 3 dense ink fixture with interleaved text. Index candidate segments if measurements warrant it. Preserve the same final enclosure test.
- [Layer recovery retains substantial data] → Share immutable items, retain changes per session and release abandoned Redo branches. Check repeated sweeps and deletion of a dense layer without copying the whole page per edit.
- [Composition and mobile focus differ by device] → Test real text input, keyboard dismissal, toolbar focus and lock during composition on available hardware. Record simulated and physical results separately.

## Migration Plan

Build on the Phase 3 item and input contracts. Add the proposed editing and clipboard dependencies with pnpm, update typed fixtures and check the static build. No stored pages need migration. Keep the Session only notice. Roll back with the previous static build if necessary. Reloading either build ends the session.

See the [verification results](verification.md) for the built editor walkthrough, input coverage, dense page measurements and remaining physical device checks.
