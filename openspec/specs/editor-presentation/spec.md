# editor-presentation Specification

## Purpose

Help users recognise controls and their states across the editor while keeping the visual scale of the interface independent of the page they are viewing.

## Requirements

### Requirement: Use a consistent visual scale for equivalent controls
The editor SHALL use a shared scale for text size, weight, spacing and corner radius across the header, navigation bar and Layers panel. Controls with equivalent roles and available space SHALL share the same visual treatment.

#### Scenario: Compare actions across the editor
- **WHEN** the editor opens at 1120 by 760 CSS pixels
- **THEN** Add layer, Fit and Reset use the same label size, weight and gap between their icon and text
- **AND** Add layer retains the NoteSense purple accent
- **AND** the zoom buttons and layer visibility button have equally sized square targets with matching rounded corners

#### Scenario: Distinguish supporting text from primary labels
- **WHEN** the user hides a layer on a wide screen
- **THEN** Session only, Hidden and Read-only use the same secondary text size and weight
- **AND** Hidden and Read-only are smaller than the layer names they describe

### Requirement: Keep controls accessible in compact layouts
The editor SHALL adapt its layout to the available width while keeping the page title, session status, coordinates, zoom and actions readable and reachable without horizontal scrolling.

#### Scenario: Move the Layers panel as the window narrows
- **GIVEN** the panel sits to the right of the page at a width of 681 CSS pixels
- **WHEN** the window narrows to 680 CSS pixels
- **THEN** the navigation bar sits below the page and the Layers panel spans the width below the bar
- **AND** the list of layers can scroll independently when it outgrows the panel

#### Scenario: Use the editor at phone width
- **WHEN** the user opens the editor at 320 by 700 CSS pixels
- **THEN** the page title and Session only each fit on one line and the document fits the screen width
- **AND** the canvas fills the available width and is more than 200 CSS pixels tall
- **AND** Fit and Reset appear as icons with accessible names, the coordinates and zoom remain visible and Add layer is reachable

### Requirement: Distinguish focus, selection and availability
The editor SHALL visibly indicate keyboard focus, layer selection, hidden layers and disabled controls independently of one another.

#### Scenario: Navigate past a hidden selection
- **GIVEN** the selected layer is hidden
- **WHEN** the user tabs from its name to the button that shows it
- **THEN** a visible focus outline moves to that button
- **AND** the selected row keeps its highlight and the Hidden label remains visible

#### Scenario: Reach a zoom limit
- **WHEN** the user zooms in to the highest available level
- **THEN** Zoom in appears disabled and has no enabled hover feedback
- **AND** Zoom out remains visually available

### Requirement: Keep the visual scale independent of page coordinates
The editor SHALL keep controls at their screen size during page zoom and preserve fractional positions and dimensions of projected notes independently of control spacing.

#### Scenario: Zoom a mark between whole pixels
- **GIVEN** the view is centred on the origin at 100% and a mark spans page coordinates (1, -2) to (14, 5)
- **WHEN** the user zooms to 125%
- **THEN** the mark starts 1.25 CSS pixels right of and 2.5 CSS pixels above the canvas centre
- **AND** the mark measures 16.25 by 8.75 CSS pixels
- **AND** the zoom and layer visibility buttons keep their original dimensions
