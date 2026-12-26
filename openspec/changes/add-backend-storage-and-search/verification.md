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

Keep literal substring matching. It costs about 68.6 MiB extra for this library, roughly 4.5% of the measured database, and finds fragments inside words. These observations apply to this fixture and machine. Only the end-to-end release run can establish whether the 200 ms target holds.
