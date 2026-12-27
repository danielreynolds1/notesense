# Tasks

This checklist replaces the connected behaviour of the private-library branch. Start from the rebased code and the [active repository contract](../../../specs/analysis-repository/spec.md). No private account migration or prior archive is required. Paths below start at the project root. Run package scripts from the named package.

## 1. Establish the regression baseline

- [x] 1.1 Update `web/tests/browser/readable.test.ts` to use the bearing HTML and Markdown fixtures, current canary and measured phrases. Run that suite and confirm hostile content, text boundaries and source mismatches still fail safely.
- [x] 1.2 Align the illustrated source and approved image description in `server/tests/writes.ts`, the anchor in the conflict fixture and the Findings/Signal expectations in projection and search. Run the affected suites, including rejection of a deliberately mismatched layout.
- [x] 1.3 Replace obsolete fixture paths, titles and assertions in the connected harness. Run the two-report flow and verify HTML import, Markdown correction and latest-only search without changing user-authored legacy examples.
- [x] 1.4 Make service and issuer cleanup unconditional in recovery tests. Reproduce an interrupted test and verify the server test runner exits without a forced exit. Record the starting results of both packages' `pnpm run check` and the connected suite.

## 2. Define the replacement protocol and store

- [x] 2.1 Define the [repository protocol](design.md#4-send-explicit-author-edits-and-merge-only-permitted-changes) with separate reader views, report revisions, explicit authored edits, outcomes and errors. Test round trips and rejection of owner IDs, whole-page saves and unsupported versions.
- [x] 2.2 Create the [fresh PostgreSQL repository schema](design.md#1-use-one-repository-database-per-installation) with tenant identities, grants, pages, resources, layers, items, versions and composite ownership constraints. Test restart, foreign parent rejection and refusal to initialise over a legacy data root.
- [x] 2.3 Use a bounded PostgreSQL connection pool with independent writer and reader capacity. Test durable WAL settings, foreign keys, pg_trgm support, read-only mode, overload and writer progress under queued reads.
- [x] 2.4 Build a common atomic commit path for receipts, visible change markers and a protected recovery journal. Inject failures before commit and during journal flush. Verify no partial result, blocked unsafe acknowledgements and repeatable recovery after restart.
- [x] 2.5 Document the new API, storage layout and startup checks in `server/README.md`. Follow the documented setup with an empty test directory and verify there are no owner databases or provisioned grants.

## 3. Authenticate engineers and resolve current groups

- [x] 3.1 Replace owner provisioning with tenant-bound Entra sign-in and server-held sessions. Extend the loopback issuer tests for issuer, tenant, audience, nonce, expiry, rotated context, origin, CSRF and two identities with identical display names.
- [x] 3.2 Implement the [directory lookup](design.md#2-resolve-access-before-returning-any-representation) with delegated access, pagination, group-only results, timeouts and safe renewal. Test nested groups, omitted token groups, a match on the final page, throttling and incomplete responses.
- [x] 3.3 Bind verified identity and membership to each repository job. Test that a changed directory response affects the next operation, a failed lookup reveals no data and a client-supplied group never grants access.
- [x] 3.4 Document tenant setup, callback, delegated permission, expiry, failure handling and safe logging. Verify the documented sign-in and sign-out flow against the test provider and inspect logs for leaked credentials or content.

## 4. Establish the reader boundary

- [x] 4.1 Seed Dynamics, Test, VIB-17, THM-04, Sam, Mei, an engineer in both groups and Jo in a reusable test fixture. Assert the exact [worked access matrix](../../../../docs/analysis-repository.md) independently of the service queries.
- [x] 4.2 Implement grant existence checks in each read snapshot and final write transaction. Test no grant, either grant, overlapping grants, withdrawal of one and then both, including a previously opened page and queued mutation.
- [x] 4.3 Implement the [authorised view](specs/analysis-repository/spec.md) for lists, page versions, revisions, assets, layer and item reads. Exercise direct identifiers, mismatched parent IDs, mixed batches and missing-versus-denied responses through the API.
- [x] 4.4 Derive visible timestamps, opaque versions and change continuations from permitted state. Compare two responses and a live continuation before and after a colleague's private change. Verify no new event, count, ordering change or invalidation.
- [x] 4.5 Document the access rules and denied responses alongside the API. Verify the example requests for each identity and check protected responses are non-cacheable and logs contain no query or note text.

## 5. Publish and correct reports

- [x] 5.1 Add the [restricted operator interface](specs/analysis-publication/spec.md) with separate authenticated publisher and grant administrator permissions and an audit trail. Test role separation, wrong tenant, ordinary engineer denial and the absence of automatic reading privileges.
- [x] 5.2 Implement idempotent grant-set replacement against the expected state. Test concurrent administrators, revocation racing a writer, a zero-grant analysis and an audit record without note contents.
- [x] 5.3 Stage an approved HTML or Markdown report through the existing converter with an explicit target, preview, warnings and confirmation. Verify cancellation, idle cleanup, corrupt or swapped bytes and source/layout mismatch leave no visible publication.
- [x] 5.4 Publish immutable revisions and display assets atomically with the expected report head. Test lost replies, concurrent corrections and access to older approved layouts without exposing original source or staging resources.
- [x] 5.5 Document a reproducible operator walkthrough using the bearing report and correction. Run it with separate publisher, administrator and reader identities and verify the graph, table, empty cell and setup image retain approved geometry.

## 6. Commit independent annotations

- [x] 6.1 Implement explicit layer creation and authored item operations with fixed audience, per-author names and validated attachments. Test forged authors, cross-layer item IDs, foreign edits, structural deletions and all-or-nothing rejection of mixed batches.
- [x] 6.2 Compare only affected layer versions. Run the [independent save scenarios](specs/analysis-sync/spec.md) in both orders, including concurrent new layers, a report correction and omission of an unseen layer. Assert one page and one copy of each item.
- [x] 6.3 Persist actor-bound mutation outcomes and recognise retries before evaluating obsolete layer versions. Test restart after a lost reply, changed request bodies, revocation before retry and stale repository epochs.
- [x] 6.4 Support explicit removal and authorised restoration of a layer or item. Verify original identity, audience and attachment references survive and another author's later work remains unchanged.
- [x] 6.5 Deliver incremental changes and changed item batches under the reader boundary. Measure a single-stroke update over a dense report and assert no unchanged assets or unrelated item bodies travel. Document a complete save, retry and conflict exchange and replay it in tests.

## 7. Index and search permitted text

- [x] 7.1 Extend the [fragment projection](design.md#6-search-a-readers-visible-text) with page-bound layer references. Verify current title, committed rich text and readable text from the latest report against independent examples. Exclude discarded markup, handwriting, images, drafts, older revisions and removed items.
- [x] 7.2 Update fragments and PostgreSQL trigram index entries within report and annotation commits. Test correction, edit, removal, restoration, failure rollback and rebuild equivalence. Confirm ink-only edits and grant changes leave text tokens alone.
- [x] 7.3 Apply the same grant and audience predicates to the indexed path, short scans, recent window, lookahead and excerpt selection. Compare each with a direct authorised-text oracle under heavy denied matches, literal punctuation, Unicode folding, soft wraps and cell boundaries.
- [x] 7.4 Implement visible recency, stable page ties, deduplication and bounded field-priority excerpts. Verify 23 permitted pages produce 20 then 3 results despite repeated matches, duplicate titles, multiple grants and a hidden higher-priority private match.
- [x] 7.5 Bind continuations to the reader, query, grant scope, epoch and visible changes. Test cross-user reuse, permission loss, stale corrections, private edits, cancellation and restart. Document the [search contract](specs/analysis-search/spec.md) and verify examples for each field.
- [x] 7.6 Adapt `server/tests/workload.ts` for the [reference measurement](design.md#7-measure-the-permission-checks-as-part-of-search). Independently verify 50,000 accessible pages, about 25 million eligible words, overlapping grants, private and inaccessible controls, four known hits and three after correction.
- [x] 7.7 Profile the authenticated search endpoint with the actual membership client against a controlled HTTP directory. Record single-page and paginated lookup timings at 0, 25, 50 and 100 ms delay. Compare sparse and dense denied matches and verify identical authorised results before connecting the editor.

## 8. Replace the private connected experience

- [x] 8.1 Switch the service and editor to the versioned repository protocol. Remove private routes, owner provisioning and account-only endpoints. Verify an old client cannot list, upload, replay or mutate through the old API, including when page IDs coincide.
- [x] 8.2 Replace the Account source with [Analyses](specs/page-library/spec.md). Remove account copy, download management, account Trash, offline queues, background senders and owner conflict-copy flows. Seed an old profile and pending queue and verify neither is consumed or shown.
- [x] 8.3 Keep the browser database and document formats independent. Open existing versions, edit offline, search titles, switch tabs and restore local Trash. Confirm the same page bytes, anchors, recovery and local editing protections survive sign-in and sign-out.
- [x] 8.4 Add in-memory repository browsing, authorised page and revision loading, and per-session reuse of verified assets. Test duplicate titles across sources, stale downloads and revision changes. Inspect persisted browser stores for report text, titles, author data and credentials.
- [x] 8.5 Replace predecessor-only tests and instructions with the two-source workflow in `web/README.md` and `server/README.md`. Follow both modes from clean startup, check the repository remains empty until publication and verify no account path remains reachable.

## 9. Enforce authorship and audience in the editor

- [x] 9.1 Adapt the editor to an authorised page view with zero or more visible-to-reader layers. Test opening in Pan, explicit creation and selection of Shared and Only me layers, immutable attribution and independent names. Preserve the first layer of local pages.
- [x] 9.2 Apply [target restrictions](specs/page-layers/spec.md) to tools, selection, erasure, text, movement, attachment, rename, removal and keyboard shortcuts. Test a colleague's Shared layer, hidden and locked targets and no implicit fallback to another audience.
- [x] 9.3 Keep display order, visibility and locks personal. Test with two readers that warnings, Fit, selection and layer counts use only authorised visible items and that hiding a layer never changes its audience or search eligibility.
- [x] 9.4 Implement [accessible destination cues](specs/editor-presentation/spec.md) and document the layer workflow. Verify by keyboard, touch and accessible names at 320 CSS pixels and desktop width, including when the panel is closed.

## 10. Reconcile live sessions and history

- [x] 10.1 Submit finished changes from the in-memory session and distinguish pending, uncertain, acknowledged and failed saves. Test interruption before and after commit, safe retry, queued dependent edits and departure warnings without false success.
- [x] 10.2 Merge refreshes and changed payloads by stable identity. Preserve active text, view and selected revision. Test late responses, a missing asset, an intervening correction and a colleague's save during input.
- [x] 10.3 Implement same-layer conflict review with explicit reapplication against current state or discard. Test both choices and cancellation, including that no fork or whole-page replacement is created.
- [x] 10.4 Restrict [history replay](specs/page-history/spec.md) to the original author and target. Test Undo and Redo after refresh, concurrent colleague changes, a stale item, a locked layer, confirmed removal and restoration of an Only me layer.
- [x] 10.5 Detect lost connectivity, expiry and permission changes on active and returning views. Test obscuring protected content, same-user reauthorisation, sign-out, revoked access, user switching, stale callbacks and blocked replay. Verify browser-only work stays available.
- [x] 10.6 Document interruption and recovery limits. Follow the two-engineer correction scenario in both directions, verifying 60% placement, constant size, missing-anchor fallback and each reader's result after correction, erasure and Undo.

## 11. Present online search safely

- [x] 11.1 Replace the account search path with scoped repository requests. Test query cancellation, late replies, connection failure, changed rights and source switches. Confirm offline browser search uses only local titles and sends no request.
- [x] 11.2 Present analysis, page, plain-text context, field and matching revision in the page list. Verify keyboard continuation, focus restoration, empty versus unavailable states and opening a report match while an older revision was selected.
- [x] 11.3 Add connected tests and a user walkthrough for title, typed infix, HTML and Markdown matches. Run them as Sam, Mei, a dual member and Jo and assert exact permitted rows, no markup execution and no stale private snippet after account changes.

## 12. Protect recovery and rollback

- [x] 12.1 Replace owner-by-owner backup with a [repository snapshot](design.md#8-recover-the-repository-as-a-unit), resource manifest and journal checkpoint. Test concurrent annotation and publication during backup, complete revisions and absence of live credentials.
- [x] 12.2 Restore into a fresh isolated PostgreSQL database, verify lineage and replay later changes through the trusted checkpoint. Test revocation, removal, later restoration and correction. Refuse activation on a journal gap, wrong lineage, missing resource or digest mismatch.
- [x] 12.3 Rebuild search from canonical data, invalidate sessions and rotate the restore epoch. Compare every reader's listing, excerpts, direct access and annotation visibility before and after recovery. Reject old cursors and retries.
- [x] 12.4 Document clean cutover, backup, recovery, read-only operation and rollback. Rehearse the commands in temporary directories and verify the old owner store and browser data are never overwritten or adopted.

## 13. Verify the performance budget

- [x] 13.1 Connect the built editor to the workload from 7.6 without downloading the private catalogue. Verify traces include lookup time, queueing, transport, database and frame presentation. Demonstrate that excessive lookup delay, a stale generation, a wrong field or a missing sample fails the gate.
- [x] 13.2 Extend `pnpm run bench:search` in `web` to run 100 or more interleaved trials per rare case. Assert exact identities, order, fields, excerpts and revision on every trial. Require each unrounded input-to-presentation p95 below 200 ms and report p50/p95/p99, hardware and network conditions.
- [x] 13.3 Adapt `pnpm run bench:index` and `pnpm run bench:readers` in `server`. Record query plans, space versus whole words, rebuild and update costs, short and denied-heavy queries, cancellations and 1/8/32 distinct readers with a writer. Verify no canvas reads, private matches or lost saves.
- [x] 13.4 Document the PostgreSQL and Elasticsearch results with reproducible benchmark commands and release evidence, separating controlled and deployment directory results. Verify the report records membership latency and explicitly withholds deployment sign-off until a representative tenant run passes.
- [x] 13.5 Benchmark a separate Elasticsearch index alongside PostgreSQL on the same 50,000 accessible pages and three browser cases even if native search passes. Verify exact current access and excerpts, stale-index fallback, corrections and revocation. Compare latency, space, rebuild, update visibility and operational cost, then recommend a deployment choice.

## 14. Rehearse the integrated release

- [x] 14.1 Run `pnpm run check` and `pnpm run build` in both packages and `pnpm run test:release` in `web`. Verify the full local, connected and timed suites run without skips, stale fixtures or leaked workers.
- [x] 14.2 Run all ten scenarios in the [active contract](../../../specs/analysis-repository/spec.md) against the built editor and service, including independent saves in both orders, a fresh reader, Undo in the original tab, withdrawal of the last grant and review of the earlier graph. Record results per identity.
- [x] 14.3 Rehearse the complete publication-to-restore workflow with a private note and withdrawn grant. Verify the rebuilt search and direct reads agree, the previous service cannot serve the new data, and browser-only startup still works with the repository disabled.
- [x] 14.4 Run `openspec validate add-shared-analysis-storage-and-search --strict` and `openspec validate --all --strict`. Check the release evidence against this successor and confirm that no superseded private-library delta was applied to the active specifications.
