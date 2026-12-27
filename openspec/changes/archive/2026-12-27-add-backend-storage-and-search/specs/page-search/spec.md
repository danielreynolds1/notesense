# Spec Delta

## Purpose

Let an owner find a page by remembering part of its title, a typed explanation or the latest imported lesson, even in a large library.

## ADDED Requirements

### Requirement: Search the current readable content
Online account search SHALL include the current title, all committed typed notes and the readable text of the latest successfully published HTML or Markdown edition of each active page. It SHALL exclude drafts, earlier saves, superseded editions, Trash and unrelated accounts. Strokes and pixels SHALL contribute no recognised words.

#### Scenario: Choose the most recently imported edition
- **GIVEN** edition 1 says “Dolphin” and edition 2 says “Whale”, with neither word in the title or notes
- **WHEN** one device displays edition 1 and a second displays edition 2
- **THEN** searching for “Dolphin” finds neither copy and “Whale” finds the page once on each device
- **AND** browsing either edition and reopening the editor never changes these results

#### Scenario: Keep a match in the notes
- **WHEN** a new edition removes “Dolphin” from a worksheet but a saved annotation still says “Dolphin”
- **THEN** the same page remains a single result with a typed-note match
- **AND** removing the word from the annotation and publishing the change removes the result unless the title also matches

#### Scenario: Exclude uncommitted and historical content
- **GIVEN** a previous save, an open draft, a drawing and a diagram each contain the only appearances of “Dolphin”
- **WHEN** the owner searches before finishing the draft
- **THEN** there are no matches
- **AND** finishing and publishing the typed word makes that page searchable

### Requirement: Match literal substrings without regard to case
A nonblank query SHALL match contiguous text anywhere in an eligible field, ignoring case and surrounding query whitespace. Canonically equivalent Unicode text SHALL match. Punctuation and search operators SHALL be literal. Formatting and automatic wrapping SHALL preserve words. Separate text boxes, blocks, explicit breaks and table cells SHALL never fuse into a word.

#### Scenario: Find an infix and a plural
- **WHEN** the owner searches for “  oLpH  ”
- **THEN** “Dolphin”, “dolphins” and “bottlenosedolphin” match even where bold begins halfway through the word
- **AND** a page containing only “ol” and “ph” in separate boxes or adjacent cells does not match

#### Scenario: Respect text boundaries
- **WHEN** “Dol” and “phin” are separated by an explicit line break or paragraph break in one note and merely wrap in another
- **THEN** searching “Dolphin” matches only the automatically wrapped word

#### Scenario: Treat short and special queries literally
- **WHEN** the owner searches for “ph”, “100%”, an underscore, a quotation mark or “café”
- **THEN** each search finds the literal substring, including equivalent composed or decomposed accents
- **AND** characters never become wildcard or query-language instructions

### Requirement: Search safe document text
The search service SHALL use only readable imported text from the approved representation. Displayed headings, paragraphs, lists, table cells, code and link labels SHALL be searchable. Discarded markup, anchor keys, undisplayed attributes, link destinations and encoded asset data SHALL supply no matches. Results SHALL display untrusted text passively.

#### Scenario: Find a prompt in each format
- **GIVEN** an HTML worksheet contains “Dol” followed by bold “phin” in one cell and Markdown contains an emphasised “Dolphin” link label
- **WHEN** both are accepted and published
- **THEN** a query for “dolphin” returns both pages
- **AND** a term present only in a script, a link destination or an undisplayed marker returns neither page

#### Scenario: Read literal markup safely
- **WHEN** a Markdown code example containing a markup-like string matches a search
- **THEN** the excerpt presents the readable characters without executing code, activating links, fetching a resource or changing editor styles

### Requirement: Keep search consistent with publication
A newly acknowledged page change SHALL be reflected in the next online search. A failed or incomplete publication SHALL leave the previous searchable state intact. No query SHALL mix a page title, matching text and version from different published states. A search outage SHALL be distinguishable from a successful empty result.

#### Scenario: Replace a worksheet during a search
- **WHEN** a preview is cancelled or an upload fails after transferring part of a new edition
- **THEN** only the prior edition contributes searchable background text
- **AND** publishing the complete edition switches the eligible text in one step even if the acknowledgement is retried

#### Scenario: Change searchable content
- **WHEN** an owner renames a page, finishes a text correction, deletes the last matching box, undoes that deletion and publishes each step
- **THEN** subsequent searches reflect the current title and surviving text at each step
- **AND** saving a stroke alone leaves text matches unchanged

#### Scenario: Remove, restore and expire
- **WHEN** a matching page enters Trash, is restored, then is removed again and expires
- **THEN** it disappears immediately, returns once after restoration and stays absent after expiry
- **AND** a delayed retry from before removal cannot bring its words back

### Requirement: Return distinct pages in a stable order
Each matching page SHALL appear once by page ID, newest edit first with a stable ID tie-break. Results SHALL identify the page, matching field and a short readable excerpt or matching title. A result from a worksheet SHALL identify its matching edition. The owner SHALL be able to reach every match in an unchanged library regardless of the initial batch size.

#### Scenario: Distinguish repeated content and repeated titles
- **GIVEN** one page matches in its title, a worksheet and two notes, and another page has the same title and edit time
- **WHEN** the owner searches for the shared term
- **THEN** there are two distinguishable page results, each opening its own page
- **AND** the first page appears just once even if a note repeats the term many times

#### Scenario: Continue a broad search
- **GIVEN** 51 matching pages with repeated mentions and tied edit times
- **WHEN** the owner requests further results until the list ends
- **THEN** all 51 identities appear once in order, with no skipped page at a boundary
- **AND** a changed query cannot continue an older list

### Requirement: Show rare matches within 200 milliseconds
For one account with 50,000 active pages, the 95th percentile time from the final input event to the first painted correct result list SHALL be below 200 ms for each rare-query case in the reference workload. The measurement SHALL include any input delay, network round trip, service processing and rendering. Incorrect, incomplete or timed-out results SHALL fail the test.

#### Scenario: Find four matching pages
- **GIVEN** 50,000 active pages averaging about 500 searchable words, with “Dolphin” in one title, repeated inside longer words on a second page, in an HTML cell on a third and in Markdown on a fourth
- **AND** other occurrences exist only in Trash, older editions and another account
- **WHEN** an authenticated user types “Dolphin” in the built desktop editor for at least 100 measured trials against a warm disk-backed service with a 50 ms network round trip
- **THEN** exactly those four page IDs are painted in order on every trial and p95 is below 200 ms

#### Scenario: Find three matches after a replacement
- **GIVEN** the same library after a new Markdown edition removes that page's only match
- **WHEN** the same test runs for “Dolphin” and for the internal substring “olph” over at least 100 measured trials each
- **THEN** exactly the three remaining page IDs are painted each time and each query's p95 is below 200 ms
