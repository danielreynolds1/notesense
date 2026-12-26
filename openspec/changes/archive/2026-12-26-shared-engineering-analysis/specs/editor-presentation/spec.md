# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
