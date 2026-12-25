# editor-viewport Specification

## Purpose

Let users explore a page that extends in every direction, stay oriented on empty space and return to their notes without moving them.

## Requirements

### Requirement: Open directly into the editor
The web app SHALL open a blank page with the view centred on the page origin at 100% zoom. The editor SHALL show the centre coordinates, zoom percentage, navigation controls and Layers panel alongside the page.

#### Scenario: Start a new session
- **WHEN** a user opens the app with no note storage service running
- **THEN** the editor is usable immediately with an empty white page, centre (0, 0) and zoom 100%
- **AND** the user can reach the navigation and layer controls without creating an account or a notebook

### Requirement: Pan beyond the starting view
Users SHALL be able to pan continuously in both directions along both axes by dragging the page or using the arrow keys with the page focused. The centre readout SHALL track the view in page units, with positive x to the right and positive y downwards.

#### Scenario: Drag across the origin at a magnified scale
- **GIVEN** the view is centred on (0, 0) at 200% zoom
- **WHEN** the user drags the page 160 screen pixels right and 80 down
- **THEN** the centre reads (-80, -40) and zoom remains 200%
- **AND** dragging back 320 pixels left and 160 up moves the centre to (80, 40)

#### Scenario: Keep travelling on a blank page
- **GIVEN** the page has keyboard focus
- **WHEN** the user pans several viewport widths left and several viewport heights up using the arrow keys
- **THEN** the centre continues to change beyond the initial view with no page edge or new sheet
- **AND** the controls remain accessible in their original positions

### Requirement: Keep layers aligned during navigation
The editor SHALL zoom in and out around the current view centre and preserve that centre when the viewport resizes. All note layers SHALL share the same view, with each item retaining its original page coordinates.

#### Scenario: Zoom and resize over two layers
- **GIVEN** the centre is (50, -20) and two visible layers have coincident marks at (60, -20)
- **WHEN** the user changes the zoom from 100% to 200% and resizes the window
- **THEN** both marks remain together 20 screen pixels to the right of the new viewport centre
- **AND** zooming back to 100% places both marks 10 screen pixels to its right

### Requirement: Return to the origin
The editor SHALL provide a reset action that centres the origin at 100% zoom without changing the page or the layer selection.

#### Scenario: Recover from a distant view
- **GIVEN** the user has panned away from the origin, changed zoom and hidden a layer
- **WHEN** the user activates the reset action
- **THEN** the centre reads (0, 0), zoom reads 100% and the same layer remains hidden
- **AND** the selected layer is unchanged

### Requirement: Fit visible notes
The editor SHALL provide a fit action that centres the combined bounds of all visible note items and scales the view to show them together. Hidden layers and the unbounded background SHALL have no effect on the result.

#### Scenario: Find notes on opposite sides of the origin
- **GIVEN** visible items collectively span (-300, -100) to (100, 200) and a hidden layer contains a distant item
- **WHEN** the user activates fit
- **THEN** the view centres on (-100, 50) with all visible items entirely inside the viewport
- **AND** the hidden layer stays hidden

#### Scenario: Fit an empty view
- **GIVEN** all note layers are empty or hidden
- **WHEN** the user activates fit
- **THEN** the view returns to (0, 0) at 100% zoom without changing layer visibility
