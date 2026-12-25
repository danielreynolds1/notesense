# Spec Delta

## MODIFIED Requirements

### Requirement: Start with a protected white background
Every new blank page SHALL have one visible, selected, empty note layer above a single read-only background. Reopened, restored and copied pages SHALL retain their saved layer stack above the same kind of background. The background SHALL fill the entire view with white at every position and zoom and remain fixed at the bottom of the stack.

#### Scenario: Inspect the initial stack
- **WHEN** the user opens a new blank page
- **THEN** the Layers panel shows one selected note layer above a background identified as read-only
- **AND** the background offers no action to select it for editing, change its content, hide it, move it or remove it

#### Scenario: Navigate with all notes hidden
- **GIVEN** all note layers are hidden
- **WHEN** the user pans away from the origin and changes zoom
- **THEN** the whole page area stays blank white with no exposed edge
- **AND** the background remains read-only

#### Scenario: Open a copy with all layers protected
- **GIVEN** a saved page has a hidden Answers layer above a locked Notes layer
- **WHEN** the user chooses Edit a copy
- **THEN** the copy keeps the same two layers in order above one read-only white background, with their contents and protections intact
- **AND** no extra layer is inserted, no hidden layer is revealed and no locked layer is unlocked
