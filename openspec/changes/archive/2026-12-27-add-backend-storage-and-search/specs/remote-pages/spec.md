# Spec Delta

## Purpose

Let an owner keep a private, durable library of editable pages and recover the same content on another device.

## ADDED Requirements

### Requirement: Authorise every account operation
The service SHALL require an authenticated owner for all account operations. Pages, assets, staged transfers, search results, cursors, change records and write outcomes SHALL be private to that owner. The service SHALL reject unauthorised requests without disclosing another owner's data or the existence of a particular resource.

#### Scenario: Try another owner's identifiers
- **GIVEN** A and B have separate libraries and A owns a worksheet and its diagram
- **WHEN** B uses A's identifiers to read, modify, remove or restore the page, fetch the diagram, resume an upload or inspect a write outcome
- **THEN** B obtains no data about A and A's library stays unchanged
- **AND** B's lists, search snippets and change feed contain no trace of A's page

#### Scenario: Submit an old tab's work with a different session
- **WHEN** a tab prepared a change as A and tries to send it after the browser has signed in as B
- **THEN** neither account receives that change and the tab cannot read B's account using A's session context

#### Scenario: Reject an expired or forged request
- **WHEN** a signed-out client or an unrelated site attempts a change using a page ID
- **THEN** the service refuses it without changing the page, its search results or any pending transfer

### Requirement: Round-trip an editable library
The owner SHALL be able to list, create, read and update pages by identity. A published page SHALL retain its format, title, ordered layers and their stored properties, independently editable items, geometry, text formatting, attachments, every approved edition and required assets. The service SHALL keep page versions separate from file formats, device revisions and edition IDs.

#### Scenario: Continue a lesson on another device
- **GIVEN** a white page and an imported page have the same title and the latter has two illustrated editions
- **WHEN** the owner saves both and opens them on a second device
- **THEN** both IDs are listed separately and each page keeps its original format, item IDs, layer order and locks
- **AND** the owner can edit the text, erase an individual stroke and see the surviving notes aligned to the respective anchors on each edition
- **AND** tools, draft text, selection, camera, selected edition and Undo history have not travelled with the document

#### Scenario: Reopen after a service restart
- **WHEN** a page is acknowledged, the service restarts and a fresh device retrieves it
- **THEN** the complete acknowledged page and all its required objects are readable at the acknowledged version

### Requirement: Publish complete revisions conditionally
A creation SHALL require a fresh identity. Any subsequent change SHALL require the expected current version and lifecycle. The service SHALL validate the complete result and the ownership, integrity and availability of every reference before acknowledgement. Readers SHALL observe either the previous complete state or the new complete state, including its search results and change notification.

#### Scenario: Interrupt an image upload
- **GIVEN** a readable page with one edition
- **WHEN** a second edition arrives with only part of a required image
- **THEN** the existing edition and its searchable words remain current and the second edition receives no success acknowledgement
- **AND** completing the transfer and publishing against the unchanged version makes the complete second edition available exactly once

#### Scenario: Reject incompatible or incomplete changes
- **WHEN** an update presents an unknown format, repeats an item identity within a layer, references another page's object or omits a required item
- **THEN** the service identifies the rejection and preserves the prior page, version, index and recovery data

#### Scenario: Read while another device changes the page
- **WHEN** a client fetches objects for one version while a newer version is published
- **THEN** the client can obtain a consistent set for the requested version or receives an explicit instruction to refresh
- **AND** no combination of versions becomes an editable page

### Requirement: Make retries safe across intervening changes
A client SHALL be able to identify one logical change across retries and service restarts. An identical authorised retry SHALL recover the original outcome even after a later page change. A different request using the same mutation identity SHALL fail. A retry SHALL never create a second logical change or bypass a deletion.

#### Scenario: Acknowledge an earlier change after another device writes
- **GIVEN** the server committed A's write, lost the response and then accepted B's successor
- **WHEN** A resubmits its original request
- **THEN** A learns which version its write produced and B's version stays current
- **AND** the retry adds no page, item, edition, recovery version or change notification

#### Scenario: Reuse a request identity with a different body
- **WHEN** a client sends new wording under the identity of a previously accepted edit
- **THEN** the service rejects the request and the newer wording remains unpublished

### Requirement: Enforce account deletion and recovery deadlines
The service SHALL remove a trashed page from active listings and search immediately on publication. It SHALL retain the complete page for restoration under its ID for 720 hours from server acceptance. At expiry it SHALL refuse restoration, purge the page's content and resources, and prevent reuse of its retired identity. Removal and restoration SHALL each invalidate older write permissions.

#### Scenario: Restore before expiry
- **WHEN** the owner restores a page just before its deadline and an earlier cleanup attempt runs later
- **THEN** the original page with its editions, diagrams and annotations remains active and searchable
- **AND** a delayed edit based on the state before removal cannot overwrite it

#### Scenario: Reject recreation after expiry
- **WHEN** a device attempts restoration exactly at the deadline, then sends a stale edit or creation after cleanup
- **THEN** the expired page remains unavailable and no searchable text or downloadable asset returns
- **AND** a separate copy keeps its own resources

### Requirement: Recover a consistent library
A service restore SHALL preserve the backed-up ownership and complete readable page versions, honour subsequent known removals and expiry, and make search consistent with the recovered pages before reopening access. Prior write permissions and change cursors SHALL require reconciliation after a restore.

#### Scenario: Restore a snapshot taken before a removal
- **GIVEN** a backup contains a worksheet that has since been deleted and expired, and another page that remains active
- **WHEN** the service recovers the backup and applies the later lifecycle records
- **THEN** only the active page and its assets are available to their owner and its words are searchable
- **AND** a device carrying a pre-restore write must reconcile before it can change the library
