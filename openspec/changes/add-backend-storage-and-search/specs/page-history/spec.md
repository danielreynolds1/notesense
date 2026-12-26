# Spec Delta

## MODIFIED Requirements

### Requirement: End history when the underlying page is replaced
A page's session SHALL survive ordinary switches in the same tab while the underlying document is unchanged by others. Reloading the tab SHALL clear all histories. Replacing a page from another tab, another device or a recovery version, or moving it to Trash, SHALL clear history for that page only. Acknowledging this device's own changes without replacing the page SHALL preserve its history. A copy SHALL start with empty history.

#### Scenario: Replace one page externally
- **GIVEN** the tab has saved A and B with independent histories and left A
- **WHEN** another tab edits and saves A and the first tab reopens the changed A
- **THEN** A has the new contents and no old Undo or Redo steps, while B retains its own steps

#### Scenario: Reopen a recovered page
- **WHEN** the user restores a previous version or restores a page from Trash
- **THEN** Undo and Redo cannot apply steps from before restoration

#### Scenario: Reload the tab
- **WHEN** a user reloads and opens either of two saved pages
- **THEN** both pages have their saved contents and neither page has Undo or Redo entries

#### Scenario: Install a newer remote document
- **GIVEN** A and B have independent editing histories and A has no outstanding edits
- **WHEN** the browser installs a newer version of A from another device
- **THEN** A's prior steps cannot affect the replacement and B retains its own Undo and Redo entries

#### Scenario: Receive an acknowledgement without replacing the page
- **GIVEN** an edit has been undone while an earlier server response is outstanding
- **WHEN** the browser receives the earlier success and then acknowledges the undo
- **THEN** Redo still restores the same item once and neither acknowledgement creates a history step

#### Scenario: Keep a conflicting version as a copy
- **WHEN** the owner resolves competing changes by keeping the local version as a new page and loading the server version on the original
- **THEN** neither page can replay steps from before the resolution
