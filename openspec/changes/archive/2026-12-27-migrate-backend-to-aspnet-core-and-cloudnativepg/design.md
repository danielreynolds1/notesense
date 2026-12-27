# Design

## Context

See [the proposal](proposal.md#why) and the [bearing review](../../../../docs/analysis-repository.md). The current Fastify service signs continuations with a process key, holds login attempts, tokens and revocations in memory, and stages reports on a local operator socket. A desktop browser builds the layout. A PostgreSQL session lock spans the data commit and a separate file checkpoint. The connected tests import the server directly.

The [publication delta](specs/analysis-publication/spec.md) changes who approves a report. The pipeline's authenticated submission replaces both desktop preview and manual confirmation. Browser-only imports keep their own preview, warnings and explicit confirmation.

## Goals / Non-Goals

**Goals**

- Make the existing editor a compatibility test for the new service. A valid continuation or retry must survive a change of pod. A new login, access loss or restore must still invalidate inappropriate requests.
- Generate the editor's passive layout and searchable text from the same validated input. Measure search from the last input event through frame presentation.
- Give operators a reproducible installation, failover drill and restore procedure with an observable decision about when to admit traffic.

**Non-Goals**

No old database import, dual writes, administration UI, manual publication queue, remote image fetching, general web rendering, OCR, offline shared library or production search cluster. Frontend build tools and browser tests run outside the deployed backend.

## Decisions

### 1. Keep the editor contract and isolate conversion

Use C# on .NET 10 LTS. One ASP.NET Core deployment handles reader requests and a separately authenticated management route group. A bounded internal .NET conversion deployment accepts source bytes only from the API. A .NET job handles schema setup and recovery verification. Separate process and resource limits keep expensive image decoding off interactive pods. A single in-process converter would compete with typeahead for memory and CPU.

```text
React editor  --> /api/v2           --> ASP.NET Core replicas A, B --> primary PostgreSQL
Entra client  --> /api/v2/management          |            |
                                             |            +--> independent recovery journal
                                             +--> isolated .NET converter
CloudNativePG --> base backups and WAL archive --> isolated recovery cluster
```

Preserve the [v2 wire types](../../../../web/src/repository/protocol.ts), casing, tuples, identifiers, safe integer limits, error codes, status codes, binary resource digests and incremental refresh. Reject unknown fields, unsupported formats, ambiguous JSON and forged authorship. Port the connected shell marker, static assets, shell manifest and offline worker serving. Keep the same origin so existing browser storage survives. A standalone build still starts without a service. Cache only the public shell. Deny retired or unknown API paths before any frontend fallback.

Serve prebuilt React assets as files. No backend image, job, conversion path or recovery step may execute or bundle Node.js, an embedded JavaScript engine, Playwright or a browser runtime. The local converter stays in the editor. Retain the TypeScript fixtures and browser runner in development and CI.

### 2. Separate readers from machines

Use distinct authentication schemes and policies for the [two kinds of caller](specs/analysis-repository/spec.md). Reject mixed credentials. Redact tokens, cookies, callback parameters, identifiers, content and query strings from application, proxy and trace logs. Mark protected responses private and non-cacheable.

**Readers.** Keep the single-tenant authorisation code flow, PKCE, nonce, state, callback and opaque Secure, HttpOnly session cookie. Validate origin, session context and CSRF on the existing routes. Use stable tenant and object IDs. Share [ASP.NET Core Data Protection keys](https://learn.microsoft.com/en-us/aspnet/core/host-and-deploy/web-farm?view=aspnetcore-10.0) across replicas with external protection for keys at rest. Store expiring one-use login attempts, revocable sessions and encrypted delegated tokens in a separate restricted PostgreSQL schema. Consume state atomically and co-ordinate concurrent token renewal by session. Never restore live credentials from a backup. Sticky routing and a self-contained cookie alone cannot provide cross-pod revocation.

Resolve [direct and transitive memberships](https://learn.microsoft.com/en-us/graph/api/user-list-transitivememberof?view=graph-rest-1.0) for every protected engineer operation. Request only required IDs, preserve object types, measure larger pages up to 999, and exhaust validated same-origin next links. Keep the bounded timeout, one renewal attempt, throttling backoff and per-request cancellation. Never reuse group results. Incomplete checks return unavailable. Recheck session validity and current grants at dispatch after queuing, before applying a mutation or returning a receipt, and check revocation again before releasing protected responses using current state outside an older snapshot.

**Pipelines.** Expose separate application roles `Reports.Publish` and `Grants.Manage` under [Entra client credentials](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-client-creds-grant-flow). Prefer federated credentials or certificates. Validate signature, configured issuer, tenant, API audience, lifetime, stable application and service principal IDs, [`idtyp=app`](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference) and the required role. Configure the claim in the API registration. Deny roleless and delegated tokens on these routes. A pipeline has no engineer identity or delegated Graph lookup. Keep it off all reader routes. The audit actor comes from the validated identity. Recheck authorisation on retries and before committing after conversion.

### 3. Publish with a conditional REST request

Proposed paths below share `/api/v2/management`. Use OpenAPI to document headers, examples, response schemas and errors. Keep the operator API separate from the editor's cookie routes. A single bounded upload lets generators send the source they already produce. A client-supplied layout would require every pipeline to reproduce and secure the editor's converter.

| Method and path | Permission and result |
| --- | --- |
| `GET /analyses/{analysis}/context` | Either role. Return the current repository epoch and grant version, or the explicit `absent` state for provisioning. |
| `GET /analyses/{analysis}/pages/{page}/report` | Publisher. Return current report metadata and a strong revision ETag. |
| `GET /analyses/{analysis}/pages/{page}/revisions` | Publisher. Return bounded revision metadata without source, reader activity or notes. |
| `PUT /analyses/{analysis}/pages/{page}/report` | Publisher. Accept a title and exactly one multipart file of type `text/html` or `text/markdown`. Require the expected grant version and `If-None-Match: *` for creation or `If-Match` with the current report ETag for correction. |
| `GET` or `PUT /analyses/{analysis}/grants` | Grant administrator. Read group IDs with an ETag or replace the complete set conditionally using `If-Match`. An empty set withdraws all access. |
| `GET /analyses/{analysis}/audit` | Either role. Return bounded management history with actor, target, time, action and outcome. Exclude note activity and report bodies. |

Each write supplies `Repository-Epoch` and `Idempotency-Key`. A publisher supplies `Grant-Version` from context. The first page can create an analysis with zero grants. Other pages inherit the existing grants. Require stable pipeline-supplied analysis and page IDs, independent of filenames and titles. A page ID cannot be rebound. Annotation edits do not change a report ETag.

Return the stable target, revision ID and ordinal or grant version after durable success. Use 201 for creation and 200 for replacement or correction. Return structured errors with a code and safe field location. Distinguish missing or invalid credentials (401), insufficient role (403), missing target (404), epoch or operation reuse conflict (409), stale version (412), excessive size (413), unsupported format (415), failed conversion (422), missing precondition (428) and temporary failure (503). A transient failure permits retry with the same key. A rejected correction leaves the prior revision searchable. No background approval step or new management frontend is needed.

### 4. Derive one passive document in .NET

Send bounded bytes and format to the converter over an authenticated internal connection, outside a database transaction. Give converter pods their own CPU, memory, admission and time limits, a read-only image, no service account token or database credentials, no public route and no outbound resource access. Cancel abandoned work, kill a wedged conversion and bound output before deserialising it. Return a validated document or structured diagnostics in the same operation. No durable staging queue or per-pod approval state is needed.

Start with the [current limits and file types](../../../../web/src/importer/client.ts) and [image limits](../../../../web/src/model/illustration.ts). Allow one nonempty UTF-8 source up to 16 MiB including embedded data, 50,000 nodes, depth 64, 16 million pixels per image and 32 million in total. Enforce a separate bounded multipart envelope. Match existing output size, drawing and glyph budgets. Apply limits before large allocations and during decoding.

- Parse HTML with [AngleSharp](https://github.com/AngleSharp/AngleSharp) in memory with no loader or scripting, and Markdown with [Markdig](https://github.com/xoofx/markdig) as a syntax tree. Map the supported subset to one block model. Keep Markdown code and raw HTML literal. Preserve labels without destinations, paragraphs, hard breaks, lists, emphasis, pipe tables and empty cells. Treat scripts and event handlers as inert discarded content. Never execute a submitted document.
- Validate static Base64 PNG or JPEG content, dimensions and frame count, fully decode and re-encode as a clean PNG. Reject external or malformed images, missing plots, impossible geometry, unreadable glyphs, discarded visible measurements and mismatches between printed and indexed text. Return safe warnings for lossless substitutions such as a disabled link. Browser-only placeholder behaviour stays local.
- Generate the existing [layout format](../../../../web/src/model/background.ts) with pinned Noto faces, shaped vector outlines, line breaks, table and image bounds and unique case-sensitive regions. Use [managed glyph rendering](https://docs.sixlabors.com/articles/fonts/customrendering.html) and [bounded image inspection](https://docs.sixlabors.com/articles/imagesharp/identify.html) as library candidates, subject to exact-version licence and deployment review. Validate supported fixtures before committing to packages. A screenshot would lose vector geometry and logical text.
- Match HTML `data-id` and standalone Markdown `{#id}` on the immediately following block. Ignore ambiguous targets with diagnostics and preserve [fallback placement](../../../specs/annotation-anchors/spec.md). Emit visible text fragments from the block model, retaining item, cell, paragraph and explicit line boundaries. Cross-check printable runs and resource digests before publication and during restore. Do not infer text from pixels.

Compare the HTML bearing report and Markdown correction against [layout fixtures](../../../../web/tests/browser/analysisLayout.test.ts) and the [60% graph test](../../../../web/tests/connected/analysis.test.mjs). Require exact visible text, logical boundaries, asset dimensions, anchor names and line breaks, and compare positions with the editor's existing tolerances. Repeat identical input across pods. Pin the converter version with each immutable revision and read stored layouts directly.

### 5. Use PostgreSQL as the authority for writes and reads

Use PostgreSQL 18 with `pg_trgm`, versioned SQL migrations and bounded [Npgsql data sources](https://www.npgsql.org/doc/basic-usage.html). Retain the single-tenant relational model with composite parent keys, immutable report revisions and resources, author-owned layers, ordered items, personal recency, audience-scoped changes, receipts and audit. Keep originals private and outside the reader projection. Use parameterised SQL for access predicates and index-sensitive queries. A separate store per group would duplicate the same report and split concurrent edits.

1. Authenticate, validate the target and epoch, and compute a stable fingerprint over operation, path, explicit metadata, preconditions, format and exact file bytes or validated edit body. Exclude generated IDs and multipart boundaries. Scope the unique receipt by tenant, caller kind, stable principal, epoch and operation key. Check permitted retries before repeating conversion.
2. In the final transaction lock the repository position for ordered mutations. Recheck current caller, session, tenant, grant and target authority, then test the receipt again before mutable version preconditions. A matching retry returns the original authorised result after durability checks. Different content under the same identity fails. This handles two pods racing and a retry arriving after later edits.
3. For a new write, check expected report and grant versions or each touched layer's ownership, base and item references. Apply the entire batch or roll back. Preserve omitted items, independent layers and private activity isolation. Never replace a page with one reader's partial view. Enforce [the existing save contract](../../../specs/analysis-sync/spec.md) including explicit removals, Undo, conflict review and incremental refresh.
4. Commit the canonical change, affected fragments, version, visible events, management audit where applicable, receipt and ordered recovery record together. A publication switches the head and title, keeps prior assets, and replaces only that page's report and title fragments. Finish the independent durability check below before success. An uncertain commit is reconciled by retrying the same key.

Read from one repeatable-read snapshot per operation. Apply analysis grants, parentage and layer audience before projection, grouping and limits. Include the reader's own private recency only. Bind expiring opaque continuations to session, epoch, operation, folded query, effective permissions and latest reader-visible state using shared protected keys. Exclude other engineers' private changes. Reject stale cursors and return indistinguishable missing responses for inaccessible and unknown objects.

### 6. Retain the measured search strategy

Port the [existing search contract](../../../specs/analysis-search/spec.md) and [Unicode folding behaviour](../../../../web/src/repository/fold.ts). Pin full Unicode case folding with NFC before and after. Test expanding folds, combining characters, punctuation, escaped wildcards and grapheme-safe excerpts. Port the same folding for layer name uniqueness. Simple lowercasing and whole-word search both lose required matches.

Probe recent eligible pages first. Use the [trigram GIN index](https://www.postgresql.org/docs/18/pgtrgm.html) and a literal recheck for sufficiently long runs, and bounded cancellable windows for one or two characters and other unindexable input. Preserve separate shared and personal order, title then note then report priority, stable page ID ties and batches of 20 distinct pages. Propagate cancellation through directory paging, SQL and response work. Bound queue length and reserve writer capacity. Budget connections across all replicas and rolling surge against PostgreSQL limits.

In the [previous controlled run](../2026-12-27-add-shared-analysis-storage-and-search/verification.md#browser-search-comparison) four-hit p95 was 171.357 ms with PostgreSQL and 180.9 ms with Elasticsearch plus PostgreSQL. Two slow directory calls alone could exceed 200 ms. Keep the comparison harness test-only, with permission, freshness and literal checks in PostgreSQL. Reuse the [browser trace method](../../../../web/README.md#reproduce-the-repository-search-measurement) against the built .NET service. Separate controlled results from real-tenant sign-off. Never hide directory time or cache authorisation to meet the target.

### 7. Distinguish primary failover from disaster recovery

The reference deployment uses at least two API pods behind a Kubernetes Service without affinity, restricted conversion pods and a three-instance CloudNativePG cluster spread across failure domains. Supply versioned manifests with resource requests and limits, disruption budgets, rolling updates, secret references, network policies and separate setup, runtime and recovery identities. Require TLS with [server identity verification](https://www.npgsql.org/doc/security.html). Use the [cluster's `-rw` service](https://cloudnative-pg.io/docs/current/architecture/) for protected reads and writes. A lagging standby could disclose a withdrawn report. Start with direct pooled connections. Remove the current session lock across the file write when replacing the journal.

Proposed defaults are [required synchronous replication](https://cloudnative-pg.io/docs/current/replication/) to at least one standby, durable local commits and [failover quorum](https://cloudnative-pg.io/docs/current/failover/) on a pinned operator release that supports it. Verify the installed CRDs and actual promotion behaviour in a disposable cluster. Prefer paused writes or a fenced recovery over promoting an uncertain copy. The application still checks the independently retained history.

- **Acknowledge.** Replace host-local files with an ordered outbox and an independently protected, versioned object journal. Use a separate access policy and failure domain from the database. The proposed store supports strongly consistent reads and [conditional writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes.html). Each entry binds tenant, lineage, position, previous digest, complete canonical changes, resources or immutable references, receipts and audit. Exclude sessions and derived indexes.
- **Reconcile.** Any replica can drain committed entries in sequence. Verify referenced bytes first, create each immutable entry once and conditionally advance the protected head only from the matching predecessor. Re-read on contention and verify identical content. A gap, conflicting digest, wrong generation or missing object blocks progress. Acknowledge only through the verified head. Clean covered outbox rows afterwards. If the journal fails after commit, stop admitting further writes, return an uncertain outcome and resume from the outbox before acknowledging a retry. Keep remote I/O outside the SQL transaction.
- **Admit traffic.** On boot and every new physical connection verify primary role, expected installation, active generation, schema, durability, index health and continuity through the trusted head. Check the head against stored position digests even when the database is ahead. Reconcile a valid pending tail. Reject a lagging or divergent primary. On topology change discard old connections, withdraw readiness and repeat the checks. Use cheap process liveness, separate repository readiness and graceful draining. Fail protected requests closed while uncertain. Do not consult object storage per keystroke.
- **Restore.** Use scheduled physical backups and continuous WAL archiving through the [Barman Cloud plugin](https://cloudnative-pg.io/plugin-barman-cloud/docs/usage/). Backups alone can end before an acknowledged deletion. Fence the previous writer, resolve any pending tail and establish the latest trusted position independently of the snapshot. Restore into a separate, isolated cluster. Validate tenant, lineage and history, replay missing records through the trusted position exactly once and verify revisions, grants, removals, attachments, resource digests, receipts and audit. Repair sequence positions and rebuild eligible fragments and GIN from canonical data. Reject any unaccounted tail or incomplete history.
- **Activate.** Purge restored login state, rotate session protection and repository epoch, and fence the old deployment before granting a new generation write access. Verify fresh read-only views and search against the expected identities before ordinary traffic. Use distinct backup destinations and prevent two installations from advancing the same history. A routine verified promotion retains the epoch. A restore requires new sign-in and explicit reconciliation of outstanding writes.

## Risks / Trade-offs

- [Conversion differences] → Pin fonts and library versions, compare cross-format fixtures and fail a publication that loses graph or measurement content. Test conversion with network access denied.
- [One ordered write stream and remote durability add latency] → Keep decoding and directory calls outside locks. Measure reader queues, write p95, lag and acknowledgements during uploads and failover. Retain recovery correctness under pressure.
- [Directory latency or throttling consumes the search budget] → Record timings per phase with representative memberships, cancellation and renewal. Withhold production performance sign-off if the real tenant has not been measured or misses the target.
- [Database or archive failure] → Alert on stalled checkpoints, replica lag, archive age and rejected readiness. Rehearse loss of a primary, missing history and restored obsolete access before deployment.

## Migration Plan

1. Capture the current wire behaviour, converter fixtures, search oracle and recovery evidence. Adapt the harness to run against either process in test installations. Keep the old service isolated throughout.
2. Provision a new cluster, empty journal and independent protection keys. Run the setup job once, verifying existing state on retries. Configure the Entra callback, workload permissions, trusted ingress, credentials and backup policy. Start without grants or inherited operations.
3. Rehearse the [publication](specs/analysis-publication/spec.md) and [continuity](specs/analysis-availability/spec.md) scenarios and the 50,000-page search test in a disposable deployment. Prove rollback and recovery. Switch the same editor origin to the verified fresh installation with a new sign-in. Publish real data only through the REST API.
4. On failure stop writes and preserve the new database, journal and backups. Roll back only to a compatible .NET release on that installation, or keep shared analyses unavailable and serve the browser-only editor. Never redirect new data or pending requests to the retired service.
