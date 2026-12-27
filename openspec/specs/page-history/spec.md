# page-history Specification

## Purpose

Let users correct mistakes in the order they made them across all layers of a page, without undoing navigation or losing current protections.

## Requirements

### Requirement: Follow one chronological page history
Undo SHALL reverse the most recent committed item or layer edit and Redo SHALL reapply the next undone edit across all layers in that page's session in this tab. A fresh committed edit after Undo SHALL clear the remaining Redo path. Page switches, title changes, save attempts, navigation, tool settings, selection, visibility, locks, previews, cancelled or ineffective actions and replay itself SHALL neither create edits nor discard that path.

#### Scenario: Walk back work on two layers
- **WHEN** the user draws a diagram on Notes, creates an observation on Findings, then draws an arrow on Notes and invokes Undo twice
- **THEN** the first Undo removes the arrow and the second removes the observation, leaving the diagram intact
- **AND** two Redos restore the observation then the arrow

#### Scenario: Keep Redo until a real edit
- **GIVEN** a move has been undone
- **WHEN** the user pans, zooms, uses Fit and Reset, switches tools and layers, toggles visibility and lock, cancels a gesture and finishes an unchanged text session
- **THEN** the same move remains available for Redo
- **AND** committing a different edit on any layer discards that Redo path

#### Scenario: Start clean
- **WHEN** a fresh page session opens
- **THEN** neither Undo nor Redo can replay an earlier session's work

#### Scenario: Return to separate Undo and Redo stacks
- **GIVEN** a stroke on A can be undone and a move on A has been undone
- **WHEN** the user switches to B, edits B, undoes that edit and returns to A
- **THEN** A still offers Undo of the stroke and Redo of the move
- **AND** redoing the move on A leaves B's Redo available when B reopens

#### Scenario: Recover a removed layer after switching
- **WHEN** the user deletes Findings on A, visits B while saving A fails, returns to A, retries the save and invokes Undo
- **THEN** the deleted layer and all its items return on A as one step and B stays unchanged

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

### Requirement: Separate text corrections from page history
While editing a box, Undo and Redo SHALL operate within that text session only, including when local history is exhausted. Finishing SHALL collapse the net change to a single page step. Reopening the box SHALL begin a separate session. A rename field or input method composing text SHALL retain its own editing shortcuts.

#### Scenario: Correct a word without removing a sketch
- **GIVEN** a stroke was drawn before opening a new box
- **WHEN** the user types, formats text, undoes all local changes and invokes Undo again before finishing
- **THEN** the stroke remains and page history is unchanged
- **AND** redoing the local edits and pressing Escape leaves one new step that removes the complete box on page Undo

#### Scenario: Restore an earlier version
- **WHEN** the user reopens a formatted box, pastes a list, edits several words, changes alignment and finishes, then invokes page Undo
- **THEN** the entire previous version returns in a single step without reopening the editor
- **AND** Redo restores the complete edited version

### Requirement: Respect the current content target during replay
For content Undo and Redo, the editor SHALL automatically select a visible, unlocked target layer and apply the edit together. If the target is hidden or locked, it SHALL name the action, layer and each restriction and keep the step pending. It SHALL preserve the page, selection and history position on failure. Replay SHALL never change visibility, lift a lock, skip an entry or redirect work to another layer.

#### Scenario: Follow an editable target
- **GIVEN** the latest edit moved a box on Findings and Notes is selected
- **WHEN** the user invokes Undo, selects Notes again and invokes Redo
- **THEN** each command selects Findings and moves only its box in the requested direction
- **AND** both commands preserve the view centre, zoom and layer order

#### Scenario: Retry a blocked step
- **GIVEN** the next content Undo or Redo targets Findings, now hidden and locked, with Notes selected
- **WHEN** the user invokes the command
- **THEN** the editor identifies both restrictions on Findings, keeps Notes selected and changes no content
- **AND** showing Findings leaves the lock blocking the same step
- **AND** after unlocking, an explicit retry selects Findings and applies the step exactly once

### Requirement: Replay layer structure independently of protections
Adding, confirming deletion of, renaming or reordering a layer SHALL each create one step. Undo and Redo SHALL preserve the identity, visibility and locks of surviving layers. Structural replay SHALL respect the same operation-specific permissions and selection rules as the Layers panel. A restored layer SHALL recover its identity, name, position, state and complete ordered contents from removal.

#### Scenario: Undo an organisation change after locking
- **WHEN** the user renames Draft to Findings, moves it up two places in one drag, hides and locks it, then invokes Undo twice
- **THEN** the first step restores its stack position and the second restores Draft
- **AND** it stays hidden and locked through both Undos and both Redos

#### Scenario: Recover a deleted layer before its contents
- **GIVEN** the user edits an observation amongst strokes on Findings, hides Findings and confirms its deletion
- **WHEN** the user invokes Undo
- **THEN** Findings returns hidden at its previous position with all of its items, including distant notes
- **AND** the next Undo waits until Findings is shown and the command retried, then reverses only the observation edit

#### Scenario: Preserve protection across layer creation replay
- **WHEN** the user adds a layer, hides it, confirms Undo of the addition and invokes Redo
- **THEN** the same layer returns selected with its last visibility and no extra layer or duplicate history step
- **AND** other layers retain their contents and current settings

### Requirement: End history when the underlying page is replaced
A page's session SHALL survive ordinary switches in the same tab while the underlying document is unchanged by others. Reloading the tab SHALL clear all histories. Replacing a page from another tab or a recovery version, or moving it to Trash, SHALL clear history for that page only. A copy SHALL start with empty history.

#### Scenario: Replace one page externally
- **GIVEN** the tab has saved A and B with independent histories and left A
- **WHEN** another tab edits and saves A and the first tab reopens the changed A
- **THEN** A has the new contents and no old Undo or Redo steps, while B retains its own steps

#### Scenario: Reopen a recovered page
- **WHEN** the user restores a previous version or restores a page from Trash
- **THEN** Undo and Redo cannot apply steps from before restoration

#### Scenario: Reload the tab
- **WHEN** a user reloads and opens either of two saved pages
- **THEN** both pages have their saved contents and neither page has Undo or Redo entries

### Requirement: Keep the note history across background revisions
Browsing, finding, previewing or appending a background revision SHALL neither create a note history entry nor remove existing Undo or Redo steps. Content history SHALL operate on one set of notes across all revisions of the page and resolve each item in the displayed revision. Cancelled, stale and ineffective attachment actions SHALL leave both stacks intact.

#### Scenario: Preserve a Redo across an import
- **WHEN** a user undoes a stroke, appends a background revision, visits the original revision, chooses Find document and cancels an attachment
- **THEN** Redo still restores the stroke, all imported revisions remain available and the original revision stays selected
- **AND** an Undo of that stroke never removes a background revision

### Requirement: Preserve the author's history across independent saves
On a repository page, Undo and Redo SHALL act on the current engineer's session edits in their original order. Applying an independent change from another engineer SHALL neither replace the page's history nor create a step in it. Acknowledgement, refresh and report revision changes SHALL preserve valid steps. Replaying an edit SHALL change only its original authorised target.

#### Scenario: Undo after both engineers save
- **GIVEN** Sam and Mei have each saved a Shared observation on the same page and Sam refreshes in the original session
- **WHEN** Sam undoes the circle and saves
- **THEN** a fresh reader sees Mei's mark unchanged and no circle
- **AND** Sam can redo the circle exactly once even if Mei has since added another mark

#### Scenario: Return to the earlier graph
- **GIVEN** Sam attached a Shared circle and an Only me label in revision 2
- **WHEN** Sam visits revision 1, corrects the label and erases the circle
- **THEN** revision 2 shows the correction only to Sam and the circle to neither reader
- **AND** undoing the erasure restores only the original Shared circle with its original attachment and author

### Requirement: Revalidate every replay and restore
Replaying or restoring repository work SHALL require current access and an unchanged eligible target. A conflicting target SHALL block the affected operation without skipping to another edit or restoring a whole page. A confirmed layer restoration SHALL preserve its original identity, author and audience. Losing access SHALL prevent replay of restricted history.

#### Scenario: Protect a newer edit
- **WHEN** Sam tries to undo an edit to an item changed in another session since that step
- **THEN** the editor explains the conflict and the newer content and every unrelated layer remain intact

#### Scenario: Restore an author's layer
- **WHEN** Sam undoes deletion of an Only me layer after Mei changes her own notes
- **THEN** only Sam's layer and its items return, still private, and Mei's changes remain
- **AND** the same replay after access is withdrawn restores nothing
