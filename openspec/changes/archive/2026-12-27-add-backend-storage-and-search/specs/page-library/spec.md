# Spec Delta

## MODIFIED Requirements

### Requirement: Find pages by title
The page title SHALL open a flat list of the active library's pages searchable by case-insensitive title substring. Connected account search SHALL also include eligible page content. Users SHALL be able to create, rename and open pages from this list. Titles SHALL be trimmed, nonblank and allowed to repeat. The list SHALL identify the current page, show the most recently edited pages first and distinguish duplicates even when edit times match.

#### Scenario: Find two pages with the same name
- **GIVEN** two pages named Bearing vibration have the same displayed last edit time
- **WHEN** the user searches for "VIB"
- **THEN** both rows appear with distinct identifying details and selecting either loads its own notes
- **AND** clearing the query restores the complete list without changing the open page

#### Scenario: Rename without losing identity
- **WHEN** the user renames a page to "  Run 2  ", tries a whitespace-only title and then cancels
- **THEN** the blank title is rejected and the header and row still show Run 2 for the same page
- **AND** navigating its canvas does not change its last edit time

#### Scenario: Search the active library
- **GIVEN** the browser library and the signed-in account both contain a page with the same title
- **WHEN** the user queries one library and then switches to the other
- **THEN** each list contains only pages from the selected library and no late response can mix them
- **AND** a blank or whitespace-only query returns to the recent list

### Requirement: Move pages to Trash safely
Moving a page to Trash SHALL require confirmation identifying the page and explaining the 30-day recovery period. Cancellation, a stale confirmation or a failed save SHALL leave the page available. A pending account removal SHALL be identified and immediately hide the page from this device's active list and search. A successful removal SHALL keep its complete saved contents out of the active list and search results.

#### Scenario: Cancel or protect unsaved work
- **WHEN** the user cancels the named confirmation or the page cannot finish saving before removal
- **THEN** the page stays active with its edits intact and a save failure offers Retry

#### Scenario: Remove the current page
- **WHEN** the user confirms removal of the active page
- **THEN** the most recently edited usable remaining page opens, or a fresh blank opens if none remain
- **AND** reopening the app does not automatically reopen the trashed page

#### Scenario: Queue a removal offline
- **WHEN** the owner confirms removal of a saved account page while disconnected
- **THEN** the page is absent from active results locally and Trash identifies the removal as pending
- **AND** the device keeps the complete page until the outcome is known and gives no unconfirmed expiry date

### Requirement: Restore or expire each trashed page
Trash SHALL show the expiry date for each confirmed removal and allow restoration under its original ID for 30 days from deletion. For account pages, deletion and restoration take effect on server acceptance. At the deadline the page SHALL cease to be restorable. The app SHALL automatically purge the page and both saved versions when next able to access storage, without removing restored pages, unrelated pages or unresolved competing edits.

#### Scenario: Restore just before expiry
- **WHEN** the user restores a page just before its 30-day deadline and a delayed cleanup runs after the old deadline
- **THEN** the page remains active with the original ID, title, layers and notes
- **AND** moving it to Trash again starts a new 30-day period

#### Scenario: Return after a long absence
- **GIVEN** two pages entered Trash ten days apart
- **WHEN** the app reopens exactly 30 days after the first removal
- **THEN** the first page expires automatically and the second can still be restored

#### Scenario: Confirm an account deadline
- **GIVEN** an offline removal is accepted by the service two days later
- **WHEN** the device receives the acknowledgement
- **THEN** the displayed deadline is 30 days from acceptance and is the same on both devices
- **AND** a queued restore that reaches the service after expiry cannot return the page to the active list

## ADDED Requirements

### Requirement: Retain local title search without a service
Browser-only and offline search SHALL match locally known active titles in the selected library, including pending titles. The library SHALL identify when full content search is unavailable, distinguish uncached pages from editable local pages and never send a browser-only query to the service.

#### Scenario: Lose the connection
- **GIVEN** one known title contains “Dolphin” and another page contains the word only in a text box
- **WHEN** the owner goes offline with search open
- **THEN** only the title match is offered locally and the editor explains the reduced coverage
- **AND** an uncached title cannot open an empty substitute or overwrite another page

#### Scenario: Query without an account
- **WHEN** a user searches the browser-only library while the service is reachable
- **THEN** the user can open matching local titles without signing in or sending the query or page contents anywhere

### Requirement: Show results for the current request and local state
The page list SHALL ignore obsolete results and reconcile pending local titles by page ID. It SHALL suppress superseded matches for changed or removed pages on this device, make incomplete coverage apparent and fill the available result window from remaining matches. Selecting a result SHALL open its own page and use the matching edition for an imported-text hit.

#### Scenario: Receive responses in reverse order
- **WHEN** the user enters “Dol”, finishes “Dolphin” and receives the earlier response last
- **THEN** only results for “Dolphin” are actionable and Enter opens the first current match
- **AND** a response arriving after dismissal cannot switch pages or take focus

#### Scenario: Search before a rename synchronises
- **GIVEN** a local page has changed from “Dolphin” to “Whale” and its remote title is still “Dolphin”
- **WHEN** the user queries the account library before acknowledgement
- **THEN** the outdated result is suppressed and “Whale” finds the pending page once by its current title
- **AND** after publication a fresh search includes its current body matches without a duplicate

#### Scenario: Open a worksheet hit
- **GIVEN** the device remembers edition 1 and a matching phrase belongs to the latest edition 2
- **WHEN** the user chooses the worksheet match
- **THEN** the correct page opens with edition 2 displayed and its shared notes intact
- **AND** searching without choosing a match leaves the current page and its view unchanged
