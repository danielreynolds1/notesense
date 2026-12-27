# Spec Delta

## Purpose

Let one owner move between devices, keep working through interruptions and recover competing changes without losing either version.

## ADDED Requirements

### Requirement: Connect local work deliberately
A user SHALL be able to sign in to a private library while retaining a separate browser-only library. Copying local work to an account SHALL require explicit selection of complete saved pages, disclosure of the destination and included original files, and confirmation against the selected versions. Signing in alone SHALL upload no local pages or searches.

#### Scenario: Connect selected pages
- **GIVEN** this browser has two saved pages and a temporary blank
- **WHEN** the user signs in and confirms copying only the worksheet to the displayed account
- **THEN** the account copy retains the page and content identities in its library and opens for continued work
- **AND** the local original is independent, the second page remains local and the blank is never uploaded

#### Scenario: Decline or invalidate a copy
- **WHEN** the user cancels, changes accounts, selects a page that changes before confirmation or encounters a destination ID already in use
- **THEN** no stored page is overwritten and no additional page appears without a fresh decision

### Requirement: Protect account state across sessions
Sign-out and account switching SHALL close access to the previous account's pages, results and pending work in all tabs. A disconnected sign-out SHALL lock local access immediately and finish server revocation on reconnect. The application SHALL preserve unsent account work for the same owner and prevent it from being transmitted or displayed under a different account.

#### Scenario: Sign out on a shared browser
- **GIVEN** A has a queued page and a search running in another tab
- **WHEN** A signs out and B signs in before the result arrives
- **THEN** no tab displays A's account material to B, the late result is ignored and no part of A's queue runs as B
- **AND** signing back in as A restores access to the pending work

#### Scenario: Lock an offline account
- **WHEN** the owner signs out while offline and then reopens the editor
- **THEN** the account library stays inaccessible until authenticated again and browser-only writing remains available
- **AND** reconnecting cannot resume the signed-out session's transfers

### Requirement: Continue offline and resume automatically
After an initial successful online visit, a connected device SHALL reopen complete locally saved account pages while disconnected. It SHALL keep saving finished edits locally and resume outstanding changes on startup, successful authentication or reconnection without requiring another edit. A page known only by its listing SHALL be identified as needing a connection.

#### Scenario: Restart after editing offline
- **GIVEN** the laptop has opened A with a worksheet and an image, and knows only B's title
- **WHEN** it loses connectivity, adds a stroke and a label on A, waits for local saving, closes and reopens offline
- **THEN** A displays the same editable notes and image with pending work and B cannot be opened as an empty replacement
- **AND** after reconnection a tablet receives the new stroke and label once

#### Scenario: Expire the session during an upload
- **WHEN** credentials expire partway through sending an edition and its images
- **THEN** the local page is usable, the service requires sign-in and the page is not shown as synced
- **AND** reconnecting as the owner completes the pending publication without duplicating the edition

### Requirement: Exchange changes incrementally
A device SHALL be able to discover, fetch and submit changes without retransmitting unchanged page contents or downloading the whole library. Sync SHALL discover new, updated, trashed, restored and expired pages. An interrupted or outdated listing SHALL never be treated as evidence that an omitted page was removed.

#### Scenario: Add a dot on a dense worksheet
- **GIVEN** both devices have the same page with 3,025 strokes and two illustrated editions
- **WHEN** one device adds and synchronises a dot
- **THEN** it transfers the new item and necessary ordering and revision information without sending prior strokes, source files, layouts or diagrams again
- **AND** the second device can apply the update and still edit any surviving item

#### Scenario: Resume an interrupted listing
- **WHEN** a device disconnects partway through a listing while another device creates, edits, trashes and restores pages
- **THEN** reconnecting reconciles the complete set, including changes during the listing
- **AND** no incomplete listing, missed batch or expired cursor silently erases work

### Requirement: Install remote changes only when safe
The editor SHALL replace clean local content only with a complete validated version for the correct account, page and lifecycle. New remote data SHALL never overwrite unsaved input, pending local changes or a newer visit. A failed download SHALL preserve the last readable local page and identify the outstanding update.

#### Scenario: Pull while editing
- **WHEN** a remote update arrives during text composition or a pen gesture
- **THEN** the active edit is protected until it is committed or cancelled
- **AND** a committed competing edit enters conflict recovery while cancellation permits a clean update

#### Scenario: Complete a late download
- **WHEN** a download for A finishes after switching to B or after a newer visit to A has changed the page
- **THEN** the download cannot change the active visit, replace the newer work or acknowledge any pending edit

#### Scenario: Fail validation of a remote object
- **WHEN** an updated page has an incomplete image or uses a newer unsupported format
- **THEN** the last complete local version remains recoverable, the update is explained and the remote original is never overwritten with a partial copy

### Requirement: Preserve both sides of competing edits
A write based on a superseded version SHALL leave the current server page intact. The editor SHALL retain the competing local state through restarts, show both outcomes and allow a separate editable page with fresh identity or explicit dismissal of the local candidate. Resolving one conflict SHALL leave other pages and later edits untouched.

#### Scenario: Reconnect devices in either order
- **GIVEN** a laptop and tablet make different edits from the same starting page
- **WHEN** the laptop reconnects first, and in a second run the tablet reconnects first
- **THEN** in both runs the first accepted version survives and the other device can recover its complete version as an independent page
- **AND** this holds for different layers, competing text edits, a reorder against removal and a changed worksheet against an attached annotation

#### Scenario: Interrupt conflict recovery
- **WHEN** the user begins keeping a competing version as a new page and saving the copy fails or the app restarts
- **THEN** the unresolved local contents remain available and retry produces only one new page
- **AND** declining to discard the candidate leaves it intact

### Requirement: Reconcile edits with removal
An edit that encounters a removed or expired server page SHALL be recoverable separately without recreating the original. A pending removal that encounters newer work SHALL require a fresh decision before deleting that work. Neither resolving an old request nor reconnecting after restoration SHALL bypass these protections.

#### Scenario: Delete first
- **GIVEN** a tablet has edited offline while a laptop moved the page to Trash
- **WHEN** the tablet reconnects during Trash, after expiry or after restoration
- **THEN** its stale edit cannot change the original's lifecycle or overwrite it
- **AND** the tablet can keep its complete local version under a fresh ID

#### Scenario: Edit first
- **WHEN** a device submits an offline removal after another device has published a newer edit
- **THEN** the newer page remains active and the pending removal identifies the changed target for review
- **AND** dismissing the removal preserves the newer work
