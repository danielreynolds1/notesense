# NoteSense analysis service

The service hosts **Analyses**. **This browser** works without it. One installation serves one Microsoft Entra tenant. The repository replaces the experimental private account service. There is no migration or private API compatibility mode. Keep the previous data root offline and use a fresh location.

## Initialise a repository

Use Node 26, pnpm 12 and a dedicated empty PostgreSQL database. The reference tests run PostgreSQL 18 with `pg_trgm`. Grant the setup role permission to create the schema and extension. Use a restricted application role with table, sequence and temporary-table access for serving. Keep the database connection string in `NOTESENSE_DATABASE_URL`, a secret on the server. For a remote database require verified TLS. Set `NOTESENSE_TENANT` to the tenant object ID and `NOTESENSE_HISTORY` to a private, empty journal directory on separately protected durable storage outside the web root. Keep the database, snapshots and journal under the same confidentiality controls. The service reads plain text to index it.

```sh
pnpm install --frozen-lockfile
pnpm --dir ../web install --frozen-lockfile
pnpm run build
pnpm run init:repository
```

Run the command from `server/`. The first run reports checkpoint 0 and creates a fresh schema and `checkpoint.json` with no grants, pages or owner databases. Repeating it for the same installation is safe. The service refuses an unrecognised populated database, a filesystem path, a different tenant, an incomplete restore or missing bound history. Run `pnpm test` to exercise isolated test databases in a disposable local PostgreSQL process. To use a preconfigured test server, supply `NOTESENSE_TEST_URL` for a test role with CREATEDB. Never use production credentials in the test harness.

Startup checks PostgreSQL WAL, fsync, full page writes, synchronous commit, UTF-8 and the trigram index. The service uses read-only snapshots and a bounded pool with reserved writer capacity. Each accepted change records its receipt, events, index update and recovery outbox atomically. Acknowledgement waits for the separate journal. After an interruption restart with the same paths to reconcile before writing. Do not delete the journal or force the checkpoint forward.

## Start and check both sources

For a local-only session run `pnpm --dir ../web run dev` and create a page in the editor. It opens without a sign-in request or a repository. For the connected installation configure sign-in below, run `pnpm --dir ../web run build` and `pnpm start` from `server/`, then serve the loopback listener through the configured HTTPS origin. Open the title, select **Analyses** and sign in. The initial list is empty. Publish and grant the worked example below, then choose **Refresh**. Return to **This browser** to check that the local page is still editable.

For an isolated end-to-end check without tenant credentials run `pnpm --dir ../web run build:connected` followed by `pnpm --dir ../web run test:connected`. These use a disposable PostgreSQL cluster, a loopback identity provider and a real browser. The [editor guide](../web/README.md#open-shared-analyses) covers the two sources, layer ownership, revision search and recovery. Older clients cannot call the repository, including with a known page ID.

## Repository protocol

All routes are under `/api/v2`. See the [wire types](../web/src/repository/protocol.ts). The reader receives a permitted view. It is never a complete local document to send back.

- Sign in before listing or searching. Page views identify visible layer versions, approved revision resources and per-item versions. Retrieve missing display resources and changed items only.
- Send annotation edits with format 2, the session epoch, a fresh mutation ID and an explicit edit for each touched layer. Existing targets require their acknowledged layer version. The server establishes authorship. Creating a layer requires `shared` or `private` (Only me).
- Retrying identical bytes after reauthorisation returns the original receipt. A successful response contains only the touched versions. A conflicting layer requires review. Unknown fields, unsupported versions and whole-page writes are refused.

## Configure sign-in

Register a single-tenant web application in Microsoft Entra. Set `NOTESENSE_ORIGIN` to its public HTTPS origin without a trailing slash, for example `https://notes.example.org`. Register that exact origin plus `/api/v2/callback` as the web redirect. Set `NOTESENSE_TENANT` to the directory's object ID, `OIDC_CLIENT_ID` to the application ID and inject `OIDC_CLIENT_SECRET` from server secret storage. Grant delegated Microsoft Graph `User.Read` and consent to `openid profile offline_access`. Keep token and membership handling on the service.

Select **Analyses**, sign in, choose the organisation account and return to the same origin. The service verifies the code, PKCE, issuer, audience, tenant, nonce, expiry and [object ID](https://learn.microsoft.com/en-us/entra/identity-platform/id-token-claims-reference). A display name is only a label. Sign out to clear the service session. Switching accounts rotates the session and rejects the previous context. This does not terminate a Microsoft session. The secure, HTTP-only cookie refers to an in-memory session lasting up to eight hours. Restart or a failed renewal can require fresh sign-in.

Each protected operation requests [transitive memberships](https://learn.microsoft.com/en-us/graph/api/user-list-transitivememberof?view=graph-rest-1.0) anew. The service follows [all pages](https://learn.microsoft.com/en-us/graph/paging) and uses group object IDs only. Token group lists and request headers confer no rights. An incomplete response, five-second lookup timeout or [throttling](https://learn.microsoft.com/en-us/graph/throttling) blocks access. Respect Retry-After before retrying. For immediate withdrawal, remove the local grant. Directory changes take effect when returned by Graph.

Disable upstream request and response logging for the API, particularly callback URLs, identifiers, cookies, authorisation headers and bodies. Application request logging is disabled. Use aggregate status and latency metrics. Serve the API through the same origin without shared caches. Protected responses use `private, no-store`.

### Reading a page

Obtain the current context from `GET /api/v2/session`. Send it as `X-Context`. Send the exact Origin and session `X-CSRF` on POST. The session endpoints are `POST /sign-in` (same-origin start), `GET /callback` (provider return) and `POST /sign-out` (204). Paths here and below are relative to `/api/v2`.

- `GET /pages` returns up to 20 rows with an optional next `after` value. `GET /changes` starts a feed. Pass back `since` to read subsequent visible changes. On a 409 cursor error, restart the view.
- `GET /pages/vib` lists permitted layers, item references and approved revisions. Supply `known` for an unchanged check. Read a layer at `/pages/vib/layers/sam-circle`. Request bodies with `POST /pages/vib/items` and JSON `{"version":"<visible version>","items":[["sam-circle","one"]]}`.
- Use `GET /pages/vib/revisions/vib-one` and its `/resources/vib-layout` child to inspect a revision and its display bytes in the access fixture. Use the actual returned identifiers in production. A missing parent, foreign identifier, denied page, other author's private layer or mixed denied batch returns the same 404 with `{"code":"missing"}`. An invalid session returns 401. A directory outage returns 503.

In the [worked example](../docs/analysis-repository.md), Sam (Dynamics) reads VIB-17, Mei (Test) and a member of both groups read VIB-17 once and THM-04 once, and Jo sees neither. Each sees Shared work plus their own Only me work on accessible pages. A private edit cannot change anyone else's list order, versions or feed. Reproduce these HTTP exchanges with `pnpm run build && node with-postgres.mjs --test dist/tests/repository-{identity,access}.test.js` in a shell with brace expansion.

## Publish and correct a report

Enable the local tool by setting both `NOTESENSE_SOCKET` (a short absolute Unix socket path in a private 0700 directory) and `NOTESENSE_OPERATOR_CONFIG` (a private 0600 file) on the service. Keep them outside the web root. Without both, leave the operator interface disabled. Use a restricted service-account launcher on the host to give each authorised operator access to the tool with their own credential. Never forward the socket through the web server. Rotate keys or change roles by replacing the allowlist and restarting the service.

Generate a separate random 32-byte secret for each operator, encoded as 64 hex characters. Store the **hex string** as `key` in a 0600 credential file with `id` and `tenant`. Hash that string as UTF-8, without a newline. The service file contains only digests, with the same tenant as the repository. For example, replace the placeholders in this configuration.

```json
{
  "tenant": "<tenant object ID>",
  "operators": [
    { "id": "reports", "sha256": "<digest of reports key>", "publish": true, "grants": false },
    { "id": "access", "sha256": "<digest of access key>", "publish": false, "grants": true }
  ]
}
```

Run the CLI from `server/` with the same socket path, a graphical desktop and Playwright Chromium installed (`pnpm --dir ../web exec playwright install chromium`). The CLI opens an isolated preview without a web listener. Only approved passive layout and PNG display resources are available to readers. Operator authority grants no reader access. Keep each credential path in that operator's environment as `NOTESENSE_OPERATOR_FILE`. Do not put a key on the command line.

1. As **reports**, prepare the supplied example, including the separate sensor setup illustration. In a private working directory use a fresh filename for the generated HTML. The converter accepts an HTML or Markdown source of up to 16 MiB with embedded images. Review the title, target, warnings, graph, table, empty cell and image. Choose **Cancel** to discard or **Publish approved report** to commit. Incomplete previews expire in 15 minutes. A newly created analysis starts with no grants.

   ```sh
   node ../web/tests/fixtures/bearing.mjs "$WORK/bearing.html"
   pnpm run operator publish VIB-17 vib new "Bearing vibration" "$WORK/bearing.html"
   ```

2. As **access**, inspect the observed `epoch` and `expected` grant version, and supply both with a unique operation ID. Substitute tenant group object IDs for Dynamics and Test. Replace the **entire** group set. Omit all groups to revoke every grant. An out-of-date version requires inspection and a new decision.

   ```sh
   pnpm run operator inspect VIB-17
   pnpm run operator grants VIB-17 "$EPOCH" "$EXPECTED" "$MUTATION" "$DYNAMICS" "$TEST"
   ```

3. Sign in as a group member and open the page. As **reports**, obtain the page's `latest` value from `inspect`. Review the corrected scale and current grants before confirming. A changed report head or grant version requires another preview.

   ```sh
   pnpm run operator inspect VIB-17
   pnpm run operator publish VIB-17 vib "$LATEST" "Bearing vibration" ../web/tests/fixtures/bearing-vibration.md
   ```

4. Open the new default revision and revisit the first. Both keep the same page identity. Inspect the latest 100 management events with `inspect`. The audit records who committed which operation, the target, time and outcome. It contains no annotation text. To resolve a lost publish reply run `pnpm run operator retry "$EPOCH" "$MUTATION" "$APPROVAL"` with the three printed retry arguments. For a grant change repeat the original command unchanged. An expired uncommitted stage requires fresh review.

The automated walkthrough is `pnpm run build && (cd ../web && node ../server/with-postgres.mjs --test tests/connected/publish.test.mjs)`. It exercises the local socket and the same preview in headless Chromium with separate publisher, administrator and reader identities.

### Save, retry and refresh

Use `POST /pages/vib/commits` with the signed-in context. Generate fresh random suffixes for layer IDs under `<engineer object ID>_` and item IDs under `<layer ID>_`. These prefixes prevent collisions with unseen work. The server derives authority from the authenticated actor and repository constraints. It never accepts an author field. In the following exchange replace `L` with the generated layer ID, `E` with the current epoch and `A` and `B` with returned versions.

1. Send `{"format":2,"epoch":"E","mutation":"make-1","edits":[{"kind":"create","id":"L","name":"Observations","audience":"shared"}]}`. Receive `{"mutation":"make-1","versions":[["L","A"]]}`.
2. Append a stroke with the following body. Positions are zero-based final positions. An explicit removal and an insertion may share a batch, using different IDs. Omitted items keep their relative order.

   ```json
   {
     "format": 2,
     "epoch": "E",
     "mutation": "draw-1",
     "edits": [
       {
         "kind": "items",
         "id": "L",
         "base": "A",
         "remove": [],
         "put": [
           [
             0,
             {
               "id": "L_ink1",
               "kind": "stroke",
               "brush": { "tool": "pen", "colour": "black", "width": 2, "opacity": 1 },
               "points": [{ "x": 10, "y": 20 }]
             }
           ]
         ]
       }
     ]
   }
   ```

3. Receive `{"mutation":"draw-1","versions":[["L","B"]]}`. After a lost reply repeat the identical command with the same actor and mutation. It returns the original receipt even after another save. A changed body with that ID returns 409 `replay`. A different mutation against obsolete A returns 409 `stale`. Inspect current work and explicitly reapply against its version or discard. A revoked reader receives 404 before any receipt lookup. A restored repository rejects the old epoch.
4. Send `POST /pages/vib/refresh` with `{"version":"<previous page version>","layers":[["L","A"]]}`. The response is unchanged or contains the current visible manifest. For each layer, `retain` specifies a prefix length or `all` from that exact layer version. Append the returned references. Without `retain`, replace the reference list. Fetch only missing item versions with `/items`, using the new page version. On 409 refresh again. Reuse immutable assets within this session.

Run `pnpm run build && node with-postgres.mjs --test dist/tests/repository-edits.test.js` to replay independent saves, corrections, retries and conflicts. In the dense fixture a new stroke after 1,500 items transferred 1,555 response-body bytes across the receipt, change notice, refreshed manifest and changed item. No report bytes or unrelated item bodies travelled.

### Find a page

Send `POST /search` with JSON `{"query":" oLpH "}`. For a continuation include the returned `after` in a request with the same query. Input is trimmed, Unicode normalised and case folded. Quotes, %, * and punctuation are literal. Blank input returns the permitted recent list. One or two characters use a cancellable ordered scan. Longer terms can use the PostgreSQL `pg_trgm` GIN index with a final substring check. Search joins soft wraps and formatting within a logical line. It cannot span explicit breaks, paragraphs, items or cells.

Each response contains up to 20 distinct pages in visible edit order, ties by page ID. The best matching field identifies the context. For the bearing example try “Bearing vibration” (title), “sensor mount” (Sam's private note) and “occurred at 120 s” (latest report after correction). An excerpt is plain text, at most 160 characters. Report hits include the matching revision. Only the latest published text contributes. The service checks the reader's current access before selecting a snippet or taking a limit. Visibility and locking are local display choices.

Opaque continuations expire in five minutes and are session, reader, query, grant and visible-change specific. Restart from the first page on 409. Opening a result always requires a fresh check. With `Server-Timing`, `directory` measures complete membership resolution, `queue` measures dispatch to worker start, `database` measures the authorised search and `service` includes all three. These values contain no query or content.

### Compare search indexes

Run `pnpm run bench:index`, `pnpm run bench:readers` and `pnpm run bench:directory` for query plans, storage, contention and directory latency. Follow the [browser comparison](../web/README.md#reproduce-the-repository-search-measurement) for the two-engine gate. The [comparison results](../openspec/changes/archive/2026-12-27-add-shared-analysis-storage-and-search/verification.md#browser-search-comparison) favour native PostgreSQL search on the reference workload. Elasticsearch runs only in this benchmark. It holds folded, sensitive text, including private fragments. Keep any such index inside the service trust boundary. The adapter returns candidate IDs only and PostgreSQL verifies every grant, audience, literal match and excerpt. A mismatched checkpoint, failed shard, timeout or truncated response triggers a complete PostgreSQL query.

## Cutover, backup and rollback

Keep the old private service and data offline. Initialise a new PostgreSQL database and journal, build the matching editor with `pnpm --dir ../web run build` and start the service with `pnpm start` behind a same-origin TLS proxy. It binds to loopback on `PORT` (default 3000). The service checks the existing schema and journal at startup. `NOTESENSE_CONNECTIONS` defaults to five, with one writer. Verify an empty list, the sign-in flow and operator permissions before publishing. The v1 client and an old database cannot access this installation. A plain web build continues to support browser-only pages.

1. Use `pnpm run backup "$SNAPSHOT"` with a **new** path under a private backup directory. The service can remain online. A repeatable read exports the canonical rows, approved originals and resources. The manifest covers each file and the snapshot checkpoint. A directory without the final manifest is incomplete. Store snapshots and the independently protected journal off the live database volume. Protect the checkpoint from replacement. Backups contain restricted notes and original sources. Sessions, tokens and disposable search indexes are excluded.
2. For recovery, stop writers. Reconcile any outstanding acknowledgement on the original installation first. Capture `pnpm run checkpoint "$TRUSTED"` to a new file, or use the independently retained latest acknowledged checkpoint from the protected journal if the original database is unavailable. Never infer that checkpoint from the backup. If the current position or complete later history cannot be established, keep the repository offline.
3. Set `NOTESENSE_RESTORE_URL` to a **different, empty** PostgreSQL database using a setup role that can create the schema, `pg_trgm` extension and indexes. Keep the original `NOTESENSE_DATABASE_URL` unchanged. Run `pnpm run restore "$SNAPSHOT" "$TRUSTED"`. Recovery verifies the tenant, lineage, complete digest chain from the snapshot position, files, attachments, approved layouts and original text. It replays later records in order, checks that revision numbers are consecutive and the latest edition is current, then rebuilds search from the latest reports and live text under a fresh epoch. PostgreSQL builds the trigram index in bulk in the same transaction as the search fragments. Any failure leaves the destination unavailable. Use a new empty destination after investigating.
4. Keep the original service stopped. Point a new service at the restored database and the same journal with `NOTESENSE_READ_ONLY=1`. Verify the expected grant matrix, both report revisions, annotation visibility, removed items and search results with fresh sessions. Rebuild any secondary index for the new epoch. Enable writes only after these checks pass. Never run the original and restored installations against the same history concurrently.
5. To roll back a deployment, stop writes, preserve the new PostgreSQL database and journal, and serve the current data with a compatible read-only build or disable Analyses. Replaying to a trusted checkpoint is necessary before using any older snapshot. Browser data and the previous private installation remain independent throughout.

Rehearse with `pnpm run build && node with-postgres.mjs --test dist/tests/repository-backup.test.js`. The test creates disposable databases and backup directories. Run `pnpm run bench:recovery` for the 50,000-page [restore rehearsal](tests/recovery.ts). It replays a report correction and grant withdrawal, checks the new epoch and compares page access, visible layers and search results for four readers. The [connected rehearsal](../web/tests/connected/recovery.test.mjs) in `pnpm --dir ../web run test:release` also compares what each reader can open and search before and after recovery.
