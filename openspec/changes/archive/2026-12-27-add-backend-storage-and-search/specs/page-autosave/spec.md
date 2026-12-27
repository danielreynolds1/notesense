# Spec Delta

## ADDED Requirements

### Requirement: Save pending account work with the document
Each local save of an account change SHALL preserve the complete change and enough information to resume synchronisation together or leave the previous local save intact. Saving SHALL start immediately under the existing rules even if the service is unavailable. A network failure after a local commit SHALL leave the local save and its recovery version readable.

#### Scenario: Interrupt local publication
- **GIVEN** an account page has a current and previous save and an outstanding server change
- **WHEN** local storage fails while recording a new edition and its pending upload
- **THEN** both prior saves and the outstanding change survive intact, no partial edition is eligible for upload and the latest edit remains available for local Retry

#### Scenario: Wait for a remote response while continuing to draw
- **WHEN** a remote upload stalls and the user draws several strokes and opens another page
- **THEN** eligible local saves continue independently on both pages
- **AND** after local completion a restart retains the newest complete page and its unsent content

#### Scenario: Save only finished changes
- **WHEN** a device changes zoom, browses an older edition, opens an unconfirmed text draft or cancels a gesture
- **THEN** none creates an account content update and no draft or temporary interaction is submitted

### Requirement: Acknowledge only the submitted account change
The editor SHALL retain the exact retryable request and its required content until its outcome is known, independently of local recovery version rotation. Newer local work SHALL remain pending after an earlier acknowledgement. Delayed or repeated responses SHALL never change an unrelated page, skip newer edits, repeat a lifecycle action or create a second item.

#### Scenario: Lose a reply across multiple local saves
- **GIVEN** the server accepted local save 8 but its reply was lost, and the browser has since saved 9 and 10
- **WHEN** the app restarts and reconciles save 8 after it has left the two local save slots
- **THEN** save 8 is recognised exactly once and save 10 remains pending until its own acknowledgement
- **AND** the server receives the full surviving edits without a missing stroke or a repeated background edition

#### Scenario: Receive an obsolete success
- **WHEN** a late acknowledgement arrives for A after a later change to A and a switch to B
- **THEN** B's contents and status are unchanged and the newer change on A is never reported as synced

#### Scenario: Recover after another tab takes over
- **WHEN** a sending tab closes after submitting a write and a second tab resumes the account queue
- **THEN** the second tab can resolve that same write without duplicating it
- **AND** the original tab's stale ownership cannot replace a newer local save
