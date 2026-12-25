# Proposal

## Why

A student who circles a phrase and writes in the margin should find both marks aligned after resizing or reopening the worksheet, as described in [Phase 6, issue #4](https://github.com/danielreynolds1/notesense/issues/4). Students also need to fill in empty answer cells, hide their answers to read the original and carry the same notes between editions of a lesson.

## What Changes

- Import a local HTML or Markdown file as a page ready for annotation. Preview the result and explain omissions before creating the page. Keep **New page** for an empty white page.
- Preserve ordinary text flow, table columns, empty answer cells, supported inline formatting and embedded Base64 images. Use OneNote HTML as a reference for the subset. Prevent imported material from running code, making requests or interacting with the editor.
- Save the approved layout once as scalable content on the unbounded white surface. All note layers sit above it. Keep Fit for visible notes and Reset for the origin. Add **Find document** to return to the top at a scale that fits the width.
- Let the user explicitly append an immutable background revision to the same page and switch between revisions. One set of editable notes belongs to the page. Changes to an answer apply across revisions.
- Let users select finished strokes and text boxes and attach them to an anchor declared by the source. Each item follows its own proportional position as the anchor moves or resizes. Its dimensions stay unchanged. Unattached items stay in page coordinates.
- When an anchor is absent, keep affected notes visible where the most recent preceding compatible revision places them and show a warning. Retain the association for revisions where the anchor exists.
- Preserve background revisions, assets and attachments across local saves, copies and recovery. Keep existing white pages and their coordinates intact.
- **BREAKING** Upgrade local storage to IndexedDB schema 2. Builds pinned to schema 1 can no longer open the upgraded library, including white pages. Rolling back requires a build that understands schema 2.

## Capabilities

### New Capabilities

- `document-backgrounds` defines the supported file content, import preview, safe rendering, immutable layout and revision selection.
- `annotation-anchors` defines source identities, independent item placement, shared edits and missing-anchor behaviour across revisions.

### Modified Capabilities

- `page-library` adds explicit document creation and revision import, with page ownership, copying and Trash rules.
- `page-layers` extends the protected white background to display a document below every note layer.
- `editor-viewport` adds Find document, uses displayed positions for Fit and remembers the selected background revision locally.
- `item-selection` adds manual attachment, reassignment and detachment on the selected editable layer.
- `page-text` finishes an open box against the correct layout before changing revisions.
- `page-history` records attachment edits and keeps revision navigation separate from note history.
- `page-document` preserves all published layouts and item associations in a versioned document and protects incomplete originals.
- `page-autosave` saves each import and its assets together and distinguishes content edits from revision browsing.
- `editor-presentation` exposes accessible import, revision, attachment and warning controls at desktop and phone widths.

## Impact

The React editor, geometry and input paths, local page library, IndexedDB schema, validation, tests and web documentation change. The importer needs local parsers and font resources. The existing rich-text paste and blank-page workflows remain available. White pages keep document format 1. Imported pages use format 2.

The file picker is the first input to a reusable importer. Automated ETL, Microsoft Graph access, paste as a document, remote assets, freely positioned HTML blocks, a template library, interactive content, a separate reading mode, copying source text and [Phase 7 synchronisation](https://github.com/danielreynolds1/notesense/issues/5) are outside this change.
