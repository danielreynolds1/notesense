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
