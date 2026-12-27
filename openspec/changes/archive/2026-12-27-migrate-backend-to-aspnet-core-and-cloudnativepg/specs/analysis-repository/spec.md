# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
