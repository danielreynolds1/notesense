# Spec Delta

## MODIFIED Requirements

### Requirement: Use a consistent visual scale for equivalent controls
The editor SHALL use a shared scale for text size, weight, spacing and corner radius across the header, navigation bar and Layers panel. Controls with equivalent roles and available space SHALL share the same visual treatment.

#### Scenario: Compare actions across the editor
- **WHEN** the editor opens at 1120 by 760 CSS pixels
- **THEN** Add layer, Fit and Reset use the same label size, weight and gap between their icon and text
- **AND** Add layer retains the NoteSense purple accent
- **AND** the zoom buttons and layer visibility button have equally sized square targets with matching rounded corners

#### Scenario: Distinguish supporting text from primary labels
- **WHEN** the user hides a layer on a wide screen
- **THEN** the save status, Hidden and Read-only use the same secondary text size and weight
- **AND** Hidden and Read-only are smaller than the layer names they describe

### Requirement: Keep controls accessible in compact layouts
The editor SHALL adapt its layout to the available width while keeping the page title, save status, coordinates, zoom and actions readable and reachable without horizontal scrolling.

#### Scenario: Move the Layers panel as the window narrows
- **GIVEN** the panel sits to the right of the page at a width of 681 CSS pixels
- **WHEN** the window narrows to 680 CSS pixels
- **THEN** the navigation bar sits below the page and the Layers panel spans the width below the bar
- **AND** the list of layers can scroll independently when it outgrows the panel

#### Scenario: Use the editor at phone width
- **WHEN** the user opens the editor at 320 by 700 CSS pixels
- **THEN** the page title control and save status each fit on one line and the document fits the screen width
- **AND** the canvas fills the available width and is more than 200 CSS pixels tall
- **AND** Fit and Reset appear as icons with accessible names, the coordinates and zoom remain visible and Add layer is reachable

#### Scenario: Keep a warning reachable on a phone
- **GIVEN** a long page title and an unsaved page in the background
- **WHEN** the editor is 320 by 700 CSS pixels
- **THEN** the full title is available from the title control, the warning remains visible and its details and Retry are reachable without horizontal scrolling
- **AND** with panels closed the canvas remains more than 200 CSS pixels tall

## ADDED Requirements

### Requirement: Operate the page list accessibly
The title control SHALL expose the page list and its expanded state by name. The list, search, page actions, recovery and Trash SHALL be operable by keyboard, pointer and touch. The editor SHALL maintain visible focus and identify the open page and unavailable actions independently of colour.

#### Scenario: Find and open with the keyboard
- **WHEN** the user opens the list from the title, types a query and activates a result by keyboard
- **THEN** the search does not trigger canvas shortcuts, the list closes and focus moves to the selected page
- **AND** reopening and dismissing the list with Escape returns focus to the title without switching

#### Scenario: Confirm a removal
- **WHEN** a user invokes Move to Trash for a page sharing its title with another
- **THEN** the confirmation identifies that specific page, focuses Cancel and explains the recovery period
- **AND** Escape cancels and returns focus to the initiating control

### Requirement: Show whether work is safe to leave
The editor SHALL visibly distinguish an untouched temporary page, Saving, Saved locally, save failure, unavailable storage and read-only access. While editing text it SHALL warn the user to finish text to save it. It SHALL communicate outstanding work on other pages, explain what remains at risk and expose changes and recovery actions to screen readers without relying on colour or hover.

#### Scenario: Finish text after a successful save
- **WHEN** the user opens a text box on a saved page, changes its contents and uses formatting controls
- **THEN** the editor shows Finish text to save throughout the session
- **AND** after Done it shows saving progress until the changed box is saved locally

#### Scenario: Keep a background warning visible
- **GIVEN** A failed to save and C is still saving
- **WHEN** the user works on a saved page B
- **THEN** the header still indicates outstanding work and the list names the affected pages with their individual statuses
- **AND** the failure reason and Retry for A remain reachable even after C succeeds

#### Scenario: Explain the limits of local storage
- **WHEN** the user inspects Saved locally or receives a storage warning
- **THEN** the editor explains that saved pages and the previous version live in this browser and clearing site data can remove both
- **AND** it warns that unsaved work can be lost on closing or reloading the tab

#### Scenario: Fail to remember navigation
- **WHEN** the document saves but the view preference cannot be stored
- **THEN** the editor distinguishes saved content from a warning that the user's place might not be restored
