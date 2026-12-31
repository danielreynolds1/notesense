# analysis-publication Specification

## Purpose

Let authorised operators publish read-only engineering reports, correct them in place and recover them without restoring obsolete access.

## Requirements

### Requirement: Publish a complete report deliberately
An authorised pipeline's REST upload SHALL identify the analysis, page, title and exact source. Successful validation SHALL publish the complete revision, assets, searchable text and change record atomically without human preview or a confirmation call. Readers SHALL see only complete published content. Source bytes and temporary data SHALL remain inaccessible to readers. New analyses SHALL start without grants.

#### Scenario: Publish a bearing review
- **GIVEN** an authorised pipeline has an HTML report with a graph, empty measurement cell and setup image
- **WHEN** it uploads the report to a new VIB-17 page and validation succeeds
- **THEN** the response identifies the published page and first revision without a separate approval
- **AND** readers find nothing until a grant administrator admits Dynamics and Test
- **AND** both groups then find the same stable page identity and can open the complete layout and assets
- **AND** discarded markup, original source bytes and external requests are absent from the reading experience

#### Scenario: Cancel or interrupt publication
- **WHEN** a transfer is cancelled before completion, an image fails validation, visible text differs from the extracted text or conversion stops before commit
- **THEN** readers see no new title, preview, asset, search hit or change entry
- **AND** retrying the same successful publication after a lost reply produces no duplicate

#### Scenario: Add a page to an existing analysis
- **WHEN** a publisher creates a distinct page under the current grants for VIB-17
- **THEN** the page is available to the existing audience and the upload creates no new grant
- **AND** an attempt to create over an existing page or reuse its identity under a different analysis fails

### Requirement: Correct the background in place
A validated correction SHALL append automatically only if the identified page still has the expected latest report revision and the expected grants remain current. Earlier layouts and assets SHALL remain available. Annotation identity, authorship, audience and attachment references SHALL survive. Publication SHALL switch the default revision, title and searchable report text together.

#### Scenario: Correct the time scale
- **GIVEN** a Shared circle at 60% across the graph in revision 1 and an Only me label on the same region
- **WHEN** a publisher uploads a valid Markdown correction against revision 1 with a different time scale and a matching graph identifier
- **THEN** a fresh visit opens revision 2 with the circle at the same proportions and size, and only the author receives the label
- **AND** returning to revision 1 shows the same annotations under the same access rules

#### Scenario: Competing corrections
- **WHEN** two publishers submit different corrections based on revision 1
- **THEN** one becomes revision 2 and the other receives a failed precondition and must target the new revision to publish a further change
- **AND** intervening annotation saves remain intact

#### Scenario: The audience changes during conversion
- **WHEN** the grant administrator changes the audience while the service prepares a correction
- **THEN** the service rejects the stale publication and the previous title, assets and search hits remain current for the revised audience

### Requirement: Manage analysis grants separately
Only a grant administrator SHALL be able to replace the set of tenant group identifiers through the REST API against its current version. A grant change SHALL take effect for subsequent repository operations once acknowledged. Publishing, administering grants and reading annotations SHALL be separately authorised. Operators SHALL be able to audit who changed a report or its grants and when without reading note content.

#### Scenario: Withdraw one of two grants
- **WHEN** the administrator removes Dynamics from VIB-17 and leaves Test
- **THEN** a Dynamics-only reader loses access and a member of both groups retains access through Test
- **AND** removing Test as well makes the analysis unavailable to every reader until a grant is added

#### Scenario: Reject a change outside the operator's authority
- **WHEN** an annotator attempts to replace a report or a publisher without grant authority attempts to broaden access
- **THEN** neither the published revision nor the grants change
- **AND** operator privileges alone do not expose anyone's Only me notes

#### Scenario: Audit competing grant replacements
- **WHEN** two administrators submit different replacements against the same grant version
- **THEN** only one takes effect and the other receives a failed precondition
- **AND** an authorised audit request identifies the successful application's identity, time, action, analysis and outcome without report bodies or annotation data

### Requirement: Recover without restoring obsolete authority
A restored repository SHALL remain isolated until its history is verified through an independently established latest acknowledged change and its reports, annotations, display resources, access state and search results are checked. Recovery SHALL respect subsequent revocations and removals, invalidate prior sessions and continuations, and prevent old requests from silently writing to the restored state.

#### Scenario: Restore a snapshot taken before access changed
- **GIVEN** a grant was withdrawn and an annotation was deleted after the snapshot
- **WHEN** an operator restores it and successfully verifies later changes
- **THEN** the withdrawn grant and deleted annotation stay absent, including from search and direct reads
- **AND** previously queued requests require fresh authorisation and reconciliation

#### Scenario: Refuse an incomplete restore
- **WHEN** later access changes cannot be established or a retained graph is corrupt
- **THEN** the restore cannot become the served repository and the current installation remains untouched

#### Scenario: Reopen a verified replacement cluster
- **WHEN** the verified repository is enabled under a new restore identity
- **THEN** sessions, continuations and queued mutations from the previous identity cannot be used through any replica
- **AND** a fresh authorised review can see the retained editions and search only the latest eligible text

### Requirement: Accept one self-contained source per page
The publication API SHALL accept a single self-contained UTF-8 HTML or Markdown file with optional embedded static Base64 PNG or JPEG images. Conversion SHALL run entirely in .NET without a production JavaScript or browser runtime. Uploaded content SHALL never execute, initiate navigation, fetch resources or access other files. A failed conversion SHALL return a machine-readable error without publishing partial content.

#### Scenario: Preserve a complete engineering report
- **WHEN** the pipeline sends a supported two-column report with an embedded chart, formatted text and an empty measurement cell
- **THEN** the service produces fixed scalable text, chart bounds, table geometry, empty space and unique anchor regions that the existing editor can display
- **AND** opening the same revision with different fonts, zoom or screen width preserves the layout

#### Scenario: Convert a correction across formats
- **GIVEN** the HTML graph uses `data-id="vibration-trace"` and the Markdown graph uses `{#vibration-trace}` on its preceding line
- **WHEN** the correction changes the graph's size and wording
- **THEN** the graph retains its exact case-sensitive anchor and an attached mark stays at the same proportions
- **AND** the marker contributes no searchable text and a missing anchor uses the existing fallback rules

#### Scenario: Reject incomplete or unsafe input
- **WHEN** a submission is malformed, exceeds a documented limit, requires an external image, includes a corrupt chart or would silently lose visible measurements
- **THEN** the API identifies the problem without returning source bytes, prior notes or secrets
- **AND** the service reads no external resource and publishes no new revision

#### Scenario: Index the text a reader can see
- **WHEN** a report contains a formatted word, a passive link label, a hard break and separate table cells
- **THEN** the word can match across formatting and the visible label can match
- **AND** the link destination, hidden markup, image pixels and text spanning the break or adjacent cells cannot match

### Requirement: Authorise and deduplicate automated requests
The management API SHALL require a valid Microsoft Entra application identity from the configured tenant with permission for the requested operation. Each mutation SHALL carry a stable request identity. An authorised repeat of the same request SHALL return its original outcome across replicas. Changing the request under the same identity SHALL fail. The API SHALL expose current revision and grant versions to appropriately authorised callers.

#### Scenario: Repeat a correction after losing the reply
- **GIVEN** a correction has committed and another correction has since advanced the page
- **WHEN** the original application repeats its identical request with the original operation identity on a different pod
- **THEN** the API returns the original receipt without adding a revision, changing the current head or duplicating the audit event
- **AND** the same key with different source bytes or a different target is rejected

#### Scenario: Refuse an unauthorised request
- **WHEN** a request lacks the required application permission, presents a reader session, or uses an expired token or one for another tenant or API
- **THEN** the API withholds management data and prior receipts and changes nothing
