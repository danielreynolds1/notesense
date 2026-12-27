# analysis-sync Specification

## Purpose

Keep independently authored annotations on one analysis page when engineers work from different views or retry interrupted saves.

## Requirements

### Requirement: Save only explicit changes to owned layers
The repository SHALL apply each save atomically to the identified author's layers and items. It SHALL derive the author from the current authenticated session, check current access and reject any unauthorised target. Omission from a request or a displayed order SHALL never delete a layer or item. A reader's representation SHALL never replace the whole page.

#### Scenario: Save a partial view
- **GIVEN** Sam has an Only me hypothesis that Mei cannot see
- **WHEN** Mei saves a mark and reorders the notes in her own layer
- **THEN** Sam's hypothesis, its position, attachments and author remain intact
- **AND** the acknowledgement to Mei contains no evidence of that hypothesis

#### Scenario: Reject a mixed batch
- **WHEN** a save adds a valid observation but also claims another author, changes a colleague's layer, replaces the report or includes a page-wide deletion
- **THEN** the entire save fails and neither the page nor search results change

### Requirement: Accept independent changes from the same starting point
A valid change to one layer SHALL succeed despite intervening changes to other layers. Concurrent additions of distinct layers SHALL coexist. A conflicting edit to the same layer SHALL leave the accepted version intact, identify the conflict to its authorised author and preserve the unaccepted work for review in the session.

#### Scenario: Save independent observations in both orders
- **GIVEN** Sam and Mei open the same VIB-17 revision and independently mark the graph and table on their own Shared layers
- **WHEN** both save from that starting point, first with Sam saving first and then in a fresh run with Mei saving first
- **THEN** both saves succeed in each run and a third authorised reader sees each observation once on the original page with its author
- **AND** no one needs a separate copy of the page

#### Scenario: Protect two edits to the same observation
- **WHEN** two sessions for Sam commit competing text edits to the same layer from one version
- **THEN** the later save cannot silently overwrite the first
- **AND** Sam can review the current and pending work and explicitly reapply an edit against the latest version or discard the pending change

### Requirement: Acknowledge durable changes exactly once
A successful save SHALL make the annotation, its searchable text and its authorised change record durable together. Retrying an identical request after reauthorisation SHALL acknowledge its original outcome without repeating the edit. Reusing a request identity with different content SHALL fail. A retry after access loss SHALL disclose no prior outcome.

#### Scenario: Lose the reply to an accepted stroke
- **GIVEN** the service committed a stroke, the response was lost and a colleague has since saved a note
- **WHEN** the service restarts and the author retries the same operation
- **THEN** the stroke occurs once, the colleague's note remains and the acknowledgement cannot roll the client back

#### Scenario: Interrupt a save
- **WHEN** the service fails before committing an edit
- **THEN** reopening the page, searching and checking changes all show the prior state and the editor has received no success

### Requirement: Refresh authorised changes without replacing active work
While connected, a reader SHALL receive committed changes on refresh or reopen. Applying an independent update SHALL preserve the reader's active edit, view, selected revision and valid history. An ordinary annotation update SHALL require no retransmission of unchanged report assets or unaffected item payloads. Obsolete responses SHALL never reinstall an earlier view.

#### Scenario: Receive a colleague's observation during text entry
- **WHEN** Sam refreshes while typing and Mei has appended one stroke on a different layer
- **THEN** Sam can finish the same text session and see Mei's stroke once without downloading the unchanged graph again
- **AND** a later response to an earlier refresh cannot remove either edit

#### Scenario: Lose access between submission and retry
- **WHEN** Sam loses the last applicable grant while a save is pending and the editor retries
- **THEN** the service accepts no further change and reveals no receipt or current page
- **AND** a different signed-in engineer cannot submit or inspect Sam's pending work
