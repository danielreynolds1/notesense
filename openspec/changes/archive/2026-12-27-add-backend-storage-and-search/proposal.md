# Proposal

## Why

NoteSense saves pages in one browser and searches only their titles. [Phase 7, issue #5](https://github.com/danielreynolds1/notesense/issues/5) should let someone continue a worksheet on another device and find the few pages mentioning “Dolphin” in a library of 50,000 without opening each page.

## What Changes

- Keep writing locally without an account. Offer a private account library and an explicit way to copy chosen local pages into it. Explain which notes, original files and diagrams will be uploaded.
- Save immediately in the browser, including enough information to resume interrupted sync after a restart. Show local save status separately from server acknowledgement. Preserve both versions when two devices edit the same page or an edit crosses a deletion.
- Exchange changed content and reuse unchanged drawings, layouts and images. Keep every approved edition available to reopen. Retain the 30-day Trash window and prevent a stale device from recreating an expired page.
- Search online by case-insensitive substring across page titles, committed typed notes and readable text in the latest imported HTML or Markdown edition. Return each matching page once, with context. An older edition selected on one device never changes the search set. Offline and browser-only search remain local and title-only.
- Require a p95 below 200 ms from the final input to the painted results for a rare query over 50,000 active pages in one account. Count input delay, network, backend work and rendering. Verify the exact three or four expected page IDs, including matches inside words.

A page remains the unit of storage and search. Shared editing, notebook hierarchies, handwriting or image recognition, searching historical editions and changes to layer visibility are outside this change.

## Capabilities

### New Capabilities

- `remote-pages` covers private account access, durable page revisions, assets, recovery and retention.
- `page-sync` covers connecting pages, offline work, cross-device updates, retries, conflicts and deletion.
- `page-search` defines eligible text, consistent indexing, distinct results and the end-to-end performance test.

### Modified Capabilities

- `page-library` extends the flat page list with scoped online results, local fallback and account Trash behaviour.
- `page-autosave` makes pending account changes durable in the same local save as their content.
- `page-history` ends a page's editing history when a newer server version replaces it.
- `document-backgrounds` clarifies how approved documents travel between devices while imported material stays passive.
- `editor-presentation` distinguishes local and remote status and makes search, sign-in and recovery usable by keyboard, pointer and touch.

## Impact

Add a same-origin TypeScript service, a configured identity provider, persistent SQLite storage with full-text search, and backup and restore procedures. Extend the [web library](../../../../web/src/library/library.ts), [local storage](../../../../web/src/storage/local.ts), [page panel](../../../../web/src/ui/pages/PagePanel.tsx), document import, app startup and test harnesses. Keep the existing browser-only database and document formats readable. Account data uses separate local storage. The server can read enrolled page content to index it.

The exploration measured in-memory lookups. Release evidence must come from the built editor, a real service and a disk-backed library under the conditions in the [design](design.md).
