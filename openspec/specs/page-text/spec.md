# page-text Specification

## Purpose

Let people add editable explanations to handwritten notes and keep their formatting and position as the page changes.

## Requirements

### Requirement: Place and reopen text on the selected layer
In Text mode, a click or tap SHALL open the frontmost text box at the page point on the selected, visible, unlocked layer. Where there is no such box, it SHALL start a new box with its top left at that point, in front of earlier items on that layer. Editing an existing box SHALL preserve its identity and paint position.

#### Scenario: Label a diagram
- **GIVEN** Findings is selected and editable beneath Review
- **WHEN** the user taps beside a stroke in Text mode, enters two lines, finishes, then opens the box and edits the first line
- **THEN** one editable box remains at the tapped page position with both lines and the correction
- **AND** the stroke is unchanged and overlapping content on Review stays in front throughout

#### Scenario: Target text among overlapping items
- **GIVEN** two boxes overlap behind a newer stroke on the selected layer
- **WHEN** the user taps their overlap in Text mode
- **THEN** the frontmost of those boxes receives the caret and the stroke keeps its place
- **AND** a tap on ink alone can start a new label without erasing the ink

#### Scenario: Protect the selected layer
- **WHEN** Text is used on a hidden or locked selection with an editable layer behind it
- **THEN** no draft opens, neither layer changes and the selected layer stays selected

### Requirement: Format text within one box
Users SHALL be able to mix font sizes, colours, bold, italic and underline within a box. They SHALL be able to create headings, paragraphs, bulleted and numbered lists, and change text alignment by block. Enter SHALL start a new paragraph or list item and Shift+Enter SHALL insert a line break within the current block.

#### Scenario: Reopen a formatted explanation
- **WHEN** the user creates a centred heading, a left-aligned paragraph with one larger coloured word in bold italic underline, a bulleted list and a numbered list, then leaves and reopens the box
- **THEN** the blocks, alignment, list markers, numbering and individual word styles remain editable in that one box
- **AND** changing one selected word leaves the other words' formatting intact

#### Scenario: Keep a line inside a list item
- **WHEN** the user types in a numbered item, presses Shift+Enter, types again and then presses Enter
- **THEN** the first two lines share a number and the following item has the next number

### Requirement: Paste editable content
Normal paste SHALL preserve supported text, block structure and formatting. Users SHALL also have a plain-text paste action that keeps the words and line breaks in the destination style. The editor SHALL discard unsupported styling, active content and embedded objects.

#### Scenario: Paste the same notes two ways
- **GIVEN** copied content contains a heading, a list, bold words and an embedded image
- **WHEN** the user pastes normally and then pastes as plain text into an unformatted paragraph
- **THEN** the first paste retains the heading, list and bold words and the second retains readable text and line breaks without source styling
- **AND** neither paste embeds the image or runs clipboard content

### Requirement: Wrap text at a stable page width
A new box SHALL have a positive default width in page units. Changing its width SHALL reflow the text from the same top left. The box SHALL grow or shrink vertically to contain the layout, including list markers, explicit breaks and wrapped long words. Zoom and viewport resizing SHALL preserve the box's page dimensions and wrapping.

#### Scenario: Resize a long explanation
- **WHEN** the user narrows a selected box containing a long word, a heading and a list and releases the resize handle
- **THEN** all text fits within the new width and automatic height, with the top left fixed
- **AND** widening the box again removes surplus height without changing the text or font sizes

### Requirement: Finish one text editing session
The editor SHALL keep a single session open across caret moves and formatting controls. Escape in the text, leaving the box and its controls, or changing tools or layers SHALL finish the session and keep accepted changes. A new empty or whitespace-only draft SHALL leave no item. Finishing an existing box emptied of text SHALL remove it as one reversible edit.

#### Scenario: Keep edits with Escape
- **WHEN** the user types, uses the formatting toolbar and presses Escape in the editor after finishing input
- **THEN** the text and formatting remain, the caret disappears, the box is selected and focus returns to the canvas
- **AND** one page Undo reverts the entire session

#### Scenario: Leave an empty box
- **WHEN** the user opens a new box, enters only spaces and blank lines and clicks away
- **THEN** the draft disappears without changing Fit, page history or an available Redo

#### Scenario: Clear an existing box
- **WHEN** the user clears the contents of an existing box, finishes editing and invokes page Undo
- **THEN** the removed box returns with its prior text, formatting, dimensions and layer position

### Requirement: Close text input before losing the target
When a user action switches pages, changes the displayed background revision or hides, locks, deletes or deselects the editing layer, the editor SHALL finish accepted text exactly once on the original page and layer using the original displayed layout before the transition. Unconfirmed composition text and late input from a closed session SHALL never change any layer, even when the original target becomes editable again.

#### Scenario: Lock while composing
- **GIVEN** the user has typed a confirmed word and is composing another on Findings
- **WHEN** the user locks Findings, unlocks it and a delayed composition event arrives
- **THEN** only the confirmed word remains and no further edit is recorded

#### Scenario: Switch away and back
- **WHEN** the user edits a label, hides its layer, selects a neighbour, then shows and reselects the original layer
- **THEN** the last accepted text remains on the original layer and neither layer accepts input from the closed editor
- **AND** the layer controls retain their normal keyboard focus behaviour

#### Scenario: Change pages during composition
- **GIVEN** a user has typed a confirmed word on A and is composing another
- **WHEN** the user opens B and a delayed input event from A arrives
- **THEN** the confirmed word finishes as one edit on A and becomes eligible for saving there
- **AND** neither page receives the unconfirmed word or delayed input, even after returning to A

#### Scenario: Change the layout while writing an attached observation
- **GIVEN** an attached box is being edited in revision 1 and its anchor moves and doubles in width in revision 2
- **WHEN** the user confirms a line, starts composing another and selects revision 2
- **THEN** the first line finishes once using revision 1's position and the same updated box appears at its resolved position in revision 2
- **AND** the unfinished composition and a late paste cannot affect either view, even after returning to revision 1

### Requirement: Save only finished text
The editor SHALL exclude draft text and formatting from all page saves until the text session finishes. A browser visibility change or an earlier save completing SHALL never by itself finish the session. The saved document SHALL retain the previous committed box until a changed session finishes and is saved.

#### Scenario: Background an open box
- **GIVEN** an existing label says Original
- **WHEN** the user replaces the word with Draft, leaves the caret in the box and switches browser tabs
- **THEN** the locally stored label still says Original and no draft or text history is persisted
- **AND** returning to the open tab, finishing with Escape and waiting for saving makes Draft available on reopen

#### Scenario: Finish a blank draft
- **WHEN** the user starts a new box on A, types only whitespace and switches to B
- **THEN** the empty draft leaves no item, save or history entry on either page
