# analysis-availability Specification

## Purpose

Keep shared engineering reviews usable and consistent when application instances change or the database primary fails. Distinguish routine replacement from activating a new or restored repository.

## Requirements

### Requirement: Start a separate shared installation
A new installation SHALL start with an empty shared repository, a fresh identity for its lifetime and no inherited grants, reports, annotations, sessions, pending operations or credentials from either previous service. Starting another replica against the same installation SHALL preserve its identity and contents. Installation SHALL leave browser-only pages and local editing rights intact.

#### Scenario: Cut over with a saved browser page
- **GIVEN** a browser holds a local Bearing vibration page and an old session has a pending shared edit
- **WHEN** the replacement service starts and the engineer signs in
- **THEN** Analyses is empty and the old request cannot write even if its page identifier is reused
- **AND** the local page still opens, saves and appears in offline title search

#### Scenario: Add a replica after publication
- **GIVEN** a published VIB-17 with group grants and annotations
- **WHEN** a second replica starts or initialisation runs again on that installation
- **THEN** it serves the same authorised reports and acknowledges existing retries without resetting any record
- **AND** an attempt to initialise over an unrelated, incompatible or unverified repository fails without altering it

### Requirement: Continue a review on any ready replica
The service SHALL support at least two interchangeable application replicas without session affinity. A valid sign-in, search continuation or change cursor SHALL work across replicas for the same reader, session, query and permitted view. Pod replacement alone SHALL preserve those bindings. Expiry, a different session, relevant access changes and sign-out SHALL remain effective across all replicas.

#### Scenario: Complete sign-in on a different pod
- **WHEN** an engineer starts sign-in on replica A and the identity provider returns to replica B
- **THEN** the engineer can use the resulting session on either replica
- **AND** replaying the callback on A cannot create a second session

#### Scenario: Replace a pod during a review
- **GIVEN** Mei has the first 20 of 23 permitted matches and an open review with a change cursor
- **WHEN** A is replaced, the permitted results have not changed and B receives the continuation and refresh
- **THEN** Mei sees exactly the remaining three results and can continue reviewing without signing in again
- **AND** the refresh preserves her draft, selected revision and existing annotation history

#### Scenario: Sign out while another pod has queued work
- **WHEN** sign-out on B completes before A authorises a queued edit or sends a pending protected reply
- **THEN** A refuses that session and discloses no report, search result or receipt
- **AND** a fresh session cannot use the former session's continuation

### Requirement: Reconcile interrupted writes across replicas
An authorised retry of the same operation on any replica SHALL produce one durable outcome for an annotation, publication or grant change. The service SHALL check authority again before returning a prior success. Reusing the operation identity for different content SHALL fail. A request interrupted before commitment SHALL leave no partial change.

#### Scenario: Lose the acknowledgement after commit
- **GIVEN** A commits a stroke and terminates before replying
- **WHEN** its author retries on B after another engineer saves an observation
- **THEN** B returns the original outcome, each observation appears once and both engineers retain their work
- **AND** retrying after loss of access discloses no previous outcome

#### Scenario: Drain an instance during upload
- **WHEN** a terminating pod receives only part of an upload and the publisher retries the complete request through another pod
- **THEN** the incomplete upload exposes no revision or searchable text and the completed operation publishes exactly once

### Requirement: Fail over without exposing obsolete state
After a database primary change, a replica SHALL serve protected requests only against a verified current repository that includes acknowledged changes. An unavailable or uncertain repository SHALL produce a temporary failure distinct from an empty result or a successful save. A routine failover SHALL preserve retry identities. An unverified restore SHALL remain unavailable.

#### Scenario: Promote after revocation
- **GIVEN** the administrator withdrew Sam's last grant and Mei removed a note, both with successful replies
- **WHEN** the database primary fails and another instance becomes primary
- **THEN** Sam cannot find, read or change the analysis on any pod and Mei cannot find the removed note
- **AND** a replica that cannot establish this state remains unready and returns no protected content

#### Scenario: Lose the primary while saving
- **WHEN** connectivity fails before the caller learns the outcome of a save
- **THEN** the editor receives no false acknowledgement and can reconcile the same operation after reconnecting
- **AND** the resulting page, change history and search agree on a single outcome
