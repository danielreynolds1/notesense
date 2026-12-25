# Spec Delta

## ADDED Requirements

### Requirement: Attach finished items by explicit selection
Every new stroke and text box SHALL start unattached. Only an explicit action on a nonempty selection on the selected visible, unlocked note layer SHALL attach, reassign or detach items. Attaching SHALL use one declared target from the displayed revision for the selected set and preserve each item's displayed position independently. Detaching SHALL leave the item at its current displayed position in page coordinates.

#### Scenario: Lasso a handwritten answer
- **WHEN** a user draws inside a marked answer cell, adds a margin box, lassos both and chooses Attach to anchor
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

## MODIFIED Requirements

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
