# Spec Delta

## ADDED Requirements

### Requirement: Identify the next repository annotation before input
The repository editor SHALL identify the active analysis, page, displayed revision and the next writing target's author, layer name and audience. Without an eligible target it SHALL explain how to choose one. Colleague-owned marks SHALL be recognisable as read-only. Keyboard, pointer, touch and screen-reader users SHALL have access to these controls and cues without colour or hover alone.

#### Scenario: Check the destination on a narrow screen
- **WHEN** Sam opens VIB-17 at 320 CSS pixels wide and selects an Only me layer using the keyboard
- **THEN** the active author and audience remain apparent before typing even with the layer panel closed
- **AND** Sam can change to a Shared destination, identify the change and return to the canvas without losing focus

#### Scenario: Tell privacy from display controls
- **WHEN** Mei inspects a hidden or locked Shared layer
- **THEN** its author, Shared audience, display state and editing restriction are conveyed independently
- **AND** showing it never suggests that Mei can edit Sam's work

### Requirement: Report repository save and access state accurately
The editor SHALL distinguish unfinished input, awaiting acknowledgement, saved to the repository, conflicting work, interrupted connectivity and lost access. A local change alone SHALL never be announced as a successful repository save. Before voluntary departure with pending work the editor SHALL warn about loss and offer a way to stay. Confirmed access loss SHALL take precedence over showing protected content.

#### Scenario: Lose the connection before acknowledgement
- **WHEN** an engineer submits a note and loses connectivity before the reply arrives
- **THEN** the status announces the uncertainty, explains that reloading risks loss and offers reconnection
- **AND** only a verified acknowledgement permits a saved indication

#### Scenario: Deny a previously available page
- **WHEN** an access check denies the open page
- **THEN** the editor removes its title, canvas, descriptions, results and pending content from the visible and accessible interface
- **AND** focus moves to a safe control with a neutral explanation

### Requirement: Navigate authorised report matches
The search control SHALL describe titles, notes and reports. Each result SHALL identify its analysis, page and matching field, with the revision for a report match. Pending, empty, failed and completed searches SHALL be distinguishable. Loading another batch SHALL keep the current keyboard position.

#### Scenario: Review a matching correction
- **WHEN** a keyboard user navigates to a report match and opens it
- **THEN** the displayed revision agrees with the row, and returning to the list restores focus if the result is still authorised
- **AND** an unavailable service is never announced as a successful search with no matches
