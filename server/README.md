# NoteSense analysis service

The service hosts **Analyses**. **This browser** works without it. One installation serves one Microsoft Entra tenant. The repository replaces the experimental private account service. There is no migration or private API compatibility mode. Keep the previous data root offline and use a fresh location.

## Initialise a repository

Use Node 26 with SQLite FTS5 trigram support and pnpm 12. From `server/` install dependencies in both packages and build the server. Use a dedicated unprivileged service user with a private umask. Choose two empty directories on local durable storage outside the web root. Put the journal on separately protected storage. Restrict both locations and backups to trusted service operators. The service reads plain text to index it.

```sh
pnpm install --frozen-lockfile
pnpm --dir ../web install --frozen-lockfile
pnpm run build
pnpm run init:repository "$NOTESENSE_DATA" "$NOTESENSE_HISTORY" "$NOTESENSE_TENANT"
```

Set the three variables to the repository path, recovery path and tenant object ID before initialising. The command is safe to repeat for the same installation. The first run reports checkpoint 0 and creates `repository.sqlite` and a bound `history.sqlite` with no pages, owner files or grants. A foreign tenant, old control database, incomplete restore, unsupported schema or missing bound history stops startup. Never copy a live database file as a backup.

The process uses SQLite WAL, full synchronous commits, foreign keys and a bounded pool with one writer. Each accepted change records its receipt, events, index update and recovery outbox atomically. Acknowledgement waits for the separate journal. After an interruption restart with the same paths to reconcile before writing. Do not delete the journal or force the checkpoint forward.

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

In the [worked example](../docs/analysis-repository.md), Sam (Dynamics) reads VIB-17, Mei (Test) and a member of both groups read VIB-17 once and THM-04 once, and Jo sees neither. Each sees Shared work plus their own Only me work on accessible pages. A private edit cannot change anyone else's list order, versions or feed. Reproduce these HTTP exchanges with `pnpm run build && node --test dist/tests/repository-{identity,access}.test.js` in a shell with brace expansion.
