# analysis-repository Specification

## Purpose

Define how engineers find a shared analysis, review its evidence together and keep personal observations private. This contract applies to repository-backed analyses. A page saved only in a browser has no repository audience.

## Requirements

### Requirement: Authorise access per analysis
The repository SHALL let an authenticated engineer discover and read an analysis when at least one of their Microsoft Entra ID (Azure AD) groups has a grant for that analysis. The same rule SHALL protect every page, retained revision and associated display asset. Without a matching grant the repository SHALL withhold the analysis, including its title and previews.

#### Scenario: Enter through either group
- **GIVEN** the bearing vibration analysis grants access to Dynamics and Test, and a second analysis grants access only to Test
- **WHEN** Sam belongs only to Dynamics and Mei belongs only to Test
- **THEN** both find and open the same vibration analysis and see its read-only graph, measurement table and images
- **AND** only Mei finds and reads the second analysis

#### Scenario: Follow a link without a grant
- **GIVEN** Jo belongs to neither granted group
- **WHEN** Jo searches for the report or requests a known page, revision, image or note directly
- **THEN** the repository returns no protected content or identifying metadata and accepts no edit

#### Scenario: Lose the last matching grant
- **GIVEN** an engineer belongs to both granted groups
- **WHEN** one grant is removed
- **THEN** the remaining grant still permits access and the analysis appears once
- **AND** once neither grant applies, subsequent repository reads and writes are denied, including writes from an already open page

### Requirement: Choose an audience before annotating
Every engineer with access SHALL be able to create and select their own layers. Before drawing or typing, the engineer SHALL choose a layer with an identifiable author and an explicit audience of **Shared** or **Only me**. All items on that layer SHALL inherit its audience. Hiding, showing or locking a layer SHALL leave its audience unchanged.

#### Scenario: Record an observation and a hypothesis
- **WHEN** Sam circles a peak on a Shared layer, then selects an Only me layer and writes "Check the sensor mount"
- **THEN** Sam can see both marks on the same graph and can tell which layer will receive the next stroke
- **AND** Mei can read the circle on Sam's Shared layer even though she gained access through a different group

#### Scenario: Hide a colleague's observations
- **WHEN** Mei hides Sam's Shared layer in her view
- **THEN** Sam's view and the layer's audience stay unchanged
- **AND** showing it again restores the same marks in Mei's view without granting her editing rights

### Requirement: Return only layers the reader can access
The repository SHALL return every Shared layer on an accessible page and only the requesting author's Only me layers. Another person's private layer SHALL be absent from the response, including its identity, name, items and attachment metadata. The same boundary SHALL apply to direct requests and derived views of the page.

#### Scenario: Read and copy a page containing a private hypothesis
- **GIVEN** Sam has both a Shared observation and an Only me hypothesis and Mei has an Only me note of her own
- **WHEN** Mei reads the page or obtains a permitted copy or recovery view
- **THEN** the result includes Sam's Shared observation and Mei's own note and contains no trace of Sam's private layer
- **AND** requesting Sam's private layer or an item by ID returns none of its data

#### Scenario: Keep a private note out of summaries
- **WHEN** only Sam's private note has a missing anchor on the displayed revision
- **THEN** Sam sees the warning when the layer is visible
- **AND** Mei sees no warning, search match, layer count increment or change to Fit from that note

### Requirement: Limit annotation changes to their author
The repository SHALL derive authorship from the authenticated engineer and enforce it on every change. Only the author with current analysis access SHALL be able to alter their layer or its items. Saving, undoing or restoring one engineer's work SHALL preserve every other engineer's work, including layers absent from the writer's view. Annotation rights alone SHALL confer no right to alter the background or group grants.

#### Scenario: Protect another author's marks
- **WHEN** Mei tries to edit, move, erase or reattach Sam's shared marks, remove Sam's layer or submit a change claiming to be Sam
- **THEN** the repository rejects the change and preserves Sam's layer, author, audience and items
- **AND** Mei can annotate the same region on her own layer

#### Scenario: Save independent observations
- **GIVEN** Sam and Mei open the same page and each adds an observation to their own Shared layer
- **WHEN** both saves succeed in either order and a reader with access opens the analysis in a fresh browser
- **THEN** each observation appears exactly once on the same page with its original author
- **AND** if Sam uses Undo in the original editing session or deletes the observation later, Mei's work stays intact

### Requirement: Retain authorship and audience across corrected revisions
A correction SHALL retain the page's annotations and apply the same access rules in every revision. An attached item SHALL appear at its proportional position in every matching region on that page, including earlier revisions. Changing the displayed revision SHALL neither copy the annotation nor change its identity, author or audience.

#### Scenario: Revisit an earlier graph
- **GIVEN** revisions 1 and 2 contain the same graph anchor and Sam adds a Shared circle and an Only me label to it in revision 2
- **WHEN** Sam and Mei open revision 1
- **THEN** Sam can see and edit both annotations and Mei can read only the circle
- **AND** when Sam corrects the label and erases the circle in revision 1, revision 2 shows the corrected label only to Sam and the circle to neither engineer

### Requirement: Resolve current membership for each operation
The repository SHALL establish the signed-in engineer and their direct and transitive Entra group memberships in the configured tenant for each protected reader or annotation operation on any replica. It SHALL match stable identifiers and accept any applicable grant. It SHALL deny access if identity or membership cannot be established completely. A client assertion, previous result or open session SHALL confer no continuing entitlement.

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

#### Scenario: Keep session continuity separate from permission checks
- **GIVEN** a valid session was established on one replica and another receives a request for a later search batch
- **WHEN** the second replica cannot complete the current directory lookup
- **THEN** it reports unavailable access and returns no rows from the previously authorised view
- **AND** after membership is withdrawn a subsequent complete check cannot resume that view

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

### Requirement: Separate automated publication from engineering access
The repository SHALL enforce distinct authority for application operations and signed-in engineering work. A publishing or grant permission SHALL confer no authority to use reader endpoints, obtain annotations or act as an engineer. Management responses SHALL be limited to authorised report metadata, operation outcomes, grant information and audit records. Reader permissions alone SHALL confer no management access.

#### Scenario: Publish without learning an engineer's observations
- **GIVEN** a pipeline can correct VIB-17 and Sam has both Shared and Only me notes on that page
- **WHEN** the pipeline inspects the report version, publishes a correction and attempts to search or fetch a known layer, asset or receipt through the reader API
- **THEN** it receives permitted management metadata and the publication outcome
- **AND** reader requests are refused and no management response reveals note text, authors, counts or activity

#### Scenario: Reject mixed identities
- **WHEN** a reader tries to use an editor session or a claimed application role to change grants, or an application supplies an engineer's identity to save an annotation
- **THEN** the service rejects the request without changing permissions or content
- **AND** combining credentials cannot combine the authorities of the two callers
