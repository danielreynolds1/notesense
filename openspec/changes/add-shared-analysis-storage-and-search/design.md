# Design

## Context

See the [proposal](proposal.md) and the [worked review](../../../docs/analysis-repository.md). The starting point is the rebased branch at `dda8ea6`. The [existing repository requirements](../../specs/analysis-repository/spec.md) are already active. The [private change](../add-backend-storage-and-search/design.md) is still unarchived. This plan replaces it entirely. Leave its owner-only operations, whole-page conflict copies and unfiltered layer search out of the active specs. Reuse its passive importer, fragment extraction, search measurements and transaction patterns.

The current [login](../../../server/src/auth.ts) provisions an owner. [Database selection](../../../server/src/database.ts) opens that owner's SQLite file. The [publisher](../../../server/src/publication.ts) checks a single page version and [patch resolution](../../../server/src/resolve.ts) rebuilds the stack from the supplied order. In a disposable check, two sessions editing different layers from one base got a success and a conflict. Omitting a layer from an explicit order removed it. A partial view in this protocol could destroy invisible work.

The [private benchmark](../add-backend-storage-and-search/verification.md) and a post-rebase rerun (115.7–116.9 ms p95 across the three cases) establish a useful baseline. The [reader test](../../../server/tests/readers.ts) uses 32 sessions for one owner. Neither exercise measures the cost of independent authors or directory membership.

## Goals / Non-Goals

**Goals**

- Keep a single canonical report, one copy of each annotation and an index whose size depends on content, independent of the number of readers.
- Make a reader's permitted view the unit of delivery and an author's specific changes the unit of mutation.
- Retain the flat page result, avoid reading canvas payloads during search and measure the complete path a user experiences.

**Non-goals**

- No continuous co-editing protocol, distributed database, cluster deployment or redesign of the local document format.
- No account migration, parallel private backend, conversion of browser documents, change of an existing audience or offline repository cache.

## Decisions

### 1. Use one repository database per installation

Start with one configured Entra tenant, a single service host and a fresh `repository.sqlite` on durable local storage. Replace the owner registry and per-owner files. Keep sessions and delegated credentials in a separate ephemeral server store that is invalidated at restart. Reuse the [worker pool](../../../server/src/pool.ts) with a distinct repository job type, bounded reader connections, fair scheduling and a single write queue keyed by the repository. Keep directory I/O, parsing and preview outside write transactions. Use SQLite foreign keys, full synchronous commits, WAL and the existing FTS5 startup check.

| Record | Identity and useful access paths |
| --- | --- |
| Principal, group, analysis | Tenant and immutable object ID for identities. Stable analysis ID and separate display reference such as VIB-17. Unique grant pair with indexes in both directions. |
| Page, report revision, resource | Stable page ID under one analysis. Immutable ordered revision IDs with a current pointer. Composite references bind every approved layout, region and image to its page and revision. |
| Layer, item | Stable opaque layer ID, page, author, fixed audience, name and version. Unique folded names within page and author. Item IDs and order belong to a layer. Keep removal markers for replay and recovery. |
| Search fragment | One row per logical part of a title, note or current report. Store page, source identity, nullable layer reference, ordinal, original and folded text. Index source keys and page lookups. |
| Change, receipt, clock | Separate changes all analysis readers can see from each author's private changes. Track report and Shared recency per page and private recency per page and author. Bind outcomes to actor and operation. |

Enforce parentage with composite foreign keys and check the authenticated tenant everywhere. A personal database per reader would multiply report storage and make revocation and search across contributors expensive. A database per group would duplicate VIB-17 and split independent edits. One store keeps authorisation, publication and indexing transactional. [SQLite WAL](https://sqlite.org/wal.html) serialises writers, so sustained write contention or a requirement for multiple active hosts is a reason to reassess with the same workload against a client/server database.

### 2. Resolve access before returning any representation

Use the current same-origin code flow, PKCE, rotated session, origin and CSRF checks. Configure a tenant-specific issuer, validate issuer, audience, nonce, expiry and tenant, and identify the engineer by the verified tenant and object IDs. Display names are labels. Remove automatic provisioning of a private library. See [Microsoft's identity claim reference](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference).

For each protected operation, call [Microsoft Graph transitive membership](https://learn.microsoft.com/en-us/graph/api/user-list-transitivememberof?view=graph-rest-1.0) at `/me/transitiveMemberOf` with a server-held delegated `User.Read` token. Follow [all pages](https://learn.microsoft.com/en-us/graph/paging) on the configured Graph origin, take only group object IDs and ignore client membership lists and incomplete token group claims. Keep delegated credentials out of browser storage and logs. Resolve membership once per request, with no reuse of positive results across requests. A partial listing, timeout, throttle or failed renewal fails closed. Return a generic unavailable or sign-in state and respect retry guidance. This choice adds directory latency but avoids granting access for the lifetime of an old login.

Pass a short-lived, server-created request context into repository jobs. Check session validity at dispatch and again after any long wait. In the same database snapshot as the read, or inside the final write transaction, select pages whose analysis has at least one grant matching that request's groups. Use a bound set and an existence test so multiple grants yield one page. On every mutation, check the grant before looking up a receipt and again before applying changes. A committed grant removal fences subsequent operations immediately. Directory membership changes take effect as soon as the directory reports them. Expose an immediate local grant withdrawal path for urgent removal.

Use one [reader projection](specs/analysis-repository/spec.md) across catalogue, refresh, search, manifests, versions, item batches, assets, permitted recovery and receipts. Restrict layers to Shared or the viewer's own Only me layers on authorised pages. Resolve every nested ID through its parent. Never send the complete manifest for the client to trim. Apply the same missing-resource response to unknown and denied IDs. Send `Cache-Control: private, no-store` for protected responses and redact query text, content, tokens, private identifiers and results from logs.

### 3. Publish reports through a restricted tool

[Publication](specs/analysis-publication/spec.md) is an operator workflow. Extend the [administration entry point](../../../server/src/admin.ts) to send operator commands over a restricted local socket. Authenticate the operator at the host boundary and check separate publisher and grant-administrator allowlists. The service owns all writes. Keep administrative privileges and operator credentials out of the public editor. A publisher can prepare an analysis with no grants. Only a grant administrator can approve the grant set, including initial grants. Record actor, time, action, target and outcome without note contents. This keeps management distinct from annotation and avoids adding a second in-editor administration workflow.

Use the existing [document preview](../../../web/src/importer/client.ts) and approved layout format in a restricted import session. Stage an identified HTML or Markdown file and assets. Show the target and expected report head, warnings and approved preview. Bind approval to the exact bytes and layout. Validate size, type, references, hashes, region bounds and [readable text](../../../web/src/importer/readable.ts) with the isolated [parser](../../../server/src/extract.ts). Reject discrepancies. Keep original bytes and staging separate from the read API. Readers receive only passive layout data and allowlisted display assets. Expire abandoned staging.

In one transaction check authority, operation ID and report head, install the complete revision and its resources, update the default pointer, replace only the current report fragments and record the change. Corrections never rewrite note geometry. Retain every approved revision and resolve references using the [existing proportional placement and fallback rules](../../specs/annotation-anchors/spec.md). A correction racing an annotation can accept both. A stale report correction requires renewed approval. Use a read-only service mode to rehearse recovery without permitting any publishing or annotation writes.

### 4. Send explicit author edits and merge only permitted changes

Use `/api/v2` for sign-in and repository operations. Remove the private `/api/v1` handlers, storage provisioning and owner-based retry paths. Unknown API versions must fail without falling through to the editor shell. Repository requests carry the authenticated context and repository epoch. Never accept a caller's owner, group, author or database path as authority. Old whole-page commands cannot target a repository page.

| Operation | Contract |
| --- | --- |
| List, search, page and changes | Return permitted heads, visible change markers and opaque continuations. A page includes approved revision descriptors and visible layer manifests. |
| Revision, resource and item fetch | Check the full ownership chain and expected visible version. Batch changed items by layer. Reuse verified immutable assets in the open session. |
| Annotation commit | Supply page, mutation ID, expected versions for touched layers and explicit create, rename, remove, restore, item edits or within-layer order. A new layer requires an audience. Creation uses a fresh identity. |
| Result and retry | Return the authorised operation outcome and new touched versions. Distinguish missing access, expired session, stale target, validation error and temporary failure without exposing a colleague's content. |

Apply a batch atomically. Validate every target and attachment against the page. For an authorised replay, compare the request digest with the stored receipt keyed by repository epoch, actor and mutation ID. Return the same outcome, never a stale replacement snapshot. Reject a different body with that identity. For a new request, compare only touched layer versions, write changed items and tombstones, increment their versions, update affected fragments, visible clocks, change records and receipt in one commit. A response lost after commit is safe to retry. A restored layer retains its original author and audience. Retain enough removal information to recognise obsolete retries and protect restored content.

Layer versions let independent authors succeed in either order. A page-wide comparison would retain the observed conflict. Item-level automatic merging would require semantics for competing text edits, drawing order and erasure. For two sessions editing the same layer, preserve the pending candidate in memory, fetch the current authorised layer and require explicit reapplication or discard. Never fork the report to resolve this conflict.

On refresh, merge by stable layer and item identities. Use a coherent initial view and changes since that view. Return only authorised deltas. If a view has expired or access changed, re-list and reconcile before applying anything. Reuse unaffected item references to preserve [history](../../../web/src/editor/history.ts). Keep pending local actions when merging independent incoming data. Defer a competing change to the active target until input settles. Revalidate the affected contents and version before replay. Apply [Undo and Redo](specs/page-history/spec.md) as new explicit author operations. A full [session replacement](../../../web/src/library/session.ts) would erase the original author's Undo.

### 5. Keep repository pages separate in the editor

Introduce an Analyses source in the [workspace](../../../web/src/library/workspace.ts) with its own in-memory session. The editor receives a permitted view with authors and audiences. Keep the complete local page codec and its saved formats unchanged. Keep browser creation, local display flags, offline title search, Trash and recovery. Remove private account selection, copy, downloads, IndexedDB sync queues, leader election and automatic reconnect uploads. The repository view cannot enter local whole-page autosave, Trash or local pending-title merging.

Open a report in Pan with no write target, including when no layers are returned. Reuse the [layer panel](../../../web/src/ui/layers/LayersPanel.tsx), [selectors](../../../web/src/editor/selectors.ts) and command guards. Show author, audience and editability before input. Check ownership on every operation, including shortcuts, history and selections. Keep visibility, lock and display order as per-reader view state. Use a deterministic base order with opaque IDs as tie-breakers and no gaps revealing omitted layers. Automatic names consider the current author's own layers only. Preserve layout and Fit calculations on the authorised subset.

Save finished edits promptly, serialising dependent edits to the same layer. Show pending work until acknowledged. Stop new input and obscure protected content on connectivity failure. Keep only the current session's pending reconciliation state in memory. Reauthenticate the same principal, verify the epoch, recheck access and reconcile receipts before retrying. Warn before voluntary loss. Clear affected state on confirmed denial, sign-out or identity change, including canvases, selections, Undo stacks, search, accessibility text and object URLs. Abort old requests and reject late completions by session, source, page and request generation.

Do not write repository content, credentials or result lists to IndexedDB, local storage, a service worker cache or URL history. While a report is open, check for access and changes on refresh, periodically while active and on return to the foreground before redisplay. Repository denial applies to the next operation even if a disconnected screen cannot learn of the change immediately. The [online-only policy](specs/page-library/spec.md) avoids promising remote deletion of cached reports. It trades offline editing for prompt revocation and can lose unacknowledged work on a tab crash.

### 6. Search a reader's visible text

Keep the existing [Unicode fold](../../../web/src/sync/fold.ts), [fragment boundaries](../../../server/src/fragments.ts), and [external-content FTS5 trigram index](https://www.sqlite.org/fts5.html#the_trigram_tokenizer). Maintain canonical fragment rows and index entries in the same commit as the source change. A note edit replaces the affected fragments only. An ink edit changes no tokens. Replacing the report swaps only that page's report fragments. Each note fragment references a real layer through a page-bound key. Grant changes affect visibility without copying text or rebuilding the index.

1. Obtain current group IDs and bind them once for the operation. Use an indexed grant existence check. Restrict a note fragment to a Shared layer or the requesting author. Put this predicate in the common eligible-fragment query used by **all** paths, including excerpt selection. A title or report match cannot license another author's private snippet.
2. For three or more folded characters, use the [existing bounded trigram intersection](../../../server/src/search.ts) to find candidates. Verify the full literal substring on eligible text. For common queries first try a bounded recent window. Fall back to the complete indexed query when it cannot supply a whole authorised batch and lookahead. For shorter terms scan authorised recent pages in bounded cancellable batches until full or exhausted. Never cap raw candidates and then filter them in the client.
3. Deduplicate by stable page ID. Order by the later of the shared edit time and this reader's own private edit time, descending, then ID ascending. Merge indexed recent streams for that order. Keep 20 rows plus one lookahead. Choose title, note, then report. Resolve ties by stable source and part order. Return at most 160 display characters of plain text with the field and matching report revision. Use text rendering, independent of user markup. Never hydrate canvases, parse originals or read image bytes to answer a query.
4. Use short-lived opaque continuations bound to principal, session, restore epoch, operation, folded query, authorised grant scope, last sort key and visible change markers. Keep sequence numbers internal. Maintain change markers for shared events per analysis and private events per analysis and author, including deletions. Compare only the requesting reader's authorised markers on continuation. A global write counter, exposed sequence gaps or a page-wide ETag could reveal private edits. Recheck access on resume and on open. Restart changed views and reject cross-reader or expired continuations.

Whole-word indexing would miss “olph”. Per-reader indexes multiply writes. Retain the compact shared index and measure the cost of filtering common and denied candidates before considering a different search engine.

### 7. Measure the permission checks as part of search

Adapt the [seed](../../../server/tests/workload.ts), [driver](../../../web/tests/benchmark/searchWorkload.mjs) and [presentation trace](../../../web/tests/benchmark/searchTrace.mjs). Replace the private full-catalogue download prerequisite with an authenticated online reader and a loaded first list. Use a deterministic independent oracle based on fixture text, grants and layer audiences. Do not use production SQL to calculate expected rows.

Before integrating the editor, measure the directory client and the authorised search endpoint together over the full-size fixture. Sweep controlled directory delays of 0, 25, 50 and 100 ms and repeat with paginated membership. Compare identical permitted results with few and many denied candidates. The prior editor already spent about 116 ms at p95, so the directory and additional filtering could consume much of the remaining budget. Use per-request traces to locate the cost. Only the end-to-end trials decide whether the target is met.

- Seed 50,000 **accessible** distinct pages averaging about 500 searchable words across many analyses, including multi-page reports, duplicate titles, overlapping Dynamics and Test grants, dense ink and retained diagrams. Add inaccessible pages outside this count. Include another author's private matches on accessible pages, including a page with a legitimate lower-priority report hit. Exercise large numbers of newer denied matches before eligible ones.
- Pin the four known IDs, visible order, fields, excerpts and report revisions. Remove the sole Markdown hit with an actual correction. Test “Dolphin” before and after, and “olph” after. Verify different answers for Sam, Mei, a reader in both groups and Jo. Revoke one grant and then the last during a session. Confirm no private detail, duplicates, omissions or stale presentation.
- Use a production build, real authentication and service, local SSD, warm connection and database, foreground Chromium at 1440 × 1000, 50 ms simulated browser round trip, 20 Mbit/s down and 5 Mbit/s up. Use the existing M2 with 16 GiB or record an equivalent reference. No memoised search replies or bypassed access resolution. A controlled directory fixture must exercise actual HTTP, pagination and a documented delay. Calibrate it against the deployment directory and report both costs. Require a representative live-directory run for deployment sign-off. A stub alone cannot prove deployed latency.
- Run at least 100 measured trials per [rare case](specs/analysis-search/spec.md), interleaving other terms. Correlate the last trusted input, response generation, correct rows and first presented frame. Include debounce, transport, directory, queue, database and paint. Fail any incorrect or timed-out sample and each unrounded nearest-rank p95 at or above 200 ms. Report cold start, p50/p95/p99, timings by phase, index size against a whole-word baseline, update and rebuild costs.
- Separately measure common terms, short queries, deep continuations, misses, cancellation, slow directory responses and skewed visibility. Repeat the 1/8/32 reader test with distinct identities and concurrent annotation saves. Record throughput, write latency, queueing and correctness. Publish the seed, hardware, build versions and reproducible commands with the results. Keep these diagnostics separate from the rare-case percentile.

### 8. Recover the repository as a unit

Replace per-owner [snapshot enumeration](../../../server/src/snapshot.ts) with a consistent repository snapshot, manifest, resource digests and lineage checkpoint. Extend the [existing outbox pattern](../../../server/src/history.ts) to journal every accepted repository mutation, including grants, corrections, resource references, layer deletions and receipts, to separately protected storage. Ensure immutable referenced resources are recoverable there too. Flush in order before acknowledgement. Fence new writes on journal failure, drain pending records before restart and verify retries against the same operation. Keep journal and snapshots under the same confidentiality controls as the database, excluding live credentials and sessions.

Restore into an isolated directory. Require the expected lineage and a continuous journal through the trusted last acknowledged checkpoint. Replay later events, verify grants and removal markers, validate resources, rebuild the index from current material and compare authorised views with the oracle. With missing history, deny activation. Rotate the epoch, discard sessions, receipts usable by old requests and continuations, then rehearse read-only checks before enabling writes. Reconcile older client state through a fresh read. Restoring a standalone file could regrant access or resurrect deleted annotations.

## Risks / Trade-offs

- **Directory latency or throttling** → Instrument each lookup, share a single lookup across checks within a request, cancel superseded searches and apply bounded backoff. Treat a missed latency target as a failed release. Never fall back to an old positive grant.
- **A private signal survives filtering** → Compare complete reader-visible transcripts before and after private writes, including continuation validity, item order, version changes, name validation, warnings and Fit. Avoid storing raw server counters in client state.
- **Large groups or sparse access** → Check query plans, bound memory and queue depth, and test denied-heavy workloads. Measure contention before changing database topology.
- **No offline repository safety net** → Make pending status and voluntary departure warnings explicit. An interruption can lose unacknowledged changes. Access withdrawal cannot recall bytes already seen.
- **Obsolete test fixtures conceal regressions** → Repair the stale report inputs before changing the backend. Preserve the strict source/layout checks, including image descriptions. Replace obsolete private workflow assertions with the repository cases.

## Migration Plan

1. Start from a clean data root and a fresh repository schema. There is no private account data migration. Refuse to initialise over an owner store or treat old backups as new repositories. Do not delete legacy files. Ignore old account selections, caches and queued commands. Preserve the independent browser database and its local recovery behaviour.
2. Deploy the replacement client and service together with a new sign-in callback, no private endpoints and no previous sessions. Keep production access disabled until tenant identity, operator permissions, journal destination, backup and directory connectivity have been verified. Browser-only startup remains independent.
3. Publish the worked reports and grants in a test installation. Verify access and revocation with separate identities, rehearse recovery and pass the release checks before enabling use. Keep the superseded private change out of spec sync and release instructions. Only the successor describes connected behaviour.
4. On failure stop writes, retain the new store and journal, and use a compatible read-only build or disable the repository. Browser-only pages remain available. Never point an older private backend at shared data. Resume writes only after verification and fresh sign-in.
