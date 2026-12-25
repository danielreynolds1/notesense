# page-layers Specification

## Purpose

Let users organise notes on independent layers so they can hide and reveal content while keeping a stable white surface beneath it.

## Requirements

### Requirement: Start with a protected white background
Every new page SHALL have one visible, selected, empty note layer above a single read-only background. The background SHALL fill the entire view with white at every position and zoom and remain fixed at the bottom of the stack.

#### Scenario: Inspect the initial stack
- **WHEN** the user opens a new page
- **THEN** the Layers panel shows one selected note layer above a background identified as read-only
- **AND** the background offers no action to select it for editing, change its content, hide it, move it or remove it

#### Scenario: Navigate with all notes hidden
- **GIVEN** all note layers are hidden
- **WHEN** the user pans away from the origin and changes zoom
- **THEN** the whole page area stays blank white with no exposed edge
- **AND** the background remains read-only

### Requirement: Add note layers in a predictable order
The editor SHALL let users add an empty, visible note layer at the top of the stack and select it. The panel SHALL distinguish layers by name and list them from front to back.

#### Scenario: Add a layer over existing notes
- **GIVEN** a page with a visible note layer and a hidden note layer
- **WHEN** the user adds a layer
- **THEN** the new layer appears first with a distinct name and is the only selected layer
- **AND** the existing layers keep their relative order, visibility and contents

### Requirement: Select a layer independently of visibility
The editor SHALL allow one note layer to be selected at a time. Selecting a layer SHALL leave its visibility, stacking order and the current view unchanged.

#### Scenario: Select a lower layer
- **GIVEN** marks on two visible layers overlap and the upper layer is selected
- **WHEN** the user selects the lower layer
- **THEN** the panel identifies the lower layer as selected
- **AND** the upper mark still appears in front at the same position and zoom

#### Scenario: Select a hidden layer
- **WHEN** the user selects a hidden note layer by name
- **THEN** the panel identifies it as both selected and hidden
- **AND** the layer remains unavailable for editing until shown

### Requirement: Toggle note layers without losing content
The editor SHALL let users hide or show each note layer independently. Hiding a layer SHALL preserve its contents, position in the stack and selection state. A hidden layer SHALL never receive edits or cause them to be redirected to a different layer.

#### Scenario: Hide and restore one of two overlapping layers
- **GIVEN** two visible layers contain overlapping marks
- **WHEN** the user hides the upper layer
- **THEN** the lower mark is revealed and the view stays in place
- **AND** showing the upper layer restores its mark above the lower one at its original page coordinates

#### Scenario: Hide the selected layer
- **GIVEN** two visible note layers and one is selected
- **WHEN** the user hides the selected layer
- **THEN** that layer remains selected and is indicated as hidden with no available edit target
- **AND** the other layer stays visible and unselected

#### Scenario: Restore a layer after navigating
- **GIVEN** a mark on a hidden layer shares page coordinates with a mark on a visible layer
- **WHEN** the user pans, zooms and shows the hidden layer
- **THEN** the two marks still coincide in the current view
- **AND** the layer selection and stacking order are unchanged
