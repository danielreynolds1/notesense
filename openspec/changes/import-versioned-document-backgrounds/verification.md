# Phase 6 verification

## Reproduction

Measured on 26 December 2026 in headless Chromium 161.0.8219.4 on Darwin 27.3.0 arm64, Apple M2, 16 GiB RAM, Node 26.15.1 and pnpm 12.30.1. From `web/` run these commands individually to avoid contention between benchmarks.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run build
pnpm run test:release
pnpm run bench:ink
pnpm run bench:selection
pnpm run bench:editor-storage
pnpm run bench:documents
pnpm run bench:storage
```

## Acceptance against [issue #4](https://github.com/danielreynolds1/notesense/issues/4)

The [production release test](../../../web/tests/benchmark/worksheetRelease.mjs) uses a disposable Chromium profile. Playwright serves the local build from an intercepted HTTPS origin. The browser reports offline throughout both document visits. Only a separate fixture tab reads or seeds test records. Editor actions use the built app.

| Acceptance case | Observed result |
| --- | --- |
| Circle a phrase and write in the margin in both formats | Imported [worksheet.html](../../../web/tests/fixtures/worksheet.html) and [lesson.md](../../../web/tests/fixtures/lesson.md) through the file picker. Drew a closed stroke around “highest value” in each and typed different labels at X = −704, beyond the left document edge at −432. Checked the SVG bounds against both words at 100%, 125%, 800% and after narrowing to 320 × 700. The labels stayed in the margin. |
| Hide, reorder and erase notes above the original | Hiding the only note layer left the diagram and phrase pixels unchanged. Two strokes on a second layer were selected together, attached to Q2 by tapping its highlight and moved below the first layer. In another tab a reader browsed without changing the writer’s choice, then edited an independent copy. Erasing one stroke there left the source page and its three backgrounds intact. |
| Reopen a white page | The same profile retained a format 1 page with ink, rich text, a hidden layer and locked answers. No document controls or document canvas appeared. Fit gave (40, 45) with identical saved item bounds, IDs and head. The [schema upgrade test](../../../web/tests/browser/database.test.ts) also compares schema 1 keys and values before and after upgrading. |
| Hostile content and missing resources | The [active HTML fixture](../../../web/tests/fixtures/untrusted.html) reported changes before acceptance. Scripts and handlers left the storage sentinel alone. No source request, popup, redirect or source control appeared during preview, annotation or reopen. The blocked image kept its approved rectangle. Corrupting a saved PNG inside its data chunk produced a read-only recovery view. Both annotations, the following phrase and its alignment survived, with an unchanged save and no edit or copy of the incomplete version. |
| Reopen without the files or network | Chromium closed completely and the temporary input directory was removed. The next process reopened the same profile. Both pages reproduced the same pixels inside the phrase and diagram areas, the same stroke IDs and the same editable margin labels. The app bundle was still available locally. This does not test a cold start from an uncached remote deployment. |

The HTML answer cell and Markdown paragraph have different dimensions. The test independently calculates the expected centre of each attached stroke and compares the displayed SVG geometry within 0.01 page units. Jumping from the first edition directly to an unmarked third edition used the preceding Markdown placement and exposed two warnings. Returning to a match cleared both warnings. Repeating this after restart preserved all source IDs, notes, item references and the previous save.

## Dense illustrated worksheet

[The document run](../../../web/tests/benchmark/runDocuments.mjs) imports 200 copies of the worksheet body with distinct cell keys per edition. Each edition contained 272,337 source bytes, 10,603 drawing instructions, 200 diagrams totalling 115,000 PNG bytes and a height of 71,124.4 page units. The first import used an empty page. The fixture then added the [existing dense workload](../../../web/tests/benchmark/workload.ts) of 3,000 pen strokes and 25 highlights with 60,075 points. The production UI appended the second edition. Both editor benchmarks used an 840 × 600 canvas.

| Import observation in ms | First | Second with dense notes |
| --- | ---: | ---: |
| File change to first frame with preview canvas | 139.3 | 129.5 |
| Longest frame interval during preparation | 18.3 | 19.7 |
| Confirmation to observed Saved locally | 85.5 | 68.7 |

Each confirmation added one background, 200 images and zero note payloads. The second tab then made 20 stroke additions and erasures and two layer visibility changes. Only the 20 new stroke records were written during these edits. After retirement IndexedDB had two save envelopes, two background records, 400 images and the original 3,025 note records. The IDs and order matched through ten reloads.

The following observations give median / p95 milliseconds. Each draw, zoom and revision sample used 20 actions. Reload ends when the expected stroke count and canvas are present. Background images decode on demand and can finish later. The white-page reload included its extra burst of 120 taps and used 20 runs.

| Operation | Illustrated | White |
| --- | ---: | ---: |
| Revision selection to next animation frame | 20.0 / 32.8 | — |
| Zoom between 100% and 125% to next frame | 16.7 / 18.5 | — |
| Pen release to write submission | 1.1 / 1.5 | 1.0 / 1.4 |
| Pen release to completed transaction | 8.9 / 9.4 | 8.2 / 9.1 |
| Queued message delivery during stroke save | 8.2 / 8.7 | 7.6 / 8.1 |
| Pen release to next animation frame | 15.3 / 18.6 | 15.4 / 17.0 |
| Reload | 149.4 / 176.7 | 122.7 / 137.2 |

After forced garbage collection, retained JavaScript heap was 15.3 MiB with the first illustrated edition, 18.8 MiB with two, 19.5 MiB after switching, 19.7 MiB after edits and 18.2 MiB after reload. The [white editor](../../../web/tests/benchmark/runEditorStorage.mjs) measured 11.5 MiB initially, 12.8 MiB after the burst and 10.8 MiB after reload. Its 120 extra taps reached 24 commits. The isolated storage benchmark retained exactly two saves for each strategy. A single incremental stroke wrote one payload and took 1.1 / 3.2 ms to commit.

The ink benchmark checked both SVG and canvas renderers. SVG produced all 60 previews with frame intervals of 16.7 / 17.1 ms. The selection benchmark verified 1,450 and 3,030 IDs before and after release. Their preview frames took 33.3 / 34.5 and 33.3 / 34.7 ms respectively. After erasing 1,200 strokes and exercising history, the retained heap was 13.7 MiB.

## Coverage limits

These are local observations on one browser and laptop. Synthetic pen events, Chromium touch emulation, phone-sized windows, an injected quota failure and database corruption do not exercise physical pen hardware, mobile operating systems, actual disk exhaustion, Safari or Firefox. Frame callbacks measure scheduling. Physical display latency was outside the test. JavaScript heap excludes native bitmap, graphics and storage allocations. The repeated small embedded diagram does not model hundreds of different high-resolution photographs. Each accepted edition retains source bytes and immutable assets. Larger worksheets and more editions increase storage and reopen cost.
