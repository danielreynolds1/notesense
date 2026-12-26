# Spec Delta

## MODIFIED Requirements

### Requirement: Close text input before losing the target
When a user action switches pages, changes the displayed background revision or hides, locks, deletes or deselects the editing layer, the editor SHALL finish accepted text exactly once on the original page and layer using the original displayed layout before the transition. Unconfirmed composition text and late input from a closed session SHALL never change any layer, even when the original target becomes editable again.

#### Scenario: Lock while composing
- **GIVEN** the user has typed a confirmed word and is composing another on Answers
- **WHEN** the user locks Answers, unlocks it and a delayed composition event arrives
- **THEN** only the confirmed word remains and no further edit is recorded

#### Scenario: Switch away and back
- **WHEN** the user edits a label, hides its layer, selects a neighbour, then shows and reselects the original layer
- **THEN** the last accepted text remains on the original layer and neither layer accepts input from the closed editor
- **AND** the layer controls retain their normal keyboard focus behaviour

#### Scenario: Change pages during composition
- **GIVEN** a user has typed a confirmed word on A and is composing another
- **WHEN** the user opens B and a delayed input event from A arrives
- **THEN** the confirmed word finishes as one edit on A and becomes eligible for saving there
- **AND** neither page receives the unconfirmed word or delayed input, even after returning to A

#### Scenario: Change the layout while writing an attached answer
- **GIVEN** an attached box is being edited in revision 1 and its anchor moves and doubles in width in revision 2
- **WHEN** the user confirms a line, starts composing another and selects revision 2
- **THEN** the first line finishes once using revision 1's position and the same updated box appears at its resolved position in revision 2
- **AND** the unfinished composition and a late paste cannot affect either view, even after returning to revision 1
