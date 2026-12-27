# analysis-publication Specification

## Purpose

Let authorised operators publish read-only engineering reports, correct them in place and recover them without restoring obsolete access.

## Requirements

### Requirement: Publish a complete report deliberately
Only authorised publishers SHALL be able to create an analysis and publish its pages through a restricted operator tool. Approval SHALL identify the target, page titles, initial group grants and the exact passive content to publish. Readers SHALL see a complete approved revision with its display assets or none of it. The original source and staging data SHALL remain inaccessible to readers.

#### Scenario: Publish a bearing review
- **GIVEN** a publisher has previewed an HTML report with a graph, empty measurement cell and setup image
- **WHEN** the publisher confirms VIB-17 with its authorised initial grants to Dynamics and Test
- **THEN** both groups find the same stable page identity and can open its approved layout and assets
- **AND** discarded markup, original source bytes and external requests are absent from the reading experience

#### Scenario: Cancel or interrupt publication
- **WHEN** a preview is cancelled, an image fails validation, the approved text differs from the source or the upload stops halfway
- **THEN** readers see no new title, preview, asset, search hit or change entry
- **AND** retrying the same successful publication after a lost reply produces no duplicate

### Requirement: Correct the background in place
A publisher SHALL append a correction to an identified page only against its expected latest report revision. Earlier approved layouts and assets SHALL remain available. Annotation identity, authorship, audience and attachment references SHALL survive. Publication SHALL switch the default revision and searchable report text together.

#### Scenario: Correct the time scale
- **GIVEN** a Shared circle at 60% across the graph in revision 1 and an Only me label on the same region
- **WHEN** a publisher confirms the Markdown correction with a different time scale and a matching graph identifier
- **THEN** a fresh visit opens revision 2 with the circle at the same proportions and size, and only the author receives the label
- **AND** returning to revision 1 shows the same annotations under the same access rules

#### Scenario: Competing corrections
- **WHEN** two publishers submit different corrections based on revision 1
- **THEN** one becomes revision 2 and the other requires renewed review against revision 2
- **AND** intervening annotation saves remain intact

### Requirement: Manage analysis grants separately
Only a grant administrator SHALL be able to change the set of tenant group identifiers for an analysis. A grant change SHALL take effect for subsequent repository operations once acknowledged. Publishing, administering grants and reading annotations SHALL be separately authorised. Operators SHALL be able to audit who changed a report or its grants and when without reading note content.

#### Scenario: Withdraw one of two grants
- **WHEN** the administrator removes Dynamics from VIB-17 and leaves Test
- **THEN** a Dynamics-only reader loses access and a member of both groups retains access through Test
- **AND** removing Test as well makes the analysis unavailable to every reader until a grant is added

#### Scenario: Reject a change outside the operator's authority
- **WHEN** an annotator attempts to replace a report or a publisher without grant authority attempts to broaden access
- **THEN** neither the published revision nor the grants change
- **AND** operator privileges alone do not expose anyone's Only me notes

### Requirement: Recover without restoring obsolete authority
A restored repository SHALL remain unavailable to readers until its reports, annotations, display resources, access state and search results are verified. Recovery SHALL respect subsequent revocations and removals, invalidate prior sessions and continuations, and prevent old requests from silently writing to the restored state.

#### Scenario: Restore a snapshot taken before access changed
- **GIVEN** a grant was withdrawn and an annotation was deleted after the snapshot
- **WHEN** an operator restores it and successfully verifies later changes
- **THEN** the withdrawn grant and deleted annotation stay absent, including from search and direct reads
- **AND** previously queued requests require fresh authorisation and reconciliation

#### Scenario: Refuse an incomplete restore
- **WHEN** later access changes cannot be established or a retained graph is corrupt
- **THEN** the restore cannot become the served repository and the current installation remains untouched
