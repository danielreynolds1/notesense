# page-ink Specification

## Purpose

Let users sketch on one layer and annotate on another, with precise control over which marks they add, hide and erase.

## Requirements

### Requirement: Use one pointer for each ink gesture
Pen, Highlighter and Eraser SHALL accept a primary mouse button or stylus tip on the page. Finger input on the page SHALL be ignored with these tools unless Draw with touch is enabled. The setting SHALL start off. Only the pointer that started a gesture SHALL control or finish it.

#### Scenario: Rest a hand before writing
- **GIVEN** Pen is selected and Draw with touch is off
- **WHEN** a finger touches and moves on the page before the stylus draws
- **THEN** only the stylus leaves ink and the view stays still
- **AND** lifting the finger does not end the pen stroke

#### Scenario: Draw and erase with a finger
- **GIVEN** the user has enabled Draw with touch
- **WHEN** a finger highlights a word and a second finger touches, moves and lifts during the stroke
- **THEN** the first finger alone controls the stroke until it lifts
- **AND** selecting Eraser and tapping that stroke with a finger removes it without panning

### Requirement: Draw on the selected editable layer
Each stroke and erasure SHALL target only the selected, visible, unlocked note layer. Previews and completed marks SHALL respect the layer's position in the stack. New strokes SHALL appear in front of earlier items on that layer. An unavailable selection SHALL accept no ink gesture and SHALL never redirect one to another layer or the background.

#### Scenario: Draw underneath another layer
- **GIVEN** Review appears above Notes and Notes is selected
- **WHEN** the user draws across an opaque mark on Review
- **THEN** the mark on Review stays in front during the preview and after release
- **AND** hiding Review reveals the uninterrupted stroke on Notes

#### Scenario: Protect the selection
- **GIVEN** Notes is visible and unlocked and the selected Review layer is hidden, locked or both
- **WHEN** the user tries Pen, Highlighter and Eraser on the page
- **THEN** no preview appears, neither layer changes and Review stays selected
- **AND** the page does not pan in response to those attempts

### Requirement: Preview a stroke at its chosen width
Pen and Highlighter SHALL preview a continuous, lightly smoothed stroke as the pointer moves. The stroke SHALL retain its endpoints and deliberate corners, with a round dot for a single position. It SHALL use the colour and fixed page width chosen at the start regardless of pressure. The finished mark SHALL match the final preview.

#### Scenario: Draw a fast curve with a corner
- **WHEN** the user draws a slightly shaky line, turns a right angle and finishes with a fast curve
- **THEN** the preview reduces small jitters, keeps the turn and follows the curve without gaps
- **AND** the stroke starts at the press and ends at the release without shifting after release

#### Scenario: Preserve each stroke's appearance
- **WHEN** the user draws a thin blue line with a mouse, draws a thicker red line with varying stylus pressure and changes the settings again
- **THEN** both lines keep their original colours and uniform widths
- **AND** the next stroke uses the latest settings

#### Scenario: Tap without moving
- **WHEN** the user presses and releases at the same position with Pen or Highlighter
- **THEN** one round dot appears with the selected diameter and the tool's opacity
- **AND** the dot can be erased independently

### Requirement: Build up emphasis between highlighter strokes
The Highlighter SHALL apply one translucent tint across an entire stroke, including its self-intersections. Separate highlights SHALL blend in paint order. Underlying writing SHALL remain legible through a single pass.

#### Scenario: Double back before lifting
- **GIVEN** a dark pen line on Notes and Review selected above it
- **WHEN** the user highlights the line and retraces part of the highlight without lifting
- **THEN** the retraced area has the same tint as a single pass during preview and after release
- **AND** the pen line remains visible

#### Scenario: Emphasise a word twice
- **WHEN** the user lifts and draws a second highlight across the first
- **THEN** the overlap has a stronger tint for the same colour or a blend for different colours
- **AND** erasing only the second stroke restores the original tint

### Requirement: Keep strokes as independent page items
Each finished stroke SHALL retain a stable identity, its points in page coordinates, appearance and bounds including the full width of its edges and ends. Navigation, layer reordering and visibility changes SHALL preserve these properties. Fit SHALL include the full extent of committed strokes on every visible layer, including locked layers.

#### Scenario: Find a line and a dot across the origin
- **GIVEN** at 200% zoom the user draws a four-unit-wide line from (-60, 0) to (60, 0) and a four-unit dot at (-80, -40)
- **WHEN** the user locks that visible layer, hides a distant mark on another layer, pans away, resizes the window and chooses Fit
- **THEN** the view centres on (-10, -20) and shows the complete line and dot, including their round edges
- **AND** the distant mark stays hidden

#### Scenario: Restore annotations after navigating
- **GIVEN** a diagram on Notes and two highlights on Review
- **WHEN** the user erases one highlight, hides Review, pans, zooms and shows Review again
- **THEN** only the remaining highlight returns, aligned with the same part of the unchanged diagram
- **AND** moving Review below Notes changes their paint order without moving any mark

### Requirement: Erase whole strokes
The Eraser SHALL use a circular hit area of constant screen size against the painted width of strokes on the target layer. A tap SHALL remove only the frontmost hit on that layer. A drag SHALL remove every stroke touched along the sweep, once per stroke. The user SHALL see the proposed removals before release.

#### Scenario: Tap two overlapping highlights
- **GIVEN** two highlights on the selected Review layer overlap a line on Notes
- **WHEN** the user taps their intersection with Eraser
- **THEN** the entire frontmost highlight disappears
- **AND** the earlier highlight and the line on Notes remain intact

#### Scenario: Sweep quickly across several lines
- **WHEN** the user sweeps across three strokes between two pointer samples and crosses the first stroke again
- **THEN** all three strokes disappear in the preview and are removed together on release
- **AND** strokes outside the swept area keep their order and appearance

#### Scenario: Touch a painted edge at different zoom levels
- **WHEN** the user places the eraser's edge against the side or round end of a stroke at 100% and at 200% zoom
- **THEN** the eraser footprint has the same screen diameter and contact counts at either zoom
- **AND** a tap in an empty part of a curved stroke's bounding rectangle outside eraser reach leaves the stroke intact

### Requirement: Commit or cancel the entire gesture
Releasing the owning pointer on a valid gesture SHALL produce one content edit for one stroke or all erased strokes together. An empty erasure SHALL produce none. Escape, pointer cancellation, premature capture loss, a tool switch or loss of the original edit target SHALL discard the preview and any pending removals immediately. A cancelled gesture SHALL stay cancelled through late events and restoration of the target.

#### Scenario: Interrupt a stroke or erasure
- **WHEN** a preview is active and the user presses Escape, changes tools or the owning pointer is cancelled or loses capture before release
- **THEN** the preview clears, any temporarily removed strokes reappear and a late release makes no edit
- **AND** the next gesture works normally

#### Scenario: Restore a target before release
- **GIVEN** a stroke or erasure is in progress on Review
- **WHEN** the user hides then shows Review, locks then unlocks it, or selects Notes then reselects Review before releasing
- **THEN** the original gesture makes no content edit on either layer, even though Review is editable again

#### Scenario: Delete the target during an erasure
- **WHEN** the user confirms deletion of the layer being erased and then releases the original pointer
- **THEN** the deletion and resulting layer selection stand
- **AND** no stroke is removed from the newly selected layer

#### Scenario: Finish one edit per gesture
- **WHEN** the user draws two strokes, erases both in one sweep and taps empty space with Eraser
- **THEN** the page receives two separate additions and one removal covering both strokes
- **AND** the empty tap, intermediate previews and subsequent capture release add no edits
