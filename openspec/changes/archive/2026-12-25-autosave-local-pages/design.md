# Design

## Context

See [the user outcome](proposal.md#why). Paths below are relative to `web/`. Today `src/main.tsx` creates one page, `Editor` owns one reducer and `initialiseEditor` selects the top layer at the origin. The model already separates immutable page data from the editor session. The projected layers omit hidden and distant items. Undo entries omit locks and visibility, and replay checks item identity by reference.

## Goals / Non-Goals

**Goals**

- Give each page an independent lifetime for its edits, history, view and outstanding writes. Keep a single mounted editor.
- Make each readable revision a complete document while limiting work per edit on ink-heavy pages.
- Recover safely from partial failures without loading every page to show a list.

**Non-goals**

Keep camera preferences, Undo stacks, live ProseMirror objects, pointer samples and save coordination outside the portable page format. This design introduces no account, background importer, file transfer, multi-user merge protocol or service worker.

## Decisions

### 1. Put the library above the editor

Add a tab-level coordinator at the application boundary. Pass it a storage adapter, clock and ID source. Use the existing reducer for page actions, keep browser I/O out of the model and reducer, and let isolated editor tests and renderer benchmarks use their existing in-memory entry point. Build one coordinator for the tab outside React render. Repeated Strict Mode setup must never create a second page or register duplicate writes.

```text
Title and page list --> tab coordinator --> active editor
                              |                  |
                              |   finished page  |
                              +<-----------------+
                              |
                       session by page ID
                       |               |
                 view preferences   save queue
                       |               |
                       +--> IndexedDB <-+
```

The [library](specs/page-library/spec.md) reads a small catalogue first. Opening, empty, inaccessible and unreadable are different outcomes. Never save a placeholder over a slow or failed read. For a confirmed empty library or after the last removal, offer a blank Untitled page with fresh IDs. Save this automatic blank on its first document change, including a rename. An explicit New page creates and saves a named or untitled blank immediately. This avoids accumulating empty pages on every visit.

Use a searchable panel from the title. Sort active pages by last edit, newest first, with stable ID as a tie-breaker. Trim names, reject empty input and allow duplicate titles. Show the last edit time and, for duplicate titles, enough of the ID suffix to distinguish them. Record the time of the edit so a delayed retry cannot move an old page ahead of more recent work. Merge pending titles and memory-only pages by ID. Opening, searching and panning never reorder by edit time. The [presentation delta](specs/editor-presentation/spec.md) covers focus, status and compact screens.

For each page retain its immutable page object and both history stacks together in memory. Reopening an unchanged page by deserialising a fresh copy would break `replayItems` reference checks. Reuse the session after checking both the saved revision and lifecycle generation. A page trashed and restored elsewhere can have unchanged content but a new generation. A new external revision replaces a clean session and clears only that history. Reload, Trash, restoration and copies start fresh histories. A dirty session always retains its own snapshot until safely saved or explicitly resolved.

On a switch, finish accepted text through the existing text adapter before changing IDs. Apply the finish to the outgoing reducer, cancel pointer and drag previews, then unmount its controls. Tag callbacks with the page and activation identity. A late read, paste, release or dialog response from an older visit cannot act on the new visit, even after A to B to A. Persist the outgoing view independently and activate B without waiting for A's save. See [text](specs/page-text/spec.md) and [history](specs/page-history/spec.md).

### 2. Separate the document, preferences and storage metadata

Use a versioned envelope around the existing `Page` shape. A document holds `formatVersion`, `title` and `page`. The document codec projects strokes to their final points and brush. Recreate painted bounds with `createStroke` without applying smoothing again. Compare derived edges with floating-point tolerance after fractional moves. Preserve text bounds, layout version and structured runs exactly. Continue to use page coordinates and back-to-front arrays for both layers and items.

This complete white-page example is suitable for a round-trip test.

```json
{
  "formatVersion": 1,
  "title": "Algebra",
  "page": {
    "id": "p1",
    "background": { "kind": "white" },
    "layers": [
      {
        "id": "n", "name": "Notes", "visible": true, "locked": false,
        "items": [{
          "kind": "stroke", "id": "s",
          "brush": { "tool": "pen", "colour": "#232333", "width": 4, "opacity": 1 },
          "points": [{ "x": -60.25, "y": -10 }, { "x": 60, "y": 10 }]
        }]
      },
      {
        "id": "a", "name": "Answers", "visible": false, "locked": true,
        "items": [{
          "kind": "text", "id": "t", "version": 1,
          "bounds": { "left": 4500, "top": -1000, "right": 4680, "bottom": -977.609375 },
          "doc": { "type": "doc", "content": [{
            "type": "paragraph", "attrs": { "align": "left" },
            "content": [{ "type": "text", "text": "42", "marks": [{ "type": "bold" }] }]
          }] }
        }]
      }
    ]
  }
}
```

- Reopen `p1` with Notes selected at 125%. Encoding the unchanged page reproduces the document. Fit initially sees only the stroke with horizontal extent -62.25 to 62. Showing Answers includes the whole box. Unlocking makes the same bold text editable.
- For a richer case use `tests/fixtures/mixed.ts`. Move Answers above Draft, hide Answers, select Notes and pan until nothing is rendered. Save, visit a second page, reload and reopen. Show Answers and Fit centres on (40, 45). The label precedes its highlight. Showing Draft adds the box at (4500, -1000). All four item IDs survive.
- A future background variant can carry source, layout and asset references under `background` with a compatible reader. Version 1 accepts white only. Two local revisions of `p1` can both use format 1. A future server acknowledgement belongs beside local revision metadata and leaves the encoded document unchanged.

Check the [document contract](specs/page-document/spec.md) before mounting or writing. Validate the version first, unique IDs within their owning collections, names, order, required fields, finite geometry, nonempty paths, brush values and text layout. Validate raw rich text fields before schema conversion. `readDocument` rejects unknown nodes but can drop unknown attributes. Reject lossy decoding, including unknown kinds, marks and layout versions. Keep the existing text schema behind an adapter so the model never imports UI code.

Store the last opened editable page ID and each page's `selectedLayerId`, centre and zoom separately. Update the last-page ID only when an editable page becomes active. Serialise these updates in activation order. A background save, retry or view flush must never select a page. Coalesce continuous movement and flush the latest view on switch or hide before releasing edit rights. Ignore expired view updates from a former owner. Use the live viewport size, allow Fit zoom values between or beyond button levels, and keep hidden or locked selections protected. See [viewport defaults](specs/editor-viewport/spec.md). Preference writes never advance the document revision or consume the recovery slot.

### 3. Write changed items and commit a complete revision

Use native IndexedDB. The existing `densePage()` fixture has 3,025 strokes and 60,075 points. In Node 26 the unmodified in-memory page serialised to about 3.29 MiB of JSON. Even omitting derived stroke bounds, two such pages exceeded the [5 MiB localStorage allowance](https://developer.mozilla.org/en-US/docs/Web/API/Storage_API/Storage_quotas_and_eviction_criteria#web_storage). The main layer holds almost the entire payload. Rewriting that layer on each stroke has much the same cost as replacing the whole page. These measurements cover JSON size only. Measure [cloning and transaction costs](https://web.dev/articles/indexeddb-best-practices-app-state) in Chromium.

| IndexedDB store | Key and responsibility |
| --- | --- |
| Catalogue | Page ID. Display title, last content edit time, active or trashed state, deletion time, lifecycle generation and references to the current and previous revision |
| Revisions | Page ID and local revision. Write identity, save time, immutable envelope, ordered layer metadata and ordered item references within each layer |
| Items | Page ID, layer ID, item ID and revision first written. Immutable stroke or box payload |
| Preferences | Last opened page and per-page camera and layer selection |
| Writers | Page ID. Current ownership token, access method and lease expiry |

A revision describes the whole logical page. Resolve all references in one consistent read. Compare the next immutable page with the last acknowledged one, reusing unchanged item references. A visibility change writes zero stroke payloads. A new stroke writes one new payload plus the ordered references and catalogue update. Diff from the last successful revision even after several queued edits. An action log would need to replay every historical command and retain old editor semantics.

Prepare changes before starting the [atomic transaction](https://www.w3.org/TR/IndexedDB-3/#transaction-lifetime). Inside one read/write transaction verify ownership, active state, lifecycle generation and expected current revision. Insert only through a create operation with a fresh ID, including the first change to an automatic blank. An update of a missing page must fail. Write new records, advance the current reference, retain its validated predecessor and remove records unreachable from both retained revisions. Never overwrite shared payloads. A failed check or request aborts the whole transaction. Verify every reference belongs to its page and layer. For Trash and restore check the expected source state and generation instead of requiring an active page for both. Keep preferences outside the content transaction.

### 4. Track acknowledgement per page

Follow [autosave](specs/page-autosave/spec.md). Observe accepted page and title changes outside the pure reducer. Opening an existing page establishes a clean baseline. Neither history depth nor the visible items can identify a save. Visibility, locking and successful Undo or Redo change the page even when they add no history step.

Each page has an edit counter, last acknowledged counter, at most one active write and the newest desired snapshot. Start on the first committed change with zero intentional delay. A later edit replaces the queued snapshot, preserving all net changes. Correlate completion with page ID, session, write identity and captured counter. Wait for the [transaction complete event](https://developer.mozilla.org/en-US/docs/Web/API/IDBTransaction/complete_event) before acknowledging a live write. Immediately start the next one if needed. After an abort, pause automatic retries, retain the newest state including later edits, and expose Retry.

| Event | Durable page A | Tab feedback |
| --- | --- | --- |
| Edit 8 starts from local revision 7 | 7 | Saving A |
| Edits 9 and 10 arrive, then B opens | 7 | B has its own status. A is pending |
| Edit 8 commits | 8 | A is still pending. Save the state at edit 10 against revision 8 |
| That write fails | 8 with 7 recoverable | A remains in memory at edit 10. Warn on B as well |
| Retry succeeds | 9 with 8 recoverable | A is saved through edit 10. B is untouched |

During text input show **Finish text to save** even if the last committed state is saved. Maintain a separate count of pages still saving or at risk. An active text warning, failure on A and success on B can coexist. Use a labelled status control with a polite live region and surface the affected titles, reasons and actions in the list. A background transition alone never finishes a box. On hide, start any eligible queued saves without duplicating an active write. Register a [best-effort close warning](https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeunload_event) only for unfinished or unsaved work across the tab. Never rely on a final asynchronous write at close.

### 5. Grant editing rights to one tab

Request an exclusive [Web Lock](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request) per page with `ifAvailable` where supported. Distinguish a busy lock from an unavailable API. A busy lock always means read-only. Hold the lock for the active page and every background page with pending or failed edits. Release when inactive and clean.

The editor also runs on local HTTP, where [Web Locks can be unavailable](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API). Coordinate both paths through a writer record in IndexedDB. Read the latest catalogue entry and claim a fresh token atomically before enabling edits. A Web Lock holder can replace a stale token issued under the same lock. If either side lacks Web Locks, require a release or expiry before takeover. Start with a 30-second lease renewed every 10 seconds. Renew and release only with the matching token.

Recheck rights on resume, before enabling input and in each mutation, including rename, recovery and Trash. A suspended owner that loses its token must stop editing and retain outstanding work to save as a new page. A reader can navigate independently. Edit a copy reads the latest complete saved revision and creates a new ID, independent records and empty history. Reopening a clean page rechecks ownership and revision. Notifications can refresh the list, but correctness does not depend on message delivery.

### 6. Recover and retire pages deliberately

- **Unavailable storage.** Keep the editor usable with fresh in-memory pages, a persistent warning and Retry. Reconnect by merging the catalogue by ID, leaving memory-only work in place. An existing page that cannot obtain write access stays protected. A failed write retains its owner's copy. On retry check the saved revision again. Resolve an unknown outcome by reading back the attempted revision and its write identity before resubmitting it.
- **Previous version.** For a healthy page, show the prior save time and confirm restoring it as a new revision, retaining the former current version as the single predecessor. Require a clean page and current ownership. For damaged or unsupported data preserve the source untouched. If the predecessor validates, offer it as a separately named recovered copy with a fresh ID. If neither reads, explain the failure and leave other pages accessible. Never automatically substitute an empty page under the same ID.
- **Trash.** Confirm by title and distinguishing detail. Require a successful save first so removal never strands unsaved edits. Change lifecycle state and generation atomically while retaining the saved versions. Deactivate the session only after commit. If the removed page was active, open the most recently edited readable page or fall back to a new blank. Restore the same ID before expiry. Expire each page 720 hours after its own deletion. Check on startup, when returning to the app, while open at the deadline and on every restore. Hide expired entries immediately and purge their records on the next available transaction, rechecking deletion generation and deadline. A failed cleanup is safe to retry. A stale update cannot recreate a removed ID.

## Risks / Trade-offs

- [Browser data loss] -> Explain that the browser profile and site hold both versions. Private browsing, eviction or clearing site data can remove both. A shared damaged item could affect both versions. Retry cannot recover memory after a closed tab.
- [Resource use] -> Keep histories in memory only and use structural sharing. Read catalogue rows without hydrating pages. Measure long editing sessions, switching and saved revision sizes on the dense fixture. Include a quota failure without deleting the previous good version.
- [Slow or blocked storage] -> Offer an explicit temporary page while storage is unavailable. Keep an earlier request from taking focus after a later selection. Report a failed preference save separately so people know their place might be lost even when content is safe.
- [Suspension or competing tabs] -> Use the ownership and revision checks together. Exercise crashes, expired leases, delayed events and stale writes after deletion in independent tabs on the same origin.

## Migration Plan

1. The current release has no persisted pages. Create the initial database stores on first open. Keep IndexedDB schema version, document format, text layout version and local revision independent. New documents start at format 1.
2. For future upgrades, change stores in the database upgrade transaction. Close old connections on version change, keep unsaved work visible and explain blocked upgrades. A client encountering a newer database must leave it intact. Migrate known older document formats only through validated, failure-safe writes retaining the preceding readable copy.
3. Ship the static build after the round trips, fault tests and measurements in [tasks](tasks.md). For rollback, leave IndexedDB untouched and warn that the earlier in-memory editor cannot open or save these pages. Restoring the compatible build makes the records accessible again.
