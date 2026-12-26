# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
