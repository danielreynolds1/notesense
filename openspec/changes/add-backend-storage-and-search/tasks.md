# Tasks

Follow the [design](design.md) and the linked scenarios. Paths start at the worktree root. Run package scripts inside the named package and OpenSpec at the root. Keep the standalone editor usable throughout.

## 1. Establish the service and shared document contract

- [x] 1.1 Add a TypeScript `server/` package with Node 26, Fastify, a locked dependency set and build and check scripts. Verify a frozen install, `pnpm run build` and `pnpm run check` there and build `web/` independently.
- [x] 1.2 Share environment-neutral readers and bounds checks for formats 1 and 2, text, geometry, attachments and editions. Run identical fixtures in Node and the browser, including repeated titles, malformed references, unsupported versions and editable round trips with no change to existing files on disk.
- [x] 1.3 Define the [versioned API](design.md#4-use-conditional-writes-and-a-durable-queue) and typed request, result and error contracts. Contract-test distinct local, document, edition, mutation and server identities, missing preconditions, invalid input and unsupported clients.
- [x] 1.4 Set up the control database, owner databases, transactional migrations, bounded SQLite workers, read connections and per-owner writers. Test fresh startup, upgrade failure, unsupported schema, missing FTS5 trigram support, concurrent owners, idle cleanup and restart on persistent storage.
- [x] 1.5 Document how to run the standalone editor and the same-origin service with local SSD storage. Follow both startup paths and verify the configured durability, WAL, foreign key and worker settings.

## 2. Authenticate the owner and isolate account operations

- [x] 2.1 Add OpenID Connect sign-in with code flow, PKCE and issuer plus subject mapping. Exercise a test issuer with valid, expired, replayed and mismatched callbacks and two subjects sharing an email address.
- [x] 2.2 Add rotated revocable sessions, session context, protected cookies, origin and CSRF checks, sign-out and expiry. Test an old A tab under B's cookie, request forgery, revoked access and a service restart.
- [x] 2.3 Resolve storage exclusively from the authenticated owner and add reusable [isolation tests](specs/remote-pages/spec.md) for every account route as it lands. Assert consistent missing and foreign responses, private uncached data and logs free of credentials, queries and page material.
- [x] 2.4 Document the HTTPS origin, callback, provider settings, account mapping and server access to plaintext. Run the documented sign-in and sign-out flow with a local test provider and confirm anonymous local writing still works.

## 3. Persist editable pages and reusable objects

- [x] 3.1 Store versioned page manifests, ordered layer and item references, immutable payloads, editions and page-owned assets. Round-trip white and illustrated pages through a database restart and compare identities, properties, layout and editability, excluding device and session state.
- [x] 3.2 Implement bounded resumable staging and authenticated progress reads. Test interruptions, identical and mismatched retries, integrity and size failures, quota limits, wrong owner or page, abandonment and restaging.
- [x] 3.3 Validate and pin complete object sets before publication. Test missing diagrams, invalid encodings, expired uploads, cross-page references and cancellation with no change to the prior readable version.
- [x] 3.4 Resolve creations, ordered deltas and replacement manifests against the exact base. Compare their resulting documents after insert, edit, reorder, erase and edition append. Assert one dot on the dense worksheet needs only its new payload and ordering and version data.
- [x] 3.5 Serve version-pinned page and inert object reads. Test a version change midway through a download, safe content headers and foreign identifiers. Document the resumable transfer example and replay it against an isolated account.

## 4. Derive and maintain searchable text

- [ ] 4.1 Extract title and committed rich-text fragments in stable order. Test inline formatting, wrapped words, nested lists, hard breaks, separate boxes, non-text items and unfinished drafts against [eligible content](specs/page-search/spec.md).
- [ ] 4.2 Share the bounded, passive HTML and Markdown conversion before wrapping. Test headings, cells, code, link labels, placeholders and literal markup. Verify discarded attributes, URLs, scripts, marker keys and image bytes provide no hits or resource requests.
- [ ] 4.3 Verify imported fragments against the approved layout in an isolated worker, including existing format 2 documents. Test both historical fixtures and mismatched or unsupported input, preserving the approved layout and refusing unsafe publication.
- [ ] 4.4 Normalise text and queries consistently and map matches back to readable excerpts. Test Unicode case folding, combining accents, punctuation, non-BMP characters, whitespace trimming and length changes without shifting or splitting the displayed match.
- [ ] 4.5 Add the per-account external-content trigram index, incremental fragment replacement, integrity check and rebuild. Compare rebuilt and incremental results after renames, changed boxes and edition switches. Count zero retokenised fragments for ink, movement and other non-text changes.
- [ ] 4.6 Document indexed fields, boundaries, excluded material and the newest published edition rule. Check the examples against the same HTML, Markdown and typed-note fixtures.

## 5. Publish updates, lifecycle changes and receipts atomically

- [ ] 5.1 Implement create and update with restore epoch, fresh-ID and exact-version checks. Commit the new head, objects, fragments, change entry and receipt together. Inject failures between writes and verify readers see only a complete old or new state across restart.
- [ ] 5.2 Bind receipts to the owner, mutation ID, target, action and immutable request digest. Test a lost response followed by another device's write, replay after staging cleanup and reuse with a different body. Assert one logical outcome and one change entry.
- [ ] 5.3 Retain the current and previous content and all approved editions, reclaiming only unreferenced data. Test repeated edits, restoring an earlier save as a new head, retained later editions and a copy that survives original-page cleanup.
- [ ] 5.4 Implement conditional Trash and restore with a new generation, active index removal and reinstatement. Use a server clock fixture to test acceptance after an offline delay, restoration just before 720 hours, exact expiry and a second deletion.
- [ ] 5.5 Purge expired content, assets, earlier saves and search data, recording the retirement and change event. Test stale creates, edits and restores, delayed cleanup after restoration, and independent copies with their own objects.
- [ ] 5.6 Expose paged active and Trash listings, a listing high-water mark and the ordered change feed. Test interleaved edits, tied times, removals, invalid or foreign cursors and a listing interrupted across a restart. Document the replay sequence and verify it converges to the authoritative catalogue.

## 6. Query the index and check the cost at scale

- [ ] 6.1 Implement authenticated literal substring search. Intersect bounded quoted trigrams and verify the entire normalised query, with cancellable batches for shorter strings. Compare against a direct substring oracle for short, repeated, long, accented and operator-like input, including false trigram positives.
- [ ] 6.2 Group by page before limiting, sort by edit time and ID, choose title then note then worksheet, and return bounded plain-text context and the matching edition. Test multiple fields and repeated matches, 51 pages across 20-row batches, tied names and dates, changed snapshots and foreign continuations.
- [ ] 6.3 Add the bounded recent-page check for common terms and fall back to the full index when it cannot fill a batch and lookahead. Test older rare hits, a byte-budget cutoff, deep pages, cancellation and a concurrent publication against the oracle.
- [ ] 6.4 Create a deterministic disk-backed fixture for the [reference workload](design.md#7-verify-what-the-user-sees). Seed 50,000 active pages in one account averaging about 500 searchable words with varied vocabulary, dense pages, duplicate names, Trash, old editions and another owner. Independently verify the four “Dolphin” hits and the three remaining “Dolphin” and “olph” hits after replacing the Markdown edition.
- [ ] 6.5 Record database timings, query plans, bytes read, incremental update cost, index size and rebuild time for the fixture. Check that search reads no canvas or binary payloads and compare the storage cost with a whole-word baseline. Document and rerun the seed and measurement commands on a clean database.

## 7. Recover the service without reviving deleted pages

- [ ] 7.1 Back up the control data and account databases with their binaries, receipt history and lifecycle checkpoints. Preserve later deletion and restoration records separately. Test a backup during publication and verify every recovered reference belongs to its owner and is readable.
- [ ] 7.2 Restore into an isolated location, reconcile later lifecycle events and elapsed deadlines, check objects and rebuild the index before serving. Rehearse a snapshot preceding deletion, an intervening restore and an expired worksheet. Verify exact surviving IDs, assets and search results.
- [ ] 7.3 Rotate the restore epoch, revoke old sessions and require fresh reconciliation. Test pre-restore cursors, receipts, queued changes and stale versions against the restored service, including refusal to reopen writes on failed validation.
- [ ] 7.4 Document backup protection and retention, verification, recovery and rollback to a compatible reader. Follow the runbook against disposable data and confirm degraded operation preserves all surviving content.

## 8. Separate account and browser storage

- [ ] 8.1 Introduce a library identity in storage, writer locks, preferences and navigation. Add separately versioned account stores for heads, pending operations, pinned content, conflicts and cursors. Test identical page IDs across two owners and the untouched schema 2 browser database, including blocked and newer versions.
- [ ] 8.2 Add sign-in, **This browser** and **Account** selection and session resumption. Test fresh anonymous startup, provider failure, switching and an expired session. Verify sign-in alone uploads no pages or queries and an automatic blank stays temporary.
- [ ] 8.3 Cache only the complete, versioned app shell and static resources for connected installations. Test offline restart and an interrupted shell update. Inspect the cache to exclude API, account, callback and search data.
- [ ] 8.4 Protect active work on sign-out or account switch, lock the previous account across tabs, invalidate outstanding operations and defer offline revocation safely. Test offline sign-out followed by restart, A to B switching, stale results and recovery of A's unsent work only after A signs back in.
- [ ] 8.5 Offer clean-cache removal with protection for unsent work. Document browser profile access, offline availability, session expiry and shared-device sign-out. Verify the documented actions with a clean page and an unsent edition in separate tabs.

## 9. Save changes and queue them in one local transaction

- [ ] 9.1 Extend [account autosave](specs/page-autosave/spec.md) to persist the pending change with each completed local save. Inject quota, transaction and writer failures on a stroke, an edition and a previous-save restore. Verify Retry, the prior recovery slots and no partial queue entry.
- [ ] 9.2 Persist immutable in-flight requests and pin base and payload versions outside rotating local saves. Coalesce only unsent content within lifecycle boundaries. Test saves 8, 9 and 10 around a lost response, restart, ordered removal and restore, and release of pins only when safe.
- [ ] 9.3 Add **Copy to account** for explicitly chosen saved versions with destination and original-file disclosure. Test cancellation, changed source, account switch, collision, explicit fresh-ID copy and independent retained originals, including a document with all its editions.
- [ ] 9.4 Add the same disclosure before confirming a new account import or replacement. Verify [document transfer](specs/document-backgrounds/spec.md) with request monitoring during preview, cancellation and acceptance. Check that later margin edits reuse the complete published background.
- [ ] 9.5 Route account creation, renames, edits, copies, Undo, Redo and recovery through the same durable path. Verify no upload for a draft, cancelled gesture, camera or edition preference. Document copying and local durability and follow the steps through an offline restart.

## 10. Send changes and install remote versions safely

- [ ] 10.1 Elect one fenced sender per account across tabs. Schedule committed work per page and resume on startup, sign-in, reconnect, foreground and Retry. Test takeover after closing a tab, expiry during upload and bounded retry after transient failures without delaying local saves.
- [ ] 10.2 Send missing parts and incremental requests, replay uncertain submissions before restaging and acknowledge only the exact operation. Simulate a dropped response, restart after save 10, an intervening write by another device and duplicate late replies. Verify no lost successor or double publication.
- [ ] 10.3 Pull changes on those events, before stale opens and every 15 seconds while visible. Commit progress with durable metadata or pending downloads. Test gaps, expired cursors, interruption and writes during initial listing. Confirm no removal inferred from partial data and no full-library asset downloads.
- [ ] 10.4 Distinguish catalogue-only entries from complete offline pages. Stage pinned reads, reuse unchanged objects and verify all retained editions before installation. Test truncated images, an unsupported version, a mid-read update and an offline open of an uncached page without an empty substitute.
- [ ] 10.5 Recheck owner, visit, writer, lifecycle and local save before installing. Test active composition, drawing, saving, A to B to A visits and a stale tab. Verify a clean replacement preserves valid local preferences and clears only [the replaced page's history](specs/page-history/spec.md), while acknowledgements preserve Redo.
- [ ] 10.6 Present independent local and account outcomes, including background failures and actionable offline, sign-in, retry and pending states. Document status meanings and test announcements, focus, touch and keyboard at 320 CSS pixels against [editor presentation](specs/editor-presentation/spec.md).

## 11. Resolve competing edits and removals

- [ ] 11.1 Reconcile outstanding receipts before declaring a conflict. Protect the complete local candidate and fetch the competing server version. Test both reconnect orders for different layers, simultaneous text edits, reorder versus removal, and worksheet replacement versus an anchored note.
- [ ] 11.2 Show both identified versions and support a fresh-ID editable copy or confirmed discard. Test restart and failed copy mid-resolution, cancellation, newer local changes and a repeated action. Verify exactly one complete copy with fresh history and no impact on other pages.
- [ ] 11.3 Queue confirmed removals after local saving, hide pending pages immediately and expose the accepted deadline only after acknowledgement. Test cancelling an unsent request, lost delete replies, delayed restore and rejection of stale confirmation against a newer edit.
- [ ] 11.4 Reconcile remote Trash, restoration and expiry by generation. Test offline edits returning before and after expiry or restoration, delayed cleanup and an old epoch following backup recovery. Keep independent edits recoverable and confirm no stale operation revives the old ID.
- [ ] 11.5 Document [conflict recovery](specs/page-sync/spec.md), pending removal and the account recovery window. Follow both choices with keyboard and touch at 320 CSS pixels, checking focus, safe cancellation, accessible names and the unchanged browser-only Trash clock.

## 12. Show current search results in the page list

- [ ] 12.1 Connect the [active library](specs/page-library/spec.md) to online search with a short input delay, cancellation and request identity. Browser-test reverse reply order, dismissal, owner changes, rapid edits, empty input and Enter before a current response.
- [ ] 12.2 Reconcile pending local titles, suppress removed and superseded results, refill batches and prevent duplicate IDs. Test a pending rename, repeated title, unsent body edit, acknowledgement and restoration across a page boundary.
- [ ] 12.3 Preserve local title substring matching for browser-only, offline and failed requests. Test no network search in local mode, loss of connection mid-query, unavailable content with zero title matches and Retry after reconnection.
- [ ] 12.4 Bound rendered rows, precompute duplicate identifiers and support continuation with stable focus. Test the 50,000-entry catalogue and traverse 51 tied results by keyboard without omissions, repeated IDs or canvas shortcuts.
- [ ] 12.5 Display the source, readable context, availability and current coverage. Open the correct page and matching worksheet edition, leaving browsing preferences alone when no result is chosen. Test hostile excerpts, edition replacement, screen-reader announcements, Escape, touch and 320 CSS pixel layout.
- [ ] 12.6 Explain which text is searchable, the newest edition rule and offline and pending limits in the user guide. Verify the documented “Dolphin” and “olph” examples in both libraries with and without connectivity.

## 13. Measure from input to visible results

- [ ] 13.1 Add `pnpm run bench:search` to `web/` using the production build, authenticated service and disk fixture from group 6. Verify the reference network profile, warm-up, interleaved queries and absence of memoised responses. Record hardware, software versions, seed and observed conditions.
- [ ] 13.2 Correlate the final input timestamp and result generation with presentation of the correct frame in Chromium traces. Validate the timer with deliberate input, network and paint delays. Prove a wrong ID, missing row, obsolete frame or timeout fails the trial.
- [ ] 13.3 Enforce the [rare-query scenarios](specs/page-search/spec.md#requirement-show-rare-matches-within-200-milliseconds) for at least 100 trials each. Check exact IDs, fields and order on every trial and require nearest-rank p95 below 200 ms separately for four “Dolphin” hits, three “Dolphin” hits and three “olph” hits.
- [ ] 13.4 Report p50, p95, p99, phase timings, payload sizes and index costs. Measure common fragments, one and two characters, misses, deep pages, cold start, cancelled input and concurrent sync separately. Document the command, rerun it and retain a reproducible results report.
- [ ] 13.5 Include deterministic search correctness in normal checks and keep the timed run in the release workflow. Verify ordinary checks catch a wrong edition and the release command fails for a deliberately over-budget sample.

## 14. Verify the integrated release

- [ ] 14.1 Run `pnpm run check` and `pnpm run build` in both packages and `pnpm run test:release` in `web/`. Verify standalone startup with the service unavailable, existing editor and storage checks and a connected production build.
- [ ] 14.2 Run a two-device scenario from explicit copy through annotated editing, offline restart, lost acknowledgement, conflict recovery, deletion and expiry. Confirm editable alignment, exact transfer contents for a dot on 3,025 strokes, search membership after each publication and isolation from a second owner.
- [ ] 14.3 Rehearse upgrade, backup recovery and rollback with an offline device carrying newer work. Check recovered search against surviving content, reconnect safely, then run the release search benchmark and `openspec validate add-backend-storage-and-search --strict`. Attach the measured outcomes to the change.
