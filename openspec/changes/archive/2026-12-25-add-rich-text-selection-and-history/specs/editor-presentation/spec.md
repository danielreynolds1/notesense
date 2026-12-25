# Spec Delta

## ADDED Requirements

### Requirement: Reach text and selection controls
Users SHALL be able to choose Text, Select, Rectangle and Lasso, edit a selected box, apply supported formatting and delete a selection through labelled controls usable by keyboard, pointer and touch. Active modes and formatting SHALL be discernible independently of focus and colour. Selection and text input SHALL work by touch independently of the ink touch setting.

#### Scenario: Format with the keyboard
- **GIVEN** one text box is selected
- **WHEN** the user starts editing by keyboard, selects a phrase, tabs to Bold and activates it
- **THEN** the phrase becomes bold, focus and formatting state are distinguishable and the user can return to the same editing session
- **AND** the formatting controls expose their names and active states to screen readers

#### Scenario: Edit a page on a phone
- **GIVEN** a 320 by 700 CSS pixel screen with touch drawing off
- **WHEN** the user taps to create a box, formats text, finishes editing, chooses each selection shape and uses Undo and Redo
- **THEN** the controls are reachable without hover or horizontal page scrolling
- **AND** with popups closed the canvas remains more than 200 CSS pixels tall and navigation, Layers and Pan remain reachable

### Requirement: Communicate item and editing state
The editor SHALL distinguish the selected layer, selected items, a text caret and a move or resize preview. A shared outline and move handle SHALL identify the selection. A width handle SHALL be available for a single selected box. Selection feedback SHALL identify the chosen items without relying on colour alone, maintain usable handle sizes through zoom and announce the count to screen readers.

#### Scenario: Identify an enclosed set
- **WHEN** the user encloses a stroke and a box with another unselected item between them
- **THEN** feedback distinguishes the two selected items from the intervening item and reports two selected
- **AND** the user sees one shared outline, can move the pair and cannot resize them as a group

#### Scenario: Distinguish editing from moving
- **WHEN** the user edits text, presses Escape and zooms in with that box selected
- **THEN** the caret yields to selection feedback and the handles retain their screen size as the box grows on screen
- **AND** dragging the move handle previews the new position until release

### Requirement: Expose history and restrictions
Named Undo and Redo controls SHALL show their availability and identify whether they act on text or the page. The editor SHALL support Control+Z or Command+Z for Undo, Control+Shift+Z or Command+Shift+Z for Redo and Control+Y for Redo. Unavailable edits and blocked history commands SHALL explain the target layer and restrictions visibly and to screen readers.

#### Scenario: Use history without a pointer
- **WHEN** the user opens a blank page, commits a box, uses the Undo shortcut and activates Redo by keyboard
- **THEN** both page history controls start disabled, Undo becomes available after the edit and Redo becomes available after Undo
- **AND** the box returns and the Redo control again indicates there is nothing to redo

#### Scenario: Explain a blocked command
- **GIVEN** the next Undo would move a box on hidden, locked Answers
- **WHEN** the user inspects Undo or attempts its shortcut
- **THEN** the editor identifies the move and explains that Answers must be shown and unlocked
- **AND** selecting Text or Select on that layer explains both restrictions while leaving Pan available

#### Scenario: Keep field shortcuts local
- **WHEN** the user presses an undo shortcut while renaming a layer or composing characters in a box
- **THEN** the focused field or input method handles the shortcut and the page history position stays unchanged
