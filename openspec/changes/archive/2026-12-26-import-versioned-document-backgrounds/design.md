# Design

## Context

See [why this matters](proposal.md#why). Paths below are relative to `web/`. The [page model](../../../../web/src/model/page.ts) separates a white background from an ordered layer stack. [PageViewport](../../../../web/src/ui/viewport/PageViewport.tsx) supplies the white plane. [LayerStack](../../../../web/src/ui/viewport/LayerStack.tsx) interleaves SVG strokes with HTML labels. The current [clipboard filter](../../../../web/src/ui/text/clipboard.ts) intentionally removes images and table structure, and a blank text draft disappears. A worksheet needs to preserve both diagrams and empty cells.

The [document reader](../../../../web/src/storage/document.ts) accepts only format 1 and white. The [save path](../../../../web/src/storage/pages.ts) writes an envelope per save and reuses immutable item payloads. [History replay](../../../../web/src/model/itemChanges.ts) and [text completion](../../../../web/src/editor/text.ts) check object identity. Replacing notes when browsing editions would invalidate those checks and turn navigation into an edit.

## Goals / Non-Goals

**Goals**

- Use one approved layout for preview and every subsequent view of a revision. The same phrase must occupy the same region even if the local fonts change.
- Derive one position for each note in the current revision and use it everywhere the editor paints, picks, edits or measures the note.
- Keep the work of a pen save independent of the size of the worksheet's images and source.

**Non-goals**

Avoid a general web browser, a second rich-text editor, a shared worksheet catalogue and automatic content matching. Keep the importer independent of the file chooser so a later ETL process can supply the same input. This change adds no ETL service, account, Graph connection, cross-device transport or offline installation workflow.

## Decisions

The proposed defaults for review are the source marker syntax and image formats in section 2, the layout dimensions in section 3, the item centre and fallback before the first matching revision in section 4, and the recovery behaviour in section 6. The numerical import limits are starting values for the representative files.

### 1. Confirm a file against an explicit destination

Use the [page list](specs/page-library/spec.md) for **Import document** and a named action on the current editable document page for **Import background revision**. Keep **New page** immediate. A new import gets a fresh page ID, fresh layer ID and a suggested title from the HTML title, first heading or file stem, falling back to Untitled. An append keeps the existing title even if the file name changes. Identical names never establish identity.

```text
Local file --> source bytes and format --> typed content and warnings
                                                   |
                                  assets and fonts ready
                                                   |
                                                   v
                                fixed layout + anchor regions
                                                   |
                                             inspect preview
                                                   |
                       +---------------------------+-----------------+
                       |                                             |
                 create new page                          append to this page
                       |                                             |
                       +--------------> local save queue <-----------+
```

Give each attempt a token tied to the destination, page activation and visible revision. Hold the preview outside the document. Make the preview and the eventual canvas consume the same immutable result. Confirm once, checking the token, destination, permission to edit, page lifecycle and unchanged background list. A completed ordinary save during preview need not invalidate it. Cancellation, another file, a new activation (including A to B to A), replacement, loss of rights or disposal invalidates outstanding work. Discard stale results and release temporary resources. File selection by itself creates no page, lock or save.

Use the library's existing new-page and session commit paths. Append to the end even when viewing the first edition. A revision ID is generated once and survives retries. Display the new edition and label entries by import order and file name. Keep recovery dates and the revision chooser distinct. Appending is an explicit document edit outside note Undo. Choosing an edition is navigation. A revision per page in the library would split the student's shared notes.

### 2. Convert untrusted input into a small set of values

Use separate source readers and one typed block model. Keep browser adapters outside `model/` and `editor/`. Bundle dependencies locally with pnpm and load the import tools on demand. Use a cancellable worker for parsing, validation and layout. It receives only selected bytes, the format and trusted layout resources. Worker separation keeps the UI responsive. The security boundary is the absence of any route from input to executable markup, external resources or storage operations.

- Parse UTF-8 `.html` and `.htm` with [parse5](https://parse5.js.org/functions/parse5.parse.html) into data. Do not use a browser document even as a staging area. [MDN notes that detached HTML can initiate resource loads](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString#description). Traverse only approved nodes and attributes. Treat metadata and diagnostics as plain text.
- Parse `.md` and `.markdown` with [mdast-util-from-markdown](https://github.com/syntax-tree/mdast-util-from-markdown) and the [GFM table syntax and tree extensions](https://github.com/syntax-tree/mdast-util-gfm-table). Support the [lesson subset](specs/document-backgrounds/spec.md). Render raw HTML nodes literally and report them. Keep code literal. Retain link labels and discard destinations.
- Recognise a Markdown marker line such as `{#Q2}` at a block boundary outside code and raw HTML. Consume it only as a source annotation for the immediately following heading, paragraph, list, quote, table or image block. Use a block extension before ordinary paragraph collection so a following text line can start the marked paragraph. A blank line or end of input without a target produces an orphan warning. Ignore escaped markers. This is a NoteSense convention.
- For HTML accept `data-id` on a supported flow block, list item, image, table, row or cell. Treat it as an opaque case-sensitive key scoped to the page. Discard empty or whitespace-only values. Match exact values with no case folding. Count all declarations before publishing targets. Reject every target involved in a duplicate and warn about it, invalid regions and unsupported placements. Never turn a key into a DOM ID, selector, object property lookup or URL.

[OneNote's table and style reference](https://learn.microsoft.com/en-us/graph/onenote-input-output-html#tables) informs the file subset. Embedded Base64 images are a local input convention. [Graph's transport for images](https://learn.microsoft.com/en-us/graph/onenote-images-files#adding-images) is outside the importer.

| Input | Conversion for layout |
| --- | --- |
| Headings 1 to 6, paragraphs, divisions, breaks, preformatted blocks and lists | Preserve order, nesting, start numbers, hard breaks and meaningful whitespace. Keep bold, italic, underline, strike, subscript and superscript. |
| Tables, sections, rows, headers and cells | Keep rectangular structure, empty cells, borders and fills. Resolve positive pixel and percent widths against the containing width. Honour explicit minimum answer heights and blank lines. Recurse for ordinary nested tables within the depth budget. |
| Inline style, width, height, border and colour attributes | Parse known properties into numbers, solid colours and enumerated values. Support px and pt sizes, emphasis, alignment, named font mappings and cell sizing. Reject unknown units, dynamic expressions, URL values and positioned layouts. Never forward a style string. |
| Unrepresentable content | Warn and retain readable flow text where safe. Flag positioned blocks and font substitutions. Refuse ambiguous merged cells when the grid cannot be kept. Drop scripts, handlers, global style, external links to resources, refresh, base, frames, forms, objects, SVG and foreign content. |

Apply the same checks to both image syntaxes. Accept strict Base64 PNG and JPEG data only. Check byte counts, signature, declared type and dimensions before decoding. Reject animation and mismatched content. Decode approved bytes locally, for example using the [Blob input to createImageBitmap](https://developer.mozilla.org/en-US/docs/Web/API/Window/createImageBitmap), and store a verified static rendition at its intrinsic resolution. Never pass an input URL to an image element. Resolve the final image rectangle from valid declared dimensions and intrinsic ratio. For an omitted image preserve explicit dimensions, filling any unknown dimension from a 160 by 96 page-unit placeholder and constraining it to the available width. Draw a marker and available alt text inside it. No retry on the network.

Proposed initial guardrails are 16 MiB of source, 50,000 structural nodes, depth 64, 200,000 laid-out glyphs, 16 million pixels per image and 32 million decoded pixels in total. Bound numeric sizes, table expansion, drawing commands, elapsed work and warning output too. Fail closed with an actionable reason for invalid encoding, unrepresentable structure, excessive work or empty results. Test boundaries and tune documented limits against the example files. No external CSS, fonts or scripts load even in the preview. The existing clipboard policy remains local to editable notes.

### 3. Freeze a scalable layout at acceptance

Treat the approved layout as the authority. A fixed-width live HTML document can still rewrap when font metrics change. A full-sheet bitmap would retain position at the expense of high-zoom text and storage. Choose versioned drawing instructions with vector glyphs, rules, fills and positioned raster illustrations. Limit the types of commands sent to the renderer and validate their numeric arguments and local references again on load. Persist no executable HTML, CSS, SVG markup or browser handles in that drawing data.

1. Lay out in page units at a stable top edge (Y = 0) centred on X = 0. Start with 800 units of content width and 32 units of internal padding per side. Allow a larger explicit table or image within documented bounds to widen the layout before approval. Use a consistent 100% scale of one page unit per CSS pixel. The dimensions and origin belong to the revision. The surrounding white plane extends indefinitely.
2. Use bundled, redistribution-cleared static font faces, including regular, bold, italic, bold italic and monospace. Shape runs with a browser build of [fontkit](https://github.com/foliojs/fontkit#readme) using only application fonts. Map unsupported families to known faces with a warning. Wrap at measured break opportunities with a grapheme-safe fallback. Store the resolved line baselines, glyph positions, sizes and references to a per-revision dictionary of numeric glyph outlines. Preserve logical text and alternative descriptions alongside the visual runs. Report unsupported glyphs or scripts before acceptance. No system font lookup or shaping is needed to reopen a layout.
3. Measure cells before final positioning. Resolve column hints across rows, allocate remaining width to other columns, wrap contents within cells and take the greatest required cell height per row. Reserve padding and at least a line of height even for a wholly empty row. Preserve a blank answer area requested by a height, breaks or nonbreaking spaces. Warn on conflicting constraints and reject content that would overlap or be clipped. Record each target's final positive rectangle after sizing its descendants. Store rectangles in page coordinates including the document origin.
4. Paint a transparent, pointer-inert canvas above the white surface and below `LayerStack`. Index instructions by vertical extent, cull against `visibleRectangle` and respect original paint order. Size the backing surface to the viewport and device scale. Redraw visible vector paths at the current zoom using [Path2D](https://developer.mozilla.org/en-US/docs/Web/API/Path2D) from verified numeric commands. Reuse decoded diagrams and glyph paths for the visible revision and release unused bitmaps. A giant scrollable sheet or a single raster scaled at every zoom would defeat the editor's projection and memory limits.

Use the same renderer for preview, inline background and read-only tab. Disable pointer, drag, focus, selection and navigation on the source surface. Expose a passive accessible description from validated text and image alternatives. Editor-owned temporary target outlines and warning markers live in a separate overlay. Neither those controls nor the document participates in the note array, eraser tests or Fit.

### 4. Derive one placement per note

Follow [annotation anchors](specs/annotation-anchors/spec.md) and [manual assignment](specs/item-selection/spec.md). Store ordinary ink or box geometry plus an optional binding with the source key and the ID of the revision whose anchor was used at the last placement edit. That saved geometry supplies the fallback coordinates. Together with the immutable reference rectangle it encodes the two proportions exactly once. Persisting a second copy of those fractions would introduce conflicting authorities.

For each item take C as the centre of its full painted bounds, including the brush radius or the full box. A is the saved reference region. B is the resolved region for the displayed revision. Use floating point through projection.

```text
u = (C.x - A.left) / A.width       v = (C.y - A.top) / A.height
P = (B.left + u * B.width, B.top + v * B.height)
displayed geometry = saved geometry translated by (P - C)
```

Never clamp u or v. A margin label can lie beyond a cell. For an exact reference match return the saved geometry unchanged. Reuse the translation for every point of a stroke and every edge of a box. Keep stroke width, text size and bounds dimensions. A single group transform would preserve spacing at the cost of each item's chosen proportion. For example, the two centres in the [resizing scenario](specs/annotation-anchors/spec.md#scenario-resize-and-move-an-answer-cell) move from 100 to 200 units apart horizontally without changing either item's size.

| Situation | Placement and feedback |
| --- | --- |
| No attachment | Use saved page coordinates, with no warning. |
| Target in the selected revision | Use its region for B, with no warning. |
| Missing target with earlier match | Search backward from the selected revision in import order for the first usable match. Use that B and flag the item. A direct jump from 1 to 3 uses revision 2's Y = 500 in the agreed example. |
| No preceding match | Use A itself and flag the item. This default keeps the saved position even when visiting an edition older than the first declaration. |
| Invalid saved reference A | Protect the saved page. This is corrupt data, distinct from an ordinary missing match in a different edition. |

Index available regions by exact key and revision ordinal. Every redraw starts from the saved item. Avoid mutation or cumulative translation on switches. Keep an immutable display layer derived from the saved layer and revision, cached by their identities. Reuse unchanged entries. Feed those positions to clipping, Fit, `projectLayer`, `itemAt`, `textAt`, `selectionPath`, erasing, editing surfaces, keyboard nudges, handles and gesture previews. A paint-only offset would leave an invisible hit target at the old position.

**Commit rules**

- Newly drawn and typed items have no binding. On explicit attachment or reassignment, use the current displayed geometry as the saved geometry and the chosen region's revision as the reference. Detachment saves that geometry without the binding. No jump occurs. Treat repeated attachment to the same target as a no-op. Resolve the whole eligible selection first and replace only changed items atomically.
- Move or resize in displayed page coordinates. Rebase each changed attached item to the region actually used for display, including the preceding match in a warning state. When no predecessor exists keep A. Changing a label's size keeps its displayed top left and derives a fresh centre. Deletion or erasure removes the shared item once. A warning never detaches it.
- Keep the canonical text item for `textTransition`'s identity check, with its displayed position supplied separately to the editor. Compare resize and edit results in the displayed frame before writing any change. An unchanged finish returns the exact original object. Record one content change for an effective selection command using existing item slots. Replay restores bindings and geometry together, then resolves the current view. Ordinary note history, lock checks and redo invalidation still apply.

### 5. Navigate revisions without changing the document

Before changing edition, settle confirmed text on the outgoing layout, drop composition and cancel pointer capture, frames, selection and pending anchor choices. Invalidate callbacks by activation and revision visit, including a switch away and back to the same ID. Handle revision choice as a view action so readers can navigate and never write preferences. In the writer's session, extend `rememberView`, `withPreference` and the change detector in `Session.dispatch` for a revision-only change. Validate the saved revision ID independently of the camera and layer. Use the latest available edition if the preference is stale.

Implement [Find document](specs/editor-viewport/spec.md) alongside Fit and Reset. Wait for a measured viewport on a new import. Reuse Fit's small inset, divide the usable viewport width by document width, centre horizontally and put the top edge at that inset. For height H and zoom z the camera's Y is `top + (H / 2 - inset) / z`. Keep the current camera on a revision switch. Navigation creates no note history or save. The [protected row](specs/page-layers/spec.md) stays free of menus, visibility toggles and handles.

Put revision choice and Find document in labelled editor controls, with compact actions on phones. In Select, expose attachment actions on the eligible selection. Offer both temporary overlay targets and a named list for nested regions, keyboard and touch. Return focus on dismissal. For [warnings](specs/editor-presentation/spec.md), count missing matches across visible layers before clipping. Show a non-colour marker and a named action to pan to each flagged item, preserving locks and visibility. Keep warnings separate from save status and the document's paint bounds.

### 6. Version the document and retain immutable payloads

Follow the [page document](specs/page-document/spec.md) and [autosave](specs/page-autosave/spec.md) contracts. Continue reading and writing white pages in format 1 without attachment fields. Introduce format 2 for document pages. Separate the document version check from `validation.version` for rich text. Updating that shared check indiscriminately would admit unsupported text layouts. Replace the fixed format assumption in both the codec and the save preparation path. A format 1 record with an HTML background is still unsupported.

Illustrative logical record, omitting unrelated fields and repeated payloads. The source bytes are retained as opaque data and are never rendered or reinterpreted on reopen.

```text
formatVersion   2
title           Biology
page.id         p1
page.background
  kind          document
  revisions     [r1, r2, r3] in acceptance order
  r1            source format, file name, source bytes, import warnings
                layout version, origin, width, height, drawing instructions
                glyph outlines, diagram references, placeholders, anchor rectangles
  r2, r3        independent immutable records of the same shape
page.layers     back to front, with existing layer fields and ordered items
  stroke s1     existing brush and final points, binding {key Q2, reference r1}
  text t1       existing text version, bounds and editable content, no binding
```

Keep the chosen revision, centre, zoom and selected layer in local preferences. The catalogue's current and previous save numbers, writer token and lifecycle stay separate. An immutable background revision is an element of the document, never a save number. No IDs are inferred from titles. Future ETL metadata can be supplied explicitly through a versioned adapter without embedding an external identity policy in this phase.

**Local records and transactions**

- Add page-owned background records keyed by page ID and revision ID and image records keyed by page ID, revision ID and asset ID. Keep the versioned layout and source with their immutable revision, avoiding large source strings in the per-save envelope. Map ordered revision IDs to these payloads on read. Scope every reference to its owner. No cross-page sharing or global reference counting is needed.
- Prepare and validate new layouts and images before opening a write transaction. Use the [existing guarded save](../../../../web/src/storage/pages.ts) to atomically publish new records, item changes, the revision list, catalogue and recovery pointer. [IndexedDB transaction commit](https://www.w3.org/TR/IndexedDB-3/#transaction-lifetime) is the acknowledgement boundary. Check the expected head, writer, lifecycle and write identity there. Diff against the last acknowledged snapshot, including when several imports accumulate during another write. A note-only save writes zero background or image payloads. Do not revalidate or clone the full source on every stroke.
- Keep the latest complete unsaved state in the session on failure. Retry reuses identifiers and reconciles a lost acknowledgement before resubmitting. Do not mark later attachments saved prematurely. A permission conflict uses Keep edits as a copy. A view preference referring to a failed append must never trigger creation of a missing edition.
- Read one consistent snapshot, including referenced records, then validate before granting edits. Bound and validate versions, ownership, unique IDs and ordered references, drawing primitives, finite geometry, resource types and sizes, region uniqueness and each attachment's reference rectangle. Preserve the existing strict validation of hidden and distant notes. Treat all saved strings as data. Inspect unknown fields before conversions that could drop them.
- Keep the catalogue small. Load payloads only for the page being opened, retain immutable records across both local saves and decode visible assets on demand into a bounded cache. If stored bytes are damaged, preserve the source and enter recovery. Late decode results are scoped to the appropriate revision. An accepted placeholder needs no asset lookup.

**Recovery and lifetime**

For unsupported formats or invalid notes follow the current protective path. For a known format with independently valid notes and missing background data, offer an explicit read-only recovery view. Keep the saved rectangle for an unavailable image. If placement cannot be verified, use the stored note coordinates and explain the uncertainty. Disable document mutation and autosave in recovery. Retain access to other pages and recovery of a valid predecessor as a separate copy. An intentionally absent source anchor remains an ordinary editable case.

A normal rollback restores the prior title and notes under the same ID while retaining the published background list. On a white page or when both saves have the same editions this restores the entire prior document. If the latest save appended an edition, simply replacing the current document would lose that edition. Verify the predecessor's list is a prefix of the current list before merging. Explain which notes will change and which editions will remain in the confirmation. Retain the displaced save as the sole predecessor.

Independent copies, including recovery copies, take exactly the referenced records of the chosen save under a new page ID. Copy all bytes before reporting success. Respect page ownership, writer renewal and existing empty history on copies and replacement.

Keep all published backgrounds throughout Trash. Extend the guarded purge transaction to remove both new record ranges only on expiry of the same deletion. Preserve unrelated copies. Local data loss can still remove both recovery versions and all background records.

## Risks / Trade-offs

- [Loss of worksheet meaning] → Use the final layout for confirmation. Explicitly report unavailable content. Test a 40/60 table, a blank row, a diagram and a marked cell with a margin note. Approving a revision fixes the rendering for that edition. A changed paragraph in another edition can put different words under a circle.
- [Handwriting spreads when a region widens] → Preserve each item's dimensions and independent fractions as requested. Show that effect in the walkthrough and support manual reassignment, movement and detachment.
- [CPU, memory and quota] → Bound parsing, shaping and image decoding. Reuse glyph outlines and immutable payloads. Measure a long illustrated worksheet alongside the existing dense ink workload. Test interrupted imports and quota failure without claiming a save.
- [Unexpected network access] → Intercept requests during parsing, preview, acceptance and reopen. Exercise hostile markup, CSS and malformed resources. Check editor and other-page canaries, including after storage tampering. [OWASP's guidance on safe output](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html#safe-sinks) applies to diagnostic strings too.
- [Offline expectations] → Reopen saved pages with original files unavailable and external networking disabled, including a browser restart with the static app served locally. The guarantee covers the page and its resources once NoteSense is available. A cold visit to an uncached remote app shell is a separate deployment problem.

## Migration Plan

1. Add an IndexedDB schema upgrade from 1 to 2 for the new stores, preserving every existing store and key. Fresh databases create all stores. Keep the existing blocked-upgrade, version-change and newer-database protections. Verify an actual schema 1 fixture before enabling new writes.
2. Ship readers, validation and writers together. Prove old white records round-trip unchanged and mixed libraries work with the new version. Document format, database schema, text version, layout version, background ID and save number evolve independently.
3. Roll back by disabling new imports in a build retaining the compatible reader and database version. An older build pinned to IndexedDB 1 can refuse the upgraded database, including white pages. Preserve storage, explain the need for a compatible build and never delete, downgrade or recreate the database to bypass the error.
