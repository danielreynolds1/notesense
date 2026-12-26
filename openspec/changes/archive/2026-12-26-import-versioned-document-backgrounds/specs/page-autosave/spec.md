# Spec Delta

## ADDED Requirements

### Requirement: Save accepted imports and attachment changes as content
Confirmed new imports, appended revisions, changed attachments and their resulting note edits SHALL enter the page's normal immediate saving and failure handling. Preview, cancellation, browsing revisions, Find document, warning inspection and viewing an item at a fallback position SHALL never create a document save or consume a recovery slot by themselves.

#### Scenario: Save a new edition during a stroke save
- **WHEN** the writer appends an edition while a prior change is saving, then attaches a label and switches pages
- **THEN** the latest pending version contains the edition, label and attachment and is submitted when the prior save succeeds
- **AND** the first completion alone cannot report the later work saved

#### Scenario: Inspect another revision
- **WHEN** the writer visits an older revision, locates a missing-anchor item and chooses Find document without editing anything
- **THEN** the saved content, previous version and last edit time stay unchanged, even if the remembered view changes

## MODIFIED Requirements

### Requirement: Acknowledge a complete revision of the correct page
Each save SHALL publish a page's title, ordered notes, attachments, background revisions, required assets and recovery version together or leave the prior saved state intact. Completion SHALL acknowledge only the submitted edits of the originating page. A late or repeated result SHALL never mark newer changes saved, change the active page or replace a newer saved state.

#### Scenario: Acknowledge A while B is open
- **GIVEN** A is saving a stroke and a subsequent edit hides Answers on A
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
