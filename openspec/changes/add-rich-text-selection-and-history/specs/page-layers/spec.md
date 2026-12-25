# Spec Delta

## MODIFIED Requirements

### Requirement: Confirm deletion of note layers
The editor SHALL disable Delete for locked layers and the last note layer. Every other deletion SHALL require explicit confirmation naming the layer, including empty or hidden layers. The dialog SHALL explain how to recover the layer during the session. Confirming SHALL remove only that layer and its contents, preserving the view and the remaining stack. If the selected layer is removed, selection SHALL move to the layer immediately below, or immediately above when there is none below.

#### Scenario: Cancel deletion of an empty layer
- **WHEN** the user chooses Delete on an empty, unlocked layer with another note layer present
- **THEN** the dialog names the layer and focuses Cancel before any change occurs
- **AND** Cancel or Escape leaves the page and selection intact and returns focus to the initiating button

#### Scenario: Delete a selected middle layer
- **GIVEN** the panel lists A, B and C, with B selected and C hidden and locked
- **WHEN** the user confirms deletion of B
- **THEN** A and C remain in order and C receives selection and keyboard focus
- **AND** C stays hidden and locked, with no fallback edit target

#### Scenario: Delete the lowest note layer
- **GIVEN** the panel lists A, B and C above the background, with C selected
- **WHEN** the user confirms deletion of C
- **THEN** B receives selection and keyboard focus and the background stays fixed

#### Scenario: Delete an unselected hidden layer
- **GIVEN** "Notes" is selected and "Answers" is hidden, unlocked and contains marks
- **WHEN** the user chooses Delete on "Answers" and confirms the dialog naming "Answers"
- **THEN** "Answers" and its marks are removed and "Notes" remains selected

#### Scenario: Preserve the final note layer
- **WHEN** only one note layer remains, even if it is empty or hidden
- **THEN** its Delete command is disabled and the user can still add another layer

#### Scenario: Explain recovery
- **WHEN** the user opens Delete for Answers
- **THEN** the dialog explains that all notes on Answers will be removed and that Undo can restore them during this session
- **AND** confirming and then choosing Undo restores the layer with all of its notes

## ADDED Requirements

### Requirement: Confirm removals requested by history
Undoing an addition and redoing a deletion SHALL apply the same named confirmation, lock, last-layer, selection and focus rules as direct removal. Cancelling or declining an invalid removal SHALL leave the history step available. Confirmation SHALL apply only to the named layer and the requested history step.

#### Scenario: Cancel removal during Undo
- **GIVEN** a layer has just been added
- **WHEN** the user invokes Undo and presses Escape in the confirmation
- **THEN** the layer and its selection remain, focus returns to the initiating control and the same Undo is available
- **AND** confirming a retry removes the layer exactly once and makes the addition available for Redo

#### Scenario: Protect a restored layer
- **GIVEN** the user undoes the deletion of Answers and locks the restored layer
- **WHEN** the user invokes Redo
- **THEN** the editor explains the lock and neither deletes Answers nor advances history
- **AND** after unlocking and retrying, the dialog names Answers and focuses Cancel

#### Scenario: Reject an obsolete confirmation
- **WHEN** the requested removal is no longer the next history step or the layer has become locked, absent or the final layer before confirmation
- **THEN** confirming cannot delete a layer, change selection or consume a history entry
