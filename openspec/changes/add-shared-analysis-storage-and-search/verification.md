# Shared analysis verification

## Regression baseline

On 26 December 2026, with Node 26.15.1 and pnpm 12.30.1 on Apple Silicon, the rebased private-library branch passed the following checks after the fixture corrections. These figures describe the starting point before the repository replacement.

- `cd server && pnpm run check` passed 55 tests. The isolated converter rejected a deliberately mismatched layout.
- `cd web && pnpm run check` passed 172 unit tests, 310 browser tests, the tab checks and three search trace tests.
- `cd web && pnpm run build && pnpm run test:connected` passed 29 tests against the built service, including the updated bearing report and its correction. The latest text matched “occurred at 120 s” and the prior “occurred at 60 s” was excluded.
- A disposable copy of the compiled recovery suite threw immediately after opening the service and database, before publication. The normal Node test runner reported that deliberate failure and exited with status 1 in 270 ms without a signal or forced exit. The disposable copy was removed.

## PostgreSQL search and contention

These controlled measurements used a local SSD, Apple M2, 16 GiB, Node 26.15.1, pnpm 12.30.1 and PostgreSQL 18.7 with durability enabled. Reproduce from `server/` after installing both packages with frozen lockfiles.

```sh
pnpm run bench:index
pnpm run bench:readers
pnpm run bench:directory
```

The deterministic fixture (seed 20261226) has 50,000 accessible pages across 1,000 analyses, 66,750 page and group combinations and 24,949,883 searchable words. It includes overlapping grants, dense ink, retained illustrations, a superseded edition, repeated terms, private notes and 1,024 additional, newer denied pages. The oracle checks permitted page identities, order, excerpts, fields and revision independently of SQL. Only the active reader can match their private fragments.

### Query plans and storage

`bench:index` emits both complete `EXPLAIN (ANALYZE, BUFFERS)` plans. The first probe merges two authorised recency streams, using the recent index and a lateral lookup on fragments_pkey for each of 96 pages. The plan took 1.833 ms. For a rare term the next plan used a bitmap scan of fragment_infix with literal recheck, indexed layers_pkey and pages_pkey probes and a grant semi-join before grouping. It took 2.556 ms. Neither plan reads items, reports or resources. Replacing a full page and layer hash join reduced the four-hit database p95 from 21.667 to 4.788 ms on this fixture.

| Query | Rows | Trials | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dolphin | 4 | 100 | 4.648 | 4.788 | 4.846 |
| Dolphin | 3 | 50 | 4.631 | 4.709 | 5.115 |
| olph | 3 | 50 | 4.615 | 4.677 | 5.167 |
| the | 20 | 50 | 4.043 | 4.874 | 5.405 |
| ph | 20 | 50 | 9.533 | 10.865 | 11.462 |
| e | 20 | 50 | 7.177 | 7.344 | 8.365 |
| absent-search-9967 | 0 | 50 | 3.062 | 3.097 | 3.142 |
| Qz | 0 | 3 | 565.656 | 567.636 | 567.636 |

These durations cover a warm database search. The 100 successive common-term batches had a 3.308 ms p95. An absent two-letter term required scanning all eligible fragments. Cancellation requested after 5 ms completed at 7.003 ms. The 200 ms presentation requirement applies to the three rare cases only.

The database used 1,357,117,119 bytes, including 589,570,048 bytes for the fragment table and its indexes. Trigram GIN used 145,358,848 bytes versus 76,431,360 for the diagnostic simple whole-word GIN (1.90×). Building the trigram index took 9.38 s versus 9.23 s for whole words. Total seed time was 36.29 s. Rebuilding the full text projection and indexes from canonical records took 46.75 s. Publishing the parsed Markdown correction and acknowledging its journal record took 52.93 ms. Searches immediately returned the three expected pages, including the infix match.

### Independent readers with an annotation writer

Each distinct reader issued 100 HTTP searches alternating Dolphin and olph. The loopback directory had no injected delay. Four PostgreSQL reader connections and one writer served the requests. Wall time includes group resolution. Queue and database columns show separate p95s, which cannot be added to obtain the wall percentile.

| Readers | Searches/s | Wall p95 ms | Directory p95 ms | Queue p95 ms | Database p95 ms | Writes | Write p95 ms |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 164.7 | 6.672 | 0.386 | 0.031 | 5.627 | 21 | 23.014 |
| 8 | 501.7 | 22.268 | 1.206 | 9.779 | 11.882 | 41 | 47.277 |
| 32 | 472.5 | 92.359 | 1.065 | 79.805 | 13.341 | 174 | 48.777 |

All 4,100 searches matched the authorised oracle. The writer renamed its own shared layer 236 times. Each run verified the final name, layer version and cumulative receipt count. At 32 concurrent readers queue time accounts for most of the latency. Measure the pool against deployment hardware before changing the connection limit.

### Controlled directory sweep

Each cell below is the p95 over 12 service requests, including real HTTP membership resolution with a controlled loopback issuer. The two-page cases require a continuation. The same four pages must be returned after skipping either four or 1,024 denied pages.

| Denied pages | Membership requests | Delay per request (ms) | Directory p95 ms | Database p95 ms | Wall p95 ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4 | 1 | 0 | 0.513 | 2.66 | 3.727 |
| 4 | 1 | 25 | 27.927 | 4.435 | 32.693 |
| 4 | 1 | 50 | 53.707 | 12.931 | 68.666 |
| 4 | 1 | 100 | 104.781 | 15.504 | 121.781 |
| 4 | 2 | 0 | 1.605 | 6.044 | 8.703 |
| 4 | 2 | 25 | 57.283 | 14.99 | 73.599 |
| 4 | 2 | 50 | 107.316 | 12.598 | 121.021 |
| 4 | 2 | 100 | 209.902 | 12.779 | 222.801 |
| 1024 | 1 | 0 | 0.269 | 6.177 | 6.803 |
| 1024 | 1 | 25 | 27.596 | 14.413 | 42.62 |
| 1024 | 1 | 50 | 53.383 | 28.967 | 83.713 |
| 1024 | 1 | 100 | 103.768 | 31.967 | 136.957 |
| 1024 | 2 | 0 | 0.803 | 13.501 | 15.136 |
| 1024 | 2 | 25 | 56.919 | 30.326 | 88.454 |
| 1024 | 2 | 50 | 108.271 | 31.598 | 139.889 |
| 1024 | 2 | 100 | 208.71 | 32.111 | 240.731 |

**Deployment sign-off is withheld.** No representative Entra tenant or production directory credentials were available. In the two-page 100 ms case the service alone crossed the entire presentation budget. Before deployment, measure the actual directory, including nested groups, paging and token renewal, then repeat the three end-to-end cases with the real tenant. Do not reuse a previous membership result to make the timings pass.
