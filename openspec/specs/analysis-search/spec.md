# analysis-search Specification

## Purpose

Help engineers find a few relevant pages in a large repository while protecting the contents and existence of inaccessible work.

## Requirements

### Requirement: Search only eligible text
Online search SHALL consider only accessible, published pages. Eligible fields SHALL be the current page title, committed typed notes in Shared and the reader's own Only me layers, and readable text of the latest published HTML or Markdown revision. Drafts, deleted content, earlier report text, source-only metadata, handwriting and text inside images SHALL be excluded. Display visibility, locking and the reader's selected revision SHALL leave eligibility unchanged.

#### Scenario: Search the latest correction
- **GIVEN** revision 1 says "occurred at 60 s" and revision 2 replaces it with "occurred at 120 s"
- **WHEN** an engineer viewing revision 1 searches for each phrase
- **THEN** only the second phrase matches the report and the result identifies revision 2
- **AND** opening the report result displays the matching revision without changing anyone else's selection

#### Scenario: Search committed observations
- **GIVEN** a hidden Shared note and Sam's Only me note contain the term, while Mei has only an unfinished draft on another page
- **WHEN** Sam and Mei search
- **THEN** both can find the Shared observation, only Sam can find the private observation, and the draft contributes no result

#### Scenario: Exclude content outside the approved reading surface
- **WHEN** a term occurs only in script, a discarded link destination, a source filename, an anchor identifier, an image's pixels or a pen stroke
- **THEN** it produces no result
- **AND** a visible link label, printed placeholder or table cell can match without executing markup or loading an external resource

### Requirement: Match literal substrings
Search SHALL trim surrounding query whitespace, ignore case and respect canonical Unicode equivalence. It SHALL match any contiguous substring within one logical text fragment, including one or two characters. Formatting runs and soft wraps SHALL preserve words. Explicit breaks, paragraphs, different items and table cells SHALL form boundaries. Blank input SHALL restore the permitted recent list.

#### Scenario: Find an internal sequence
- **WHEN** the reader types " oLpH " against "Dolphins", a formatted "Dolphin" and separate cells containing "Dol" and "phin"
- **THEN** the first two match and the separate cells do not

#### Scenario: Treat input as text
- **WHEN** the reader searches for "ph", a quote, a percent sign, an asterisk or equivalent composed and decomposed accented text
- **THEN** each query matches only the corresponding literal text under the same access rules

### Requirement: Return distinct pages with authorised context
Every result SHALL represent one page regardless of repeated matches or overlapping grants. Order SHALL be most recent reader-visible edit first, then stable page identity. Choose a bounded plain-text excerpt from a permitted match, preferring title, then typed note, then report. Apply access and audience rules before choosing matches, ranking, grouping, limiting or continuing the list.

#### Scenario: Avoid a private snippet and ordering leak
- **GIVEN** Sam's private note and a report cell match on one page, and two accessible pages have identical titles
- **WHEN** Sam updates that private note while Mei searches
- **THEN** Mei's match still cites the report with the same excerpt, position and visible edit time
- **AND** both pages remain distinguishable and each appears at most once

#### Scenario: Fill a page of results past denied matches
- **GIVEN** more than a batch of newer inaccessible matches and 23 authorised pages, several granted through two groups
- **WHEN** the reader requests the first 20 matches and continues without intervening changes
- **THEN** the reader gets 20 then 3 distinct pages in order with no skipped, duplicate or inaccessible entry

### Requirement: Reflect committed changes and access loss
New searches SHALL reflect each committed correction, annotation edit, deletion and grant change. A result set SHALL reflect one coherent authorised view. Continuations SHALL be bound to reader, access, query and visible state. A change that invalidates the view SHALL require a fresh search. Late replies for obsolete views SHALL be ignored.

#### Scenario: Revoke access during a search
- **WHEN** a reader loses access between batches, changes account or tries another reader's continuation
- **THEN** the old continuation returns no data and the editor discards obsolete rows
- **AND** opening a previously matched page still requires current access

#### Scenario: Correct the report while querying
- **WHEN** a new revision removes the only report match
- **THEN** readers see either the complete previous result before publication or the complete new result afterwards
- **AND** the page remains a single result if an eligible typed note still matches

### Requirement: Present rare matches within 200 milliseconds
For 50,000 distinct active pages accessible to the measured engineer, each rare case SHALL have a nearest-rank p95 strictly below 200 ms from final input event to presentation of the correct results. Include input delay, network, membership and access checks, search, rendering and presentation. Each case SHALL pass at least 100 measured trials with a warm disk-backed service and 50 ms client round trip. Any wrong, missing, extra or timed-out result SHALL fail the run.

#### Scenario: Find exactly four pages
- **GIVEN** about 500 eligible words per accessible page and known hits in a title, a repeated typed infix, an HTML cell and a Markdown paragraph on four distinct pages
- **AND** additional hits exist only on denied pages, in a colleague's Only me notes, removed content and superseded text
- **WHEN** the engineer types "Dolphin" in the built editor
- **THEN** exactly those four page identities, fields and authorised excerpts are presented in the expected order within the percentile target

#### Scenario: Find three pages after correction
- **WHEN** a correction removes the Markdown page's only match and the engineer searches separately for "Dolphin" and "olph"
- **THEN** both cases return exactly the three remaining pages in order and independently meet the same timing target
