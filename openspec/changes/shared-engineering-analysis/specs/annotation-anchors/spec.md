# Spec Delta

## MODIFIED Requirements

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
