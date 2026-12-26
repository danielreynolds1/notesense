# Design

## Context

See the [proposal](proposal.md) for the product direction. Paths below start at the repository root.

Today `web/src/main.tsx` opens a browser library. A page has one read-only background and an ordered set of note layers. The local document keeps all layers, including hidden ones, plus references to revision resources. The library's editing rights coordinate tabs. They say nothing about the identity of an engineer.

The [Phase 7 brief](https://github.com/danielreynolds1/notesense/issues/5) proposes synchronising a single owner's complete page. Once two engineers can annotate the same analysis, each can legitimately have a different set of layers. Saving either person's entire view over the shared page could erase the other's work.

## Goals / Non-Goals

**Goals**

- Make the examples an accurate, reproducible engineering review using the current importer, editor and local storage.
- Give the next backend change concrete inputs, expected results and refusal cases that can be checked independently of a transport or database.
- Keep the meaning of a corrected revision, a local recovery save, a layer audience and a display preference distinct.

**Non-goals**

- No service, mock service, account flow, tenancy setup, group lookup, cloud controls, data migration or deployment in this change.
- No new source formats, interactive graphs, data extraction, automatic attachment or per-revision forks of the notes.
- Leave the historical proposals and external issue tracker intact.

## Decisions

### 1. Use the analysis as the access boundary

An analysis is the engineering report to which groups receive access. A page is the surface engineers annotate. A revision is a corrected read-only background on that page. One page suffices for the example. The contract leaves document packaging and ingestion open.

Use [the repository specification](specs/analysis-repository/spec.md) as the source of truth for the future service. During implementation of this change, link a short worked example in `docs/analysis-repository.md` from the web README. Mark it as a future contract at the top. This gives the backend team a case to turn into integration tests without putting speculative controls or sample permissions in the editor.

Use the following example throughout. Analysis `VIB-17` grants access to Dynamics and Test. Its page contains a vibration trace, measured values and a setup image. Sam belongs to Dynamics, Mei to Test and Jo to neither. Sam's circle and Mei's table annotation are Shared. Sam's mount hypothesis and Mei's calibration reminder are Only me.

| Reader | Expected result after both engineers save | Permitted annotation changes |
| --- | --- | --- |
| Sam | Background, both shared marks and the mount hypothesis | Sam's circle and hypothesis |
| Mei | Background, both shared marks and the calibration reminder | Mei's table annotation and reminder |
| Jo | No listing, background, image, layer metadata or notes | None |

An engineer in both groups gets one result. Either grant suffices. A group-specific copy would fragment the review. Changing group membership never changes authorship. Include the outcome after the last matching grant is lost and the case of a direct asset link in the worked example.

### 2. Separate audience, ownership and presentation

The future repository first checks access to the analysis. It then returns the page's Shared layers and the reader's own Only me layers. Each layer has one author. Selecting a layer establishes the audience for subsequent strokes and text, so an annotation made of several strokes has a predictable audience. A per-stroke prompt would interrupt drawing and allow a handwritten observation to acquire mixed audiences.

The service must check both current access and authorship when handling a change. A colleague can hide someone else's observations for their own review. Only the author can change those observations. Apply the same principle to indirect changes such as deleting a layer, undoing an edit or restoring a save. A layer omitted from a reader's view conveys no instruction to delete it. Include a two-writer example where both saves survive in either order.

The existing `visible` flag controls display and `locked` guards against accidental edits. Both persist in local documents. Keep that behaviour. Using either flag for privacy would expose the content in the existing complete-page copy path. The future service must exclude other authors' private data before it reaches a client, including through copies, recovery and summaries. This follows [OWASP's guidance on authorisation checks and protected assets](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html#verify-that-authorization-checks-are-performed-in-the-right-location).

Keep **Saved locally** and the tab conflict explanation accurate. A local import can say “All revisions use the same notes. Edits appear on every revision.” Reserve **Shared** and **Only me** as audience labels for a repository that can enforce them.

### 3. Treat corrections as geometry changes

Keep the [current placement rules](specs/annotation-anchors/spec.md). An attachment identifies a region by an exact key within a page and retains a reference revision. The centre of each stroke's painted bounds or complete text box supplies an independent pair of fractions. For the example, (400, 100) relative to a 500 by 200 region at (100, 50) gives (0.60, 0.25). Applying those fractions to an 800 by 400 region at (200, 100) gives (680, 200).

A corrected time range, different units or a shifted peak leaves those fractions alone. Parsing axes would require knowledge the source need never supply. Keep item size, brush width and wrapping unchanged. A note first attached in the later revision resolves backwards too. Editing or erasing affects the same item across revisions.

Keep the existing fallback when the key is missing. Use the latest preceding compatible region in revision order, otherwise the saved position. Preserve the warning until a match returns. Ordinary unattached marks stay in page coordinates. A new import with the same key on a different page remains independent.

### 4. Use real import paths for the engineering examples

Use paired HTML and Markdown revisions of a bearing vibration report. The following names are fixture choices, with no reserved meaning in the file format.

- Mark the graph region `vibration-trace` using HTML `data-id` and a Markdown `{#vibration-trace}` line directly before the block containing the graph. Check the actual declared rectangle in each format. An image's pixels can occupy only part of a block.
- Keep a separate `bearing-rms` target spanning an HTML cell and a corresponding Markdown paragraph. Preserve the 40/60 column split, styled heading, empty cell of declared height, the phrase “peak vibration” below the graph, embedded PNG and JPEG coverage, and the Markdown structure and inert markup checks.
- Use a focused browser example for a graph, a table and an additional test setup image. Retain the single-image recovery check that deliberately loses the graph. Use controlled rectangles for the exact numerical placement example so fixture typography cannot invalidate the calculation.

Update README snippets and `web/tests/unit/import.test.ts` together. The test extracts code from the guide. Release checks in `web/tests/benchmark/` locate words, anchors, titles and pixels. Keep their independent geometry checks and adjust the fixture lookup and camera if needed. A blind text replacement can leave these checks pointing at the wrong word or region.

### 5. Keep editorial changes separate from behaviour changes

The [background](specs/document-backgrounds/spec.md), [anchor](specs/annotation-anchors/spec.md) and [presentation](specs/editor-presentation/spec.md) deltas own the changed requirements. The two background requirement titles use OpenSpec renames. Leave their source titles intact until sync. Existing purposes and purely editorial examples need a separate wording pass during application. OpenSpec preserves existing purposes and checks scenario names in replacement blocks.

| Active specifications | Editorial work outside the replacement blocks |
| --- | --- |
| `document-backgrounds` | Describe engineers reviewing fixed report revisions in Purpose. Reword preview, HTML, Markdown and correction scenarios around graphs, measurement tables and empty cells. |
| `annotation-anchors`, `item-selection`, `page-text` | Use a measured region, an attached observation and a margin label for movement, lasso and text editing. Keep the numeric examples and composition boundaries. |
| `page-library`, `page-autosave`, `page-document` | Use report titles such as Bearing vibration and Thermal survey, a matching search fragment such as VIB, and named review layers. Keep duplicate-title, local ownership and damaged-data cases. |
| `page-layers`, `page-history`, `editor-viewport`, `editor-presentation` | Use Findings and Review for layer examples, including lock, deletion, replay, navigation and warnings. Describe one set of notes across revisions without implying other readers. |

Preserve every existing scenario's intent. Rename editorial scenario headings one for one only in blocks outside MODIFIED deltas. Leave the already neutral `page-ink` specification alone.

## Risks / Trade-offs

- [A privacy promise on a local page] → Keep the future example separate from instructions a user can follow today. Never label local hidden content private.
- [A corrected graph moves a feature] → Explain the 60% example and show how to move, reassign or detach a misplaced annotation.
- [Sample names become implicit format rules] → Round-trip arbitrary old names and keys. Change only project-authored copy and sample inputs.
- [An editorial change drops coverage] → Compare the requirement and scenario inventory before and after the wording pass, allowing the explicit renames and additions. Preserve hostile-input and recovery checks.

## Migration Plan

Ship the updated language and fixtures together with their dependent tests. Keep the existing local document formats 1 and 2, IndexedDB schema 2, saved source bytes, titles, warnings and attachment keys unchanged. Rollback restores the prior copy, examples and tests together without a storage downgrade. No page is uploaded or assigned an owner.

## Open Questions

The next backend change can choose how reports and corrections are published, who manages grants, how offline data is handled after access changes, and where the service and durable storage run. Kubernetes is a candidate. These decisions do not change the worked access cases or the local release.
