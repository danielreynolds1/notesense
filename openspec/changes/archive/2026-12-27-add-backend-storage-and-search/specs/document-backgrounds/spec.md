# Spec Delta

## MODIFIED Requirements

### Requirement: Keep all imported content passive
During reading, preview, acceptance, sync, indexing, search and every reopen, source content SHALL cause no network or filesystem access beyond the selected file. It SHALL have no ability to execute code, navigate, submit data, read other pages, change editor styling or capture input. The background SHALL expose no source selection, copy action, link activation, form interaction or editing mode.

#### Scenario: Attempt active behaviour during preview and reopen
- **WHEN** a file includes scripts, event handlers, forms, frames, objects, redirects, external fonts, stylesheets, resource hints, CSS URLs and rules targeting editor controls
- **THEN** none executes, sends a request, opens a destination, reads notes or changes the editor's appearance at any stage
- **AND** the preview reports discarded content and the user can still operate the page controls

#### Scenario: Drag across a link and a diagram
- **WHEN** the user pans, draws, highlights, erases or selects across a link label, formatted text and a diagram
- **THEN** only the chosen canvas operation occurs and the source receives no focus, selection, drag or click

#### Scenario: Process an untrusted document on another device
- **GIVEN** an approved worksheet contains an external image reference and a discarded script in its original source
- **WHEN** the owner syncs it, searches its text, opens the result on a second device and revisits an earlier edition
- **THEN** no source-specified destination is contacted by the editor or service and no embedded code runs
- **AND** only approved content appears in the worksheet and its search excerpt

### Requirement: Freeze a scalable layout for each revision
Each accepted revision SHALL preserve its origin, layout width, line breaks, text positions, table geometry, empty cell dimensions, graph and other image bounds and anchor regions in page units. Text and linework SHALL scale as vector content. Window size, zoom, available system fonts and reopening on another supported display SHALL leave that layout unchanged. Reopening a complete local or downloaded page SHALL require neither the source file nor a network connection for document resources.

#### Scenario: Circle the same phrase after resizing and reopening
- **GIVEN** an HTML report and a Markdown report that each contain the phrase "peak vibration" after a graph
- **WHEN** an engineer circles the phrase on each, types an observation in the margin, zooms to 125% and 800%, narrows the window to 320 CSS pixels and reopens the saved pages
- **THEN** the circle surrounds the same words and the text box stays beside them on both pages
- **AND** the background text scales without magnifying a screenshot or wrapping to the window

#### Scenario: Change the available fonts
- **WHEN** the original requested font is unavailable during import or a saved layout opens with different system fonts
- **THEN** substitutions are identified before acceptance and the accepted text geometry is preserved on reopen

#### Scenario: Review a measurement beside a graph
- **GIVEN** an accepted analysis with a vibration graph, a measurement table with an empty cell and an image of the test setup
- **WHEN** an engineer marks a point on the graph, adds a note over the empty cell and hides every note layer
- **THEN** the read-only graph, table, empty cell and setup image retain their approved positions
- **AND** showing the layers after reopening restores both marks over the same parts of the report

#### Scenario: Download a complete annotated page
- **WHEN** the owner downloads a page with several editions and diagrams, disconnects and reopens it on the receiving device
- **THEN** all retained editions, accepted placeholders, diagrams and proportional annotation positions remain usable without the original files or any additional request

## ADDED Requirements

### Requirement: Transfer only confirmed documents to the account
Before committing an import to an account page or copying a document into an account, the editor SHALL identify the destination and disclose that the original file, including material absent from the preview, approved layout and embedded assets will travel to the service. Only the application's authorised sync operation SHALL transfer these resources.

#### Scenario: Cancel before publishing
- **WHEN** the user previews a new worksheet or a replacement edition and cancels
- **THEN** no source, layout, asset or text from that attempt is sent for storage or search
- **AND** an existing page and its searchable text remain unchanged

#### Scenario: Transfer the approved edition once
- **WHEN** the user confirms a new edition on an account page, waits for sync and later edits only a margin note
- **THEN** the service retains the original bytes, frozen layout and assets under the approved edition ID
- **AND** the later edit neither retransmits the edition nor adds a second copy of its notes
