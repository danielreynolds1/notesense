# Spec Delta

## ADDED Requirements

### Requirement: Operate and identify page tools
The editor SHALL provide named, keyboard and pointer accessible controls for Pan, Pen, Highlighter, Eraser and Draw with touch. Users SHALL be able to choose the colour and thickness of Pen and Highlighter. The editor SHALL show the active tool, relevant settings and touch state visually and to screen readers, independently of keyboard focus and without relying on colour alone.

#### Scenario: Change settings with the keyboard
- **WHEN** the user chooses Pen by keyboard, changes its colour and thickness, then moves focus to Highlighter without activating it
- **THEN** Pen still appears selected and its colour name and thickness are available to the user
- **AND** focus is visible on Highlighter and the user can activate it, Eraser and Pan by keyboard

#### Scenario: Reach the tools on a phone
- **GIVEN** a 320 by 700 CSS pixel screen
- **WHEN** the user enables Draw with touch, selects Highlighter, changes its settings and returns to Pan
- **THEN** each action is reachable without horizontal page scrolling or hovering
- **AND** with settings closed the canvas fills the available width and remains more than 200 CSS pixels tall
- **AND** zoom, coordinates, Fit, Reset and Add layer remain accessible

### Requirement: Explain the active page interaction
The page's accessible description SHALL reflect the active tool and how to pan. When an ink tool has no edit target, the editor SHALL identify the selected layer and explain each applicable restriction visibly and to screen readers. Pan and the layer controls SHALL remain available under their usual rules.

#### Scenario: Switch the canvas instructions
- **WHEN** the user switches from Pan to Pen with Draw with touch off
- **THEN** the canvas description identifies the drawing action and temporary panning controls
- **AND** the user can tell that finger input on the page is off even at compact widths

#### Scenario: Recover from two restrictions
- **GIVEN** Eraser is selected and Review is both hidden and locked
- **WHEN** the user selects Review
- **THEN** the editor identifies Review as hidden and locked and explains that it cannot be edited
- **AND** showing Review leaves the lock explanation in place
- **AND** unlocking it clears the restriction and makes Eraser usable on Review without reselecting the tool
