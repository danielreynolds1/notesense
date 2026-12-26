# annotation-anchors Specification

## Purpose

Keep a user's annotations associated with the same source region across editions of a document while leaving every stroke and text box independently editable.

## Requirements

### Requirement: Match only explicit source anchors
Only a unique, nonempty identifier supplied by the source for a region with finite positive width and height SHALL make that region an attachment target. HTML SHALL use `data-id` on supported elements. Markdown SHALL accept a standalone `{#identifier}` marker immediately before a supported block. Every revision of the same page SHALL match by exact case-sensitive ID alone. File names, words, position, order, graph axes and measured values SHALL never decide a match or supply data coordinates.

#### Scenario: Retain an identity across formats
- **GIVEN** an HTML cell with `data-id="bearing-rms"` and a later Markdown revision with `{#bearing-rms}` immediately before a paragraph
- **WHEN** the paragraph has different wording and occupies a different region
- **THEN** attachments to bearing-rms use the paragraph's region and the marker does not appear in the report
- **AND** an otherwise identical paragraph labelled Bearing-RMS or lacking a marker cannot claim those attachments

#### Scenario: Decline ambiguous targets
- **WHEN** an import contains two bearing-rms declarations, a blank ID, an orphaned marker or a region without usable area
- **THEN** the preview warns about the invalid targets and none of those targets is offered or matched in that revision
- **AND** valid distinct targets remain available and a marker inside a code block stays literal

#### Scenario: Keep a mark at the same fraction after correcting a graph
- **GIVEN** two revisions use `vibration-trace` for a graph whose horizontal axis changes from 0–100 s to 0–200 s
- **AND** its region changes from (100, 50) with size 500 by 200 to (200, 100) with size 800 by 400
- **WHEN** an engineer attaches a circle centred at (400, 100) in the first revision and visits the second
- **THEN** the same circle is centred at (680, 200), 60% across and 25% down the new region, with its original size
- **AND** the editor uses only the anchor rectangles and item geometry, even when the peak moved or the units changed

#### Scenario: Attach on a later revision and review an earlier one
- **GIVEN** the same two graph regions and a separate page that also uses `vibration-trace`
- **WHEN** the engineer first attaches a text box centred at (680, 200) in revision 2 and opens revision 1
- **THEN** the same box appears at (400, 100), and an edit to its text is visible on return to revision 2
- **AND** no annotation appears on the separate page and no copy is created by switching revisions

### Requirement: Place each item by its own proportions
An attachment SHALL preserve the horizontal and vertical fractions of the centre of that item's painted stroke bounds or complete text box relative to the anchor's top left, width and height. In another revision the centre SHALL occupy the same fractions of the matching region. Each item SHALL translate independently without scaling, rotating, smoothing or rewrapping. Positions outside the region SHALL remain possible.

#### Scenario: Resize and move a measurement cell
- **GIVEN** a region at (100, 100) of size 200 by 200 and a stroke centred at (150, 200) and box centred at (250, 250) attached in one operation
- **WHEN** the same region appears at (300, 300) with size 400 by 400
- **THEN** the stroke centre moves to (400, 500) and the box centre moves to (600, 600)
- **AND** stroke thickness, point spacing, box dimensions, formatting, wrapping and paint order stay unchanged, although spacing between the two items changes

#### Scenario: Keep a margin label aligned with a graph
- **GIVEN** a label centred at (350, 50) attached to a region at (100, 100) of size 200 by 200 and a nearby unattached dot
- **WHEN** the region changes to (300, 300) with size 400 by 400
- **THEN** the label centre moves to (800, 200) and the dot retains its original page point
- **AND** switching back and forth and reopening produces no cumulative drift

### Requirement: Show a warning at a deterministic fallback position
If the selected revision lacks a usable match, the editor SHALL keep the item at the position implied by the latest preceding compatible revision in import order. Without an earlier match it SHALL use the item's saved page position. It SHALL retain the attachment, honour layer visibility, warn about affected items and clear the warning when a match is available. Unattached items SHALL never count as missing.

#### Scenario: Skip an intervening revision
- **GIVEN** vibration-trace places an annotation at Y = 200 in revision 1 and Y = 500 in revision 2, and revisions 3 and 4 omit vibration-trace
- **WHEN** the user jumps directly from revision 1 to 4, opens 3 or restarts in 4
- **THEN** the annotation on a visible layer appears at Y = 500 with a missing-anchor warning in each case
- **AND** the warning does not change the annotation's bounds, editability or attachment

#### Scenario: View an edition from before the anchor first appeared
- **GIVEN** an annotation first attached at (420, 150) in revision 2 and no vibration-trace in revision 1
- **WHEN** the user selects revision 1 without further edits
- **THEN** the annotation stays at (420, 150) with a warning, regardless of the last revision visited

#### Scenario: Restore a matching anchor
- **WHEN** the user selects a revision where vibration-trace returns at a new location
- **THEN** the same items resolve against the new region without reassignment or duplication
- **AND** their missing-anchor warnings disappear and hidden layers stay hidden

### Requirement: Use the displayed position for every note operation
Painting, clipping, hit testing, text editing, selection, movement, resizing, erasure and Fit SHALL use the same item geometry in the selected revision, including fallback positions. Explicit placement edits SHALL use the displayed region to update the item's proportions for every revision. When no earlier region exists the editor SHALL use the saved placement's reference region. Merely viewing a revision SHALL leave saved geometry intact.

#### Scenario: Work at the new position
- **WHEN** an attached stroke moves outside its original bounds in another revision and the user selects and erases it
- **THEN** the old position misses, the displayed position hits and the deletion applies to every revision
- **AND** Undo restores the same stroke at the position for the currently displayed revision

#### Scenario: Move an observation while its anchor is missing
- **GIVEN** the bearing-rms anchor is absent and the preceding compatible cell is 400 units wide
- **WHEN** the user moves the observation 40 units right in the fallback view
- **THEN** the observation moves 40 units there, remains flagged and moves 20 units right in an earlier 200-unit-wide bearing-rms cell
- **AND** returning to the fallback view preserves the new position

#### Scenario: Edit an attached box
- **WHEN** the user reopens the displayed label and adds a line or resizes its width
- **THEN** the displayed top left stays fixed for that edit, the updated box centre determines its new relative position and the change appears on every revision
- **AND** editing never creates a second item or changes the anchor identity
