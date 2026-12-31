# NoteSense service

Run commands in this directory with the SDK pinned in [global.json](global.json). All projects target .NET 10. The solution uses the public NuGet feed, central package versions and checked-in per-project lock files.

```sh
dotnet restore --locked-mode
dotnet build --no-restore -c Release
dotnet test --no-build -c Release
```

When deliberately changing a version, update [Directory.Packages.props](Directory.Packages.props), run `dotnet restore --force-evaluate`, and review all lock file changes. Run `dotnet format --no-restore` before committing.

The API serves the editor and management interface. The converter accepts untrusted documents in a separate process. Only wire contracts are shared with it. The maintenance command and API share the repository library. Tests use synthetic identities and disposable infrastructure. The [editor reference export](../web/tests/reference/export.mjs) is a separate development check.

See the [Kubernetes deployment](../deploy/README.md), [recovery procedures](recovery.md), [Entra and session configuration](identity.md), [automated publication](publication.md) and the [management contract](management.openapi.yaml).

## Disposable integration tests

Use Docker, Node 26, pnpm 12, OpenSSL, Bash, curl, jq and uv for the development harness. Run from the repository root. Set `NOTESENSE_ELASTICSEARCH_HOME` to a verified 9.6.0 distribution to include the optional secondary-index check. The API has no dependency on that engine.

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir integration install --frozen-lockfile
pnpm --dir integration run test:contract
pnpm --dir integration test
```

The integration command builds the locked Release solution and runs both the .NET and HTTP suites. For the connected browser suite follow the [editor checks](../web/README.md#reproduce-the-repository-search-measurement). The wrapper provisions a versioned bucket in a disposable RustFS container, a private PostgreSQL 18 cluster, a streaming standby and a fresh certificate on loopback. It deletes the test databases and cluster afterwards. Leave `NOTESENSE_TEST_URL` unset unless supplying your own disposable local cluster with CREATEDB. The application never reads the test URL.

## Installation and the independent journal

Use one dedicated, empty PostgreSQL 18 database encoded as UTF-8. The setup identity owns the schema, can install `pg_trgm` and has access to a dedicated strongly consistent S3 bucket with versioning already enabled. The bucket must survive loss of the database and its backups. Protect the bucket and encryption keys separately. Require TLS and [conditional object writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html), deny delete and retention changes to the application, and restrict access to the installation prefix. Only the setup role may create the initial head. Retain every journal entry and blob for the lifetime of the installation, including its recovery period. Verification follows the entire chain. A delete or lifecycle rule that hides a current version can make a restore impossible.

1. Run `dotnet run --no-build -c Release --project Maintenance -- identity` once. Store the generated values in the installation secret as `NOTESENSE_LINEAGE` and `NOTESENSE_EPOCH` alongside `NOTESENSE_TENANT`, the Entra directory UUID. Reuse them for every pod and every ordinary restart.
2. Inject `NOTESENSE_DATABASE` as a quoted Npgsql connection string through the secret manager. Use the primary service DNS name, `SSL Mode=VerifyFull` and `Root Certificate=/run/db/ca.crt`. Normal installations must have synchronous replication and durable commits. The development exception `NOTESENSE_DEVELOPMENT=1` is limited to loopback PostgreSQL. Leave it unset on Kubernetes.
3. Set `NOTESENSE_JOURNAL_ENDPOINT` to the HTTPS service origin, `NOTESENSE_JOURNAL_BUCKET` to the bucket name and `NOTESENSE_JOURNAL_REGION` to its signing region. The default prefix is `notesense`. Use a workload identity or inject `NOTESENSE_JOURNAL_ACCESS` and `NOTESENSE_JOURNAL_SECRET`. Do not copy secrets into command arguments or log them.
4. With the setup identity, run the following commands in the published maintenance directory. The first call installs the schema and creates the initial conditional checkpoint. A repeat checks the original identity and catalog. It never imports a previous database.

```sh
dotnet NoteSense.Maintenance.dll setup
dotnet NoteSense.Maintenance.dll checkpoint
```

A writer takes the repository row lock, checks the caller and receipt, applies changes and captures the canonical row operations in that transaction. The history digest covers the preceding digest, tenant, lineage, epoch and position. The source and asset bytes are addressed by SHA-256 and verified against their database digest before the checkpoint advances. Sessions, search fragments and temporary conversion output stay outside this journal. The primary retains each position digest. Only externally confirmed outbox rows are disposable.

An interrupted acknowledgement can mean a committed operation. Retry the **same** operation key and body. During a journal outage, pause new submissions, restore bucket and network access and run the following commands with the same installation secrets.

```sh
dotnet NoteSense.Maintenance.dll drain
dotnet NoteSense.Maintenance.dll checkpoint
```

Check that the reported position and digest match the independent head and that `SELECT position,confirmed FROM repository` shows equal values. The drain can finish a prior upload or a prior conditional head update. A missing or divergent record, mismatched identity or a primary behind the checkpoint requires isolated recovery. Keep traffic fenced. Never recreate a missing head, remove pending rows or force the position backwards.

## Rebuilding the text projection

Run `dotnet NoteSense.Maintenance.dll rebuild` with the setup role and the same primary, journal and identity settings as `checkpoint`. First drain writes, compare the checkpoint as above and schedule a window without traffic. Allow disk space for the old and new table, GIN and WAL. The job locks the writer row and takes an exclusive lock on `fragments`. It streams canonical documents into binary COPY, recreates `fragment_infix`, analyses it and verifies the index before commit. An interrupted transaction rolls back the truncate and the index replacement together. Check the returned fragment count, run `checkpoint` again and verify a known visible query before reopening traffic. The journal position does not advance for this derived data.

Each `(page, field, source, part)` identifies one title with empty source, one visible block of the latest report keyed by revision, or a live text line keyed by a JSON pair of layer and item IDs. Parts are zero-based. Inline marks join, hard breaks and blocks separate. Display text stays unchanged. The `normal` column holds NFC, full Unicode folding and NFC again in C collation. Access still requires current grants and a visible layer at read time. Earlier editions, original source, drafts, removed layers, deleted items, strokes and image bytes never enter this projection. The editor's separate lowercase rule determines layer name uniqueness.

Run `node web/tests/reference/unicode.mjs` from the root with the editor dependencies installed and Node 26 to compare the pinned tables and examples. Use `--update` only when reviewing a deliberate Unicode change, then rerun the projection tests and plan a rebuild. Rehearse the maintenance command twice on a disposable installation with `node integration/with-journal.mjs integration/with-postgres.mjs --test integration/rebuild.test.mjs` after a Debug build.
