# Spec Delta

## ADDED Requirements

### Requirement: Separate browser pages from online analyses
The editor SHALL offer This browser for local pages and Analyses for authenticated repository access. The repository SHALL list each authorised page once with its analysis and enough information to distinguish duplicate titles. Signing in, switching views or upgrading SHALL never publish, merge, retitle or reassign browser pages.

#### Scenario: Switch between two pages with the same title
- **GIVEN** a local page and a VIB-17 page are both called Bearing vibration
- **WHEN** an engineer opens Analyses, searches for "VIB" and switches back to This browser
- **THEN** each list contains only pages from its own source and selecting one opens the correct identity
- **AND** the local page, its history and its editing rights are unaffected by repository refreshes

### Requirement: Retire private account libraries
The shared repository SHALL replace the private account backend entirely. It SHALL start without importing account pages, grants, downloads, queues or sessions. The editor SHALL expose no private account library, copy-to-account action or account sync controls. Old clients SHALL be unable to publish, read or change repository content through the retired protocol.

#### Scenario: Start with a clean repository
- **GIVEN** an engineer has a saved browser page and a previous build left an account selection and pending operation on the device
- **WHEN** the engineer launches the replacement and signs in before any report is published
- **THEN** Analyses is empty and the browser page remains editable under This browser
- **AND** the previous selection is ignored, the old operation cannot be replayed and no private library is created

### Requirement: Keep shared reports under repository control
An engineer with annotation rights alone SHALL be able to open an analysis and review its retained revisions. Those rights SHALL provide no action to rename or remove a report, publish a correction, change grants or save the repository page as an unrestricted personal copy. Local page actions SHALL remain available in their existing context.

#### Scenario: Open a report with an annotator's rights
- **WHEN** Mei opens VIB-17
- **THEN** Mei can choose an approved revision and annotate it without gaining the local page management actions on VIB-17
- **AND** switching to a browser page restores its usual actions

### Requirement: Require a connection to view shared analyses
The editor SHALL require current online access for repository discovery, reading, search and editing. On detected connection loss it SHALL cover protected views, stop input and retain unacknowledged work only in the originating session pending reauthorisation. Sign-out, account change or confirmed loss of access SHALL clear affected content and prevent replay by another identity. Browser-only pages SHALL retain offline editing and local title search.

#### Scenario: Disconnect during an observation
- **WHEN** the connection fails with an unacknowledged save
- **THEN** the editor discloses the unsaved state without exposing protected text and offers reconnection
- **AND** the same authorised engineer can reconcile the pending save before continuing
- **AND** reopening offline exposes neither repository titles nor report data

#### Scenario: Return as a different reader
- **WHEN** a shared device changes account while a search, download or recovery request is outstanding
- **THEN** previous report contents, private notes and search excerpts stay absent even if a late response arrives
- **AND** the next reader starts from a newly authorised list
