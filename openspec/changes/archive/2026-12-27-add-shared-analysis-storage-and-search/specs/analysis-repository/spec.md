# Spec Delta

## ADDED Requirements

### Requirement: Resolve current membership for each operation
The repository SHALL establish the signed-in engineer and their direct and transitive Entra group memberships in the configured tenant for each protected operation. It SHALL match stable identifiers and accept any applicable grant. It SHALL deny access if identity or membership cannot be established completely. A client assertion, previous result or open session SHALL confer no continuing entitlement.

#### Scenario: Resolve overlapping membership beyond the first set of groups
- **GIVEN** a complete directory response spans multiple pages, including a nested membership in Test, and the sign-in token omits the full group list
- **WHEN** the engineer also belongs to Dynamics and both groups have access to VIB-17
- **THEN** the engineer finds VIB-17 once and can read THM-04 through Test

#### Scenario: Refuse incomplete or untrusted identity
- **WHEN** a directory lookup times out or returns an incomplete set, the tenant is wrong or a client asserts membership without evidence from the directory
- **THEN** no protected data or successful mutation is returned on that basis
- **AND** the editor distinguishes an unavailable membership check from a successful empty search

#### Scenario: Withdraw access during an open session
- **WHEN** the last applicable grant is removed or the directory no longer reports any matching membership
- **THEN** the next repository operation denies the affected analysis, including an already queued edit, asset download or repeated request
- **AND** a grant to an unrelated analysis remains effective

### Requirement: Protect every representation of an analysis
The same authorisation and layer audience restrictions SHALL apply to lists, pages, version checks, change records, retained revisions, display assets, direct layer and item requests, search, receipts, permitted copies and recovery. Resources SHALL be bound to their owning analysis and page. Requests for inaccessible resources SHALL reveal no more identifying information than requests for missing resources.

#### Scenario: Ask for a known object through another page
- **GIVEN** Sam can open VIB-17 and cannot open THM-04
- **WHEN** Sam requests a THM-04 image, item or revision by identifier directly or through a VIB-17 page
- **THEN** Sam obtains no title, bytes, preview, dimensions, identity, version or confirmation that it exists

#### Scenario: Inspect an authorised recovery view
- **GIVEN** Sam and Mei each have a Shared and an Only me layer
- **WHEN** Mei requests a normal view, a permitted recovery view or its item data
- **THEN** only the two Shared layers and Mei's own Only me layer can contribute names, attachments, geometry, items or counts
- **AND** the service excludes the inaccessible data before delivering the response

### Requirement: Prevent private activity from changing another reader's view
An Only me change SHALL have no observable effect on another engineer's layer names or numbering, modification times, ordering, counts, version indicators, change feed, valid continuations, edit conflicts, warnings or Fit. A private update SHALL remain discoverable by its author on another authorised device.

#### Scenario: Edit a private hypothesis during a review
- **GIVEN** Mei has an open review, a pending independent save and a continuation for a stable list
- **WHEN** Sam adds an Only me note far outside the graph with a missing attachment
- **THEN** Mei can continue the same list and save normally with no change event, warning, enlarged view or altered page metadata from Sam's note
- **AND** Sam's next authorised refresh shows the hypothesis and its warning when visible
