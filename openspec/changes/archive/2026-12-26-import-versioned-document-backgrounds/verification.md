# Phase 6 verification

## Reproduction

Measured on 26 December 2026 in headless Chromium 161.0.8219.4 on Darwin 27.3.0 arm64, Apple M2, 16 GiB RAM, Node 26.15.1 and pnpm 12.30.1. From `web/` run these commands individually to avoid contention between benchmarks.

```sh
pnpm install --frozen-lockfile
pnpm peers check
pnpm run check
pnpm run build
pnpm run test:release
pnpm run bench:ink
pnpm run bench:selection
pnpm run bench:editor-storage
pnpm run bench:documents
pnpm run bench:storage
```

The frozen install and peer check passed. `pnpm run check` passed formatting, lint, TypeScript, 170 unit tests in 24 files, 253 Chromium tests in 45 files and both multi-tab checks. The production build and release sequence passed, including the second Chromium process with the input files removed.

From the repository root, `openspec validate import-versioned-document-backgrounds --strict` passed and `openspec validate --specs --strict` passed all ten current specs. The combined `openspec validate --all --strict` run passed all eleven entries.

## Spec coverage

The change contains 34 requirements and 87 scenarios across 11 deltas. Each row links the behaviour to the checks that exercise it. Several scenarios depend on the same workflow.

| Delta | Scenarios | Evidence |
| --- | ---: | --- |
| [Annotation anchors](specs/annotation-anchors/spec.md) | 10 | [Marker parsing](../../../../web/tests/unit/import.test.ts) excludes duplicates, unmarked blocks, escapes and code. [Placement](../../../../web/tests/unit/placement.test.ts) checks the two item centres, outside offsets, gaps in import order, return of a match, changed proportions and repeated navigation without drift. |
| [Document backgrounds](specs/document-backgrounds/spec.md) | 14 | [Layout](../../../../web/tests/browser/worksheetLayout.test.ts) checks both formats, substituted fonts, nested tables, links enclosing whole blocks and empty answer cells. [Images](../../../../web/tests/browser/worksheetImages.test.ts), [untrusted input](../../../../web/tests/browser/worksheetSafety.test.tsx) and [painting](../../../../web/tests/browser/documentPainter.test.ts) cover checksums, blocked content, fixed gaps, clipping and scale. |
| [Editor presentation](specs/editor-presentation/spec.md) | 5 | [Phone and desktop controls](../../../../web/tests/browser/worksheetWidths.test.tsx), [target choice](../../../../web/tests/browser/anchorPicker.test.tsx) and [warnings](../../../../web/tests/browser/anchorWarnings.test.tsx) exercise keyboard focus, touch, nested targets, dismissal, off-screen and locked answers and a simultaneous save failure. |
| [Editor viewport](specs/editor-viewport/spec.md) | 11 | [Navigation](../../../../web/tests/browser/documentNavigation.test.tsx) checks initial placement, Find document on a long sheet, Fit, Reset, changed screen size and stale preferences. [Viewport maths](../../../../web/tests/unit/viewport.test.ts) and [revision changes](../../../../web/tests/browser/revisionNavigation.test.tsx) cover white pages and preserving the camera. |
| [Item selection](specs/item-selection/spec.md) | 7 | [Displayed edits](../../../../web/tests/unit/editionEdits.test.ts), [transforms](../../../../web/tests/browser/transforms.test.tsx) and [anchor choice](../../../../web/tests/browser/anchorPicker.test.tsx) exercise lasso and rectangle hits, mixed drags, explicit assignment, reassignment, detachment and stale gestures. |
| [Page autosave](specs/page-autosave/spec.md) | 6 | [Session tests](../../../../web/tests/unit/editionSessions.test.ts) cover ordered edits, retry and delayed acknowledgements after changing pages. [Storage tests](../../../../web/tests/browser/editionStorage.test.ts) verify atomic publication, quota and abort failures, writer ownership and payload reuse. |
| [Page document](specs/page-document/spec.md) | 14 | [Format checks](../../../../web/tests/unit/documentBackground.test.ts), [database upgrade](../../../../web/tests/browser/database.test.ts), [protected recovery](../../../../web/tests/browser/backgroundRecovery.test.tsx) and [rollback](../../../../web/tests/browser/editionLifetime.test.tsx) cover both formats, independent versions, invalid references, missing assets and retention of both saves. A damaged anchor that overflows during placement recovers at the saved coordinates. |
| [Page history](specs/page-history/spec.md) | 6 | [History](../../../../web/tests/unit/history.test.ts) and [cross-revision edits](../../../../web/tests/unit/editionEdits.test.ts) check single-step replay, item order, protection, association restoration and retention of Redo across appends. |
| [Page layers](specs/page-layers/spec.md) | 5 | [Page creation](../../../../web/tests/unit/background.test.ts), [worksheet editing](../../../../web/tests/browser/worksheetEditor.test.tsx) and the release test cover the permanent background, white margins, protected layers, hiding answers and matching preview and editor pixels. |
| [Page library](specs/page-library/spec.md) | 5 | [Import dialogs](../../../../web/tests/browser/importDialog.test.tsx) and [page lifetime](../../../../web/tests/browser/editionLifetime.test.tsx) check separate destinations, duplicate names, stale previews, reader restrictions, independent copies, restoration and page-scoped expiry. |
| [Page text](specs/page-text/spec.md) | 4 | [Text sessions](../../../../web/tests/unit/textSession.test.ts) and [editing on another edition](../../../../web/tests/browser/editionText.test.tsx) verify confirmed text, unchanged identity, resize, composition cancellation and late paste after returning to the original edition. |

## Acceptance against [issue #4](https://github.com/danielreynolds1/notesense/issues/4)

The [production release test](../../../../web/tests/benchmark/worksheetRelease.mjs) uses a disposable Chromium profile. Playwright serves the local build from an intercepted HTTPS origin. The browser reports offline throughout both document visits. Only a separate fixture tab reads or seeds test records. Editor actions use the built app.

| Acceptance case | Observed result |
| --- | --- |
| Circle a phrase and write in the margin in both formats | Imported [worksheet.html](../../../../web/tests/fixtures/worksheet.html) and [lesson.md](../../../../web/tests/fixtures/lesson.md) through the file picker. Drew a closed stroke around “highest value” in each and typed different labels at X = −704, beyond the left document edge at −432. Checked the SVG bounds against both words at 100%, 125%, 800% and after narrowing to 320 × 700. The labels stayed in the margin. |
| Hide, reorder and erase notes above the original | Hiding the only note layer left the diagram and phrase pixels unchanged. Two strokes on a second layer were selected together, attached to Q2 by tapping its highlight and moved below the first layer. In another tab a reader browsed without changing the writer’s choice, then edited an independent copy. Erasing one stroke there left the source page and its three backgrounds intact. |
| Reopen a white page | The same profile retained a format 1 page with ink, rich text, a hidden layer and locked answers. No document controls or document canvas appeared. Fit gave (40, 45) with identical saved item bounds, IDs and head. The [schema upgrade test](../../../../web/tests/browser/database.test.ts) also compares schema 1 keys and values before and after upgrading. |
| Hostile content and missing resources | The [active HTML fixture](../../../../web/tests/fixtures/untrusted.html) reported changes before acceptance. Scripts and handlers left the storage sentinel alone. No source request, popup, redirect or source control appeared during preview, annotation or reopen. The blocked image kept its approved rectangle. Corrupting a saved PNG inside its data chunk produced a read-only recovery view. Both annotations, the following phrase and its alignment survived, with an unchanged save and no edit or copy of the incomplete version. |
| Reopen without the files or network | Chromium closed completely and the temporary input directory was removed. The next process reopened the same profile. Both pages reproduced the same pixels inside the phrase and diagram areas, the same stroke IDs and the same editable margin labels. The app bundle was still available locally. This does not test a cold start from an uncached remote deployment. |

The HTML answer cell and Markdown paragraph have different dimensions. The test independently calculates the expected centre of each attached stroke and compares the displayed SVG geometry within 0.01 page units. Jumping from the first edition directly to an unmarked third edition used the preceding Markdown placement and exposed two warnings. Returning to a match cleared both warnings. Repeating this after restart preserved all source IDs, notes, item references and the previous save.

## Dense illustrated worksheet

[The document run](../../../../web/tests/benchmark/runDocuments.mjs) imports 200 copies of the worksheet body with distinct cell keys per edition. Each edition contained 272,337 source bytes, 10,603 drawing instructions, 200 diagrams totalling 115,000 PNG bytes and a height of 71,124.4 page units. The first import used an empty page. The fixture then added the [existing dense workload](../../../../web/tests/benchmark/workload.ts) of 3,000 pen strokes and 25 highlights with 60,075 points. The production UI appended the second edition. Both editor benchmarks used an 840 × 600 canvas.

| Import observation in ms | First | Second with dense notes |
| --- | ---: | ---: |
| File change to first frame with preview canvas | 142.2 | 144.8 |
| Longest frame interval during preparation | 17.2 | 18.7 |
| Confirmation to observed Saved locally | 87.9 | 68.0 |

Each confirmation added one background, 200 images and zero note payloads. The second tab then made 20 stroke additions and erasures and two layer visibility changes. Only the 20 new stroke records were written during these edits. After retirement IndexedDB had two save envelopes, two background records, 400 images and the original 3,025 note records. The IDs and order matched through ten reloads.

The following observations give median / p95 milliseconds. Each draw, zoom and revision sample used 20 actions. Reload ends when the expected stroke count and canvas are present. Background images decode on demand and can finish later. The white-page reload included its extra burst of 120 taps and used 20 runs.

| Operation | Illustrated | White |
| --- | ---: | ---: |
| Revision selection to next animation frame | 20.0 / 33.3 | — |
| Zoom between 100% and 125% to next frame | 16.6 / 17.4 | — |
| Pen release to write submission | 1.1 / 1.8 | 1.0 / 1.4 |
| Pen release to completed transaction | 9.2 / 9.7 | 8.2 / 9.1 |
| Queued message delivery during stroke save | 8.5 / 9.0 | 7.6 / 8.1 |
| Pen release to next animation frame | 16.6 / 16.7 | 15.4 / 17.0 |
| Reload | 147.7 / 177.0 | 122.7 / 137.2 |

After forced garbage collection, retained JavaScript heap was 15.3 MiB with the first illustrated edition, 18.8 MiB with two, 19.5 MiB after switching, 19.7 MiB after edits and 18.2 MiB after reload. The [white editor](../../../../web/tests/benchmark/runEditorStorage.mjs) measured 11.5 MiB initially, 12.8 MiB after the burst and 10.8 MiB after reload. Its 120 extra taps reached 24 commits. The isolated storage benchmark retained exactly two saves for each strategy. A single incremental stroke wrote one payload and took 1.1 / 3.2 ms to commit.

The ink benchmark checked both SVG and canvas renderers. SVG produced all 60 previews with frame intervals of 16.7 / 17.1 ms. The selection benchmark verified 1,450 and 3,030 IDs before and after release. Their preview frames took 33.3 / 34.5 and 33.3 / 34.7 ms respectively. After erasing 1,200 strokes and exercising history, the retained heap was 13.7 MiB.

## Coverage limits

Import uses a [documented subset](../../../../web/README.md#local-document-formats) of local HTML and Markdown. It relies on normal flow, rectangular tables, bundled Latin fonts and embedded static PNG or JPEG diagrams. Absolute positioning produces a warning and merged cells require a source edit. The release checks cover the local file workflow. Graph connectivity and automated ingestion remain outside Phase 6. Cross-edition placement follows explicit region IDs and can move a circle away from individual words when an author rewrites the region.

These are local observations on one browser and laptop. Synthetic pen events, Chromium touch emulation, phone-sized windows, an injected quota failure and database corruption do not exercise physical pen hardware, mobile operating systems, actual disk exhaustion, Safari or Firefox. Frame callbacks measure scheduling. Physical display latency was outside the test. JavaScript heap excludes native bitmap, graphics and storage allocations. The repeated small embedded diagram does not model hundreds of different high-resolution photographs. Each accepted edition retains source bytes and immutable assets. Larger worksheets and more editions increase storage and reopen cost.
