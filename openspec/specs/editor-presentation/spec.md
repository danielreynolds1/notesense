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

### Requirement: Operate and identify page tools
The editor SHALL provide named, keyboard and pointer accessible controls for Pan, Pen, Highlighter, Eraser and Draw with touch. Users SHALL be able to choose the colour and thickness of Pen and Highlighter. The editor SHALL show the active tool, relevant settings and touch state visually and to screen readers, independently of keyboard focus and without relying on colour alone.

#### Scenario: Change settings with the keyboard
- **WHEN** the user chooses Pen by keyboard, changes its colour and thickness, then moves focus to Highlighter without activating it
- **THEN** Pen still appears selected and its colour name and thickness are available to the user
- **AND** focus is visible on Highlighter and the user can activate it, Eraser and Pan by keyboard

#### Scenario: Reach the tools on a phone
- **GIVEN** a 320 by 700 CSS pixel screen
- **WHEN** the user enables Draw with touch, selects Highlighter, changes its settings and returns to Pan
- **THEN** each action is reachable without horizontal page scrolling or hovering
- **AND** with settings closed the canvas fills the available width and remains more than 200 CSS pixels tall
- **AND** zoom, coordinates, Fit, Reset and Add layer remain accessible

### Requirement: Explain the active page interaction
The page's accessible description SHALL reflect the active tool and how to pan. When an ink tool has no edit target, the editor SHALL identify the selected layer and explain each applicable restriction visibly and to screen readers. Pan and the layer controls SHALL remain available under their usual rules.

#### Scenario: Switch the canvas instructions
- **WHEN** the user switches from Pan to Pen with Draw with touch off
- **THEN** the canvas description identifies the drawing action and temporary panning controls
- **AND** the user can tell that finger input on the page is off even at compact widths

#### Scenario: Recover from two restrictions
- **GIVEN** Eraser is selected and Review is both hidden and locked
- **WHEN** the user selects Review
- **THEN** the editor identifies Review as hidden and locked and explains that it cannot be edited
- **AND** showing Review leaves the lock explanation in place
- **AND** unlocking it clears the restriction and makes Eraser usable on Review without reselecting the tool

### Requirement: Reach text and selection controls
Users SHALL be able to choose Text, Select, Rectangle and Lasso, edit a selected box, apply supported formatting and delete a selection through labelled controls usable by keyboard, pointer and touch. Active modes and formatting SHALL be discernible independently of focus and colour. Selection and text input SHALL work by touch independently of the ink touch setting.

#### Scenario: Format with the keyboard
- **GIVEN** one text box is selected
- **WHEN** the user starts editing by keyboard, selects a phrase, tabs to Bold and activates it
- **THEN** the phrase becomes bold, focus and formatting state are distinguishable and the user can return to the same editing session
- **AND** the formatting controls expose their names and active states to screen readers

#### Scenario: Edit a page on a phone
- **GIVEN** a 320 by 700 CSS pixel screen with touch drawing off
- **WHEN** the user taps to create a box, formats text, finishes editing, chooses each selection shape and uses Undo and Redo
- **THEN** the controls are reachable without hover or horizontal page scrolling
- **AND** with popups closed the canvas remains more than 200 CSS pixels tall and navigation, Layers and Pan remain reachable

### Requirement: Communicate item and editing state
The editor SHALL distinguish the selected layer, selected items, a text caret and a move or resize preview. A shared outline and move handle SHALL identify the selection. A width handle SHALL be available for a single selected box. Selection feedback SHALL identify the chosen items without relying on colour alone, maintain usable handle sizes through zoom and announce the count to screen readers.

#### Scenario: Identify an enclosed set
- **WHEN** the user encloses a stroke and a box with another unselected item between them
- **THEN** feedback distinguishes the two selected items from the intervening item and reports two selected
- **AND** the user sees one shared outline, can move the pair and cannot resize them as a group

#### Scenario: Distinguish editing from moving
- **WHEN** the user edits text, presses Escape and zooms in with that box selected
- **THEN** the caret yields to selection feedback and the handles retain their screen size as the box grows on screen
- **AND** dragging the move handle previews the new position until release

### Requirement: Expose history and restrictions
Named Undo and Redo controls SHALL show their availability and identify whether they act on text or the page. The editor SHALL support Control+Z or Command+Z for Undo, Control+Shift+Z or Command+Shift+Z for Redo and Control+Y for Redo. Unavailable edits and blocked history commands SHALL explain the target layer and restrictions visibly and to screen readers.

#### Scenario: Use history without a pointer
- **WHEN** the user opens a blank page, commits a box, uses the Undo shortcut and activates Redo by keyboard
- **THEN** both page history controls start disabled, Undo becomes available after the edit and Redo becomes available after Undo
- **AND** the box returns and the Redo control again indicates there is nothing to redo

#### Scenario: Explain a blocked command
- **GIVEN** the next Undo would move a box on hidden, locked Findings
- **WHEN** the user inspects Undo or attempts its shortcut
- **THEN** the editor identifies the move and explains that Findings must be shown and unlocked
- **AND** selecting Text or Select on that layer explains both restrictions while leaving Pan available

#### Scenario: Keep field shortcuts local
- **WHEN** the user presses an undo shortcut while renaming a layer or composing characters in a box
- **THEN** the focused field or input method handles the shortcut and the page history position stays unchanged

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

### Requirement: Operate document controls at every supported width
Import document, preview, confirmation, cancellation, Import background revision, the revision chooser and Find document SHALL have accessible names and work by keyboard, pointer and touch. Users SHALL be able to distinguish the active background from the previous local save, identify the current import destination and inspect warnings without relying on hover or colour. Dismissal SHALL restore focus to the initiating control and acceptance SHALL focus the page.

#### Scenario: Review the right destination
- **WHEN** the user opens Import background revision by keyboard on one of two identically titled pages
- **THEN** the preview identifies the intended page and the new edition, explains that edits to notes apply across the page's revisions and makes warnings and cancellation reachable
- **AND** Escape dismisses the preview without changing the page and restores focus

#### Scenario: Use the editor at phone width
- **WHEN** the user imports, browses editions and locates the document at 320 by 700 CSS pixels
- **THEN** controls and feedback remain reachable without horizontal page scrolling, even for a wide measurement table
- **AND** with panels closed the canvas remains more than 200 CSS pixels tall and Fit, Reset, save status and layer controls remain accessible

### Requirement: Choose anchors without interacting with source markup
The editor SHALL expose named attachment, reassignment and detachment actions for eligible selections. During target choice it SHALL offer identifiable regions on the document and an equivalent keyboard choice, distinguish overlapping targets and explain when none are available. Outside target choice the document SHALL remain passive. A user SHALL be able to dismiss the choice without attaching or moving notes.

#### Scenario: Choose between nested targets
- **WHEN** the user selects a box and a stroke and invokes Attach to anchor on a report with a marked table and a marked cell
- **THEN** the user can distinguish the table and cell by identifier, select the cell by keyboard or touch and verify the resulting association
- **AND** choosing the cell neither activates the underlying content nor leaves a mode that attaches subsequent strokes

#### Scenario: Find no eligible anchor
- **WHEN** the user inspects attachment controls for a selection in a revision without valid targets
- **THEN** the editor explains why attachment is unavailable and still allows detaching an existing association

### Requirement: Identify notes with missing anchors
The editor SHALL visibly mark affected items on visible layers and report the number with missing anchors, including off-screen items, to sighted and screen-reader users. Users SHALL be able to locate a flagged item and identify its missing anchor. Warning feedback SHALL keep gestures available, respect hidden layers and locks, and remain separate from the saved content and save status.

#### Scenario: Locate a misplaced note
- **GIVEN** an off-screen locked observation missing bearing-rms, another missing attachment on hidden Draft and an ordinary unattached margin note
- **WHEN** the user opens that revision and chooses to locate the warning
- **THEN** one affected item is reported and the view brings the locked observation and its bearing-rms warning into view without unlocking it
- **AND** Draft stays hidden, the margin note has no warning and returning to a matching edition clears the indicator

### Requirement: Describe analysis imports and local saves accurately
The local editor SHALL refer to analysis documents, reports, graphs, tables, images and annotations as appropriate in its own instructions and diagnostics. It SHALL distinguish using the same notes across revisions from granting access to other people. Local saves, visibility controls and edit locks SHALL make no claim of repository access or privacy. User-supplied titles, file names, note text and identifiers SHALL remain intact.

#### Scenario: Review a corrected analysis in one browser
- **WHEN** an engineer previews a revision of a locally saved analysis
- **THEN** the dialog explains that all revisions use the same notes and identifies where the file is saved
- **AND** the editor offers no audience controls for this local page and the completed save is identified as local

#### Scenario: Identify an unsupported measurement table
- **WHEN** an HTML analysis contains merged cells the importer cannot preserve
- **THEN** the message identifies the table problem and tells the engineer to split the merged cells before importing
- **AND** the file name remains as supplied and the existing page is untouched

#### Scenario: Keep original wording in user content
- **GIVEN** an existing local page whose title, layer names, annotations or source identifiers use earlier example terms
- **WHEN** an engineer reopens that page and saves an unrelated change
- **THEN** those values and attachment matches survive exactly, while newly generated editor messages use the current vocabulary

### Requirement: Identify the next repository annotation before input
The repository editor SHALL identify the active analysis, page, displayed revision and the next writing target's author, layer name and audience. Without an eligible target it SHALL explain how to choose one. Colleague-owned marks SHALL be recognisable as read-only. Keyboard, pointer, touch and screen-reader users SHALL have access to these controls and cues without colour or hover alone.

#### Scenario: Check the destination on a narrow screen
- **WHEN** Sam opens VIB-17 at 320 CSS pixels wide and selects an Only me layer using the keyboard
- **THEN** the active author and audience remain apparent before typing even with the layer panel closed
- **AND** Sam can change to a Shared destination, identify the change and return to the canvas without losing focus

#### Scenario: Tell privacy from display controls
- **WHEN** Mei inspects a hidden or locked Shared layer
- **THEN** its author, Shared audience, display state and editing restriction are conveyed independently
- **AND** showing it never suggests that Mei can edit Sam's work

### Requirement: Report repository save and access state accurately
The editor SHALL distinguish unfinished input, awaiting acknowledgement, saved to the repository, conflicting work, interrupted connectivity and lost access. A local change alone SHALL never be announced as a successful repository save. Before voluntary departure with pending work the editor SHALL warn about loss and offer a way to stay. Confirmed access loss SHALL take precedence over showing protected content.

#### Scenario: Lose the connection before acknowledgement
- **WHEN** an engineer submits a note and loses connectivity before the reply arrives
- **THEN** the status announces the uncertainty, explains that reloading risks loss and offers reconnection
- **AND** only a verified acknowledgement permits a saved indication

#### Scenario: Deny a previously available page
- **WHEN** an access check denies the open page
- **THEN** the editor removes its title, canvas, descriptions, results and pending content from the visible and accessible interface
- **AND** focus moves to a safe control with a neutral explanation

### Requirement: Navigate authorised report matches
The search control SHALL describe titles, notes and reports. Each result SHALL identify its analysis, page and matching field, with the revision for a report match. Pending, empty, failed and completed searches SHALL be distinguishable. Loading another batch SHALL keep the current keyboard position.

#### Scenario: Review a matching correction
- **WHEN** a keyboard user navigates to a report match and opens it
- **THEN** the displayed revision agrees with the row, and returning to the list restores focus if the result is still authorised
- **AND** an unavailable service is never announced as a successful search with no matches
