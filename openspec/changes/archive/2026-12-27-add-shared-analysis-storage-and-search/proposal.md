# Proposal

## Why

Sam and Mei need to review the same bearing vibration report, see each other's observations and keep individual hypotheses private. The [private-library implementation](../../add-backend-storage-and-search/proposal.md) isolates them in separate databases and treats independent saves as competing versions, so it cannot fulfil the [shared analysis contract](../../../specs/analysis-repository/spec.md).

## What Changes

- **BREAKING** Replace the branch's private account backend, API and device sync with one shared repository. Start with an empty repository. There is no account data to migrate. Keep **This browser** and **Analyses** as the two page sources.
- Store the canonical repository in PostgreSQL. Compare its native trigram search with a separate Elasticsearch index over the same workload even if PostgreSQL meets the latency target. Keep access and final results under PostgreSQL control.
- A grant to any of an engineer's Microsoft Entra ID groups opens one analysis, including its pages, retained revisions and display assets. Removing the last grant stops subsequent reads and writes, even from an open page.
- Let authorised operators publish a report, append a correction and manage group grants through a restricted tool. Engineers annotate a read-only background. They choose an authored **Shared** or **Only me** layer before writing.
- Save each author's changes independently. Keep one page and one set of annotations across revisions. Preserve other authors' work on retry, Undo, delete and recovery. Filter private content before constructing any response, including search results and derived metadata.
- Search titles, committed typed notes the reader can access and readable text in the latest published HTML or Markdown revision. Match literal substrings ignoring case. Return each page once. Require the exact three or four expected results at **p95 below 200 ms** from final input to presentation over 50,000 accessible pages.
- Require a connection for repository content. Keep browser-only editing and offline title search. Never upload a browser page automatically or infer an audience from visibility.
- Cover the [VIB-17 review](../../../../docs/analysis-repository.md) and repair branch tests still using retired classroom fixtures. Live cursors, simultaneous editing of one text box, OCR, searching older report text and a deployment platform change are out of scope.

## Capabilities

### New Capabilities

- `analysis-publication` covers controlled report intake, corrections, grant administration and safe restoration.
- `analysis-sync` covers independent saves, retries, conflicts and refresh of authorised annotations.
- `analysis-search` covers eligible content, ranking, pagination, revocation and the measured search target.

### Modified Capabilities

- `analysis-repository` specifies how current membership and reader-specific responses protect every access path.
- `page-library` separates online repository discovery from local pages and retires the private account library.
- `page-layers` defines authorship, audience selection and reader preferences on repository pages.
- `page-history` preserves the author's Undo and Redo across other engineers' saves.
- `editor-presentation` makes destination, audience, access and pending work clear before input and on failure.

## Impact

Replace the connected paths in the [service](../../../../server/src/repo/server.ts), [editor](../../../../web/src/library/workspace.ts), identity integration, storage, search index, recovery tools and release harness. Reuse the passive importer. Provision a dedicated PostgreSQL database with `pg_trgm`, a protected recovery journal and an access-aware API. Benchmark Elasticsearch independently and record the operational trade-offs before choosing whether to run a secondary index. The [design](design.md) supersedes the unarchived private plan. Its owner-only deltas must stay out of the active specifications. Browser documents and their existing formats remain intact.
