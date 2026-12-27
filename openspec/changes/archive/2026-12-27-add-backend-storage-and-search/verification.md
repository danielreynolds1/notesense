# Verification of backend storage and search

## Database measurement, 26 December 2026

Run `cd server && pnpm run bench:index` from a checkout with both packages installed. Repeat the command to seed another empty, temporary database. The first run here used the same compiled seed and measure functions with a retained temporary database for inspection. The second used the command with automatic cleanup.

Both runs used an Apple M2 with 16 GiB RAM, Node 26.15.1 and SQLite 3.54.1. Seed 20261226 produced 50,000 active pages and 24,954,014 words in the active text rows. Other-owner, old-edition and Trash controls were present. The fixture checked exact IDs and source fields against a direct scan before and after replacement, then again after rebuilding. Each measurement used ten warm-ups and 200 fresh searches on the disk-backed database. Times include constructing the result. Network, browser input and drawing are measured separately.

| Query and state | Hits | Reply bytes | First p50 / p95 / p99 (ms) | Repeat p50 / p95 / p99 (ms) |
| --- | ---: | ---: | --- | --- |
| Dolphin before replacement | 4 | 763 | 0.811 / 0.849 / 1.034 | 0.844 / 0.981 / 1.615 |
| Dolphin after replacement | 3 | 580 | 0.829 / 0.869 / 0.920 | 0.832 / 0.855 / 0.906 |
| olph after replacement | 3 | 578 | 0.851 / 0.923 / 1.184 | 0.856 / 0.894 / 0.933 |
| the, first window | 20 | 4,912 | 0.258 / 0.290 / 0.728 | 0.265 / 0.288 / 0.409 |

The rare-query plan used FTS5 virtual index 0:M1, a fragment rowid lookup, a temporary distinct set of matching page IDs, a primary-key lookup on pages and a temporary ordering tree. SQLite's authorizer recorded only events, fragments, lookup, lookup_idx and pages. The common-term window read events, fragments, pages and the library and cursor metadata. Neither path read page revisions, items, editions, images or other object data. Process physical read deltas for each warm series were zero except for 163,840 bytes in the first common-term series. Resident pages still incur logical reads.

| Storage or operation | First run | Repeat |
| --- | ---: | ---: |
| Database after optimisation and checkpoint | 1,605,898,240 bytes | 1,605,898,240 bytes |
| Optimised external-content trigram index | 100,737,024 bytes | 100,737,024 bytes |
| Optimised whole-word comparison on the same text | 28,774,400 bytes | 28,774,400 bytes |
| Seed | 44.89 s | 44.76 s |
| Stage, verify and publish one Markdown replacement | 36.99 ms | 21.49 ms |
| Rebuild and check the index | 15.90 s | 15.93 s |

Keep literal substring matching. It costs about 68.6 MiB extra for this library, roughly 4.5% of the measured database, and finds fragments inside words. These observations apply to this fixture and machine. The production measurements below include the full path from input to presentation.

## Search in the production editor, 26 December 2026

From the repository root run `(cd web && pnpm run bench:search)`. Repeat with `(cd web && pnpm run test:release)`. See the setup and measurement instructions (`git show dda8ea6:web/README.md`) and [recorded metrics](search-results.json) for all phase, size and diagnostic percentiles. Each command creates a new disk fixture and account, then destroys them. The measured builds correspond to `0bb732b` and `d60fd32`. Between runs, a connected test caught an overly short retry after a sync failure. The repeat includes the one-second retry floor. The search path and timing checks are unchanged.

Both runs used an Apple M2 with 16 GiB of RAM and a local SSD, Darwin 27.3.0, Node 26.15.1, SQLite 3.54.1 and Chromium 161.0.8219.4 with a 1440 × 1000 foreground viewport. The driver waited for a completed change cursor and 50,002 catalogue rows in IndexedDB, covering 50,000 active pages and both Trash entries. The service searched 24,954,014 words for the same seed and controls as the direct test. The browser used a warm connection with 50 ms simulated round trip, 20 Mbit/s download and 5 Mbit/s upload. Each rare case had 10 warm-ups and 100 timed trials interleaved with other terms. Every trial required a fresh request for the final query, the exact ordered IDs, matching fields and worksheet editions, and a presented frame. The benchmark used no result cache and discarded no slow trials.

| Query and state | Encoded body / transfer (bytes) | First p50 / p95 / p99 (ms) | Release p50 / p95 / p99 (ms) |
| --- | ---: | --- | --- |
| Dolphin, four hits | 763 / 1063 | 111.235 / 119.300 / 122.575 | 112.612 / 121.300 / 122.880 |
| Dolphin, three hits | 580 / 880 | 111.478 / 118.592 / 123.107 | 113.121 / 120.779 / 122.901 |
| olph, three hits | 578 / 878 | 112.845 / 120.101 / 121.709 | 112.272 / 119.534 / 122.656 |

All six nearest-rank p95 values were below 200 ms. The clock starts at the timestamp of the final trusted input event. Chromium's trace must link the correct dialog paint to the same frame's presentation. The test rejects a response or DOM update without a matching frame. The initial order was Markdown `p00037`, HTML `p00027`, typed note `p00013`, title `p00004`. Replacing the Markdown edition removed only the first page. Repeated matches in the typed note produced a single page result.

### Where the time went

Medians in milliseconds in the release run. Input includes the 35 ms debounce. Transport is browser request duration minus service time. It includes browser and connection overhead. Service includes authentication, queuing and the SQLite worker. DOM covers response completion to the verified result update. Paint covers the remaining time to presentation. Individual percentiles need not add to the total. The transfer figures come from Chromium Resource Timing and include its estimate of response overhead.

| Query and state | Input | Transport | Service | Of which SQLite | DOM | Paint |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Dolphin, four hits | 40.100 | 57.690 | 4.921 | 3.285 | 3.226 | 7.264 |
| Dolphin, three hits | 39.900 | 56.735 | 5.243 | 3.368 | 2.962 | 9.514 |
| olph, three hits | 39.200 | 56.629 | 5.446 | 3.831 | 3.080 | 8.153 |

The three baseline calibration trials had a median of 115.247 ms. Injecting 90 ms separately at each stage produced 205.223 ms for delayed input, 198.143 ms for delayed transport and 193.801 ms for delayed paint. The dedicated failure check, `NOTESENSE_BENCH_PAINT_MS=120 pnpm run test:release`, completed the correctness checks and rejected the four-hit p95 of 231.918 ms. An ordinary server check deliberately substitutes an obsolete edition and requires the correctness check to reject it.

An earlier trial exposed a race in the benchmark. A promise for an IndexedDB read could be accepted before its value was checked. We repeated both measurements after making catalogue completion and the replacement version explicit prerequisites. No earlier timing enters these results.

### Other workloads

| Query or condition | Trials per run | First p50 / p95 / p99 (ms) | Release p50 / p95 / p99 (ms) |
| --- | ---: | --- | --- |
| the, first 20 | 50 | 117.317 / 125.545 / 127.898 | 118.523 / 123.756 / 127.155 |
| a | 50 | 115.996 / 124.056 / 124.246 | 117.841 / 123.387 / 127.045 |
| ph | 50 | 118.645 / 126.734 / 129.009 | 116.782 / 123.824 / 124.841 |
| zzzznoresults, no hits | 50 | 107.359 / 114.141 / 115.456 | 108.001 / 113.958 / 119.032 |
| the, windows 2–11 | 10 | 82.772 / 90.474 / 90.474 | 81.056 / 87.551 / 87.551 |
| Dolphin after cancelling zz | 10 | 108.909 / 123.510 / 123.510 | 111.117 / 114.964 / 114.964 |
| Dolphin during sync | 10 | 109.696 / 121.871 / 121.871 | 107.982 / 118.657 / 118.657 |

The browser aborted all ten obsolete requests in each run. In each run, the service accepted 28 changes to an unrelated page during the concurrent search trials. The ten-sample diagnostics describe those runs only. Neither the diagnostics nor startup measurements enter the rare-query threshold.

| One-time cost | First | Release |
| --- | ---: | ---: |
| Seed (s) | 44.998 | 44.912 |
| Service restart (ms) | 17.953 | 17.932 |
| Sign-in and catalogue on loopback (ms) | 1889.175 | 1844.783 |
| First search after restart (ms) | 112.259 | 105.212 |
| Publish replacement (ms) | 19.898 | 22.321 |
| Rebuild and check index (s) | 15.798 | 15.770 |

The first search used the reference network after restarting the service. The OS file cache remained intact. The release database occupied 1,605,914,624 bytes, including 100,737,024 for trigrams. A whole-word comparison on the same text took 28,774,400 bytes. Temporary journals and backups need additional room.

### Concurrent access to one owner's library

From the repository root run `(cd server && pnpm run bench:readers)`. Thirty-three distinct login sessions for one test owner shared the same 50,000-page library. Each active reader kept one search in flight, with ten warm-ups and 100 consecutive requests. A separate session continuously updated the title of another page during the last run. Each reply had to match all four expected pages, fields, editions and their order.

| Readers | Writes completed | Searches | Searches per second | Search p50 / p95 / p99 (ms) |
| ---: | ---: | ---: | ---: | --- |
| 1 | 0 | 100 | 1019 | 0.967 / 1.030 / 1.063 |
| 8 | 0 | 800 | 3365 | 2.282 / 2.696 / 5.060 |
| 32 | 0 | 3200 | 3534 | 8.883 / 10.374 / 11.146 |
| 32 | 105 | 3200 | 3239 | 9.685 / 11.074 / 12.492 |

An initial stress run exposed a rejected save because queued reads consumed the allowance for waiting writes. The worker pool now allows up to 24 queued writes per owner and 128 queued operations in total. A regression test (`git show dda8ea6:server/tests/database.test.ts`) reproduced the failure before the fix and verified both limits afterward. The table shows the rerun with the default four workers. Every search and write succeeded.

Writes took 9.302 / 11.098 / 11.746 ms at p50 / p95 / p99. These are in-process Fastify timings including session validation, worker queues, SQLite and response encoding. They exclude network transport and browser rendering. Distinct users, permission checks, cross-library search and simultaneous edits of the same page need their own tests. See scale and sharing (`git show dda8ea6:server/README.md`).

## Release and recovery checks

Both packages passed `pnpm run check` and `pnpm run build`. The server ran 55 tests. The editor ran 170 unit tests, 306 Chromium tests, the real two-tab checks and 3 trace tests. The editor's `pnpm run test:release` passed the standalone production checks, 29 connected tests and the timed search gate above. The connected tests used a loopback OpenID Connect issuer and disposable profiles. They did not use a production identity provider.

- **Standalone** — With no service, the built editor survived closing and reopening Chromium. Ink, text, worksheet assets, view settings, tab ownership and failed local saves remained usable.
- **Two devices** — The worksheet journey (`git show dda8ea6:web/tests/connected/journey.test.mjs`) copied an illustrated page with two editions and 3,025 strokes. One dot sent one insert and a one-point stroke in a 272-byte PATCH body. The other device fetched one item in a 169-byte response. The sizes are observations from that run and exclude transport headers and separate metadata. The test checks the exact payloads, which can vary by a few bytes between runs. No unchanged ink, layout or image bytes travelled again. The test also covered offline restart, a lost acknowledgement, conflict recovery, deletion, expiry, search membership and a second account.
- **Upgrade** — The schema test (`git show dda8ea6:server/tests/upgrade.test.ts`) upgraded a database from schema v4 to v5, compared the editable page to the original, found its title and typed note, then checked removal and the first lifecycle checkpoint.
- **Backup and rollback** — The server rehearsal (`git show dda8ea6:server/tests/recovery.test.ts`) checked both saved versions, objects, ownership, intervening removal, restoration and expiry. Corrupt snapshots and unrelated history failed closed. The browser rehearsal (`git show dda8ea6:web/tests/connected/recovery.test.mjs`) restored a live backup into an isolated directory, verified surviving search hits and a later Trash entry, revoked old sessions and started a compatible read-only service. Reauthenticating the offline device protected both an unsent edit and a newer acknowledged page without overwriting the recovered originals. A new copy stayed queued through a rejected write. Reopening writes let both copies sync under fresh IDs.
- **OpenSpec** — `openspec validate add-backend-storage-and-search --strict` passed.
