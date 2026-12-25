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
The editor SHALL provide a fit action that centres the combined bounds of all visible note items and scales the view to show them together. Fit SHALL include full committed text box dimensions and painted stroke bounds, including off-screen and locked items. Hidden layers, the unbounded background, selection outlines, handles, carets and uncommitted previews SHALL have no effect on the result.

#### Scenario: Find notes on opposite sides of the origin
- **GIVEN** visible items collectively span (-300, -100) to (100, 200) and a hidden layer contains a distant item
- **WHEN** the user activates fit
- **THEN** the view centres on (-100, 50) with all visible items entirely inside the viewport
- **AND** the hidden layer stays hidden

#### Scenario: Fit an empty view
- **GIVEN** all note layers are empty or hidden
- **WHEN** the user activates fit
- **THEN** the view returns to (0, 0) at 100% zoom without changing layer visibility

#### Scenario: Find off-screen text and ink
- **GIVEN** a visible stroke spans (-120, -20) to (-80, 20), a visible locked box wraps from (40, 10) to (200, 110) and a hidden item is far away
- **WHEN** the user pans away until both visible items are off screen and activates Fit
- **THEN** the view centres on (40, 45) and the entire stroke and last line of the box fit inside it
- **AND** the hidden item remains hidden and the lock stays in effect

### Requirement: Keep canvas gestures separate from editing
Text entry, text range selection, item selection, movement and width resizing SHALL leave the view stationary. Arrow keys, Space, Enter and deletion keys in a text field SHALL retain their text behaviour. With the canvas focused and no active gesture, arrow keys SHALL resume panning. Pan and temporary pan on the canvas SHALL leave content unchanged.

#### Scenario: Move the caret and select a phrase
- **WHEN** the user types a space, moves the caret with arrows, drags across a phrase and deletes it
- **THEN** only the text range changes, with no canvas pan, item movement or item deletion
- **AND** after Escape returns focus to the canvas, an arrow key moves the view with the label in place on the page

#### Scenario: Preserve a gesture's starting view
- **WHEN** the user starts a lasso, selection move or box resize and uses the mouse wheel or presses an arrow key during it
- **THEN** neither the centre nor zoom changes during or after the gesture in response to that input
- **AND** changing the viewport size during the drag cancels the preview without committing an item change

#### Scenario: Navigate between selections
- **GIVEN** Select or Text is active and the canvas has focus
- **WHEN** the user holds Space and drags with the primary mouse button or uses a middle-button drag
- **THEN** the page pans without initiating a selection, moving items or creating a box
- **AND** releasing the pointer leaves the original tool active

### Requirement: Preserve mixed items through navigation
Ink and text SHALL share page coordinates, fractional placement and layer order during projection, clipping, navigation and resize. Selection, editing and movement previews SHALL leave the item in its paint position relative to other content. Hiding a layer SHALL hide both item types together.

#### Scenario: Move and reveal a mixed layer
- **GIVEN** a sketch and a two-line box on Answers overlap a mark on Review
- **WHEN** the user edits the first line, moves the box at 125% zoom, hides Answers, pans, resizes the window and shows Answers
- **THEN** both items disappear and return together at their committed page positions and the box keeps its wrapping
- **AND** moving Review above Answers places its mark in front even when the box is selected or being edited
