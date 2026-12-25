# page-library Specification

## Purpose

Let people find, switch between and recover named pages in this browser while keeping each page's contents and editing rights independent.

## Requirements

### Requirement: Start writing without setup
The editor SHALL offer a blank Untitled page when there are no active pages, without requiring a name, account, notebook or service. It SHALL keep an automatic blank only after its first document change. Creating a page explicitly SHALL give it a fresh identity and save it even when empty.

#### Scenario: Start twice before writing
- **WHEN** a new user opens the app, closes it without editing and returns
- **THEN** the editor offers a usable blank page and no abandoned empty pages have accumulated

#### Scenario: Keep a page created on purpose
- **WHEN** the user writes on the initial page, names it Algebra, chooses New page and waits for local saving to finish
- **THEN** the new page is blank and both pages can be reopened after reload with independent layer stacks

### Requirement: Find pages by title
The page title SHALL open a flat list of active pages searchable by case-insensitive title substring. Users SHALL be able to create, rename and open pages from this list. Titles SHALL be trimmed, nonblank and allowed to repeat. The list SHALL identify the current page, show the most recently edited pages first and distinguish duplicates even when edit times match.

#### Scenario: Find two pages with the same name
- **GIVEN** two pages named Algebra have the same displayed last edit time
- **WHEN** the user searches for "GEB"
- **THEN** both rows appear with distinct identifying details and selecting either loads its own notes
- **AND** clearing the query restores the complete list without changing the open page

#### Scenario: Rename without losing identity
- **WHEN** the user renames a page to "  Week 2  ", tries a whitespace-only title and then cancels
- **THEN** the blank title is rejected and the header and row still show Week 2 for the same page
- **AND** navigating its canvas does not change its last edit time

### Requirement: Switch without crossing page boundaries
Switching SHALL preserve the outgoing page's committed work even while saving or after failure. It SHALL discard unfinished gestures, previews, item selection, dialogs and rename drafts. Late input, reads and confirmations SHALL affect neither a different page nor a later visit to the original page.

#### Scenario: Switch during an erasure
- **WHEN** the user previews erasing two strokes on A, switches to B, returns to A and releases the old pointer
- **THEN** both strokes are intact, no deletion is recorded and no item is selected on either page

#### Scenario: Select a new destination during a slow open
- **WHEN** the user requests B, then opens C before B finishes loading
- **THEN** C remains active when B finishes and the last-page preference still identifies C

### Requirement: Allow one editing tab per page
Only one tab in the same browser storage area SHALL edit a given page at a time. A second tab SHALL open the saved content read-only, explain the restriction and offer Edit a copy. A read-only tab SHALL allow navigation without changing the original document, editing history or remembered view.

#### Scenario: Refer to a page while editing it elsewhere
- **GIVEN** one tab is editing Algebra
- **WHEN** another tab opens Algebra, tries to draw, toggle a layer, rename or delete it, then pans and zooms
- **THEN** the second tab can navigate and cannot change the original or the first tab's resumption point
- **AND** a different page can still be edited in the second tab

#### Scenario: Work on a copy
- **WHEN** a reader chooses Edit a copy after another save completes in the editing tab
- **THEN** a distinct editable page starts from the latest complete local save, including hidden content and locks
- **AND** changing or removing the copy leaves the original intact

#### Scenario: Reopen after the editor releases the page
- **WHEN** the editing tab finishes saving and leaves the page and a reader reopens it for editing
- **THEN** the reader can edit the latest saved revision if no other tab has claimed it

### Requirement: Move pages to Trash safely
Moving a page to Trash SHALL require confirmation identifying the page and explaining the 30-day recovery period. Cancellation, a stale confirmation or a failed save SHALL leave the page available. A successful removal SHALL keep its complete saved contents out of the active list and search results.

#### Scenario: Cancel or protect unsaved work
- **WHEN** the user cancels the named confirmation or the page cannot finish saving before removal
- **THEN** the page stays active with its edits intact and a save failure offers Retry

#### Scenario: Remove the current page
- **WHEN** the user confirms removal of the active page
- **THEN** the most recently edited usable remaining page opens, or a fresh blank opens if none remain
- **AND** reopening the app does not automatically reopen the trashed page

### Requirement: Restore or expire each trashed page
Trash SHALL show the expiry date for each page and allow restoration under its original ID for 30 days from deletion. At the deadline the page SHALL cease to be restorable. The app SHALL automatically purge the page and both saved versions when next able to access storage, without removing restored or unrelated pages.

#### Scenario: Restore just before expiry
- **WHEN** the user restores a page just before its 30-day deadline and a delayed cleanup runs after the old deadline
- **THEN** the page remains active with the original ID, title, layers and notes
- **AND** moving it to Trash again starts a new 30-day period

#### Scenario: Return after a long absence
- **GIVEN** two pages entered Trash ten days apart
- **WHEN** the app reopens exactly 30 days after the first removal
- **THEN** the first page expires automatically and the second can still be restored
