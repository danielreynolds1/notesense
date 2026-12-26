# Spec Delta

## MODIFIED Requirements

### Requirement: Operate the page list accessibly
The title control SHALL expose the page list and its expanded state by name. The library switcher, list, search, additional results, page actions, recovery and Trash SHALL be operable by keyboard, pointer and touch. The editor SHALL maintain visible focus and identify the open page and unavailable actions independently of colour.

#### Scenario: Find and open with the keyboard
- **WHEN** the user opens the list from the title, types a query and activates a result by keyboard
- **THEN** the search does not trigger canvas shortcuts, the list closes and focus moves to the selected page
- **AND** reopening and dismissing the list with Escape returns focus to the title without switching

#### Scenario: Confirm a removal
- **WHEN** a user invokes Move to Trash for a page sharing its title with another
- **THEN** the confirmation identifies that specific page, focuses Cancel and explains the recovery period
- **AND** Escape cancels and returns focus to the initiating control

#### Scenario: Continue results without losing focus
- **WHEN** a user reaches the end of a batch of matching pages by keyboard and asks for more
- **THEN** the next matches become reachable in order without jumping back to the first result
- **AND** loading and completion are announced without taking input focus or triggering canvas shortcuts

### Requirement: Show whether work is safe to leave
The editor SHALL visibly distinguish an untouched temporary page, Saving, Saved locally, save failure, unavailable storage and read-only access. While editing text it SHALL warn the user to finish text to save it. It SHALL communicate outstanding work on other pages, explain what remains at risk and expose changes and recovery actions to screen readers without relying on colour or hover. Account sync failures SHALL remain distinct from local save failures.

#### Scenario: Finish text after a successful save
- **WHEN** the user opens a text box on a saved page, changes its contents and uses formatting controls
- **THEN** the editor shows Finish text to save throughout the session
- **AND** after Done it shows saving progress until the changed box is saved locally

#### Scenario: Keep a background warning visible
- **GIVEN** A failed to save and C is still saving
- **WHEN** the user works on a saved page B
- **THEN** the header still indicates outstanding work and the list names the affected pages with their individual statuses
- **AND** the failure reason and Retry for A remain reachable even after C succeeds

#### Scenario: Explain the limits of local storage
- **WHEN** the user inspects Saved locally or receives a storage warning
- **THEN** the editor explains that saved pages and the previous version live in this browser and clearing site data can remove both
- **AND** it warns that unsaved work can be lost on closing or reloading the tab

#### Scenario: Fail to remember navigation
- **WHEN** the document saves but the view preference cannot be stored
- **THEN** the editor distinguishes saved content from a warning that the user's place might not be restored

#### Scenario: Keep the local outcome visible
- **WHEN** the local save succeeds while the service is unreachable
- **THEN** the user can tell that the work is saved in this browser, still awaiting sync and at risk if browser data is cleared
- **AND** the editor never implies that another device already has those changes

## ADDED Requirements

### Requirement: Communicate sync progress and recovery
For an account page the editor SHALL distinguish pending changes, offline operation, transfer in progress, successful sync, failed transfer, expired sign-in and unresolved conflict. Success SHALL cover the latest local content and all required assets. Actions to retry, sign in or recover the competing page SHALL be available from the affected status.

#### Scenario: Recover a failed transfer in the background
- **GIVEN** a diagram on A has not finished uploading and B is fully synced
- **WHEN** the owner opens B and A's transfer fails
- **THEN** A and its retry action remain discoverable and B retains its own status
- **AND** A is shown as synced only after successful publication of the complete change

#### Scenario: Recover on a narrow display
- **WHEN** a user with a 320 CSS pixel wide viewport encounters a conflict
- **THEN** the account, page, two versions and consequences of each recovery action are identifiable without hover, colour or horizontal scrolling
- **AND** sign-in, switching, retry, keeping a copy and cancelling a destructive decision are reachable by keyboard, pointer and touch with visible focus and accessible names

### Requirement: Identify the scope and outcome of search
The editor SHALL identify the active library, whether content or only local titles are being searched, and any pending work that limits results. It SHALL distinguish loading, no matches, additional matches and failure, including for screen readers. Each match SHALL have a readable page label and indicate where the query matched.

#### Scenario: Lose content search on a phone
- **WHEN** a request fails at a width of 320 CSS pixels and local titles contain no match
- **THEN** the editor announces the title-only fallback, presents a way to retry and avoids claiming that no matching content exists online
- **AND** the query and result controls remain usable without horizontal scrolling

#### Scenario: Show a worksheet excerpt
- **WHEN** a query matches a worksheet and a typed note on different pages with the same title
- **THEN** the two results have distinct identifying details, the corresponding source labels and safe plain-text context
- **AND** the user can choose either result without relying solely on highlighting
