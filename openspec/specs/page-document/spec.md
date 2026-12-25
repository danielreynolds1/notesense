# page-document Specification

## Purpose

Preserve the entire editable page across sessions and let people recover readable notes without damaging a newer or unreadable original.

## Requirements

### Requirement: Identify and version the complete page
A saved document SHALL identify its format version separately from its save revision, preserve the page ID, title and background kind, and contain all note layers in back-to-front order. Each layer SHALL retain its stable ID, name, visibility, lock and complete ordered items regardless of clipping. The document SHALL exclude local view preferences, editing interactions, Undo and Redo, and storage coordination.

#### Scenario: Save while nothing is on screen
- **GIVEN** a white page with layers Notes, Draft and Answers in that paint order, with Answers hidden and locked
- **WHEN** the user pans away from every item, finishes saving and reloads
- **THEN** all three layers retain their original IDs and settings, Answers still paints last when shown and the white background remains read-only
- **AND** a later rename of the page changes neither its ID nor the document format version

#### Scenario: Keep editing state separate
- **WHEN** the user saves a page with a selected item, changes zoom, selects a different layer and reopens after a reload
- **THEN** the document contents are unchanged and no item selection, tool gesture, text draft, caret, dialog or Undo step is restored

### Requirement: Round-trip ink and rich text as editable items
Each item SHALL retain its ID, kind and place among the other items. Strokes SHALL retain final page points, tool, width, colour, opacity and painted extent. Text SHALL retain its layout version, position, dimensions, block and list structure, alignment, breaks and styled runs. Reopening SHALL preserve fractional and negative coordinates and independent editing.

#### Scenario: Reveal a mixed layer
- **GIVEN** a hidden locked Answers layer with a formatted label followed by a highlight, a visible stroke on Notes and distant hidden text on Draft
- **WHEN** the page is saved, reopened, Answers shown and Fit chosen
- **THEN** Fit includes the full locked label and stroke, excludes Draft and the highlight remains above the label
- **AND** after unlocking, editing a word retains the label's ID and erasing the highlight leaves the label intact

#### Scenario: Find distant and fractional marks
- **WHEN** the user reopens a page with a four-unit pen line from (-60.25, -10) to (60, 10), a dot and a hidden text box at (4500, -1000)
- **THEN** the line extends horizontally from -62.25 to 62, the dot remains an independent stroke and revealing the distant layer makes its box reachable by Fit
- **AND** a second save and reopen introduces no additional smoothing, scaling or reflow

### Requirement: Preserve incompatible and damaged originals
The app SHALL validate a complete document before allowing edits. It SHALL decline unsupported versions, unknown content that would be lost in conversion and invalid or incomplete data. It SHALL identify the affected page, distinguish unsupported from damaged data, preserve the original without rewriting it and keep other readable pages accessible.

#### Scenario: Open a page from a newer release
- **WHEN** the last page uses an unsupported document version, background kind or text layout version
- **THEN** the user sees an explanation and can open other pages or start a separate page
- **AND** neither startup, retry nor closing writes a blank or downgraded document over the original

#### Scenario: Detect invalid content on a hidden layer
- **WHEN** an item reference is missing, IDs repeat within one collection, geometry is invalid or a text attribute would be silently dropped
- **THEN** the entire affected page is protected from partial editing and autosave, including when the item would be hidden

### Requirement: Keep one previous readable version
Each successful document save after the first SHALL retain the preceding readable version as the sole local recovery version. Failed writes, reads and preference changes SHALL leave that version alone. Restoring over a healthy page SHALL require confirmation and preserve the displaced current version. Recovery from a protected original SHALL create a separate copy.

#### Scenario: Roll back a healthy page
- **GIVEN** three successive complete saves A, B and C
- **WHEN** the user inspects recovery, cancels once and then confirms restoring B
- **THEN** C remains current until confirmation, B becomes current under the same page ID and C becomes the only previous version

#### Scenario: Rescue a readable predecessor
- **GIVEN** the current version cannot be read and its predecessor is valid
- **WHEN** the user chooses to recover the previous version
- **THEN** an editable copy opens with a new ID and the protected original remains untouched

#### Scenario: No readable predecessor exists
- **WHEN** the only version is damaged or both versions fail validation
- **THEN** the app explains that no readable local copy is available and leaves the stored data intact
