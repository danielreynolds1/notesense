# Spec Delta

## ADDED Requirements

### Requirement: Operate document controls at every supported width
Import document, preview, confirmation, cancellation, Import background revision, the revision chooser and Find document SHALL have accessible names and work by keyboard, pointer and touch. Users SHALL be able to distinguish the active background from the previous local save, identify the current import destination and inspect warnings without relying on hover or colour. Dismissal SHALL restore focus to the initiating control and acceptance SHALL focus the page.

#### Scenario: Review the right destination
- **WHEN** the user opens Import background revision by keyboard on one of two identically titled pages
- **THEN** the preview identifies the intended page and the new edition, explains that notes are shared and makes warnings and cancellation reachable
- **AND** Escape dismisses the preview without changing the page and restores focus

#### Scenario: Use the editor at phone width
- **WHEN** the user imports, browses editions and locates the document at 320 by 700 CSS pixels
- **THEN** controls and feedback remain reachable without horizontal page scrolling, even for a wide worksheet
- **AND** with panels closed the canvas remains more than 200 CSS pixels tall and Fit, Reset, save status and layer controls remain accessible

### Requirement: Choose anchors without interacting with source markup
The editor SHALL expose named attachment, reassignment and detachment actions for eligible selections. During target choice it SHALL offer identifiable regions on the document and an equivalent keyboard choice, distinguish overlapping targets and explain when none are available. Outside target choice the document SHALL remain passive. A user SHALL be able to dismiss the choice without attaching or moving notes.

#### Scenario: Choose between nested targets
- **WHEN** the user selects a box and a stroke and invokes Attach to anchor on a worksheet with a marked table and a marked cell
- **THEN** the user can distinguish the table and cell by identifier, select the cell by keyboard or touch and verify the resulting association
- **AND** choosing the cell neither activates the underlying content nor leaves a mode that attaches subsequent strokes

#### Scenario: Find no eligible anchor
- **WHEN** the user inspects attachment controls for a selection in a revision without valid targets
- **THEN** the editor explains why attachment is unavailable and still allows detaching an existing association

### Requirement: Identify notes with missing anchors
The editor SHALL visibly mark affected items on visible layers and report the number with missing anchors, including off-screen items, to sighted and screen-reader users. Users SHALL be able to locate a flagged item and identify its missing anchor. Warning feedback SHALL keep gestures available, respect hidden layers and locks, and remain separate from the saved content and save status.

#### Scenario: Locate a misplaced note
- **GIVEN** an off-screen locked answer missing Q2, another missing attachment on hidden Draft and an ordinary unattached margin note
- **WHEN** the user opens that revision and chooses to locate the warning
- **THEN** one affected item is reported and the view brings the locked answer and its Q2 warning into view without unlocking it
- **AND** Draft stays hidden, the margin note has no warning and returning to a matching edition clears the indicator
