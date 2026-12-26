# editor-viewport Specification

## Purpose

Let users explore a page that extends in every direction, stay oriented on empty space and return to their notes without moving them.

## Requirements

### Requirement: Open directly into the editor
The web app SHALL open directly into the last active page remembered in this browser when available. With no active pages it SHALL start on a blank page centred on the page origin at 100% zoom. The editor SHALL show the centre coordinates, zoom percentage, navigation controls and Layers panel alongside the page.

#### Scenario: Start a new session
- **GIVEN** this browser has no active pages
- **WHEN** a user opens the app with no note storage service running
- **THEN** the editor is usable immediately with an empty white page, centre (0, 0) and zoom 100%
- **AND** the user can reach the navigation and layer controls without creating an account or a notebook

#### Scenario: Return after a restart
- **GIVEN** the user last worked on B after editing A and a pending save of A finished later
- **WHEN** the app is reopened in the same browser
- **THEN** B opens directly in Pan with its own saved view and A remains reachable from the title

#### Scenario: Handle a missing last page
- **WHEN** the remembered page has been removed but other active pages remain
- **THEN** the most recently edited readable page opens and the missing page is never recreated

### Requirement: Pan beyond the starting view
Users SHALL be able to pan continuously in both directions along both axes by dragging the page in Pan with a mouse, stylus or finger, or using the arrow keys with the page focused. The editor SHALL start in Pan. A middle-button drag or Space held at the start of a left-button drag SHALL pan temporarily without editing or changing the active tool. The centre readout SHALL track the view in page units, with positive x to the right and positive y downwards.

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

#### Scenario: Switch between Pan and Pen
- **GIVEN** a new session
- **WHEN** the user drags the page, switches to Pen on an editable layer and draws, then selects Pan and drags again
- **THEN** only the Pen gesture leaves a stroke and the view is stationary during that gesture
- **AND** both Pan gestures move the view without altering the page

#### Scenario: Pan temporarily while using an ink tool
- **GIVEN** Pen, Highlighter or Eraser is selected, including when the selected layer is locked
- **WHEN** the user drags with the middle mouse button or holds Space and starts a left drag on the focused page
- **THEN** only the view moves, even if Space is released during the drag
- **AND** after release the same tool remains selected with its previous settings

#### Scenario: Use Space outside the page
- **WHEN** the user types a space while renaming a layer or presses Space on a focused button
- **THEN** the field or button handles Space normally and the canvas does not enter temporary Pan

### Requirement: Keep layers aligned during navigation
The zoom buttons SHALL zoom in and out around the current view centre. The mouse wheel over the page SHALL zoom about the page point beneath the cursor using the same available zoom levels. Resizing the viewport SHALL preserve the current centre. All note layers SHALL share the same view, with each item retaining its original page coordinates.

#### Scenario: Zoom and resize over two layers
- **GIVEN** the centre is (50, -20) and two visible layers have coincident marks at (60, -20)
- **WHEN** the user uses the zoom buttons to change the zoom from 100% to 200% and resizes the window
- **THEN** both marks remain together 20 screen pixels to the right of the new viewport centre
- **AND** zooming back to 100% places both marks 10 screen pixels to its right

#### Scenario: Zoom towards an off-centre detail
- **GIVEN** an 800 by 600 CSS pixel page viewport centred on (0, 0) at 100%, with two marks at (200, -100)
- **WHEN** the user wheels in to 125% at (600, 200) measured from the top left of the page viewport
- **THEN** both marks stay at that cursor position and the centre becomes (40, -20)
- **AND** wheeling back to 100% at the same position restores the original centre

#### Scenario: Keep wheel input local to the page
- **WHEN** the user scrolls the Layers list or uses a browser zoom shortcut
- **THEN** the editor's page zoom and centre stay unchanged

#### Scenario: Respect a zoom limit
- **GIVEN** the page is at the highest available button zoom
- **WHEN** the user wheels in away from the centre
- **THEN** neither zoom nor centre changes

#### Scenario: Keep the view still during ink input
- **GIVEN** a drawing or erasing gesture is active
- **WHEN** the user turns the wheel, presses an arrow key or presses Space during that gesture
- **THEN** the gesture continues with its original tool, centre and zoom
- **AND** releasing the pointer does not trigger deferred navigation

### Requirement: Return to the origin
The editor SHALL provide a reset action that centres the origin at 100% zoom without changing the page or the layer selection.

#### Scenario: Recover from a distant view
- **GIVEN** the user has panned away from the origin, changed zoom and hidden a layer
- **WHEN** the user activates the reset action
- **THEN** the centre reads (0, 0), zoom reads 100% and the same layer remains hidden
- **AND** the selected layer is unchanged

### Requirement: Fit visible notes
The editor SHALL provide a fit action that centres the combined bounds of all visible note items and scales the view to show them together. Fit SHALL include full committed text box dimensions and painted stroke bounds, at their displayed positions, including off-screen, locked and missing-anchor items. Hidden layers, backgrounds, warnings, selection outlines, handles, carets and uncommitted previews SHALL have no effect on the result.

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

#### Scenario: Fit notes on a long document
- **GIVEN** the current revision places a locked stroke and a missing-anchor box within combined bounds (20, 100) to (220, 300) on a much taller worksheet
- **WHEN** the user invokes Fit
- **THEN** the centre is (120, 200) and both items fit regardless of their positions in other revisions or the height of the document
- **AND** after hiding both layers, Fit returns to the origin at 100% with the worksheet still present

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

### Requirement: Remember the view separately for each page
The editor SHALL remember each editable page's selected layer ID, centre in page units, zoom and selected background revision where applicable in this browser. Restoring preferences SHALL use the current viewport size and preserve layer visibility and locks. A read-only visit SHALL leave the writer's preferences alone. Missing or invalid preferences SHALL fall back safely without changing the saved document.

#### Scenario: Resume after a resize
- **GIVEN** Notes is selected below a hidden, locked Answers layer at centre (-100, 0) and 125% zoom
- **WHEN** the user visits another page and returns on a narrower screen
- **THEN** Notes is selected at the same centre and zoom, the current viewport dimensions apply and Answers stays hidden and locked

#### Scenario: Restore a protected selection and a fitted scale
- **WHEN** the user selects a hidden layer, uses Fit at a zoom between button levels and reopens the page
- **THEN** the exact saved zoom and selected layer return and drawing cannot redirect to another layer

#### Scenario: Recover from stale preferences
- **WHEN** the saved layer no longer exists and the saved view is missing or invalid
- **THEN** the top note layer is selected without changing its protections and the view starts at (0, 0) and 100%
- **AND** a valid saved view or selection remains usable independently if only the other is invalid

#### Scenario: Resume a particular edition
- **WHEN** the writer selects revision 2 of 3, changes zoom to 125% and reopens the page on a narrower screen after a reader browses revision 1
- **THEN** revision 2 reopens at the writer's centre and zoom with the same layer selection
- **AND** if the remembered revision is absent from a restored save, the latest available revision is used without discarding valid camera or layer preferences

### Requirement: Find the selected document independently of notes
Find document SHALL position the top of the selected background near the top of the usable viewport and fit its width with a small inset, regardless of document height or note visibility. A new document page SHALL start in that view once the viewport has an area. Changing the view SHALL keep the document and all note layers aligned. Reset SHALL continue to centre the origin at 100%.

#### Scenario: Recover a distant worksheet
- **GIVEN** a tall imported worksheet with no visible notes and a view panned far away
- **WHEN** the user chooses Find document
- **THEN** the heading and both outer edges of the first row are visible together and the document can continue below the viewport
- **AND** layers remain unchanged and choosing Reset returns to (0, 0) at 100%

#### Scenario: Move the whole annotated document
- **WHEN** the user wheels over a circled phrase, pans to an image and resizes the canvas
- **THEN** the document and notes follow the same projection, the resize preserves centre and zoom and no line break or table width changes
- **AND** selecting a different revision keeps the camera in place until the user navigates

#### Scenario: Use a blank page
- **WHEN** a user opens a white page saved before document imports were available
- **THEN** Find document is absent and pan, zoom, Fit, Reset and remembered positions behave as before
