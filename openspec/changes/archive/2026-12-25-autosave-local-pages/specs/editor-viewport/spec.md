# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

### Requirement: Remember the view separately for each page
The editor SHALL remember each editable page's selected layer ID, centre in page units and zoom in this browser. Restoring preferences SHALL use the current viewport size and preserve layer visibility and locks. A read-only visit SHALL leave the writer's preferences alone. Missing or invalid preferences SHALL fall back safely without changing the saved document.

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
