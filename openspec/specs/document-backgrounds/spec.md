# document-backgrounds Specification

## Purpose

Let engineers annotate graphs, measurement tables and images on a read-only analysis report and revisit the fixed layout of each revision as the report is corrected.

## Requirements

### Requirement: Preview a local document before accepting it
The editor SHALL accept a single UTF-8 HTML or Markdown file for preview. It SHALL identify the file, intended destination and any substitutions, blocked resources or unsupported content. The user SHALL be able to inspect the complete result and confirm or cancel. Only confirmation of the current preview SHALL commit that exact layout.

#### Scenario: Inspect an analysis report before creating a page
- **WHEN** the user opens a local HTML file with a title, a table and an unsupported positioned block
- **THEN** the preview shows the supported content, explains the positioning limitation and identifies the proposed new page
- **AND** cancelling leaves the library and backgrounds unchanged

#### Scenario: Reject an unusable source
- **WHEN** a file has an unsupported format, invalid text encoding, no displayable content or exceeds a documented import limit
- **THEN** the editor names the problem, prevents confirmation and lets the user choose another file without losing the existing page

### Requirement: Preserve HTML report structure and empty table cells
The HTML subset SHALL preserve headings, paragraphs, line breaks, ordered and unordered lists, normal-flow blocks, images, tables and empty cells. It SHALL honour supported table and cell widths, empty cell heights, borders, solid colours, alignment and inline text emphasis and size. A table's columns SHALL stay side by side. Unsupported layout SHALL be disclosed before acceptance.

#### Scenario: Annotate a two-column measurement table
- **GIVEN** a report with a heading, introductory paragraph, numbered test steps and a bordered table with 40% and 60% columns
- **WHEN** the user imports it with a graph in one cell, a centred bold heading on a coloured background in another and an empty cell of declared height in the row below
- **THEN** the graph, heading, column proportions, cell colours and empty cell dimensions retain their arrangement
- **AND** writing in the blank cell and hiding the note layer reveals the same empty cell

#### Scenario: Report layout that cannot be represented
- **WHEN** the source uses merged cells or independent absolute positioning that the importer cannot preserve
- **THEN** the preview identifies the affected structure and shows the proposed approximation or explains why import cannot continue
- **AND** a user never accepts a silently flattened report

### Requirement: Render a structured Markdown analysis
The Markdown subset SHALL support headings, paragraphs, emphasis, ordered and unordered lists, quotations, inline and fenced code, pipe tables, link labels and embedded images. Raw HTML within Markdown SHALL appear as inert text with an import notice. Literal markup in code SHALL remain literal.

#### Scenario: Read a report beneath the annotations
- **WHEN** a report containing a heading, a paragraph with emphasis, a list, an embedded graph, a pipe table and a fenced example is accepted
- **THEN** the structure, text, image and example remain legible in the same order when every note layer is hidden
- **AND** a link label is visible with no navigation action

#### Scenario: Include HTML in a Markdown file
- **WHEN** a report contains an HTML block outside a code sample and a similar fragment inside the sample
- **THEN** both appear as text, the raw block is reported and neither fragment produces controls, styling or requests

### Requirement: Keep all imported content passive
From the first read through preview, acceptance and every reopen, source content SHALL cause no network or filesystem access beyond the selected file. It SHALL have no ability to execute code, navigate, submit data, read other pages, change editor styling or capture input. The background SHALL expose no source selection, copy action, link activation, form interaction or editing mode.

#### Scenario: Attempt active behaviour during preview and reopen
- **WHEN** a file includes scripts, event handlers, forms, frames, objects, redirects, external fonts, stylesheets, resource hints, CSS URLs and rules targeting editor controls
- **THEN** none executes, sends a request, opens a destination, reads notes or changes the editor's appearance at any stage
- **AND** the preview reports discarded content and the user can still operate the page controls

#### Scenario: Drag across a link and a diagram
- **WHEN** the user pans, draws, highlights, erases or selects across a link label, formatted text and a diagram
- **THEN** only the chosen canvas operation occurs and the source receives no focus, selection, drag or click

### Requirement: Resolve embedded images before annotation
The editor SHALL accept graphs and other images only as supported static Base64 PNG or JPEG data embedded in the selected file. The editor SHALL verify image content and dimensions before acceptance and reserve each image's final space in the preview. An unsupported, missing or malformed image SHALL have an explained placeholder with stable dimensions. No outside resource SHALL be fetched to fill that space.

#### Scenario: Retain a diagram without the source file
- **WHEN** an HTML analysis with a Base64 PNG graph or a Markdown analysis with a Base64 JPEG graph is saved, its source file is removed and the page is reopened offline in the editor
- **THEN** the graph appears at its approved size and the following paragraph starts at the same position

#### Scenario: Display a missing resource honestly
- **WHEN** a file references a sibling file, an online image, a malformed Base64 value and an unsupported embedded image type
- **THEN** the preview reports each loss and reserves the supplied valid dimensions or a visible fallback area with available alternate text
- **AND** no later load replaces a placeholder or moves an annotation below it

### Requirement: Freeze a scalable layout for each revision
Each accepted revision SHALL preserve its origin, layout width, line breaks, text positions, table geometry, empty cell dimensions, graph and other image bounds and anchor regions in page units. Text and linework SHALL scale as vector content. Window size, zoom, available system fonts and reopening on another supported display SHALL leave that layout unchanged. Reopening SHALL require neither the source file nor a network connection for document resources.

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

### Requirement: Browse immutable background revisions of one page
Each confirmed revision import SHALL append a distinct, immutable background in import order and display it. Users SHALL be able to choose any retained revision without replacing the page, duplicating notes or changing the underlying layer stack. The same note items SHALL be editable across revisions, with only their displayed placement dependent on anchors.

#### Scenario: Correct an observation on another revision
- **GIVEN** two revisions of one report with an observation and an unrelated hidden layer
- **WHEN** the user edits the observation in the second revision and returns to the first
- **THEN** the corrected observation appears there too, the other layer remains hidden and both original backgrounds remain selectable
- **AND** erasing a stroke or deleting a text box removes that item from both views

#### Scenario: Return to a revision after many saves
- **WHEN** the user adds a third background while viewing the first and makes several further note edits
- **THEN** all three backgrounds remain in their original import order on the same page, independently of the previous local save
