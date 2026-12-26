# Spec Delta

## ADDED Requirements

### Requirement: Create a page from a file deliberately
The page list SHALL offer Import document alongside New page. Confirming a new import SHALL open a fresh page in Pan with the accepted background and one selected, visible, unlocked, empty note layer. The new page SHALL have its own ID and editable title and start saving immediately, even before a note is added. File names and matching content SHALL never trigger an implicit update.

#### Scenario: Import the same file twice
- **WHEN** the user confirms two new imports of the same lesson and renames one
- **THEN** both pages are independently available after saving and reopening, with separate titles, notes and revision lists
- **AND** New page still creates a blank white page

### Requirement: Append a background only to the intended document page
Import background revision SHALL require an explicit action and confirmation on the current editable document page. It SHALL preserve the page ID, title, existing backgrounds, note identities, layer order and protections. A cancelled, superseded or stale import SHALL have no effect. Read-only visits SHALL allow revision navigation without changing the writer's preferences or granting permission to append.

#### Scenario: Add an edition to an existing page
- **GIVEN** a page named Biology with hidden Answers above locked Notes
- **WHEN** the user confirms a revision from a file with another name
- **THEN** Biology remains one page, the new edition is selected and the same layers and notes remain available with unchanged protections

#### Scenario: Invalidate a slow preview
- **WHEN** a user starts importing on A, switches to B and returns to A before an old preview or confirmation completes
- **THEN** the delayed result cannot create a page, append an edition or change the selected revision
- **AND** cancelling, choosing a replacement file or losing editing rights also invalidates the earlier attempt

#### Scenario: Refer to another edition in a second tab
- **WHEN** a reader switches revisions while another tab owns the page
- **THEN** the reader can inspect each saved background and its notes without appending or editing
- **AND** the editing tab's selected revision and remembered view stay unchanged

### Requirement: Keep background content with its owning page
An independent copy and a restored page SHALL include the complete background history, assets and note attachments of the selected saved version. Trash SHALL retain these with the page throughout its recovery period. Expiry SHALL retire only that page's data.

#### Scenario: Preserve assets through copy and expiry
- **WHEN** a user chooses Edit a copy for a saved document, trashes the original and restores it before expiry
- **THEN** both pages retain their own complete revision lists and the embedded diagrams work in both
- **AND** after a second removal and the original's 30-day expiry, all editions and annotations in the copy still open independently
