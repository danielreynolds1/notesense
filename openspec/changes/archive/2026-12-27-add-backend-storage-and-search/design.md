# Design

## Context

See [the user outcome](proposal.md#why). Today [Library](../../../../web/src/library/library.ts) loads the local catalogue and [Session](../../../../web/src/library/session.ts) saves committed changes immediately. [savePage](../../../../web/src/storage/pages.ts) publishes the ordered document, changed items, catalogue and recovery pointer in one IndexedDB transaction. The two local revisions can roll over many times during a network outage. A retry recorded only in memory, or pointing at the previous local revision, would lose its input.

[Document editions](../../../../web/src/storage/editions.ts) are immutable and share one set of notes. [The selected edition](../../../../web/src/library/place.ts) belongs to the device. [PagePanel](../../../../web/src/ui/pages/PagePanel.tsx) builds both full and filtered lists, then [detail](../../../../web/src/ui/pages/status.ts) scans peers per rendered row. A fast database alone cannot meet the search target.

## Goals / Non-Goals

- Keep local editing independent of connectivity. Make the exact acknowledged state, the newest local state and any competing state recoverable.
- Keep search work proportional to the text that changes and the results shown. Never hydrate canvases to answer a query.
- Use one service and a single host with durable local storage for the first deployment. This design assumes the service is trusted with enrolled plaintext. It does not provide end-to-end encryption, live collaborative editing, an unbounded undo log or a new layer model.

## Decisions

### 1. Isolate each owner's library

Serve the built web app and a versioned API from one HTTPS origin. Add a sibling `server/` TypeScript package using Node 26, Fastify, [openid-client](https://github.com/panva/openid-client) and [node:sqlite](https://nodejs.org/api/sqlite.html). Keep the existing web build usable independently. Share the environment-neutral document and text validation used by [the codec](../../../../web/src/storage/document.ts) across both packages. Keep React, browser storage and graphics out of server imports. Use a shared fixture suite to catch codec drift.

Use one configured [OpenID Connect](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability) issuer and [authorisation code flow with PKCE](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1). Bind state, nonce, verifier and exact callback to one attempt. Validate issuer, audience, expiry and signature through the library. Map issuer and subject to a server-generated account key. Email and page IDs confer no authority. This avoids storing passwords and provider credentials in the editor.

A small control database holds account mappings and revocable sessions. Rotate the opaque session on sign-in. Use a host-only Secure, HttpOnly, SameSite=Lax cookie, an exact origin check and a session-bound CSRF token on mutations. Require a matching account and session context on every account call, so an old tab cannot submit A's queue after B signs in. Apply [session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) controls at the API boundary. Keep page, asset, receipt and search responses private and uncached. Exclude queries, titles, source bytes, snippets and credentials from logs.

Use one SQLite database per account on local SSD. Resolve its path only through the authenticated mapping. An account file holds pages, editions, binary objects, receipts, change records and its private index. This bounds a common query to the owner's library and permits independent writers across owners. Use foreign keys, [WAL](https://www.sqlite.org/wal.html), full commit durability, a bounded pool of workers for synchronous database calls, a short writer queue per account and separate read connections. Close idle handles. Avoid long write transactions during parsing or transfer. Verify FTS5 trigram support when the service starts.

A shared PostgreSQL service with [pg_trgm](https://www.postgresql.org/docs/current/pgtrgm.html) becomes attractive for multiple application hosts or sustained write contention. It adds deployment and tenant-filtering work today. A separate search service would require another consistency and recovery protocol. Files on a shared network volume would violate the chosen WAL deployment model.

### 2. Keep the browser library independent

Start in **This browser** unless resuming a previously connected, still unlocked account. Signing in shows a distinct **Account** library. Offer **Copy to account** for selected readable local pages after a successful save. Show the destination and disclose that original files can include invisible material. Freeze the chosen saves, recheck their identity on confirmation and seed account copies with their page, layer, item and edition IDs. Reuse of a page ID in a different library is safe because the library is part of the key. Reject collisions in the destination and offer an explicit fresh-ID copy. Never infer identity from titles. Leave the original available locally and switch to the account copy after local commit. Automatic upload on login would expose unrelated work on a shared browser.

For a new import or replacement on an account page, identify the destination and disclose the original file, approved layout and embedded assets in the import confirmation. Explain that the original may contain material omitted from the preview. Keep preview and cancellation entirely local.

Leave `notesense` schema 2 alone. Use a separately versioned IndexedDB database for each opaque account key. Reuse the current seven stores, writer checks and page locks within that namespace. Add server metadata, the outgoing queue, pinned payloads, unresolved copies and a change cursor. Keep remote catalogue entries apart from complete local snapshots. Fetch open pages and all retained editions on demand. Only complete, validated downloads become available offline. Show unavailable pages as requiring a connection. Keep unsent work pinned. Never substitute a blank page for a failed download.

Cache only the versioned app shell and static editor resources for a previously loaded connected installation. Exclude API, sign-in, callback, search and user data from that cache. Retain the last complete shell until its replacement is ready. The selected local library remains available even if the service is absent.

On an expired session, pause transfers, keep the current device's local work available and require the same account to resume. Explicit sign-out or switching accounts closes the account view in every tab, cancels requests, clears in-memory results and disables offline reopening for that account. Finish or protect local work before leaving. Invalidate the session on the server, or lock locally and require revocation before reuse if disconnected. Hide pending data until the same owner authenticates again. Offer removal of clean cached data on shared devices and explain when unsent work prevents removal. Browser profile access can expose local data outside the app. Recommend separate browser profiles on shared computers.

### 3. Publish one complete revision, transfer only changes

```text
finished edit --> IndexedDB save + durable queue --> Saved locally
                                  |
                                  v
                      stage missing objects privately
                                  |
                                  v
    server transaction [check base, publish page, index, receipt, change]
                                  |
                 +----------------+----------------+
                 v                                 v
       acknowledge exact write              fetch on other devices
```

| Identity | Meaning |
| --- | --- |
| Document format 1 or 2 | Existing white or document page codec. Text and layout versions keep their own meaning. |
| Local revision, generation and write ID | Current IndexedDB save, lifecycle and local retry identity. Each device advances independently. |
| Edition ID and ordinal | One approved background and its import order. The highest ordinal supplies searchable background text. |
| Server version | Opaque precondition combining the library restore epoch, page identity, revision and lifecycle generation. Changes on every accepted content or lifecycle mutation. |
| Mutation ID | Client-generated identity of one immutable request. Survives retries and restarts. |
| Change cursor | Account-wide ordered progress, independent of device clocks and page edit times. |

Keep the page head, title, edit time, ordered layer and item references, immutable item payloads, edition records and asset bytes in the account database. Scope items by page, layer and item ID. Preserve the paint order and existing fields losslessly. Publish new item versions only for changed items. Keep the current and previous readable content plus all published editions, and reclaim unreferenced versions transactionally. A previous-version restore publishes a new head and retains later editions. Never sync camera, chosen edition, tool, draft, selection, gesture, writer lease or Undo stack.

Send a validated full manifest and required payloads on initial creation. Thereafter send changed metadata, item upserts, removals and ordered insertions relative to the acknowledged base. Include a replacement order for an actual reorder. One stroke ordinarily needs one new payload and its position. The service resolves the complete new manifest against that exact base, checks references, order, format and bounds, then publishes atomically. Use a complete replacement manifest with reusable references when a delta would be larger. A permanent operation log would complicate upgrades and recovery. A layer-sized replacement still recopies most of a densely written page.

For sizing, [the dense workload](../../../../web/tests/benchmark/workload.ts) contains 3,025 strokes. With normal generated IDs a local Node measurement of adding one dot gave roughly 522 KB gzip for the complete JSON and 67 KB gzip for the manifest plus the dot. The dot alone was 158 bytes before compression and protocol overhead. [The illustrated workload](../2026-12-26-import-versioned-document-backgrounds/verification.md#dense-illustrated-worksheet) adds 272,337 source bytes and 115,000 bytes of diagrams per edition before layout costs. Reusing an edition avoids sending any of these bytes on an ordinary note edit.

Stage large source, layout and image objects as bounded, resumable binary chunks owned by the account, page, edition and upload. Validate length, integrity, supported content and completeness before publication. Pin the verified objects through commit. Serve bytes only through authorised records, with inert content types and no sniffing. The client never supplies a storage path. Expire abandoned staging data, allow restaging after expiry and protect published references. SQLite keeps backup and publication together. Separate object storage would need a second lifecycle for dangling references and consistent restores.

### 4. Use conditional writes and a durable queue

The proposed API lives under `/api/v1`. Page requests use opaque IDs. Pagination uses a server-issued cursor bound to the account, operation and ordering. Validate body size and schema before interpretation. Always check session and ownership before resolving any supplied reference.

| Request | Contract |
| --- | --- |
| `GET /session`, sign-in and callback, `POST /sign-out` | Establish the active owner, session context and server epoch, or end access. |
| `GET /pages?state=active\|trash&after=…` | Return a bounded catalogue slice, versions, edit times and any recovery deadlines. |
| `GET /pages/{id}`, `GET /pages/{id}/objects/{object}` | Read a versioned manifest and its authorised payloads. Pin reads to that version or restart if it changed. |
| `PUT /uploads/{id}/parts/{n}`, `GET /uploads/{id}` | Stage or resume a page's missing parts. Identical retries are safe. `GET` returns verified progress. |
| `PUT /pages/{id}`, `PATCH /pages/{id}` | Create only with `If-None-Match: *` and a fresh ID. Update only with the expected `If-Match` version. |
| `DELETE /pages/{id}`, `POST /pages/{id}/restore` | Conditionally move to Trash or restore an unexpired generation. Both require the exact version. |
| `GET /changes?after=…` | Return ordered page versions and removal markers plus the next cursor. An obsolete cursor requires reconciliation. |
| `POST /search` | Accept a literal query and optional continuation. Return page ID, version, title, edit time, matching field, plain text excerpt and continuation. |

Use `401` for reauthentication and a uniform `404` for missing or foreign resources. Return `412` for a stale version, `409` for an incompatible replay, an obsolete epoch or incomplete upload, and `422` for invalid content. Distinguish these cases with stable error codes. Return the mutation ID, resulting version, change sequence and any expiry with a successful publication.

For each mutation persist the submitted local revision, base server version or explicit creation, mutation ID, immutable request data and required object references before sending. Keep a single in-flight request per page. Coalesce **unsent** content edits to the newest complete local state. Preserve lifecycle commands in order, with separate batches on either side of a delete or restore. Account saves commit their queue records in the same IndexedDB transaction as the document. Pin the base references and in-flight bytes outside the two rotating recovery slots. Apply the same rules to copies, imports, previous-save restores and Trash. Coordinate tabs using a per-account sender lease with fencing, alongside the existing per-page writer rights.

For an authenticated request, check the restore epoch and look up the mutation ID before testing its old page precondition. Bind the receipt to owner, ID, target, action and a digest of the immutable request, including object identities. A matching replay returns the original outcome, even after another edit. Reusing the ID for different data fails. With no receipt, compare the page version and lifecycle again inside the writer transaction. Commit head, objects, searchable text, change entry and receipt together, then acknowledge. Keep compact receipts without note text for the entire library epoch. Expiry of a page leaves only the identity and outcome needed to reject stale work.

- **Lost reply.** A sends mutation M for local save 8 against server version 4. The server commits version 5. A makes saves 9 and 10 and restarts. M still has its exact request. Replaying M acknowledges only save 8. Submit the coalesced successor for 10 against version 5. If B already wrote version 6, recover the conflict. A late duplicate reply cannot clear 10.
- **Interrupted transfer.** Resume verified parts with the same upload identity. If the server already committed, replay the publication request before trying to recreate expired staging data. Retry timeouts and transient failures with capped backoff and jitter. Pause on expired credentials. Report quota, invalid content and unsupported versions without discarding the local save.
- **Push and pull.** Start the sender after a local commit. Resume on startup, sign-in, reconnect, foreground and explicit Retry. Pull changes on those events, before opening an out-of-date page and periodically while visible. Use a short foreground polling interval initially (15 seconds). Keep transfers out of the input path. Periodic pulls recover missed updates without a persistent socket.
- **Receive safely.** Take a catalogue high-water mark before the initial paged listing, then replay subsequent changes. Advance the cursor with durable heads, removals or pending download records. A gap or expired cursor starts a fresh listing and reconciliation. Never infer deletion from a partial listing. Reconcile own in-flight writes by receipt before declaring conflict. Validate the complete page and all objects in staging. At installation recheck library, visit, writer, local revision and lifecycle. Defer replacement during unfinished input or a local write. Replacing a clean page clears only its own history and leaves local view preferences intact where valid.

### 5. Recover conflicts without guessing intent

Treat the page as the concurrency boundary. On a failed precondition, protect the local candidate durably before fetching the server head. Show both versions with identifiers and times. Offer **Keep my work as a new page** with a fresh ID and complete assets, or explicitly confirm discarding the local candidate in favour of the server state. Retain the candidate until the chosen action is durable. No automatic last-writer-wins or layer merge. Even edits on different layers can interact through ordering, removal and changed anchor geometry.

Queue an offline removal only after saving content locally. Suppress it in that device's active results immediately, mark it pending and retain the data. An unsent removal can be cancelled if no request could have escaped. Otherwise settle it before attempting a restore. Start the account's 720-hour recovery clock at the server's accepted deletion. Return the definitive deadline and a new generation. A restore request succeeds only before the deadline on the server. Never report a queued restore as complete. A stale delete against newer content requires a fresh confirmation. A stale edit against Trash or an expired page can only become a separate page.

On expiry, remove page content, search text, previous saves and every owned edition and object. Retain a minimal retired-ID marker and generation to reject delayed creates, updates and restores. Distribute expiry via the change feed. Purge a clean device copy only for the matching trashed generation on confirmed expiry or at its known server deadline. A delayed cleanup cannot erase a later restore or an independent edit protected in recovery. An offline device cannot learn a remote deletion until contact resumes. Reconcile before accepting a push. Browser-only Trash retains its existing clock.

### 6. Index the text a reader can find

Store a rebuildable projection alongside the canonical data. Key each fragment by page, source kind and stable local identity (title, layer and text item, or edition and logical block). Keep display text, a normalised search value and enough information to map a match to an excerpt. The active head owns fragment membership. Never duplicate shared annotations per edition.

- Join styled runs inside a word. Preserve boundaries at explicit breaks, paragraphs, list items, boxes and cells. The existing [words helper](../../../../web/src/importer/content.ts) joins children without separators. Reusing it for a table would make adjacent “Dol” and “phin” cells falsely match. Derive text from validated rich-text nodes, including headings and nested lists. Exclude drafts and all drawing data.
- Derive imported text from the accepted logical content before visual wrapping. Share the bounded, passive [HTML](../../../../web/src/importer/html.ts) and [Markdown](../../../../web/src/importer/markdown.ts) conversions. Keep labels, displayed code and visible placeholders. Omit discarded elements, destinations, marker IDs, filenames as metadata, image bytes and invisible attributes. Preserve literal markup displayed as lesson text. Never search raw files or rendered glyph outlines. For existing format 2 pages use the compatible, versioned converter on enrolment in an isolated worker with no network or resource loading. Verify correspondence to the approved runs. Fail the publication safely on a mismatch instead of indexing unseen material or changing a saved layout.
- The newest successfully published ordinal supplies the only imported text in the index. Prepare extraction before publication, then swap the prior fragments in the same transaction. A cancelled preview, missing asset, lost connection before commit or device-local navigation leaves the committed index intact. Editing ink, moving a box or changing display preferences never retokenises unchanged text. Remove active fragments on Trash, repopulate on a valid restore and treat recovery copies as separate pages only after publication.

Use SQLite [FTS5 trigrams](https://www.sqlite.org/fts5.html#the_trigram_tokenizer) with external content, `detail=none` and `columnsize=0`. Maintain old-value deletes and new inserts transactionally, with an integrity check against the content table and an explicit rebuild operation. Apply the same Unicode normalisation (NFC and locale-independent case folding) to text and trimmed queries. Preserve accents. For three or more Unicode code points, intersect quoted trigrams from the literal query and verify contiguous containment in the normalised text. Bind parameters, quote embedded quotes and cap the number of candidate trigrams for long queries. Recheck the full literal even after a positive index lookup. Never interpret the query as SQL patterns or FTS syntax. Shorter queries use a cancellable ordered scan of projected text. Time and bound work per batch, continue until full or exhausted and cancel obsolete requests.

Order candidates by edit time descending then stable page ID ascending. Group by page **before** limiting. Prefer title, then typed text, then worksheet for the representative match, with stable source order to break ties. Return 20 distinct rows and fetch one extra to determine continuation. Use a cursor bound to query, library generation and last sort key. Restart an invalidated search without mixing results. Avoid total counts. Generate bounded, plain-text snippets for returned rows only. Include the edition ID for a worksheet hit, so choosing that hit can show the matching edition. Ordinary reopening still honours [device preferences](../../../../web/src/library/place.ts).

For common fragments, test at most the first 100 recent active pages in order within a small byte budget. Stop only when the leading result window including lookahead is complete. Otherwise use the full index for the same cursor and snapshot. This shortcut cannot omit older rare matches. In exploration, grouping every hit for a ubiquitous term sometimes consumed the entire latency budget. A vocabulary-only index saved space but expanded “ing” to over 4,000 terms in the larger sample.

On the client use a short input delay (start at 35 ms), cancellation and a monotonically increasing request identity tied to library, session, query and visit. Limit mounted rows and precompute duplicate identifiers. Preserve local keyboard selection, including Enter on the current query only. Keep account changes still awaiting sync findable by local title. Suppress stale server results for locally superseded or removed pages, merge pending titles once by ID in sort order and refill the window as needed. State when content awaits sync. Fall back to the active library's known titles on disconnection or service failure and make the reduced coverage explicit. Never send browser-only searches.

### 7. Verify what the user sees

The exploratory Apple M2 measurements used a warm in-memory SQLite database, about 25 million synthetic words, 102,000 distinct terms and 50,000 active pages. The compact substring index added about 61 MiB versus 17 MiB for whole words, excluding text and the shared title index. A four-page “Dolphin” query with snippets took about 0.2 ms at p95 over 500 direct indexed calls. These figures support the substring choice. They exclude disk, transport, application rendering and real workload contention. The release test below measures that remaining work.

Use the [search scenarios](specs/page-search/spec.md) as correctness gates. Drive the built editor with Playwright against the real authenticated disk-backed service. Start with a reference M2, 16 GiB, local SSD, Chromium, a foreground desktop viewport, a warm connection and 50 ms simulated round trip at 20 Mbit/s down and 5 Mbit/s up. Record versions, hardware, data seed and observed network conditions. Use ordinary indexes and caches with no memoised query responses.

1. Seed one owner with 50,000 active pages averaging about 500 searchable words, varied vocabulary, realistic note boxes and approved documents. Add duplicate titles, repeated matches, older editions, Trash and another owner as controls. Include [dense ink](../../../../web/tests/benchmark/workload.ts) and illustrations (`git show b6dd0c4:web/tests/fixtures/worksheet.html`) on representative pages. Confirm search reads no canvas or asset payloads.
2. Seed one title hit, one repeated typed infix, one HTML hit and one Markdown hit. Supersede one matching edition to move from four to three. Verify known IDs, fields, order and exclusions before timing and on every measured trial.
3. Use a production build and real keystrokes. After warm-up, collect at least 100 trials per rare case with other terms interleaved. Measure from the final input event timestamp through debounce, network, server, rendering and the first painted correct list. Correlate the result generation with browser frame presentation in a trace. A response, DOM mutation or pre-paint animation callback alone cannot stop the timer. Require nearest-rank p95 strictly below 200 ms in each case. Count wrong, missing or timed-out results as failures.
4. Report p50, p95, p99, response bytes, storage, build and update costs. Separately exercise partial and common queries, one- and two-character input, misses, deep pagination, cold startup, interrupted requests and concurrent sync. Record which time went to input delay, transport, the database and paint. Keep timing gates in a reproducible release benchmark and deterministic correctness assertions in normal checks.

## Risks / Trade-offs

- [Single writer per library] → Stage bytes outside publication, bound transaction times, monitor queue depth and test concurrent search while writing. Reconsider hosting if queues dominate.
- [Large imports or slow storage] → Enforce existing import limits, check quota, stream objects and bound search work. Keep the previous head readable through failure.
- [Recovery after long absence] → Reconcile versions, deletion markers and pending mutations before replacing anything. Keep server edit order independent of client clock skew for concurrency decisions.
- [Private content on a device or server] → Restrict access, minimise logs, protect storage and backups, explain device retention and make the upload choice explicit.

## Migration Plan

1. Ship shared readers, server migrations and compatibility checks before enabling account operations. Preserve standalone operation and the existing format 1 and 2 fixtures. Create isolated account stores on first connection. Upgrade transactionally, handle blocked tabs and refuse newer formats without rewriting them. Keep the layer fields required by [today's codec](../../../../web/src/storage/document.ts) until the separate layer change migrates them. Search never branches on visibility.
2. Back up the control store and owner files with the [SQLite backup API](https://www.sqlite.org/backup.html). Include the account mapping, authoritative manifests, binary objects, receipts and lifecycle metadata. Protect backups separately, limit retention and keep a durable record of later removals for restore. Rehearse an isolated restore, apply subsequent deletions and expiry before serving, check ownership and object integrity, rebuild the index and verify expected hits.
3. Rotate the library epoch after a restore, revoke obsolete sessions and invalidate cursors. Require clients to reconcile before writing. Keep unsent or newer surviving device versions available for recovery. Never replay an old operation into a restored library automatically.
4. Roll back by disabling remote writes and using the last compatible reader. Leave pending account stores intact. If a data downgrade is unavoidable, restore a verified snapshot into a separate location and reconcile newer work before reopening writes. Never clear browser storage as a downgrade step.
