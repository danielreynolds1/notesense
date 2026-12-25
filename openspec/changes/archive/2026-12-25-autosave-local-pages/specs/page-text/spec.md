# Spec Delta

## MODIFIED Requirements

### Requirement: Close text input before losing the target
When a user action switches pages or hides, locks, deletes or deselects the editing layer, the editor SHALL finish accepted text on the original page and layer exactly once before the transition. Unconfirmed composition text and late input from a closed session SHALL never change any layer, even when the original target becomes editable again.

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

## ADDED Requirements

### Requirement: Save only finished text
The editor SHALL exclude draft text and formatting from all page saves until the text session finishes. A browser visibility change or an earlier save completing SHALL never by itself finish the session. The saved document SHALL retain the previous committed box until a changed session finishes and is saved.

#### Scenario: Background an open box
- **GIVEN** an existing label says Original
- **WHEN** the user replaces the word with Draft, leaves the caret in the box and switches browser tabs
- **THEN** the locally stored label still says Original and no draft or text history is persisted
- **AND** returning to the open tab, finishing with Escape and waiting for saving makes Draft available on reopen

#### Scenario: Finish a blank draft
- **WHEN** the user starts a new box on A, types only whitespace and switches to B
- **THEN** the empty draft leaves no item, save or history entry on either page
