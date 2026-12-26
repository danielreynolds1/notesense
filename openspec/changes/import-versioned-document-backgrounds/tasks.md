# Tasks

Paths and pnpm commands are relative to `web/`. Run OpenSpec commands at the worktree root. Use the [design](design.md) for the boundaries between source input, published backgrounds, displayed geometry and saved notes.

## 1. Define the document and placement model

- [x] 1.1 Extend the [page model](specs/page-layers/spec.md) with an ordered set of immutable document revisions, stable revision IDs, layout bounds, drawing records, asset references and source regions. Unit-test creation, append while viewing an older edition, unique identities, retained layers and unchanged white-page defaults.
- [x] 1.2 Add optional per-item attachment metadata and a pure [placement resolver](specs/annotation-anchors/spec.md) using the centre of the complete item bounds. Verify the two example centres move to (400, 500) and (600, 600), the outside label to (800, 200), and dimensions, ink points relative to each other and unbound positions stay fixed.
- [x] 1.3 Index usable regions by revision order. Test the direct 1-to-3 jump yielding Y = 500, consecutive missing targets, no earlier match, exact case, return of the key, independent pages and no drift over repeated switches. Assert only attached items without a current match are flagged, excluding genuinely unattached items.
- [x] 1.4 Implement canonical placement edits for attach, reassign, detach, movement, text resize and reflow. Unit-test preserved displayed positions, fractional and negative offsets, the 40-to-20 unit fallback example, no-op identity and atomic rejection of stale selections or invalid geometry.
- [x] 1.5 Document saved versus displayed coordinates and source revision order in the README. Verify its examples against the model fixtures and run `pnpm run test:unit` and `pnpm run lint`.

## 2. Read and validate local sources

- [x] 2.1 Add the local HTML and Markdown tree parsers, table extensions and browser font engine through pnpm. Check distributable font files and notices, update the manifest and lockfile, and verify `pnpm install --frozen-lockfile`, `pnpm peers check`, strict type checking and a Vite worker build.
- [x] 2.2 Define a cancellable import operation accepting bytes and format independently of the picker. Test UTF-8 decoding, supported extensions, invalid and empty content, size and depth limits, repeated attempts, cancellation and a worker failure with no page mutation.
- [x] 2.3 Convert [HTML worksheets](specs/document-backgrounds/spec.md) into typed blocks and safe inline values. Add a local fixture with a heading, known phrase, list, 40/60 table, coloured prompt, empty answer row, embedded diagram and Q2 cell. Test declared sizes, nested content, blank lines, dropped positioning and rejected ambiguous spans.
- [x] 2.4 Convert Markdown into the same block model. Test a lesson with the known phrase below a diagram, emphasis, a list, quotation, pipe table, link label, code and literal raw HTML. Verify the explicit marker grammar in both formats, including code, escapes, duplicates, orphaned markers and matching keys across formats.
- [x] 2.5 Validate embedded PNG and JPEG payloads before accepting a bounded static rendition. Browser-test dimensions, invalid Base64, mismatched signatures, animation, external and relative references, decode failure and total pixel limits. Verify fixed placeholders, alt text and diagnostics.
- [x] 2.6 Add hostile input fixtures and monitor requests from the start of parsing. Verify scripts, handlers, resource hints, forms, frames, SVG, redirect metadata, style rules and CSS URLs cannot affect controls, editor state, other pages or the network. Keep rich-text paste tests passing.
- [x] 2.7 Describe the supported source syntax, image rules, limits and warnings in the README. Parse the documented HTML and Markdown examples as fixtures and compare their target IDs and diagnostics with the expected results.

## 3. Produce and paint an immutable layout

- [x] 3.1 Implement the [fixed layout](design.md#3-freeze-a-scalable-layout-at-acceptance) with trusted fonts, measured line breaks, reusable glyph outlines and versioned drawing records. Verify known word positions, emphasis, list markers and line breaks. Test font substitution, unsupported glyphs and a cold reopen with different installed fonts.
- [x] 3.2 Measure columns and rows, honour empty answer areas and place images before recording final anchor rectangles. Test explicit and proportional widths, large diagrams, nested regions, invalid sizes, resource limits and positive area for a marked blank cell.
- [x] 3.3 Build one viewport-sized renderer for preview and editor with visible-region clipping and bounded asset caches. Browser-test rendering at fractional offsets, 125% and 800% zoom, different device scales and 320 CSS pixels. Verify no content reflow, giant document-sized bitmap or late image shift.
- [x] 3.4 Place the passive surface inside `PageViewport` below `LayerStack`. Test selection, pan, highlighting, erasure, reordering and hiding all layers over a worksheet. Verify the source never takes focus or pointer input, white margins accept notes and the protected Background row keeps its restrictions.
- [x] 3.5 Document layout guarantees and the distinction between a fixed revision and changed wording in a new revision. Compare the diagram, phrase and blank cell from the README fixtures in preview and page mounts of the same renderer.

## 4. Connect displayed geometry to editing and history

- [x] 4.1 Derive displayed note layers once per saved layer and selected revision. Connect painting, clipping, Fit, text and stroke hits, lasso, rectangle, erasing, overlays and transform previews. Test that only the displayed position hits, including off-screen moves, locked items and fallback geometry.
- [x] 4.2 Add [selection actions](specs/item-selection/spec.md) for attaching, reassigning and detaching finished notes. Test mixed selections, stale IDs, layer locks and hiding, no automatic attachment, one displacement for a mixed drag and independent positions after switching.
- [x] 4.3 Keep canonical item identity during [text editing](specs/page-text/spec.md) and commit changed geometry in the displayed frame. Test reopening, unchanged finish, wrapping, width handles, keyboard nudges, disposal during composition and a delayed paste after changing editions twice.
- [x] 4.4 Extend [history](specs/page-history/spec.md) with one content entry per changed attachment action. Test Undo and Redo from another revision, hidden and locked targets, recovery after erasure and deletion, and an existing Redo surviving preview, append, browsing and cancelled attachment.
- [x] 4.5 Document shared editing, independent movement, missing anchors and history in the README. Verify the examples against selection and history tests, including a word whose separate strokes spread apart when a cell widens.

## 5. Save complete editions and recover safely

- [x] 5.1 Add the [format 2 codec](specs/page-document/spec.md) for document pages, preserving format 1 for white pages and checking text and layout versions separately. Unit-test both round trips, hidden layers, multiple backgrounds, source bytes, images, fallback positions, unknown fields and unsupported versions.
- [x] 5.2 Add the page-owned background and image stores in an IndexedDB upgrade. Test a fresh database and a populated schema 1 database with two local saves, protected notes, preferences and Trash. Verify old keys, white geometry and catalogue reads survive, and blocked upgrades or a newer database leave records untouched.
- [x] 5.3 Extend incremental saves and consistent reads to resolve page-scoped records. Browser-test one atomic append, multiple queued appends, quota failure, a stale writer, an interrupted transaction, and retry after lost acknowledgement. Count writes to prove later strokes and layer toggles never rewrite source, layout or images.
- [x] 5.4 Connect imports and attachment changes to [autosave](specs/page-autosave/spec.md). Verify first save without notes, a newer edit while appending, unsaved work after a page switch, temporary storage failure and Retry. Check browsing and failed previews leave edit times and previous saves unchanged.
- [x] 5.5 Validate saved drawing data, assets, revision ordering and references before editing. Seed damaged and unknown records. Verify read-only access to independently validated notes on background loss, fixed image gaps, safe handling of an invalid binding, unchanged original bytes, and access to a healthy neighbour.
- [x] 5.6 Extend rollback, recovered copies, Edit a copy, Trash restoration and expiry. Test retaining published editions through a healthy rollback, copying a predecessor with only its own editions, and purging one expired page without breaking the copy or an unrelated page.
- [x] 5.7 Update storage, upgrade and recovery guidance in the README. Verify the documented rollback and missing-resource paths on isolated databases, including the older client's inability to open the upgraded database.

## 6. Expose imports, revision browsing and attachment controls

- [x] 6.1 Add [Import document and Import background revision](specs/page-library/spec.md) to their distinct destinations. Test preview, file and page identity, warnings, confirm once, Escape, duplicate names, invalid files, cancellation, replacement, owner loss and a late result after A to B to A. Confirm two new imports create independent pages.
- [x] 6.2 Add the revision chooser to editable and reader views. Test that switching keeps the camera and note history, settles confirmed text once and discards pending pointer, selection and picker actions. Verify a late release after switching back cannot affect notes.
- [x] 6.3 Extend view preferences and [navigation](specs/editor-viewport/spec.md). Test first positioning after layout, Find document on a long worksheet with all notes hidden, normal Fit and Reset, a stale revision preference, writer resumption and independent browsing in another tab.
- [x] 6.4 Add manual selection controls, temporary target highlights and the equivalent named list. Browser-test choosing nested targets by keyboard, touch and mouse, no eligible target, reassignment, detachment, cancellation, focus restoration and no persistent attachment mode.
- [x] 6.5 Show accessible counts and markers for missing matches on visible layers and allow users to locate them. Verify off-screen and locked notes, hidden answers, clearance on a compatible revision and concurrent save warnings against [editor presentation](specs/editor-presentation/spec.md).
- [x] 6.6 Exercise the new controls at 681/680, 521/520 and 320 by 700 CSS pixels. Check keyboard order, focus, announcements, usable canvas height, no horizontal page scrolling and all existing white-page controls. Document and follow the import, revise, annotate, hide and find workflow in the README.

## 7. Verify the integrated release

- [ ] 7.1 Extend the release sequence to import both representative files, circle the known phrase, type in the margin, attach items and revisit three editions. Run `pnpm run check`, `pnpm run build` and `pnpm run test:release`. Verify stable positions and independent edits after resizing and a full browser restart with the files removed and external network access disabled.
- [ ] 7.2 Exercise the built app with two tabs, blocked source requests and a damaged diagram. Verify no execution or resource access during preview, acceptance or reopen, correct reader and copy behaviour, usable protected notes and unchanged format 1 pages. Compare each result with [issue #4](https://github.com/danielreynolds1/notesense/issues/4).
- [ ] 7.3 Measure a long illustrated background with the existing dense stroke workload across import, revision switching, zoom, save and reopen. Run `pnpm run bench:ink`, `pnpm run bench:selection` and `pnpm run bench:editor-storage`. Record payload counts, responsiveness, memory and any browser or device coverage limits alongside the verification results.
- [ ] 7.4 Run `openspec validate import-versioned-document-backgrounds --strict` and `openspec validate --specs --strict` from the worktree root. Reconcile the tested behaviours with every delta and record any remaining limitations before declaring implementation complete.
