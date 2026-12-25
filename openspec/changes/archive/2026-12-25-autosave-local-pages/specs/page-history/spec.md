# Spec Delta

## MODIFIED Requirements

### Requirement: Follow one chronological page history
Undo SHALL reverse the most recent committed item or layer edit and Redo SHALL reapply the next undone edit across all layers in that page's session in this tab. A fresh committed edit after Undo SHALL clear the remaining Redo path. Page switches, title changes, save attempts, navigation, tool settings, selection, visibility, locks, previews, cancelled or ineffective actions and replay itself SHALL neither create edits nor discard that path.

#### Scenario: Walk back work on two layers
- **WHEN** the user draws a diagram on Notes, creates an explanation on Answers, then draws an arrow on Notes and invokes Undo twice
- **THEN** the first Undo removes the arrow and the second removes the explanation, leaving the diagram intact
- **AND** two Redos restore the explanation then the arrow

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
- **WHEN** the user deletes Answers on A, visits B while saving A fails, returns to A, retries the save and invokes Undo
- **THEN** the deleted layer and all its items return on A as one step and B stays unchanged

## ADDED Requirements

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
