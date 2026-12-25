# Phase 5 verification

## Environment and reproduction

Measurements on 25 December 2026 used headless Chromium 161.0.8219.4, Darwin 27.3.0 arm64, Apple M2, 16 GiB RAM, Node 26.15.1 and pnpm 12.30.1. Commands below run in `web/`. Playwright intercepts a stable HTTPS origin in isolated profiles. The fixture tab supplies known input separately from the built editor.

```sh
pnpm install --frozen-lockfile
pnpm run check
pnpm run build
pnpm run test:release
pnpm run bench:storage
pnpm run bench:editor-storage
pnpm run bench:ink
pnpm run bench:selection
```

## Storage and input

The [dense fixture](../../../web/tests/benchmark/workload.ts) has 3,025 strokes and 60,075 points. Format 1 serialises to 3,135,125 bytes of JSON. Two such documents already exceed 5 MiB and nearly all points live in one layer. See the [design](design.md) for the comparison with localStorage and single-layer replacement.

The [storage run](../../../web/tests/benchmark/storage.ts) used 20 measured cycles after warmup. Each cell with two values gives median / p95 milliseconds. Start measures synchronous submission. Complete includes the transaction or the validated read. Event measures delivery of a queued message, a proxy for main-thread availability. Payloads count logical items written. Both approaches retained exactly two revisions and reproduced the full document after every cycle.

| Storage | Action | Payloads | Start | Complete | Event |
| --- | --- | ---: | ---: | ---: | ---: |
| Full snapshot | Draw | 3,026 | 5.2 / 5.6 | 7.6 / 9.3 | 5.2 / 5.7 |
| Full snapshot | Visibility | 3,026 | 5.1 / 5.5 | 7.2 / 7.8 | 5.1 / 5.5 |
| Full snapshot | Erase | 3,025 | 4.9 / 5.3 | 7.0 / 7.5 | 4.9 / 5.3 |
| Full snapshot | Reopen | 0 | 0.0 / 0.1 | 12.3 / 14.6 | 0.0 / 0.1 |
| Incremental | Draw | 1 | 0.5 / 0.9 | 1.2 / 3.4 | 0.5 / 0.9 |
| Incremental | Visibility | 0 | 0.4 / 0.6 | 1.0 / 1.2 | 0.4 / 0.6 |
| Incremental | Erase | 0 | 0.4 / 0.5 | 0.9 / 1.0 | 0.4 / 0.5 |
| Incremental | Reopen | 0 | 0.0 / 0.1 | 67.8 / 69.1 | 0.0 / 0.1 |

The initial write took 56.0 ms for individual payloads and 7.7 ms for a single snapshot. Incremental storage trades slower initial creation and reconstruction for less work on frequent edits. Its complete revision still contains the ordered references. Submission has no intentional delay. Further changes during a transaction collapse to the latest state for its successor.

The [built editor run](../../../web/tests/benchmark/runEditorStorage.mjs) drove 20 draw, visibility and erase cycles on an 840 × 600 canvas. Start measures from pointer release or control activation to transaction creation. Complete measures through IndexedDB completion. Frame is the next animation frame opportunity.

| Action | Payloads | Start | Complete | Event | Frame |
| --- | ---: | ---: | ---: | ---: | ---: |
| Draw | 1 | 0.9 / 1.4 | 8.0 / 9.1 | 7.4 / 8.3 | 16.6 / 17.0 |
| Visibility | 0 | 0.6 / 1.0 | 7.4 / 8.2 | 6.7 / 7.3 | 16.7 / 17.2 |
| Erase | 0 | 1.0 / 1.3 | 7.9 / 9.3 | 7.2 / 8.7 | 16.4 / 16.7 |

Twelve batches of ten taps took 3.1 / 3.9 ms per batch to dispatch. All 120 taps reached 24 transactions. The saved page contained 3,145 distinct items and 60,195 points. Their IDs and order matched after switching and on 20 reloads. Navigation start to observed rendered content took 124.2 / 134.9 ms. JavaScript heap after forced garbage collection was 11.4 MiB initially, 12.7 MiB after the burst, 9.2 MiB on a blank page, 13.0 MiB back on Dense and 10.7 MiB after reload.

## Renderer checks

- The [ink comparison](../../../web/tests/benchmark/run.mjs) verified both renderers, the final curve endpoint, dot size, retracing and translucent overlaps. SVG produced 60 previews, frame intervals of 16.7 / 17.0 ms and no intervals over 25 ms.
- The [selection benchmark](../../../web/tests/benchmark/runSelection.mjs) checked the exact 1,450 and 3,030 IDs. Lasso release commits took 1.0 / 1.5 and 1.1 / 1.7 ms respectively. Erasing 1,200 strokes preserved all 30 boxes and 25 highlights. Undo and layer recovery restored the exact order. Heap after collection was 12.1 MiB initially and 13.6 MiB after replacing Redo.

These timings describe one machine and browser. Synthetic pen events, simulated touch, injected storage errors and controlled clocks do not test physical pens, mobile lifecycle behaviour, actual disk exhaustion or hardware display latency. Heap samples exclude browser storage and native allocations. A tab may close without firing a warning. The two local saves can share items and both depend on the site's data remaining available.
