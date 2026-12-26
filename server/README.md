# NoteSense service

Use Node 26 and pnpm 12.30.1. Run the commands below from the worktree root. Keep the two lockfiles separate. The server build bundles the same pure document readers that the editor uses. Install the web dependencies before building it.

## Standalone editor

```sh
cd web
pnpm install --frozen-lockfile
pnpm run dev
```

Open the Vite URL. A browser-only page lives in that browser profile and requires no service.

## One origin for the service and editor

```sh
(cd web && pnpm install --frozen-lockfile && pnpm run build)
cd server
pnpm install --frozen-lockfile
pnpm run build
pnpm run check
NOTESENSE_DATA="$PWD/data" NOTESENSE_WORKERS=4 PORT=3000 pnpm start
```

Open `http://127.0.0.1:3000/` locally. Check `GET /api/v1/health` for readiness. Terminate with SIGTERM or Ctrl+C. In production use one process behind an HTTPS reverse proxy, a dedicated OS user and an owner-only data directory outside the web root on persistent local SSD. Never share live SQLite files over a network filesystem. Keep this directory out of source control.

Startup checks for FTS5 trigram support. A control database maps owners to private files. All writers use WAL, full synchronous commits and foreign key enforcement. Reads use separate read-only connections. Set `NOTESENSE_WORKERS` to 2–16 (default 4). The pool bounds queued work and serialises writes per owner. Each worker retains at most eight handles and releases idle ones after about a minute. The service rejects newer schemas and a missing previously provisioned library. Stop and restore the verified data if that happens.

Run `pnpm run check` in `server/` to test the two page formats, API preconditions, migration rollback, SQLite settings, owner isolation, restart and handle cleanup. Tests use disposable databases.

## Enable private libraries

Register one confidential web client with an [OpenID Connect provider](https://openid.net/specs/openid-connect-core-1_0.html). Enable authorisation code flow with [PKCE S256](https://www.rfc-editor.org/rfc/rfc9700.html#section-2.1.1), client secret basic authentication, signed ID tokens and the openid and profile scopes. Register exactly `https://notes.example.org/api/v1/callback` with your own host substituted. Use the provider's canonical issuer including its path. Provide these environment variables to the service.

| Variable           | Meaning                                                                         |
| ------------------ | ------------------------------------------------------------------------------- |
| NOTESENSE_ORIGIN   | Public HTTPS origin, e.g. `https://notes.example.org`, without a trailing slash |
| OIDC_ISSUER        | HTTPS issuer with discovery metadata and signing keys                           |
| OIDC_CLIENT_ID     | Registered web client ID                                                        |
| OIDC_CLIENT_SECRET | Secret injected by the service manager, kept off disk and out of the web build  |

Omit all four to disable sign-in. Forward the original Origin header and cookies. Disable API and callback caching and request logging at the proxy. Keep query strings, cookies, authorisation codes, bodies and returned data out of diagnostics. The server reads enrolled notes and source files to store and index them. Protect the service, its host and all backups accordingly.

Sign-in starts with a same-origin POST to `/api/v1/sign-in`. Navigate to the returned location. The single-use login cookie and state expire after five minutes. The service checks the callback, PKCE verifier, state, nonce, issuer, audience, expiry and signature. Issuer and subject identify the owner even if names or email addresses coincide. Successful authentication rotates a host-only Secure HttpOnly SameSite=Lax cookie valid for seven days. No provider tokens are sent to the editor.

Read `GET /api/v1/session` for the active account. Every private call requires X-Owner and X-Context matching that session. Send the same origin and X-CSRF on POST, PUT, PATCH and DELETE. End the session with `POST /api/v1/sign-out`. A stale tab must stop sending and discard responses when its account or session changes. See the [session](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) and [CSRF](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) guidance.

For a local rehearsal run `pnpm run build && node --test dist/tests/auth.test.js` in `server/`. The tests start a disposable loopback issuer, sign in two owners, restart the service, revoke and expire sessions, and check malformed callbacks. Only test code allows HTTP discovery. To exercise standalone writing run `pnpm run build && node tests/benchmark/release.mjs` in `web/`. The full `pnpm run test:release` command also runs the connected scenarios with the loopback issuer and the timed search gate.

## Upload and read a worksheet

Run `pnpm run build && node --test dist/tests/uploads.test.js dist/tests/reads.test.js` to replay this sequence against two disposable owners. All paths below start at `/api/v1` and use the account headers described above.

1. Allocate a unique upload ID per source file, layout or image. Compute the length and SHA-256 of the exact bytes. Layouts use UTF-8 JSON. Use the accepted source bytes and the editor's validated PNG renditions for images.
2. For a 262,148 byte source, PUT the first 262,144 bytes as `application/octet-stream` to `/uploads/object/parts/0?page=page&edition=edition&kind=source&bytes=262148&digest=<lowercase hex>`. Resume after a disconnect with `GET /uploads/object?page=page&edition=edition`. A partial response lists received zero-based part numbers. PUT the last four bytes to part 1 with the same metadata.
3. An identical part can be retried. A conflicting retry is rejected. Wait for `complete` on every object before submitting the page mutation. An interrupted staging area expires after 24 hours, with 512 MiB and 50,000 objects reserved at most per account. An expired upload can be restaged after checking for an existing publication receipt.
4. Fetch `GET /pages/page?manifest=1` for references or omit the flag to include editable item values. POST the returned version and up to 4,096 missing layer and item ID pairs to `/pages/page/items`. Use `GET /pages/page/objects/object?version=<version>` for a referenced object. On HTTP 412 discard the partial download and restart at the new head. Validate identities, checksums and document structure before installing the result.

Only a published, active page grants access to its objects. The server serves them as inert attachments. Unpublished bytes never appear in catalogue or search results.

## Search text

Search matches a literal substring of the current title, completed text boxes and the latest published worksheet. It folds Unicode case and normalises composed accents, so “oLpH” finds “Dolphin” and “STRASSE” finds “Straße”. It preserves accents, punctuation and displayed code. Bold inside a word and automatic line wrapping keep words intact. Explicit breaks, list items, paragraphs, separate boxes and table cells stay distinct. “Dol” and “phin” in neighbouring cells do not form a hit.

The import reader checks the logical HTML or Markdown blocks against the frozen layout in a bounded worker. A visible link label or placeholder caption contributes text. A link destination, script, discarded attribute, anchor ID, filename as metadata or embedded image supplies none. A filename used as the actual page title remains searchable as a title. The service rejects a mismatch before publication. Viewing an older edition on a device never changes the index.

Ink, uncommitted drafts, earlier saves and Trash supply no matches. Each owner has a separate FTS5 index. Only changed strings are retokenised. Rebuild from the text rows and check agreement before serving a recovered library. In `server/` run `pnpm run build && node --test dist/tests/{fragments,extract,normalise,projection}.test.js`. In `web/` run `pnpm exec vitest run tests/browser/readable.test.ts` to compare real editor previews with extracted text.

## Conditional saves and reconciliation

Create with `PUT /api/v1/pages/{id}` and `If-None-Match: *`. Subsequent PATCH, DELETE and POST to the page's restore endpoint require the exact quoted server version in If-Match. Include the login's X-Epoch and a new X-Mutation for each logical write. Repeat the identical request with the same identity after an uncertain response. Replay returns its original version, sequence, generation and outcome even after a successor. Never retry a changed request under that identity. HTTP 412 requires conflict recovery. HTTP 409 identifies a changed epoch, incompatible replay, incomplete transfer, expired identity or invalid continuation by error code.

For a new device, page through `GET /api/v1/pages?state=active` and then `state=trash`, supplying each opaque `after` value until null. Retain the first active response's `changes` cursor. Apply `GET /api/v1/changes?after=…` until `more` is false and persist each next cursor with the rows it covers. Each batch carries the latest generation per changed page, including removal markers. Changes made during a listing therefore survive a restart. A partial list never authorises removal. Restart reconciliation if a cursor is rejected. Verify this sequence with `node --test dist/tests/catalogue.test.js` after building.

The service starts the 720-hour recovery period on accepting removal. It refuses a restore at or after the deadline. Cleanup runs at startup, each minute and when reconciling changes or listing Trash. Only the confirmed generation expires. A retired page ID cannot be reused. A later device can preserve its own conflicting notes under a fresh ID.

## Reproduce the disk measurement

From `server/` run `pnpm run bench:index`. Allow at least 4 GiB of free local disk. The benchmark creates fresh disposable databases, verifies the expected page IDs against a direct scan and removes the files on exit. On macOS install Python 3 for the per-process disk I/O sample. Linux uses the process I/O counters. Unsupported platforms report null for disk reads.

The fixed seed mixes common words and generated syllables across four editable note boxes per page. It includes illustrated and dense pages, table cells, repeated titles and older editions. The full-size check first finds four pages, then publishes a replacement Markdown worksheet and verifies three pages for both “Dolphin” and “olph”. It records the covering tables with the SQLite authorizer, query plan, response and disk bytes, index and whole-word baseline sizes, update and rebuild durations, and nearest-rank times across 200 warm trials per case. Physical read counts may be zero when data is resident. The benchmark measures the database and result construction. Use the editor release test to assess network and paint.

## Scale and sharing

This release serves private libraries. An authenticated owner has one SQLite library, including the text index and the page versions it describes. The control database maps identities to owners. The worker pool serialises writes per owner, and read connections can search during a write. The release measurement covers a single 50,000-page library on local SSD. It establishes no capacity for concurrent classes, multiple servers or shared editing.

Run `pnpm run bench:readers` from `server/` to measure contention in one disposable library. The script signs in with distinct sessions for **one owner**. Each reader warms up ten times and then submits 100 consecutive “Dolphin” requests. It tries 1, 8 and 32 readers, then 32 plus one continuously publishing title changes to an unrelated page. Every request goes through Fastify, including the session check, worker queue, SQLite and response encoding. The script verifies all four page IDs, fields, editions and their order on each reply. It uses in-process requests, so its numbers exclude network and browser costs. It measures neither sharing permissions nor live collaboration.

If people share entire classes or teams, a possible next step is a library per shared workspace with explicit memberships. Keep one authoritative page and one index entry per matching page. A search across a few workspaces can merge their ordered batches by edit time and stable library and page IDs. Track the cursor in each source and check membership on every operation, including file access, continuation and sync. Revocation also needs an explicit policy for previously downloaded copies.

For many individually shared pages across unrelated owners, opening every owner's database per keystroke would multiply work and exhaust the bounded handle pool. Evaluate a shared permissions-aware index or a multi-user database with page grants. Apply permissions before ranking or returning any title, excerpt or count. Measure both read-heavy classes and simultaneous edits to one busy class, including write queue time, index freshness and removal of access. Simultaneous editing of the same page also needs a collaboration policy beyond the current conflict copy.

## Back up, recover and roll back

Use the service user with a private umask. Keep the data directory, backups and log off the web volume. Mount `$DATA/history` on separately protected, persistent local storage **before** provisioning accounts. Each lifecycle change commits a pending record with the page. The service records its position, page ID, generation, action and times in that owner's history file before acknowledging the request. A crash can leave the record pending. Restore access to the same volume and restart to finish the export. Never replace a missing log with an empty file.

1. Choose new paths with existing, private parents. From `server/`, run the backup while the application is online. It takes a SQLite snapshot of the account registry, then a consistent snapshot per ready owner. New accounts and edits after those points may require device recovery. Both content slots, binary objects, mutation receipts and lifecycle positions are included. The tool reads every referenced asset, validates both page versions, checks integrity and records file digests. It publishes the destination only after success.

   ```sh
   umask 077
   DATA=/srv/notesense/live
   SNAPSHOT=/vault/notesense/2026-12-26
   NEW_DATA=/srv/notesense/recovered
   pnpm run build
   pnpm run backup "$DATA" "$SNAPSHOT"
   ```

2. Encrypt backups and logs at rest and in transit. Restrict access to recovery operators. Preserve an independently replicated, current copy of the history volume and its lineage with the same protection. Retain history through the life of every usable snapshot, including changes after the newest backup. A digest detects accidental damage. Protect the inventory against replacement too. Set a bounded rotation policy, for example daily snapshots for 30 days. Destroy superseded copies and encryption keys under that policy. A snapshot can contain expired pages, session data, staged bytes and previous saves. Never serve it or expose raw files to users.

3. For recovery, stop writers and automatic restarts. Confirm the history volume is current through the last accepted operation. If continuity is uncertain, keep remote access closed until the log can be reconciled. Preserve the failed data and logs. Point the command at a **new**, isolated location with enough space for an additional copy and index rebuild.

   ```sh
   pnpm run restore "$SNAPSHOT" "$DATA/history" "$NEW_DATA"
   NOTESENSE_DATA="$NEW_DATA" NOTESENSE_READ_ONLY=1 PORT=3001 pnpm start
   ```

   Keep the usual issuer configuration and isolate this instance from public traffic. Restore validates the inventory, owner and journal sequence, applies subsequent lifecycle records and elapsed deadlines, drops incomplete staging, revokes sessions and login attempts, rotates epochs and versions and rederives anchors and the text index. A page created after the snapshot has no backed-up content. Its logged removal reserves its ID. Recover any newer independent work from devices under fresh IDs. Failed verification leaves no new destination. Do not start with a missing data path.

4. Compare the reported counts, known active and Trash IDs, latest worksheet hits, downloaded image checksums and a second owner's isolation. The compatible reader rejects publication and upload, still permits sign-in and enforces expiry. Sign out of the test account and stop the reader. Protect the **recovered** history directory on a separate volume before promoting this copy. Keep the old log with the previous data. Restart one writer on the new directory without `NOTESENSE_READ_ONLY`, reauthenticate devices and reconcile pending work. Never copy a running SQLite file directly or serve both lineages.

5. To roll back an application release, stop writes and start the last reader known to understand the on-disk version with `NOTESENSE_READ_ONLY=1`. If no compatible build is available, keep the service offline and use the standalone editor while performing isolated recovery. Do not downgrade a live schema, reset an account store or clear site data. Reconcile later edits before reopening writes.

Rehearse on disposable data with `pnpm run build && node --test dist/tests/recovery.test.js`. This executes both CLI entry points, a concurrent writer, a failed lifecycle export, two owners, intervening restore and expiry, corruption checks, old credentials and a read-only restart.
