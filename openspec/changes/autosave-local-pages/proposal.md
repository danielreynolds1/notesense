# Proposal

## Why

Closing the tab currently erases every page edit. [Phase 5, issue #3](https://github.com/danielreynolds1/notesense/issues/3) lets someone take notes on two pages, leave knowing what was saved and come back to the same place with a hidden Answers layer intact.

## What Changes

- Open directly into the editor. Start with a blank page on first use and resume the last page, selected layer, centre and zoom on return. Use the title to open a flat, searchable list, create and rename pages, and switch between them.
- Save each finished change immediately in this browser. Combine further changes to that page while a write runs. Save hidden and distant items, visibility, locks and paint order alongside editable ink and rich text.
- Warn while text is unfinished. Finish accepted text on the original page when switching, cancel gestures and keep separate Undo and Redo histories in this tab until reload or replacement.
- Show progress and failures across pages. Let people switch even if saving fails, preserve unsaved work in memory and offer Retry. A saved page must never hide another page's warning.
- Give one tab editing rights per page. Let a second tab read the saved page or edit an independent copy.
- Keep one previous readable version locally. Preserve damaged or newer originals and keep other pages usable. Move deleted pages to Trash for 30 days.

## Capabilities

### New Capabilities

- `page-library` — Find and manage named pages, switch safely, open a read-only second tab, copy a page and restore it from Trash.
- `page-document` — Preserve a complete, versioned document, validate it before editing and recover a previous readable version.
- `page-autosave` — Save committed changes in order, handle interruptions and retain unsaved pages for retry.

### Modified Capabilities

- `editor-viewport` — Distinguish first use from returning to a saved page and restore each page's local view.
- `editor-presentation` — Replace the fixed session notice with accessible page controls, save status and warnings at desktop and phone widths.
- `page-history` — Keep each page's history through switches in the same tab and invalidate it when its document is replaced.
- `page-text` — Finish accepted text before switching pages and exclude unfinished input from saving.
- `page-layers` — Apply the initial empty stack to blank pages and preserve existing stacks on reopen and copy.

## Impact

The web app gains a page library and browser storage around the existing editor. This affects startup, the header, editor sessions, text and pointer handoff, browser and unit tests, benchmarks and the web README. The design uses native IndexedDB and the existing web toolchain. No account, external service or new runtime package is required.

Clearing site data can remove both local versions. This phase excludes file export and import, notebooks, server backup and synchronisation. The document leaves room for [backgrounds in Phase 6](https://github.com/danielreynolds1/notesense/issues/4) and [server revisions in Phase 7](https://github.com/danielreynolds1/notesense/issues/5).
