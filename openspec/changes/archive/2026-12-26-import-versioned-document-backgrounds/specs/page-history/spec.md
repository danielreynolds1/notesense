# Spec Delta

## ADDED Requirements

### Requirement: Keep the note history across background revisions
Browsing, finding, previewing or appending a background revision SHALL neither create a note history entry nor remove existing Undo or Redo steps. Content history SHALL operate on the page's shared notes and resolve them in the displayed revision. Cancelled, stale and ineffective attachment actions SHALL leave both stacks intact.

#### Scenario: Preserve a Redo across an import
- **WHEN** a user undoes a stroke, appends a background revision, visits the original revision, chooses Find document and cancels an attachment
- **THEN** Redo still restores the stroke, all imported revisions remain available and the original revision stays selected
- **AND** an Undo of that stroke never removes a background revision

## MODIFIED Requirements

### Requirement: Record complete content actions
Each completed stroke, nonempty eraser gesture, changed text session, selection move, box resize, selection deletion or changed attachment command SHALL be one page history step, regardless of the number of items, input events or formatting changes involved. Replay SHALL restore the affected items' identities, layout, appearance, coordinates, anchor associations and order without moving unrelated items.

#### Scenario: Draw, type, move and erase
- **WHEN** the user draws a stroke, creates a formatted label, drags the label through several positions and erases the stroke
- **THEN** successive Undos restore the stroke, return the label to its starting position, remove the label and remove the stroke
- **AND** four Redos reproduce the exact final label and its moved position with the stroke gone

#### Scenario: Recover a sweep around a label
- **GIVEN** a label between two strokes in paint order
- **WHEN** an eraser sweep removes both strokes and the user invokes Undo once
- **THEN** both original strokes return in their original order around the unchanged label
- **AND** a single Redo removes both strokes together

#### Scenario: Separate a resize from a group move
- **WHEN** the user narrows a box, then moves it with two strokes and invokes Undo once
- **THEN** all three items return to their original positions and the box stays narrow
- **AND** the next Undo restores its original width, height and wrapping

#### Scenario: Undo attachment of a mixed selection
- **WHEN** a user attaches two strokes and a label in one action and undoes it while viewing another revision
- **THEN** a single Undo restores all three prior associations and positions as resolved in the displayed revision
- **AND** Redo restores the three independent attachments without switching revision or grouping the notes

#### Scenario: Protect an attachment during replay
- **WHEN** the user detaches a note, locks its layer and attempts Undo
- **THEN** the step stays pending with the lock explanation and the note stays detached
- **AND** unlocking and retrying restores the association, including its warning if the target is absent
