# Spec Delta

## RENAMED Requirements

- FROM: `### Requirement: Preserve worksheet structure and answer spaces`
- TO: `### Requirement: Preserve HTML report structure and empty table cells`
- FROM: `### Requirement: Render a structured Markdown lesson`
- TO: `### Requirement: Render a structured Markdown analysis`

## MODIFIED Requirements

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
