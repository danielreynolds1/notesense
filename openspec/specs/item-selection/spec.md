# item-selection Specification

## Purpose

Let people move a diagram and its label together while leaving neighbouring notes and other layers untouched.

## Requirements

### Requirement: Select items on one editable layer
Select SHALL target only the selected, visible, unlocked note layer. A click or tap SHALL select the frontmost hit on that layer using the full text box or the painted stroke. Empty space SHALL clear the selection. Choosing items SHALL keep the layer and item paint order unchanged. Changing, hiding, locking or removing the selected layer SHALL clear its item selection.

#### Scenario: Choose a lower layer's content
- **GIVEN** a stroke crosses a box behind it on Findings and a mark on Review covers the intersection
- **WHEN** the user selects Findings in the panel and taps the intersection in Select
- **THEN** the stroke on Findings is selected and Review still paints above both items
- **AND** tapping within the box in a gap in the stroke selects the box

#### Scenario: Invalidate a selection
- **GIVEN** several items on Findings are selected
- **WHEN** Findings becomes hidden or locked, another layer is selected or Findings is deleted
- **THEN** no item remains selected and Delete cannot remove the prior selection or a neighbour's items
- **AND** restoring the layer's availability does not revive the selection

### Requirement: Fully enclose items with a rectangle or freehand lasso
Select SHALL offer Rectangle and Lasso. Dragging from empty space SHALL preview the enclosed set and releasing SHALL select it. The lasso SHALL close from its last point to its first. Both shapes SHALL include an item only if the entire box or painted stroke, including its edges, round ends and dots, lies inside or on the boundary. A crossing SHALL exclude that item.

#### Scenario: Leave a connecting arrow in place
- **GIVEN** two labelled sketches on one layer and an arrow that runs between them
- **WHEN** the user encloses the first sketch and label with a rectangle or lasso that cuts the arrow
- **THEN** the preview and final selection contain all strokes and boxes of the first sketch and none of the arrow or second sketch
- **AND** a coincident item on another layer stays unselected

#### Scenario: Include a touching edge
- **WHEN** a rectangle exactly surrounds a text box and touches the outside of a round dot
- **THEN** both fully contained items are selected
- **AND** moving an edge inward far enough to clip the dot excludes it even when its centre is inside

#### Scenario: Follow curved ink closely
- **WHEN** a lasso surrounds a U-shaped stroke along both sides of the curve while excluding an empty corner of its bounding rectangle
- **THEN** the whole stroke is selected
- **AND** a second stroke whose endpoints are inside but whose painted middle crosses the lasso stays unselected

#### Scenario: Reject a cut through a text box
- **WHEN** a concave lasso contains all four corners of a box but cuts into the box between them
- **THEN** the box stays unselected even if all its letters fall inside

### Requirement: Move a selection together
Dragging a selected item or the selection's move handle SHALL preview one shared displacement in page coordinates and commit it once on release. In the displayed revision all selected items SHALL retain identity, relative placement, dimensions, appearance and paint order during the move. Each attached item SHALL update its own placement while keeping its anchor. The selection SHALL remain a temporary set of independently editable items.

#### Scenario: Move a sketch and label at double zoom
- **GIVEN** a pen stroke, a highlight and a text box are selected at 200% zoom
- **WHEN** the user drags the label 80 screen pixels right and 30 up
- **THEN** every selected item moves 40 page units right and 15 up, with intervening unselected items in their original positions and paint order
- **AND** after clearing the selection the label can be moved independently

#### Scenario: Move items with different associations
- **WHEN** the user moves a selected attached box, an unattached stroke and an item attached to another region
- **THEN** all three move by the same page displacement in the current view
- **AND** in another revision only the two attached items respond to their own regions and the stroke stays where the user put it

### Requirement: Delete the selected items as a set
A selection deletion command or Delete with canvas focus SHALL remove exactly the selected items together. The ink eraser SHALL continue to affect only strokes. Removing the set SHALL clear the selection.

#### Scenario: Remove and recover interleaved items
- **GIVEN** a selected stroke and selected text box with an unselected highlight between them in paint order
- **WHEN** the user deletes the selection
- **THEN** only the highlight remains and no item is selected
- **AND** a single Undo restores the stroke and text on their original sides of the highlight

#### Scenario: Erase across text
- **WHEN** the user sweeps the ink eraser through a label and two strokes on its layer
- **THEN** the label is unchanged and the two strokes are erased together

### Requirement: Cancel an unfinished selection or transform
Only the initiating pointer SHALL control a selection, move or width resize. Escape, pointer cancellation, premature loss of capture, a tool switch or loss of the original edit target SHALL discard the preview without a content change. A cancelled gesture SHALL stay cancelled after a late release or restoration of the original target.

#### Scenario: Abandon a lasso or move
- **GIVEN** a selection on an editable layer
- **WHEN** the user starts a new lasso or moves the set, then presses Escape or loses capture before release
- **THEN** the preview disappears, the previous selection and positions remain and no Undo step is added

#### Scenario: Restore the target before release
- **WHEN** the user hides and shows the layer, locks and unlocks it or switches away and back while moving or resizing, then releases the pointer
- **THEN** the original items retain their positions and dimensions on their original layer
- **AND** no replacement selection or neighbour receives the gesture

#### Scenario: Ignore another contact
- **WHEN** a second pointer moves and lifts during a rectangle, lasso, move or resize
- **THEN** the first pointer retains control and the second contact neither changes the preview nor ends the gesture

### Requirement: Attach finished items by explicit selection
Every new stroke and text box SHALL start unattached. Only an explicit action on a nonempty selection on the selected visible, unlocked note layer SHALL attach, reassign or detach items. Attaching SHALL use one declared target from the displayed revision for the selected set and preserve each item's displayed position independently. Detaching SHALL leave the item at its current displayed position in page coordinates.

#### Scenario: Lasso a handwritten observation
- **WHEN** a user draws inside a marked measurement cell, adds a margin box, lassos both and chooses Attach to anchor
- **THEN** neither item is attached until the user chooses a target, including the stroke inside the cell
- **AND** choosing the cell attaches both without a visual jump, permanent grouping, stacking change or alteration to other items

#### Scenario: Reassign and detach
- **WHEN** the user reassigns one attached item to a different target and detaches another in a missing-anchor state
- **THEN** both retain their displayed positions, the first follows its new target and the second stays fixed without a warning
- **AND** an already unattached item in a mixed detachment is unchanged

#### Scenario: Reject an obsolete choice
- **WHEN** the picker is dismissed or the selection, eligible layer, page, ownership or revision changes before confirmation
- **THEN** the old choice cannot alter any item, even after returning to the same page or revision
- **AND** a hidden layer, locked layer or read-only tab cannot start the operation

### Requirement: Keep input bound to the displayed revision
Selection and editing SHALL use the displayed bounds of notes only. A revision switch SHALL cancel pending pointer gestures and attachment choices and clear the transient selection. A late event from the old view SHALL never commit an action against the newly displayed geometry.

#### Scenario: Select over a document
- **WHEN** a rectangle or lasso surrounds a table with a moved stroke and label on the eligible layer
- **THEN** only the fully enclosed note items at their current locations are selected
- **AND** clicking a foreground-free part of the table clears the selection

#### Scenario: Change revision during a gesture
- **WHEN** a user switches revisions during a stroke, erasure, selection, move or width resize and releases the pointer after switching back
- **THEN** no preview remains, no edit commits and no hidden selection can be deleted
