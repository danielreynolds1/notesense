# Tasks

Paths and pnpm commands are relative to `web/`. Run OpenSpec commands from the worktree root. Use the [design](design.md) for the storage boundaries and its examples as acceptance checks.

## 1. Define and validate the page document

- [x] 1.1 Add the [format 1 document](specs/page-document/spec.md) around the existing immutable page. Unit-test the JSON example in the design and assert that title, format version and page identity survive with no view, session, revision or history data.
- [x] 1.2 Encode final points and brushes and reconstruct stroke bounds through `createStroke`. Test dots, negative coordinates, fractional moves, highlighter opacity and a second round trip with no smoothing drift.
- [x] 1.3 Preserve text version, bounds and structured content. Validate raw fields before using `src/ui/text/schema.ts` at the adapter boundary. Extend the mixed fixture tests with numbering, formatting, breaks, hidden and distant items and unchanged paint order.
- [x] 1.4 Reject unsupported versions, unknown kinds or attributes, invalid brushes, nonfinite geometry, a page without note layers, duplicate identities and invalid names. Unit-test each rejection, including a hidden invalid item, and distinguish unsupported data from corruption.
- [x] 1.5 Replace the README's future saving notes with the document contract. Check the example against unit fixtures and verify the model and editor import boundaries with `pnpm run lint`.

## 2. Store complete revisions in IndexedDB

- [x] 2.1 Implement the catalogue, revisions, items, preferences and writer records with isolated database names for browser tests. Test fresh creation, reopening, listing without loading item payloads, blocked upgrades, version changes and refusal to reset a newer database.
- [x] 2.2 Add guarded create, read and incremental commit operations. Verify in Chromium that only creation inserts an absent ID, one new stroke writes one item, toggling visibility writes none and rebuilding a page reads one consistent revision.
- [x] 2.3 Retain the validated current and one previous version, reclaiming only unused records. Test three writes with shared items, a partial write aborted after changing records, a missing reference and independent recovery of a valid predecessor.
- [x] 2.4 Record the write identity and check expected revision, lifecycle and ownership in the same transaction. Test stale and duplicate attempts, deletion followed by recreation attempts and a lost acknowledgement without rotating the recovery slot twice.
- [x] 2.5 Add a dense-page measurement alongside `tests/benchmark/workload.ts`. Use a test origin with storage access since the current renderer harness starts with a blank document. Compare full snapshots with changed records for drawing, visibility, erasure and reopen. Report item writes, median and p95 time to start and complete, input responsiveness and correctness. Document and run the reproducible benchmark command.

## 3. Coordinate one writer per page

- [x] 3.1 Use Web Locks where supported and a shared writer record to acquire per-page rights for the [editing tab](specs/page-library/spec.md) and release inactive clean pages. Use two same-origin tabs in one Playwright browser context to test simultaneous claims, different pages, owner closure and explicit reopening against the latest revision.
- [x] 3.2 Implement lease renewal and the fallback for local HTTP without Web Locks. Use a controlled clock to test competing access methods, renewal, expiry, stale release, suspended-tab resumption and rejection of an old owner's writes after another tab takes over.
- [x] 3.3 Require current ownership at the storage boundary for all source mutations. Verify denied and stale writes leave both saved revisions and preferences untouched. Test that copying rereads the latest saved revision under a new page ID with independent records.
- [x] 3.4 Document ownership and local HTTP behaviour in the README. Check the two-tab access sequence against the storage tests and verify the separate page remains writable.

## 4. Save edits and preserve sessions across switches

- [x] 4.1 Introduce a tab coordinator around the existing editor reducer with injectable storage, time and IDs. Keep side effects outside render and reduction. Test Strict Mode startup, initial hydration without a write and the existing isolated editor fixture.
- [x] 4.2 Start [autosave](specs/page-autosave/spec.md) on document or title changes, including layer locks, visibility and successful replay. Unit-test immediate submission and zero saves for selection, navigation, cancelled input, unchanged text or blocked Undo.
- [x] 4.3 Keep one write and the latest pending state per page. Drive the design's edits 8 through 10 with controlled completions. Assert that old, repeated and failed completions cannot acknowledge newer edits, switch pages or change B's status.
- [x] 4.4 Keep failed pages and later edits in memory. Test switching away and back, Retry after quota failure, reconnection without replacing stored pages and preserving edits as a copy when the original has changed.
- [x] 4.5 Keep each immutable page with its [Undo and Redo stacks](specs/page-history/spec.md). Test independent histories, exact item replay, deletion recovery after a failed save, title changes and invalidation on replacement, external Trash and restore with unchanged content, or reload.
- [x] 4.6 Finish [accepted text](specs/page-text/spec.md) on the original page before switching. Cancel gestures and guard late callbacks by activation. Extend text focus and interruption tests for composition, late paste, blank drafts, erasure, resize, stale confirmation and a rapid A to B to A switch.
- [x] 4.7 Store and validate [view preferences](specs/editor-viewport/spec.md) independently. Test Fit zoom, resizing, hidden or locked selections, stale layer IDs and a delayed preference write after a more recent open. Verify no document or recovery revision changes.
- [x] 4.8 Update the README's state and history sections. Check the documented switch and Undo example against the session tests and run `pnpm run test:unit`.

## 5. Connect the library and save feedback to the editor

- [x] 5.1 Replace unconditional page creation in `src/main.tsx` with safe opening and resumption. Browser-test first use, an untouched automatic blank, explicit empty creation, a missing last page, unavailable storage and a late read that must leave newer work alone.
- [x] 5.2 Replace the fixed heading in `src/ui/Editor.tsx` with the searchable title control. Test create, trimmed rename, cancellation, duplicate titles and edit times, case-insensitive filtering, ordering and navigating results by ID.
- [x] 5.3 Bind page switching and read-only access to the coordinator. Test switching without waiting for a save, opening a second tab and editing a copy with the [original layer stack](specs/page-layers/spec.md) intact. Test keyboard, pointer, replay, layer actions and stale callbacks against a read-only page. Confirm only navigation and independent copy creation remain available on that page.
- [x] 5.4 Replace Session only with the [save and access states](specs/editor-presentation/spec.md). Test unfinished text, current and background failures, pending saves, preference-only errors, Retry, a read-only page and the local storage explanation. Verify the visible and accessible status together.
- [x] 5.5 Handle visibility changes and conditionally request departure warnings. Test that an open box stays unfinished, no duplicate save starts, unsaved A triggers a warning on saved B and the listener clears when all work is safe.
- [x] 5.6 Update `tests/browser/editor.test.tsx` for keyboard focus, Escape, touch, long titles and announcements. Verify the existing 681/680 and 376/375 pixel transitions and the 320 by 700 layout with a background warning and more than 200 pixels of canvas.
- [x] 5.7 Update the README opening instructions, controls and limitations. Follow the documented two-page walkthrough, waiting for Saved locally and checking the remembered page and view after reload.

## 6. Restore a version and manage Trash

- [x] 6.1 Display the prior save time and restore the previous version as a new revision only after confirmation on a clean, owned page. Test cancel, rollback, recovery of the displaced version, failure during restoration and fresh history for the restored page only.
- [x] 6.2 Isolate unreadable pages and offer recovery of a valid predecessor as a new page. Seed unsupported and damaged data alongside a healthy page. Verify unchanged original records, access to the healthy page and useful feedback with no readable predecessor.
- [x] 6.3 Add named Move to Trash confirmation and restoration. Test Cancel focus, duplicate titles, unsaved work, obsolete confirmation, restoration under the same ID, next-page selection and the last page returning to a blank editor.
- [x] 6.4 Expire entries individually after 30 days. Test just before and at expiry, startup after a long absence, a failed cleanup and retry, a delayed purge after restoration and repeat deletion. Check both revisions and associated records are removed only for expired pages.
- [x] 6.5 Document Retry, temporary pages, previous-version recovery, Trash and the risk of losing both local versions. Verify the instructions with a failed save and a restored page. Check that no file transfer or server backup is promised.

## 7. Verify the integrated release

- [x] 7.1 Run `pnpm run check` and `pnpm run build`. Exercise the built app on a stable origin with two tabs, a full close and reopen in the same browser profile and the mixed-page sequence from the design. Verify Fit, editability after unlocking and isolation of both pages.
- [ ] 7.2 Repeat the dense-page measurement with the integrated editor. Run `pnpm run bench:ink` and `pnpm run bench:selection`. Check that autosave preserves input and rendering correctness, and record browser, hardware, timing, memory and any remaining limitations.
- [ ] 7.3 Run `openspec validate autosave-local-pages --strict` and review the results against [issue #3](https://github.com/danielreynolds1/notesense/issues/3). Record integration results, including interrupted writes, a stale tab and a newer document, without counting simulations as physical-device checks.
