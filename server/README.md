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

For a local rehearsal run `pnpm run build && node --test dist/tests/auth.test.js` in `server/`. The tests start a disposable loopback issuer, sign in two owners, restart the service, revoke and expire sessions, and check malformed callbacks. Only test code allows HTTP discovery. To exercise writing without a provider run `pnpm run build && pnpm run test:release` in `web/`.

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
