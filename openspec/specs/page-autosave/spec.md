# page-autosave Specification

## Purpose

Save finished changes promptly in this browser, make it clear when work is safe to leave and keep unsaved pages available in the tab for retry.

## Requirements

### Requirement: Start saving each committed change immediately
An editable page SHALL start saving a changed document immediately without waiting for inactivity. If a save is running, the editor SHALL combine subsequent changes into the latest complete state and start saving that state as soon as the active save succeeds. A failed save SHALL retain the latest changes for retry.

#### Scenario: Edit continuously
- **WHEN** a first stroke finishes and three more finish before its save completes
- **THEN** the first save starts on release and the next save starts on completion with all four strokes
- **AND** no waiting period or further interaction is needed even if drawing continues

#### Scenario: Save changes outside the Undo stack
- **WHEN** the user changes the title, hides or locks a layer, reorders layers or successfully invokes Undo or Redo
- **THEN** each resulting document change is eligible for immediate saving, including changes that add no Undo step

#### Scenario: Leave the committed document alone
- **WHEN** the user navigates, changes selection or tools, previews or cancels an edit, attempts a blocked action or finishes an unchanged text session
- **THEN** no document revision is created and the previous recovery version is unchanged

### Requirement: Acknowledge a complete revision of the correct page
Each save SHALL publish a page's title, ordered notes, attachments, background revisions, required assets and recovery version together or leave the prior saved state intact. Completion SHALL acknowledge only the submitted edits of the originating page. A late or repeated result SHALL never mark newer changes saved, change the active page or replace a newer saved state.

#### Scenario: Acknowledge A while B is open
- **GIVEN** A is saving a stroke and a subsequent edit hides Findings on A
- **WHEN** B opens and the first save of A succeeds
- **THEN** A still has pending work, B retains its own contents and status and the next write includes both edits to A
- **AND** a repeated result for the first save cannot change either page's status after the latest save

#### Scenario: Interrupt a save
- **WHEN** saving a renamed page with changed layer order is interrupted before the new version commits
- **THEN** reopening finds the prior complete title, layer order, contents and previous version together
- **AND** retrying an already committed save after a lost acknowledgement cannot duplicate items or advance recovery twice

#### Scenario: Interrupt a revision import
- **GIVEN** a page has saved backgrounds 1 and 2
- **WHEN** appending revision 3 fails after some of its assets have been prepared
- **THEN** the editor reports the failure and retains the complete pending import and notes in this tab for Retry
- **AND** the last complete save and its predecessor remain intact, without a partially available third background

#### Scenario: Reconcile a lost import acknowledgement
- **WHEN** an append commits, its acknowledgement is lost, a label is attached and the writer retries
- **THEN** the same background revision appears once, the newest attachment is saved and only real saves advance recovery
- **AND** a late result cannot mark pending work on another page as saved

### Requirement: Protect against obsolete writers
A write SHALL require current editing rights and the expected saved version and page lifecycle. Loss of ownership, replacement, removal or expiry SHALL invalidate outstanding writes against the old state. Unsaved work that can no longer be retried safely on the original SHALL remain available in the tab to save as a separate page.

#### Scenario: Resume a stale tab
- **WHEN** a suspended tab resumes after a new writer has saved a different version
- **THEN** its old write cannot replace the newer version and its outstanding work is available to keep as a distinct copy

#### Scenario: Reject writes across removal
- **WHEN** a delayed write from before deletion arrives during Trash, after restoration or after expiry
- **THEN** it cannot change, restore or recreate the original page in any of those states

### Requirement: Keep unsaved work available on failure
When a write fails, the editor SHALL explain the failure, retain the newest edits and history in memory, allow further editing and switching, and offer Retry. Returning to the page SHALL show its unsaved state. Retrying SHALL use the newest state and preserve the last readable save until success.

#### Scenario: Run out of storage and keep writing
- **GIVEN** A's save fails because storage is full
- **WHEN** the user adds another stroke on A, visits B, saves B and returns to A
- **THEN** A still includes the changes from before and after failure, with its own Undo and Redo history
- **AND** after space becomes available, Retry saves all outstanding changes and reopening verifies them

#### Scenario: Work while storage is unavailable
- **WHEN** local storage cannot be opened or an upgrade is blocked
- **THEN** the app explains the limitation and lets the user work on a fresh temporary page and switch among in-memory pages
- **AND** on a successful retry, existing stored pages and newly saved pages are available without silently replacing any of them

### Requirement: Warn before losing work
The editor SHALL keep pending, failed and unfinished work visible across the tab. It SHALL request a browser departure warning while work is at risk where the browser permits it. Hiding the tab SHALL allow eligible pending saves to proceed without treating an unfinished text box or gesture as a committed edit. Only successfully saved content is guaranteed to be available on normal reopening while local data remains.

#### Scenario: Leave with unsaved work in the background
- **GIVEN** A has a failed or pending write and B is saved
- **WHEN** the user attempts to close or reload from B
- **THEN** a departure warning is requested and A's outstanding changes are not reported saved
- **AND** after every page is saved and text editing is finished the warning is no longer requested

#### Scenario: Close while editing text
- **WHEN** a user types into an open box, backgrounds the tab and leaves without finishing the edit
- **THEN** the last saved version of that box remains intact and an unfinished draft is never restored as committed text

### Requirement: Save accepted imports and attachment changes as content
Confirmed new imports, appended revisions, changed attachments and their resulting note edits SHALL enter the page's normal immediate saving and failure handling. Preview, cancellation, browsing revisions, Find document, warning inspection and viewing an item at a fallback position SHALL never create a document save or consume a recovery slot by themselves.

#### Scenario: Save a new edition during a stroke save
- **WHEN** the writer appends an edition while a prior change is saving, then attaches a label and switches pages
- **THEN** the latest pending version contains the edition, label and attachment and is submitted when the prior save succeeds
- **AND** the first completion alone cannot report the later work saved

#### Scenario: Inspect another revision
- **WHEN** the writer visits an older revision, locates a missing-anchor item and chooses Find document without editing anything
- **THEN** the saved content, previous version and last edit time stay unchanged, even if the remembered view changes
