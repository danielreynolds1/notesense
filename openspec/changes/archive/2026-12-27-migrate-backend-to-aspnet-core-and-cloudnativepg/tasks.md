# Tasks

## 1. Capture compatibility and establish the .NET build

- [x] 1.1 Capture the [v2 protocol](../../../../web/src/repository/protocol.ts) as reader request, response, error and binary fixtures. Run them against the current server and record a passing baseline.
- [x] 1.2 Separate the connected editor tests from in-process Fastify calls. Exercise the current service through an HTTP process adapter with a disposable PostgreSQL database and controllable local identity provider. Verify shutdown after both success and failure.
- [x] 1.3 Export test-only reference outputs for the HTML bearing report, sensor image, Markdown correction and invalid inputs. Check that repeated exports agree on geometry, anchors, text fragments and decoded pixels independently of generated IDs.
- [x] 1.4 Add the pinned .NET 10 solution, API, converter, maintenance job and test projects with locked dependencies. Document local setup and verify locked restore, build and test from a clean checkout.

## 2. Create a fresh repository and durable write path

- [x] 2.1 Implement the versioned PostgreSQL schema and setup job with tenant, lineage and epoch checks. Run initialisation twice and concurrently. Confirm an empty start, safe re-entry and refusal of old, occupied or incomplete databases without modifying them.
- [x] 2.2 Add composite ownership constraints, revision and item ordering, private activity, grant, event, audit, receipt and fragment indexes. Integration-test cross-page references, duplicate keys and valid retained editions in PostgreSQL.
- [x] 2.3 Add bounded Npgsql reader and writer pools with cancellation, verified TLS and startup checks. Demonstrate reserved write capacity under read pressure and rejection of a standby, invalid certificate, unsafe durability settings or missing trigram index.
- [x] 2.4 Implement ordered atomic mutations, stable fingerprints, epoch fencing and principal-scoped receipts. Race two connections, reuse a key with different content and interrupt a transaction. Verify one committed result or complete rollback.
- [x] 2.5 Write canonical recovery records and position digests in the same transaction. Verify the outbox covers revisions, referenced bytes, grants, edits, deletions, receipts and audit while excluding login state and derived search data.
- [x] 2.6 Add immutable journal objects and conditional checkpoint advancement. Test two concurrent drainers against a disposable compatible store, lost replies, conflicting objects and a crash between upload and head advancement. Confirm no premature success.
- [x] 2.7 Implement restart reconciliation and write admission during journal outages. Document setup, privileges and troubleshooting. Follow the documented steps to drain a pending tail and reject missing, divergent or foreign history.

## 3. Separate interactive and automated identity

- [x] 3.1 Implement editor sign-in, callback, session and sign-out using the existing context and CSRF protocol. Test issuer, signature, audience, tenant, nonce, PKCE, origin, cookie attributes, expiry and callback replay.
- [x] 3.2 Share protected keys, one-use login attempts, encrypted tokens and revocable sessions between two processes. Complete sign-in across processes and prove a single renewal under concurrent expiry, cross-pod sign-out and rejection of queued work after logout.
- [x] 3.3 Port complete Graph membership resolution with bounded paging, timeout, throttling, validated next links and independent cancellation. Test nested and overlapping groups, a grant on the last page, incomplete results and a superseded search during renewal.
- [x] 3.4 Add Entra application token validation and separate publish and grant policies. Verify allowed calls and denials for mixed, delegated, roleless, expired, wrong-tenant and wrong-audience credentials. Prove application calls cannot impersonate a reader.
- [x] 3.5 Enforce private responses and log redaction. Run test requests with identifiable content, credentials and identifiers and check that logs, traces and public caches contain none of them.
- [x] 3.6 Document the two identity registrations, application permissions, delegated Graph access, secret references and rotation. Verify the documented claim mapping against the local issuer and both positive and negative [authority cases](specs/analysis-repository/spec.md).

## 4. Convert self-contained reports in native .NET

- [x] 4.1 Select and pin managed parsing, imaging and font dependencies after reviewing their licences and deployment requirements. Verify a Linux build loads the bundled faces and processes both fixture formats without a JavaScript or browser runtime.
- [x] 4.2 Add bounded UTF-8, HTML and Markdown parsing with passive content rules. Run the structural, nesting, unsupported markup and literal code fixtures. Prove no input-triggered file reads, network requests or script execution.
- [x] 4.3 Decode, validate and normalise embedded static PNG and JPEG assets. Compare dimensions and pixels with the reference fixtures and reject corrupt, animated, external and over-budget images before publication.
- [x] 4.4 Implement fixed text runs, glyph outlines, table layout, empty cells and image bounds in the [editor format](../../../../web/src/model/background.ts). Check reference line breaks, geometry, scaling and repeatability across converter processes.
- [x] 4.5 Map HTML and Markdown anchors and extract printable logical text. Test exact and ambiguous identifiers, literal markers, split formatting, hard breaks and cell boundaries. Reject mismatches between visible and searchable content.
- [x] 4.6 Run conversions through a bounded authenticated internal interface. Verify timeout, cancellation, worker failure, malformed output and overload leave no published data and release resources.
- [x] 4.7 Document supported syntax, embedded image rules, budgets and warnings versus hard failures. Convert the documented bearing examples and confirm both target the same graph and measurement anchors.

## 5. Maintain searchable text with repository changes

- [x] 5.1 Port Unicode normalisation, full case folding, layer name comparison and excerpt mapping. Compare composed, decomposed, expanding and mixed-script examples with [the editor](../../../../web/src/repository/fold.ts).
- [x] 5.2 Implement transactional title, report and rich text fragments. Verify edits replace only affected fragments, removal and restore update visibility, and a rollback leaves prior matches intact.
- [x] 5.3 Implement bulk projection rebuild and trigram index creation. Compare rebuilt fragments against incremental results and inject a failure to prove the prior projection and index stay usable.
- [x] 5.4 Document the projection format and maintenance command. Follow it on a disposable repository and confirm historical report text, drafts, deleted notes, handwriting and image pixels are excluded.

## 6. Publish reports and manage grants over REST

- [x] 6.1 Define the [management routes](design.md#3-publish-with-a-conditional-rest-request) in OpenAPI with examples, permissions, epoch, operation key, version headers and structured failures. Validate examples and exercise context, report metadata and bounded revision history with each role.
- [x] 6.2 Implement bounded single-file uploads and atomic first publication. Verify a self-contained HTML report creates one complete page with no initial grants, a later page inherits the audience, and a reader cannot fetch original bytes.
- [x] 6.3 Implement correction preconditions, automatic publication and immutable previous assets. Race two corrections and a grant change during conversion. Verify stale requests fail, the prior edition stays readable and the latest title and report text switch together.
- [x] 6.4 Implement versioned full-set grant replacement and management audit. Check competing administrators, overlapping grants, removing the last grant, empty sets and a publisher attempting a grant write. Confirm audit excludes annotation activity.
- [x] 6.5 Exercise identical retries through different API instances, including after later corrections. Confirm multipart boundary changes preserve a receipt, changed content fails, and lost permission withholds the receipt.
- [x] 6.6 Replace desktop instructions with an unattended upload, grant and correction walkthrough. Run it with the test issuer and confirm [publication scenarios](specs/analysis-publication/spec.md) including invalid files, interrupted uploads and machine-readable diagnostics.

## 7. Preserve authorised review and editing

- [x] 7.1 Implement the personal and shared catalogue, page, layer, revision, item and resource views with consistent access predicates. Exercise the [worked access matrix](../../../../docs/analysis-repository.md) and verify denied, cross-page and missing IDs are indistinguishable.
- [x] 7.2 Implement explicit owned-layer edits with strict item, version and placement validation. Test whole-batch rejection, concurrent authors in both orders, same-layer conflicts, removal, restoration, Undo and a large layer receiving a single stroke.
- [x] 7.3 Implement filtered changes, incremental refresh, known resources and shared cursor protection. Verify no unrelated asset transfer, private event leak or invalidation of another reader's continuation. Check expiry, re-login and epoch changes.
- [x] 7.4 Prove [save semantics](../../../specs/analysis-sync/spec.md) across processes. Drop replies before and after commit, retry after a colleague saves, revoke access while queued and verify exactly one permitted change without disclosing a stale receipt.
- [x] 7.5 Serve the connected shell, offline worker and built assets from the original editor origin. Test standalone startup, offline local title search and editing, privacy on disconnect, same-title source separation, retired routes and cache contents.
- [x] 7.6 Adapt the review guide and connected tests to use REST-published fixtures. Verify private and shared marks follow both report revisions at the same 60% graph position, including fallback warnings, conflict recovery and pending edits.

## 8. Preserve interactive search and its measurements

- [x] 8.1 Implement authorised recency windows, escaped literal trigram queries, cancellable short scans and blank-query listing. Compare plans and results with the independent oracle for rare, common, punctuation, one-character, two-character and absent terms.
- [x] 8.2 Implement visible edit ordering, distinct pages, excerpt priority and revision selection. Test denied newer hits, overlapping grants, private text and a correction between search and open. Confirm the exact page identities and excerpts for Sam, Mei, both groups and Jo.
- [x] 8.3 Test pagination across instances. Retrieve 20 then 3 results, keep the cursor valid through a colleague's private edit and reject changes to session, query, visible state, access or restore epoch.
- [x] 8.4 Propagate cancellation and expose aggregate queue, directory, SQL and service timings. Verify superseded requests stop work, no late rows appear and membership failure is distinct from zero results.
- [x] 8.5 Adapt the deterministic seed, browser trace, directory delay sweep, concurrent writer and Elasticsearch comparison to the .NET service. Run small fixtures and negative controls for stale responses, wrong revisions, fallback and incorrect timing boundaries.
- [x] 8.6 Update the [benchmark instructions](../../../../web/README.md#reproduce-the-repository-search-measurement). Reproduce a small run and verify that raw timings, identities, query plans, storage and workload settings can be audited independently.

## 9. Verify recovery before serving a restored database

- [x] 9.1 Add an isolated restore verifier that reconciles the external checkpoint, validates lineage and replays later records in order. Test replay across a correction, deletion and grant withdrawal including interrupted replay and sequence positions.
- [x] 9.2 Validate retained revisions, source and asset digests, region bindings, note order, receipts and audit. Rebuild search and compare read-only views for the four reference readers. Inject missing history, corrupt images and unresolved later changes and verify activation is blocked.
- [x] 9.3 Implement protected activation with old-writer fencing, token and session purge, new epoch and rotated keys. Verify stale editor writes, pipeline retries, cursors and sessions cannot be reused after restore while ordinary pod replacement preserves valid retries.
- [x] 9.4 Document backup retention, trusted checkpoint selection, isolated verification, read-only checks, cutover and rollback. Rehearse the commands on separate databases and prove the original stays intact on rejection.

## 10. Deploy interchangeable pods and CloudNativePG

- [x] 10.1 Package the API, isolated converter and maintenance job as restricted Linux images. Inspect final layers and run a report conversion and verification without Node.js, a JavaScript engine, Playwright, a browser or a desktop.
- [x] 10.2 Deliver versioned Kubernetes resources for at least two API replicas, non-affine routing, converter isolation, budgets, probes, rolling updates, secret references and graceful drain. Apply them in a disposable namespace and verify only the intended routes are reachable.
- [x] 10.3 Provide the CloudNativePG cluster, setup job, role grants, primary service connections and verified TLS configuration. Validate manifests against the pinned operator, confirm synchronous durability and failover quorum, and check connection limits with rollout surge.
- [x] 10.4 Configure scheduled physical backups, WAL archiving and independent journal access. Verify archive progress, retention and access separation. Test detection of failed checkpoints and backup lag without exposing protected data.
- [x] 10.5 Check repository identity, trusted history, primary role and readiness on new connections and after promotion. Demonstrate rejection of a lagging or foreign primary and recovery through a verified one without rotating the live epoch.
- [x] 10.6 Document deployment prerequisites, probes, credentials, capacity, monitoring and failure procedures. Install from the guide in a clean test environment and confirm safe re-entry with existing content.
- [x] 10.7 Retire the Node service, Unix socket operator, desktop review launcher and production build dependencies once replacement coverage passes. Update project scripts and guides and verify no active build, test or runbook imports the retired server.

## 11. Demonstrate complete release behaviour

- [x] 11.1 Run locked builds, .NET tests, frontend checks, connected browser tests and strict OpenSpec validation from a clean checkout. Record versions and outcomes, including any unavailable external checks.
- [x] 11.2 Exercise [continuity](specs/analysis-availability/spec.md) through a real Service without affinity. Force sign-in, paging, refresh and retries across distinct pods, replace one during active editing and prove logout and withdrawal apply everywhere.
- [x] 11.3 Rehearse primary loss during an uncertain save and after acknowledged access withdrawal. Restore an older physical backup into a separate cluster with later deletions and corrections. Verify blocked unsafe recovery, successful replay, the full 50,000-page access and search comparison, and rollback without reusing the retired backend.
- [x] 11.4 Run the [three search cases](../../../specs/analysis-search/spec.md) against the built editor and warm disk-backed service with 50,000 accessible pages, about 500 words per page and 50 ms client round trip. Capture at least 100 trials per case from last input to presented frame. Require exact ordered hits, fields, revisions and excerpts for `Dolphin` before correction (4), then `Dolphin` (3) and `olph` (3). Fail any incorrect or timed-out trial or an unrounded nearest-rank p95 of 200 ms or more in any case.
- [x] 11.5 Record the paired test-only Elasticsearch comparison, concurrent readers with a writer, sustained uploads and directory delay controls. Verify independent PostgreSQL results and report queue pressure, write latency, index size, cancellation and recovery costs.
- [x] 11.6 Produce a release report separating local, cluster and representative Entra results. Verify the deployment decision explicitly withholds production approval until the real-tenant checks, including nested membership, pagination, renewal and all three browser timings, have passed.
