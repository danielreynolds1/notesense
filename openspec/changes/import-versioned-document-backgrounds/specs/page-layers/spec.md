# Spec Delta

## MODIFIED Requirements

### Requirement: Start with a protected white background
Each new blank or imported page SHALL have one visible, selected, empty note layer above a single read-only background fixed below all note layers. The background SHALL fill the view with white at every position and zoom, with the selected document revision painted over a bounded part of that white surface on imported pages. Reopened, restored and copied pages SHALL retain their saved stack and background kind.

#### Scenario: Inspect the initial stack
- **WHEN** the user opens a new blank page
- **THEN** the Layers panel shows one selected note layer above a background identified as read-only
- **AND** the background offers no action to select it for editing, change its content, hide it, move it or remove it

#### Scenario: Navigate with all notes hidden
- **GIVEN** all note layers are hidden on a white page
- **WHEN** the user pans away from the origin and changes zoom
- **THEN** the whole page area stays blank white with no exposed edge
- **AND** the background remains read-only

#### Scenario: Open a copy with all layers protected
- **GIVEN** a saved white page has a hidden Answers layer above a locked Notes layer
- **WHEN** the user chooses Edit a copy
- **THEN** the copy keeps the same two layers in order above one read-only white background, with their contents and protections intact
- **AND** no extra layer is inserted, no hidden layer is revealed and no locked layer is unlocked

#### Scenario: Reveal the worksheet
- **GIVEN** an imported worksheet below Notes and Answers
- **WHEN** the user draws across a diagram, moves Answers below Notes, erases the stroke and hides both layers
- **THEN** the worksheet remains visible and unchanged beneath every note layer
- **AND** the background row has no selection, visibility, menu, drag, lock or removal action

#### Scenario: Write outside the worksheet
- **WHEN** the user pans beyond any edge of the document and writes on a visible unlocked note layer
- **THEN** the surrounding area remains white and usable in every direction and returning to the document preserves the margin notes
