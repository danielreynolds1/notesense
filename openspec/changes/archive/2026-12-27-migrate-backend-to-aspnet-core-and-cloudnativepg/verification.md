# Migration verification

## Compatibility baseline

On 27 December 2026, before retiring the TypeScript server at `05c4fb6`, the connected build and all 47 server tests passed on macOS arm64 with Node 26.15 and disk-backed PostgreSQL 18.7. The [v2 HTTP fixture](../../../../web/tests/connected/protocol.test.mjs) passed through a separate process with a loopback issuer. It follows server-issued credentials, versions, cursors and resource references, checks the editor's JSON tuples, HTTP statuses and private response headers, and verifies binary lengths, SHA-256 digests and PNG signatures. Both the ordinary shutdown and failed startup tests verified the listener became unreachable.

Use `cd web && node tests/reference/export.mjs` after installing frontend dependencies and Playwright Chromium. The [reference exporter](../../../../web/tests/reference/export.mjs) compares two independent worker conversions before checking the stored fixtures. Regenerate deliberately with `--update` after reviewing editor changes.

All 33 connected tests passed with the HTTP adapter, including snapshot recovery, correction, private and shared editing, interrupted saves, offline access and search. The reference fixtures contain 10 HTML and 16 Markdown fragments, three normalised images and four rejected inputs. Frontend type checking and lint passed.

## Release decision

**Production approval withheld.** The controlled runs use synthetic tenants and synthetic reports. No representative Microsoft Entra tenant, workload assignments or approved external cluster were available. The local performance gate and the Kubernetes recovery drill do not satisfy that requirement. The [deployment guide](../../../../deploy/README.md) and [production acceptance checklist](../../../../backend/identity.md#production-acceptance) carry the same decision.

### Representative Entra checks

| Required evidence | Status |
| --- | --- |
| Separate reader and workload registrations, consent, app roles and rejected mixed credentials | Unverified in tenant |
| Direct and nested memberships, overlapping grants, group overage and a decisive membership on a later Graph page | Unverified in tenant |
| Token renewal across replicas, throttling, revocation and failed renewal | Unverified in tenant |
| 100 or more browser trials for each of four-hit `Dolphin`, three-hit `Dolphin` and three-hit `olph` with a measured 50 ms client round trip | No live p95 values |
| Site-specific access policies, independent storage failure domains, archive retention and recovery rehearsal | Unverified on target infrastructure |

Do not switch production traffic until every row has reviewed evidence. Use a representative protected installation and fresh directory resolution for every operation. Reject any wrong or timed-out result, or an unrounded nearest-rank p95 of 200 ms or more for any case. Keep only redacted measurements with the release record.

## Clean checkout on 27 December 2026

A fresh, independent shallow clone at `3beb32b` contained neither retired server files nor previous dependency or build directories. It stayed clean after the checks. Versions were macOS 27.3 arm64, .NET SDK 10.0.302, local .NET 10.0.10, Linux container runtime 10.0.16, Node 26.15.1, pnpm 12.30.1, Chromium 161.0.8219.4, Docker 29.6.1 and OpenSpec 2.4.2. The test database and object store were disposable. All 525 counted tests passed with no skips.

| Check | Outcome |
| --- | --- |
| Frozen package installs, peers, locked NuGet restore and Release compilation | Passed with no build warnings or errors |
| .NET tests against real PostgreSQL, standby and versioned storage | 29 passed |
| HTTP integration with Elasticsearch enabled | 21 passed |
| Connected editor with the REST-published fixtures | 33 passed |
| Frontend units, browser tests and trace controls | 177 + 262 + 3 passed |
| Multi-tab, standalone restart, offline editing, Unicode and converter reference checks | Passed |
| .NET formatting, frontend formatting, lint and type checking | Passed |
| Management OpenAPI and 22 examples | Passed |
| Linux API, converter and maintenance image inspection | Passed, including seven converter tests repeated without network and command-line smoke checks |
| Strict OpenSpec validation | 16 existing specs and this change passed |
| External production checks | Outstanding as listed above |

The [offline audit](../../../../integration/audit-search.mjs) rechecked the stored trials from the clean checkout. Negative controls rejected an incorrect revision, a shortened total, a missing secondary lookup, smoke-only evidence and a pending journal position.

## Reproduce the local checks

Use a clean checkout, Docker, OpenSSL, Bash, curl, jq, uv and the pinned SDK. Install Chromium through Playwright. Set `NOTESENSE_ELASTICSEARCH_HOME` to a verified, extracted Elasticsearch 9.6.0 distribution. Run the following from the root. The browser measurement should be run separately on an idle host. The [cluster driver](../../../../integration/cluster/README.md) is a separate destructive test restricted to its own disposable deployment.

```sh
pnpm --dir integration install --frozen-lockfile
pnpm --dir web install --frozen-lockfile
pnpm --dir web peers check
pnpm --dir web exec playwright install chromium
pnpm --dir web run build:connected
(cd backend && dotnet format --no-restore --verify-no-changes)
pnpm --dir integration run test:contract
pnpm --dir integration run test:dotnet
pnpm --dir integration run test:api
pnpm --dir web run check
(cd web && node tests/reference/export.mjs && node tests/reference/unicode.mjs)
(cd web && node tests/benchmark/release.mjs)
pnpm --dir web run test:connected
integration/images.sh
openspec validate --all --strict --no-interactive
```

## Controlled browser and search comparison

**Use PostgreSQL for serving.** Native `pg_trgm` plus a literal recheck had the lower p95 in every case. Elasticsearch adds a second index and a freshness dependency. Its test-only adapter never supplies the authority to display a result. A separate PostgreSQL process checked the authorised results, including changes to versions, grants, private notes and fallback while the secondary was stale.

The [first raw run](controlled-search-1.json.gz) used the benchmark at `9a715f7` on 27 December 2026. Apple M2, 16 GiB, macOS arm64, local SSD, PostgreSQL 18.7, Chromium 161.0.8219.4 at 1440 × 1000, Node 26.15.1 and Elasticsearch 9.6.0 with a 1 GiB heap. Seed 20261226 produced 50,000 distinct accessible pages with 24,949,883 eligible words, 66,750 grant memberships, 1,024 extra newer denied pages and 353,074 search fragments. The relay charged 25 ms in each direction, with Chromium limited to 20/5 Mbit/s. The synthetic directory charged 25 ms on each of two calls per protected operation.

The [trace](../../../../web/tests/benchmark/searchTrace.mjs) starts on the final input event and follows the correct results paint to presentation of that frame. Each case used 10 warmups, 100 measured trials and interleaved controls. The gate checks each unrounded nearest-rank p95 against a strict 200 ms limit. Every trial must complete, issue one final uncached request and present the exact ordered identities, fields, revisions and excerpts. All 600 passed. Times are milliseconds.

| Case | PostgreSQL p50 | p95 | p99 | Max | Elasticsearch + PostgreSQL p50 | p95 | p99 | Max |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Dolphin, four | 166.249 | 171.312 | 174.731 | 176.165 | 173.691 | 181.861 | 184.905 | 184.937 |
| Dolphin, three | 164.590 | 172.464 | 176.161 | 177.709 | 174.073 | 180.936 | 185.349 | 196.089 |
| olph, three | 165.448 | 169.753 | 171.778 | 172.178 | 175.028 | 180.862 | 183.102 | 186.574 |

The dual-group reader saw `p00037` (Markdown, first revision), `p00027` (HTML, first revision), `p00013` (typed note with repeated infix) and `p00004` (title). Only the first disappeared on correction. The [oracle](../../../../integration/workload.mjs) also checks Sam, Mei and Jo, including private text and a removed layer. The raw record retains every trial, control results, timing components, query plans, cold samples, reader expectations and secondary freshness comparisons. Reproduce with the [benchmark instructions](../../../../web/README.md#reproduce-the-repository-search-measurement). Audit a saved run from the repository root with integration dependencies installed.

```sh
for run in openspec/changes/archive/2026-12-27-migrate-backend-to-aspnet-core-and-cloudnativepg/controlled-search-*.json.gz
do
  node integration/audit-search.mjs "$run" || exit 1
done
```

### Cost and failure controls

- PostgreSQL held 1,392,047,807 database bytes. The projection including indexes used 623,566,848 bytes, including 143,826,944 bytes for the GIN index. The initial seed and build took 50.389 s, including 29.081 s rebuilding search. The rare plan used a bitmap scan on `fragment_infix`. PostgreSQL search-stage p95 was 16.026, 16.305 and 16.015 ms. The corresponding directory p95 values were 58.134, 58.073 and 58.092 ms. These percentiles are computed independently.
- The extra engine started in 13.958 s and indexed 51,024 pages in 24.917 s using another 283,350,729 bytes. The correction was acknowledged in 322.432 ms. Reindexing that one page took 85.156 ms. The two subsequent access changes needed zero document replacements. All 16 secondary checks matched independent PostgreSQL results, including the expected fallback after changes. The secondary round trip alone added p95 values of 14.365, 14.102 and 13.137 ms.
- In the separate load phase 16 reader sessions made 1,113 correct searches over 8.953 s while a writer appended 24 strokes and a publishing pipeline uploaded 24 revisions. No synthetic directory delay was added here. End-to-end HTTP p95 was 71.652 ms, service p95 17.904 ms and queue p95 0.001 ms. Annotation p95 was 77.531 ms and upload p95 388.856 ms. All 53 positions were externally confirmed with zero pending rows. This short stress run is not a production throughput estimate.
- The browser aborted 10 of 10 obsolete requests per engine. The replacement searches had p95 172.060 ms for native and 182.461 ms for the paired engine. Separate integration controls observed cancellation during directory and SQL work. Deliberately delayed input, transport and paint increased measured elapsed time. Two 130 ms directory calls yielded 373.700 ms and correctly failed the gate.

The delay sweep used five control trials per setting. The p95 for five samples is the slowest sample. These results show sensitivity to directory latency. They cannot substitute for representative tenant measurements.

| Graph pages × injected ms per page | Native p95 ms | Paired p95 ms |
| --- | ---: | ---: |
| 1 × 0 | 107.475 | 114.855 |
| 1 × 25 | 137.878 | 148.116 |
| 2 × 10 | 134.272 | 139.388 |
| 2 × 25 | 166.158 | 174.089 |
| 2 × 50 | 220.905 | 224.725 |
| 2 × 90 | 300.473 | 308.581 |

### Clean checkout repeat

The [second raw run](controlled-search-2.json.gz) used the Release build at `3beb32b` in the clean checkout. The corpus, machine, Chromium build, network settings, directory delays and expected results matched the first run. The offline audit verified 100 trials per case per engine. All 600 results were correct and all six p95 values were below 200 ms.

| Case | PostgreSQL p95 ms | Max ms | Elasticsearch + PostgreSQL p95 ms | Max ms |
| --- | ---: | ---: | ---: | ---: |
| Dolphin, four | 173.479 | 174.783 | 185.182 | 227.682 |
| Dolphin, three | 172.808 | 231.548 | 183.530 | 186.256 |
| olph, three | 173.995 | 175.179 | 182.939 | 187.988 |

Two trials exceeded 200 ms, one per engine. The 231.548 ms native trial included 80.590 ms in directory resolution and 30.619 ms in database work. In the separate delay sweep, two 50 ms directory calls pushed native p95 to 221.360 ms. Production acceptance therefore depends on measuring the real directory path.

The native GIN index used 143,851,520 bytes. The extra index used 283,350,729 bytes and took 25.895 s to build. During 24 edits and 24 uploads, 16 readers completed 1,115 correct searches in 9.302 s. HTTP p95 was 83.220 ms, queue p95 0.002 ms, edit p95 86.607 ms and upload p95 457.583 ms. All 53 journal positions were confirmed.

## Kubernetes continuity and recovery

The first [rehearsal](../../../../integration/cluster/README.md) used three local K3s 1.37.4 nodes under k3d 5.9.0, CloudNativePG 1.31.0, PostgreSQL 18.7, cert-manager 1.22.0, the Barman Cloud plugin 0.16.0 and separate TLS RustFS 1.1.0 services. The disk-backed database had three instances with two streaming quorum standbys and required synchronous acknowledgement from one. The API and converter each ran two replicas. The test gateway and witness sidecars ran separately from the release images. Identity traffic used a synthetic issuer. A single physical host and synthetic object-store policies limit these results to the rehearsal.

- The gateway could reach only the API. An unrelated pod could reach none of the three services. The API could reach PostgreSQL and the converter. The converter had no service account token, database credentials or egress to the journal. Runtime role checks verified TLS and denied schema creation, activation, mutation of history and changes to audit. A rollout reached three API pods with at least two ready. The configured worst case including drains was 115 connections against 125 for the role and 160 for PostgreSQL. Observed rollout connections peaked at three in this light-load check.
- Three distinct API pods handled one review over a non-affine Service. The callback worked once, refresh happened once, search returned 20 then 3, a lost edit reply reconciled and an interrupted upload published once. Logout while blocked stopped both reads and writes. A removed grant blocked both pods. The monitor detected a missing checkpoint and a forced late backup. WAL progressed and the configured recovery window was 30 days. Elapsed retention has not been observed for 30 days.
- Deleting the primary during a blocked save returned unavailable in 101 ms. The repeat failover selected a new primary in 4.330 s and both API pods passed readiness in 9.583 s. An active session and continuation survived with the same epoch. A cursor from an earlier login was correctly rejected. Both pods retained the withdrawal and deletion. The same save retried on both had one receipt, one note and one change. The first attempt had used an earlier session's cursor as the continuity control. The corrected drill verifies both bindings.
- The base at position 121 took 175.274 s. An isolated three-instance physical restore took 66.522 s. Both a foreign copy and the lagging copy stayed live but unready, with protected requests returning 503. A stale checkpoint, wrong seal and activation before fencing were refused. The approved restore verified and replayed 11 later records through position 132 and rebuilt 353,413 fragments in 39.481 s. This includes job scheduling and verification. The full-catalogue drill uses a complete violation count during integrity checks to avoid a quadratic first-row plan.
- Every page window matched independent SQL before cutover, during private verification and after activation. Sam saw 33,300, Mei 33,451, the dual member 50,001 (the 50,000 plus a separate recovery worksheet) and Jo zero. Each pass verified eight exact search cases, a digest over the full projection, retained layouts and images, the bound annotation, the deleted text, private exclusions and the withdrawn reader. The three passes took 34.680 s, 30.765 s and 34.363 s respectively.
- The old writer was fenced in 12.596 s. Its checkpoint was then rejected. Activation took 37.494 s and required the approved seal, a new epoch, purged login material and new protection keys. Old and preview sessions, cursors, editor writes and pipeline retries failed on the new service. A bad rollout was undone to the compatible ASP.NET Core configuration in the same installation. A new edit survived with one receipt at position 133. This exercise did not redirect data to the retired service.

The physical restore, replay, comparisons, fencing and activation durations are separate measurements. They exclude time for operator approval and do not form a production recovery-time commitment.

### Fresh installation repeat

For the second rehearsal, `integration/cluster/rehearse.sh full` installed the operators and the release images in a new disposable cluster. Separate installer checks refused the wrong Kubernetes context and a damaged operator manifest. Setup at position 31 preserved the epoch, journal, credentials, reports, annotations and search rows. The rollout kept two pods ready and peaked at three API pods and seven database connections.

- The primary failed during a save. The caller saw an unavailable response in 103 ms. Promotion took 3.134 s and both API pods were ready in 6.617 s. The save retry produced one edit. The deletion and access withdrawal survived.
- The base at position 37 took 280.197 s. Restoring it took 66.510 s. The foreign and lagging databases refused traffic. Verified replay took 39.471 s to apply five records through position 42 and rebuild 353,182 search fragments.
- The live, private restore and active restore comparisons took 30.378, 36.591 and 37.943 s. All four page counts matched the first rehearsal. All eight search cases and the projection digest agreed across the three stages. Fencing took 12.603 s and activation took 39.559 s. The rollback exercise preserved the activated epoch and the new write at position 43 with one receipt. The driver removed the cluster.
