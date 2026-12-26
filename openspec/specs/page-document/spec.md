# page-document Specification

## Purpose

Preserve the entire editable page across sessions and let people recover readable notes without damaging a newer or unreadable original.

## Requirements

### Requirement: Identify and version the complete page
A saved document SHALL identify its format version separately from its local save revision and any background revision, preserve the page ID, title and background kind, and contain all note layers in back-to-front order. Each layer SHALL retain its stable ID, name, visibility, lock and complete ordered items regardless of clipping. The document SHALL exclude local view preferences, editing interactions, Undo and Redo, and storage coordination.

#### Scenario: Save while nothing is on screen
- **GIVEN** a white page with layers Notes, Draft and Findings in that paint order, with Findings hidden and locked
- **WHEN** the user pans away from every item, finishes saving and reloads
- **THEN** all three layers retain their original IDs and settings, Findings still paints last when shown and the white background remains read-only
- **AND** a later rename of the page changes neither its ID nor the document format version

#### Scenario: Keep editing state separate
- **WHEN** the user saves a page with a selected item, changes zoom, selects a different layer and reopens after a reload
- **THEN** the document contents are unchanged and no item selection, tool gesture, text draft, caret, dialog or Undo step is restored

#### Scenario: Reopen a white page from format 1
- **WHEN** the user opens a saved format 1 page, changes a layer name, saves and reopens
- **THEN** it retains format 1, the white background, all other content, original item coordinates and normal Fit behaviour
- **AND** neither opening nor saving invents a document region or anchor metadata

### Requirement: Round-trip ink and rich text as editable items
Each item SHALL retain its ID, kind and place among the other items. Strokes SHALL retain final page points, tool, width, colour, opacity and painted extent. Text SHALL retain its layout version, position, dimensions, block and list structure, alignment, breaks and styled runs. Reopening SHALL preserve fractional and negative coordinates and independent editing.

#### Scenario: Reveal a mixed layer
- **GIVEN** a hidden locked Findings layer with a formatted label followed by a highlight, a visible stroke on Notes and distant hidden text on Draft
- **WHEN** the page is saved, reopened, Findings shown and Fit chosen
- **THEN** Fit includes the full locked label and stroke, excludes Draft and the highlight remains above the label
- **AND** after unlocking, editing a word retains the label's ID and erasing the highlight leaves the label intact

#### Scenario: Find distant and fractional marks
- **WHEN** the user reopens a page with a four-unit pen line from (-60.25, -10) to (60, 10), a dot and a hidden text box at (4500, -1000)
- **THEN** the line extends horizontally from -62.25 to 62, the dot remains an independent stroke and revealing the distant layer makes its box reachable by Fit
- **AND** a second save and reopen introduces no additional smoothing, scaling or reflow

### Requirement: Preserve incompatible and damaged originals
The app SHALL validate a complete document before allowing edits. It SHALL decline unsupported versions, unknown content that would be lost in conversion and invalid or incomplete data, including unrecognised document layouts and invalid attachment references. It SHALL identify the affected page, distinguish unsupported from damaged data, preserve the original without rewriting it and keep other readable pages accessible.

#### Scenario: Open a page from a newer release
- **WHEN** the last page uses an unsupported document version, background kind or text layout version
- **THEN** the user sees an explanation and can open other pages or start a separate page
- **AND** neither startup, retry nor closing writes a blank or downgraded document over the original

#### Scenario: Detect invalid content on a hidden layer
- **WHEN** an item reference is missing, IDs repeat within one collection, geometry is invalid or a text attribute would be silently dropped
- **THEN** the entire affected page is protected from partial editing and autosave, including when the item would be hidden

#### Scenario: Distinguish an absent match from invalid placement data
- **WHEN** bearing-rms is missing from the displayed revision but the item's saved reference to bearing-rms in another retained revision is valid
- **THEN** the page is editable with the missing-anchor warning
- **AND** if the saved reference itself is invalid, the original is protected from editing or automatic repair

#### Scenario: Decline an unknown saved layout
- **WHEN** a background has an unsupported layout version or an unrecognised drawing instruction
- **THEN** the app reports an unsupported page without interpreting the source or overwriting the original

### Requirement: Keep one previous readable version
Each successful document save after the first SHALL retain the preceding readable version as the sole local recovery version. Failed writes, reads and preference changes SHALL leave that version alone. Restoring over a healthy page SHALL require confirmation and preserve the displaced current version and retain every published background on the page. Recovery from a protected original SHALL create a separate copy.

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

#### Scenario: Restore notes across a background import
- **GIVEN** a complete save with revision 1 followed by a save appending revision 2
- **WHEN** the writer confirms restoring the first save
- **THEN** the restored title and notes take effect with both published backgrounds still available
- **AND** the displaced save becomes the sole recovery version and later note saves never prune either background

### Requirement: Preserve all retained document backgrounds
A saved document page SHALL preserve its ordered background revision identities and, for each revision, its source format and content, approved scalable layout, image data or accepted placeholders, and anchor regions. It SHALL preserve each note once, including its optional anchor identity and sufficient geometry to reproduce proportional and fallback positions. The choice of displayed revision SHALL remain a local preference.

#### Scenario: Keep older editions beyond the recovery window
- **GIVEN** three accepted revisions, two with different diagram data, a hidden attached stroke and a distant margin label
- **WHEN** the user makes several more saves, reopens offline and visits each revision
- **THEN** each shows its own approved layout and images, and revealing the hidden layer shows the same stroke at its corresponding position
- **AND** repeated saves do not accumulate coordinate changes, duplicate notes or discard an edition

### Requirement: Protect notes when background resources fail
When a known document has intact, independently verifiable notes but a required background resource cannot be read, the editor SHALL offer a clearly identified read-only recovery view of those notes. It SHALL preserve valid positions, indicate uncertain placements and keep the original and previous save intact. A placeholder accepted during import SHALL remain valid saved content.

#### Scenario: Lose a stored image
- **WHEN** a required diagram payload is missing on reopen but its layout and notes validate
- **THEN** the view identifies the affected page and resource, reserves the diagram rectangle and keeps the notes available without shifting the following text
- **AND** no incomplete version is saved, a readable predecessor can be recovered as a separate copy and other pages remain accessible

#### Scenario: Lose the layout itself
- **WHEN** a layout payload cannot be read but all note data and saved page coordinates are independently valid
- **THEN** a protected view shows those notes with a warning that the background and alignment cannot be verified
- **AND** unknown document formats and invalid note data never render as a guessed editable page
