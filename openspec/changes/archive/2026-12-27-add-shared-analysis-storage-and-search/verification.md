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

`bench:index` emits both complete `EXPLAIN (ANALYZE, BUFFERS)` plans. The first probe merges two authorised recency streams, using the recent index and a lateral lookup on fragments_pkey for each of 96 pages. The plan took 1.879 ms. For a rare term the next plan used a bitmap scan of fragment_infix with literal recheck, indexed layers_pkey and pages_pkey probes and a grant semi-join before grouping. It took 2.573 ms. Neither plan reads items, reports or resources. Replacing a full page and layer hash join reduced the four-hit database p95 from 21.667 to 4.915 ms on this fixture.

| Query | Rows | Trials | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| Dolphin | 4 | 100 | 4.73 | 4.915 | 4.993 |
| Dolphin | 3 | 50 | 4.714 | 4.768 | 5.059 |
| olph | 3 | 50 | 4.714 | 4.772 | 5.228 |
| the | 20 | 50 | 4.107 | 4.994 | 5.506 |
| ph | 20 | 50 | 9.6 | 10.575 | 11.256 |
| e | 20 | 50 | 7.218 | 7.432 | 8.152 |
| absent-search-9967 | 0 | 50 | 3.147 | 3.195 | 3.222 |
| Qz | 0 | 3 | 551.571 | 557.169 | 557.169 |

These durations cover a warm database search. The 100 successive common-term batches had a 3.361 ms p95. An absent two-letter term required scanning all eligible fragments. Cancellation requested after 5 ms completed at 6.862 ms. The 200 ms presentation requirement applies to the three rare cases only.

The database used 1,357,133,503 bytes, including 589,578,240 bytes for the fragment table and its indexes. Trigram GIN used 145,367,040 bytes versus 76,431,360 for the diagnostic simple whole-word GIN (1.90×). Building the trigram index took 9.25 s versus 8.72 s for whole words. Total seed time was 36.38 s. Rebuilding the full text projection from canonical records and building GIN in bulk took 17.90 s. Incremental indexing during the previous rebuild took 46.75 s for the same operation. Publishing the parsed Markdown correction and acknowledging its journal record took 49.63 ms. Searches immediately returned the three expected pages, including the infix match.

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

## Shared analysis walkthrough

On 27 December 2026, the production editor and service ran against disposable PostgreSQL databases, the real sign-in flow with a local test issuer and paginated membership, and the restricted operator interface. The [layer tests](../../../../web/tests/connected/layers.test.mjs), [review tests](../../../../web/tests/connected/analysis.test.mjs) and [save tests](../../../../web/tests/connected/saves.test.mjs) exercise the ten scenarios in the [active contract](../../../specs/analysis-repository/spec.md). The following results are for the controlled identities.

| Scenario | Observed outcome |
| --- | --- |
| Enter through either group | Sam (Dynamics) opened VIB-17. Mei (Test) and the dual member opened VIB-17 and could find THM-04. Only the Test grant admitted Mei to the thermal survey. The vibration report showed the graph, table and sensor image. |
| Follow a link without a grant | Jo found no matches. Direct page, layer, revision, resource and commit requests returned the same generic missing response. |
| Lose the last matching grant | The dual member still had one copy through Dynamics after removal of Test. Removing Dynamics denied the next read and write. Refresh removed the canvas and title, then focused a neutral action. |
| Record an observation and a hypothesis | Sam opened in Pan, created a Shared circle and switched to Only me for “Check the sensor mount”. Mei saw the circle. Keyboard and touch tests identified each destination with the panel closed at 320 CSS pixels. |
| Hide a colleague's observations | Mei could move, hide, show and lock Sam's layer locally. Sam's view and the Shared audience were unchanged. The same circle returned to its original position. |
| Read a page with a private hypothesis | Each engineer received two Shared layers and their own private layer. Mei's view included a calibration reminder. Sam's private layer and item could not be fetched by ID. No unrestricted copy action was offered. |
| Keep a private note out of summaries | A correction omitted the sensor setup anchor. Sam saw a warning and the label at its fallback location until hidden. Mei's view, count, Fit and search were unchanged. Returning to the matching revision cleared the warning. |
| Protect another author's marks | Mei's attempted deletion, movement, erasure, reassignment and author override failed. The Shared item and version stayed intact. Mei drew at the same position on her own layer. |
| Save independent observations | Separate runs saved Sam then Mei and Mei then Sam. A new dual-member browser saw one circle and one table mark on the original page. Undo in Sam's original tab removed only the circle. Redo restored it once, preserving Mei's second mark. |
| Revisit an earlier graph | A circle 60% across the 800-unit graph returned to the same fraction of the 120-unit graph. The path size stayed constant in both directions. Sam edited the private label and erased the Shared circle on revision 1. On revision 2 neither reader saw the circle, only Sam saw the corrected label, and Undo restored the exact Shared item and binding. |

The same build handled a dropped request, a lost acknowledgement, a dependent stroke, a later colleague edit, a rejected save and both conflict choices. Access checks covered returning from the background, expiry, reauthentication, a different identity and cross-tab sign-out. Pending work remained in the originating tab only. A live text box, selected revision and camera survived a refresh that fetched one changed item, followed by a correction that fetched only the new resources.

## Browser search comparison

**Use PostgreSQL with `pg_trgm` for search.** Native search was faster at p95 on every required case and met the controlled 200 ms budget. It supports literal infix, including “olph”. Adding a second index would introduce another copy of sensitive text, a refresh delay, monitoring, access controls, change delivery and a second rebuild path. Keep the comparison available for a larger workload or a different distribution of grants. Production sign-off still requires the live directory test described above.

### Reproduction

Run from `web/` with the [prerequisites](../../../../web/README.md#reproduce-the-repository-search-measurement). Install Chromium and set `NOTESENSE_ELASTICSEARCH_HOME` to the extracted Elasticsearch 9.6.0 distribution. Run `pnpm run bench:search` to build both packages, provision a fresh disk-backed PostgreSQL cluster and start a separate disposable Elasticsearch process. The full release command also runs this comparison. No existing database or search cluster is used.

The 27 December 2026 run used Apple M2, 16 GiB of RAM, local SSD, Darwin 27.3.0, Node v26.15.1, pnpm 12.30.1, PostgreSQL 18.7 and Chromium 161.0.8219.4 at 1440 × 1000. The same seed and access controls described above applied to both paths. A loopback relay imposed 25 ms each way on search. Chromium limited the browser to 20 Mbit/s down and 5 Mbit/s up. Membership used two real HTTP requests to the test directory per query, each with 25 ms added. The signed-in reader had both groups and had loaded the first 20 pages.

Each path ran 100 measured trials per case after warm-up. Four other terms were interleaved, covering a title, an infix, an HTML phrase and a miss. The comparison disabled browser and Elasticsearch request caching, checked fresh responses and correlated the last trusted input with the first presented Chromium frame containing the correct rows. The gate used unrounded nearest-rank p95 values. Each trial verified page IDs, order, fields, excerpts and report revision. No measured secondary trial fell back. Each engine cancelled all 10 superseded requests in the separate cancellation check.

| Search path | Query · pages | Trials | p50 ms | p95 ms | p99 ms |
| --- | --- | ---: | ---: | ---: | ---: |
| PostgreSQL | Dolphin · 4 | 100 | 164.956 | 171.357 | 174.776 |
| PostgreSQL | Dolphin · 3 | 100 | 164.167 | 169.996 | 172.178 |
| PostgreSQL | olph · 3 | 100 | 164.244 | 170.118 | 173.34 |
| Elasticsearch + PostgreSQL | Dolphin · 4 | 100 | 174.919 | 180.9 | 181.667 |
| Elasticsearch + PostgreSQL | Dolphin · 3 | 100 | 173.183 | 179.591 | 180.272 |
| Elasticsearch + PostgreSQL | olph · 3 | 100 | 174.504 | 181.197 | 182.729 |

### Time by phase

Independent p95s in milliseconds do not add up to the overall p95. Input includes debounce. Transport is browser request duration less service time. Directory includes both membership calls. The secondary column includes the index checkpoint and actual Elasticsearch round trip. Database includes the final permission and literal checks. Paint ends at frame presentation.

| Search path | Query · pages | Input | Transport | Directory | Queue | Database | Secondary | DOM | Paint |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| PostgreSQL | Dolphin · 4 | 31.3 | 58.61 | 58.516 | 0.194 | 18.459 | 0 | 1.689 | 6.519 |
| PostgreSQL | Dolphin · 3 | 30.2 | 58.871 | 58.566 | 0.145 | 18.311 | 0 | 1.684 | 5.975 |
| PostgreSQL | olph · 3 | 29.9 | 58.526 | 58.522 | 0.14 | 18.31 | 0 | 1.794 | 6.047 |
| Elasticsearch + PostgreSQL | Dolphin · 4 | 29.8 | 58.012 | 57.788 | 0.162 | 16.833 | 17.325 | 1.029 | 4.909 |
| Elasticsearch + PostgreSQL | Dolphin · 3 | 30.3 | 58.183 | 57.94 | 0.148 | 16.746 | 15.688 | 1.187 | 4.48 |
| Elasticsearch + PostgreSQL | olph · 3 | 31.3 | 57.986 | 57.67 | 0.152 | 17.256 | 15.196 | 1.149 | 4.386 |

The initial sign-in and first list took 419.39 ms with native search and 409.23 ms with the comparison enabled. The first four-result search before warm-up took 165.532 ms and 228.875 ms respectively. These are first requests from new browser sessions, with no attempt to evict operating system caches. Elasticsearch process startup took 13.73 s. Injected input, network and paint delays each increased the observed total. With two 130 ms directory delays, membership alone took 268.901 ms and 268.548 ms. Both controls failed the budget as expected, with presentation at 378.478 ms and 385.818 ms.

### Correctness, storage and refresh

Before correction the ordered results were p00037 (Markdown), p00027 (HTML), p00013 (repeated typed note) and p00004 (title). Publishing the Markdown correction left the last three for either query. The PostgreSQL transaction and journal acknowledgement took 50.89 ms. An immediate request rejected the stale secondary checkpoint and returned the current native result. Refreshing the changed page in Elasticsearch took another 71.73 ms. Two grant withdrawals also forced native fallback until checkpoint refresh, without rewriting text. Mei lost p00027 on the first withdrawal, the dual member retained it until the second, and Jo always saw nothing. The test checked both engines against each other and the separate fixture expectations.

The native GIN occupied 145,334,272 bytes and took 9.35 s to build. Elasticsearch used one shard, no replicas, a 1 GiB heap, no stored source and an additional 283,347,081 bytes of primary store immediately after refresh. Reindexing 51,024 page documents from the current PostgreSQL projection took 25.31 s, excluding cluster startup. This is additional to maintaining PostgreSQL for the source, grants, receipts, excerpts and fallback. The store reading can vary with segment merges.

The first wildcard-only experiment reached 447.321 ms at p95 for four pages. This was a profiling result. A later assertion in that experiment stopped the run because the harness had left the fallback flag unset for a reader with no access. The corrected harness explicitly checks this case in every complete run. Profiling showed thousands of candidate documents reaching the expensive full-text check. The comparison now indexes exact three-character sequences in a second field without positions or scoring. A conjunction of at most 16 such terms filters candidates before the wildcard check on the folded fragments. Only complete page-key lists reach PostgreSQL, which rechecks every permission, fragment, ranking and excerpt in one snapshot. The benchmark adapter never ships as a production connection option.

### Search as each reader

The [search scenarios](../../../../web/tests/connected/search.test.mjs) used 100 accessible pages plus 30 newer denied pages with the same deterministic fixtures as the timed run. “Dolphin” and “ oLpH ” yielded the same exact ordered rows, including field, edition and excerpt. Both denotes the reader with both grants.

| Reader | Visible results in order |
| --- | --- |
| Sam | p00037 Markdown, p00027 HTML, p00004 title |
| Mei | p00042 private note, p00037 Markdown, p00027 private note, p00013 Shared note |
| Both | p00037 Markdown, p00027 HTML, p00013 Shared note, p00004 title |
| Jo | None |

Text containing an image tag stayed plain text. No resource was fetched and no code ran. Deleted and unfinished notes were excluded. Keyboard navigation reached a second batch and restored the selected row on return. Revocation invalidated its continuation. A delayed private result could not survive a superseding request, source switch or identity change. An unavailable search showed a connection message, and an obsolete report match was checked again before opening.

## Publication and recovery

The [recovery rehearsal](../../../../web/tests/connected/recovery.test.mjs) published VIB-17, granted both groups, recorded Shared and Only me annotations and took a live snapshot with three display resources. It then saved Mei's calibration reminder, published the Markdown correction and withdrew Dynamics. The original listener was stopped and unreachable. Recovery replayed all three later journal entries into a separate empty PostgreSQL database, verified the resources and rebuilt the search projection.

| Fresh reader | Direct page and search after restore |
| --- | --- |
| Mei | Identical to the authorised pre-shutdown view. Both revisions opened. Search found the Shared observation, her private calibration and the latest correction. The phrase in Sam's private note stayed absent. |
| Dual member | Retained Test access to the Shared observation and the latest report. Neither private note contributed to the view or excerpts. |
| Sam and Jo | No list entry, search result or direct page. Restoring the older snapshot did not revive the Dynamics grant. |

The restored service first ran read-only. It declined writes, and the retired v1 protocol returned 404. When writes resumed with fresh sessions the previous epoch's request was rejected, and a new observation was immediately searchable. The previous private database format is also rejected by the server's store tests. Loading the plain web build without a repository passed the offline editor restart, document, tab and failure-recovery checks.

### Full-size recovery

Run `pnpm run bench:recovery` in `server/`. The [rehearsal](../../../../server/tests/recovery.ts) took a 1,959,269,807-byte snapshot with 52,028 resources in 9.43 s. The test then corrected p00037 and withdrew the Test grant from R-0027. Recovery replayed both records from the separately retained journal into an empty database and rotated the epoch. It verified and rebuilt all 51,024 pages. The seed uses repeated report templates with varied note text. Revalidating a corpus of unique reports may take longer.

| Rehearsal | Restore including verification (s) | Rebuilt GIN bytes |
| --- | ---: | ---: |
| Maintain GIN during each batch | 174.17 | 183,820,288 |
| Build GIN after loading all fragments and refresh table statistics | 156.53 | 143,835,136 |
| Also check revision order in one aggregate | 63.72 | 143,851,520 |

A first-mismatch query encouraged a nested loop that visited the report table for every page. Counting invalid histories let PostgreSQL check the full set with a hash join. [Recovery tests](../../../../server/tests/repository-backup.test.ts) reject both a stale report head and missing editions. An [injected rebuild failure](../../../../server/tests/repository-search.test.ts) rolled back the fragments and the index together.

For both “Dolphin” and “olph”, Sam saw p00027 and p00004. Mei saw p00042 and p00013. The dual member saw p00027, p00013 and p00004. Jo saw nothing. The test compared complete ordered rows and direct page views before and after recovery, including Mei’s private note. Neither Mei nor Jo could open p00027.

## Integrated release

On 27 December 2026, `pnpm run check` and `pnpm run build` passed in both packages at `739b7be`. The built editor also passed `pnpm run test:release` in `web/`. The [machine-readable results](search-results.json) contain the six sets of individual presentation times, component percentiles, access checks, query plans, storage measurements, concurrent readers, directory sweep and recovery runs. The initial regression baseline above describes the retired private workflow. These results apply to the successor.

| Suite | Verified |
| --- | --- |
| Server | 47 tests, including disposable PostgreSQL databases, recovery failure and cancellation |
| Web | 177 unit tests, 262 Chromium tests, two-tab checks and three presentation trace tests |
| Standalone release | Restarted Chromium with the same profile, tested offline imports, drawings, two tabs and retry after a failed save |
| Connected release | 31 tests including both save orders, private annotations, revocation, corrections and read-only recovery |
| Search | 600 measured rare searches plus 400 interleaved controls, with a real secondary round trip on each timed Elasticsearch trial |

There were no skipped or cancelled tests. The service, browser fixtures and both database processes shut down and disposable storage was removed. The final report uses every measured trial from the last release run. Recomputing the nearest-rank percentiles from `totalsMs` reproduced all six rows. All 600 required trials finished below 200 ms. The release criterion is the p95 of each case.

| Slowest required p95 in each complete run (ms) | Standalone comparison | First full release | Final full release |
| --- | ---: | ---: | ---: |
| PostgreSQL | 169.685 | 171.499 | 171.357 |
| Elasticsearch + PostgreSQL | 181.010 | 181.253 | 181.197 |

All three runs used the same seed and controlled directory. The independent slow-directory check reached 378.478 ms on the native path. Production approval still requires a representative tenant and network measurement.
