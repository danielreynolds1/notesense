# Spec Delta

## ADDED Requirements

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
