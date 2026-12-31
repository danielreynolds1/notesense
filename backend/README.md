# NoteSense service

Run commands in this directory with the SDK pinned in [global.json](global.json). All projects target .NET 11. The solution restores packages from the public NuGet feed. Declare package references in each project and manage versions centrally in [Directory.Packages.props](Directory.Packages.props).

```sh
dotnet restore
dotnet build --no-restore -c Release
dotnet test --no-build -c Release
```

Run `dotnet format --no-restore` before committing.

The build treats warnings as errors. [Directory.Build.props](Directory.Build.props) enables Microsoft's recommended analyzer rules and the C# style checks in [.editorconfig](.editorconfig). The global `Microsoft.CodeAnalysis.NetAnalyzers` package supplies the version 11 rules. When upgrading to a new analyzer major version, update `MicrosoftCodeAnalysisNetAnalyzersRulesVersion` alongside the package and verify with `dotnet format --verify-no-changes --no-restore`.

## Run the full stack with Aspire

From `backend/`, use the pinned .NET SDK, a running Docker engine, Node 26 and pnpm 12. The [AppHost](src/AppHost/AppHost.cs) uses the matching Aspire CLI via `dnx` and installs the web and integration dependencies from their frozen lock files.

```sh
dotnet run --project src/AppHost
```

Open [the editor](http://localhost:5174) when the dashboard shows **web** as healthy. The dashboard link appears in the terminal. Vite serves the editor with hot reload and proxies `/api/v2` to the API. Open the page title, select **Analyses** and sign in as the synthetic user Sam through the local directory. No Entra registration or external storage credentials are needed.

On an empty repository with no journal history, Aspire publishes three sample reports for Sam's group. Open **Bearing vibration**, **Cooling loop performance** or **Bracket deflection** to try search and annotations. Setup skips repositories with existing analyses or journal history, so subsequent runs preserve your changes and permissions.

Aspire starts PostgreSQL 19.0 and RustFS, runs `Maintenance.Cli setup` and waits for the converter and local directory before starting the API. A **Finished** setup resource with exit code 0 means setup succeeded. Press Ctrl+C to stop the stack. Run the same command to resume with your saved data. You may need to sign in again. Browser-only pages remain in IndexedDB for the same origin. Set the `WebPort` environment variable to use a different port.

The Docker volumes `notesense-aspire-postgres` and `notesense-aspire-journal` hold the shared database and versioned journal. AppHost keeps the installation identity, credentials and private certificate in `NoteSense/Aspire` under the current user's local application data directory (`~/Library/Application Support/NoteSense/Aspire` on macOS). Keep these files private and retain them with both volumes. Checkouts using the same account and Docker engine share this installation.

To deliberately reset all shared development data, stop Aspire, remove both named volumes and delete that installation directory. This permanently deletes shared reports, permissions and annotations. Browser-only pages are unaffected.

The offline service worker is reserved for built releases. To run the standalone editor without Aspire, follow the [web development instructions](../web/README.md#development).

## Solution layout

- [Interfaces](src/Interfaces/) defines the shared wire format, validation helpers and journal storage interface.
- [Domain](src/Domain/) handles annotation and edit validation, mutation fingerprints, Unicode rules and search fragments. It depends only on Interfaces.
- [Infrastructure](src/Infrastructure/) persists edits and projections in PostgreSQL, stores the journal in S3 and handles recovery.
- [Api](src/Api/) serves the editor and management endpoints. It shares Infrastructure with the [Maintenance.Cli](src/Maintenance.Cli/) command.
- [Converter.Cli](src/Converter.Cli/) processes untrusted documents in a separate process. Its only project dependency is Interfaces.
- [Benchmarks](benchmarks/Benchmark/) contains the benchmark host, which is excluded from production publishing.

Each production project has a matching project under [tests](tests/). For example, run `dotnet test tests/Interfaces.Tests` to check the shared wire format. The test projects share [xUnit settings](tests/Directory.Build.props) and link only the [helpers](tests/Helpers/) and [fixtures](tests/fixtures/) they use. The [editor reference export](../web/tests/reference/export.mjs) is a separate development check.

See the [Kubernetes deployment](../deploy/README.md), [recovery procedures](recovery.md), [Entra and session configuration](identity.md), [automated publication](publication.md) and the [management contract](management.openapi.yaml).

## Disposable integration tests

Use Docker, Node 26, pnpm 12, OpenSSL, Bash, curl, jq and uv for the development harness. Run from the repository root. Set `NOTESENSE_ELASTICSEARCH_HOME` to a verified 9.6.0 distribution to include the optional secondary-index check. The API has no dependency on that engine.

```sh
pnpm --dir web install --frozen-lockfile
pnpm --dir integration install --frozen-lockfile
pnpm --dir integration run test:contract
pnpm --dir integration test
```

The integration command builds the solution in Release mode and runs both the .NET and HTTP suites. Keep `embedded-postgres` on the PostgreSQL 19 release line to match the [server version check](src/Infrastructure/Schema.cs) and [deployment](../deploy/database/postgres.yaml). For the connected browser suite follow the [editor checks](../web/README.md#reproduce-the-repository-search-measurement). The wrapper provisions a versioned bucket in a disposable RustFS container, a private PostgreSQL 19 cluster, a streaming standby and a fresh certificate on loopback. It deletes the test databases and cluster afterwards. Leave `NOTESENSE_TEST_URL` unset unless supplying your own disposable local cluster with CREATEDB. The application never reads the test URL.

## Installation and the independent journal

Use one dedicated, empty PostgreSQL 19 database encoded as UTF-8. The setup identity owns the schema, can install `pg_trgm` and has access to a dedicated strongly consistent S3 bucket with versioning already enabled. The bucket must survive loss of the database and its backups. Protect the bucket and encryption keys separately. Require TLS and [conditional object writes](https://docs.aws.amazon.com/AmazonS3/latest/userguide/conditional-writes-enforce.html), deny delete and retention changes to the application, and restrict access to the installation prefix. Only the setup role may create the initial head. Retain every journal entry and blob for the lifetime of the installation, including its recovery period. Verification follows the entire chain. A delete or lifecycle rule that hides a current version can make a restore impossible.

1. Run `dotnet run --no-build -c Release --project src/Maintenance.Cli -- identity` once. Store the generated values in the installation secret as `NOTESENSE_LINEAGE` and `NOTESENSE_EPOCH` alongside `NOTESENSE_TENANT`, the Entra directory UUID. Reuse them for every pod and every ordinary restart.
2. Inject `NOTESENSE_DATABASE` as a quoted Npgsql connection string through the secret manager. When upgrading to [Npgsql 11](https://www.npgsql.org/doc/release-notes/11.0.html), remove `Multiplexing` and `Write Coalescing Buffer Threshold Bytes` from existing connection strings. Use the primary service DNS name, `SSL Mode=VerifyFull` and `Root Certificate=/run/db/ca.crt`. Normal installations must have synchronous replication and durable commits. The development exception `NOTESENSE_DEVELOPMENT=1` is limited to loopback PostgreSQL. Leave it unset on Kubernetes.
3. Set `NOTESENSE_JOURNAL_ENDPOINT` to the HTTPS service origin, `NOTESENSE_JOURNAL_BUCKET` to the bucket name and `NOTESENSE_JOURNAL_REGION` to its signing region. The default prefix is `notesense`. Use a workload identity or inject `NOTESENSE_JOURNAL_ACCESS` and `NOTESENSE_JOURNAL_SECRET`. Do not copy secrets into command arguments or log them.
4. With the setup identity, run the following commands in the published maintenance directory. The first call installs the schema and creates the initial conditional checkpoint. A repeat checks the original identity and catalog. It never imports a previous database.

```sh
dotnet NoteSense.Maintenance.Cli.dll setup
dotnet NoteSense.Maintenance.Cli.dll checkpoint
```

A writer takes the repository row lock, checks the caller and receipt, applies changes and captures the canonical row operations in that transaction. The history digest covers the preceding digest, tenant, lineage, epoch and position. The source and asset bytes are addressed by SHA-256 and verified against their database digest before the checkpoint advances. Sessions, search fragments and temporary conversion output stay outside this journal. The primary retains each position digest. Only externally confirmed outbox rows are disposable.

An interrupted acknowledgement can mean a committed operation. Retry the **same** operation key and body. During a journal outage, pause new submissions, restore bucket and network access and run the following commands with the same installation secrets.

```sh
dotnet NoteSense.Maintenance.Cli.dll drain
dotnet NoteSense.Maintenance.Cli.dll checkpoint
```

Check that the reported position and digest match the independent head and that `SELECT position,confirmed FROM repository` shows equal values. The drain can finish a prior upload or a prior conditional head update. A missing or divergent record, mismatched identity or a primary behind the checkpoint requires isolated recovery. Keep traffic fenced. Never recreate a missing head, remove pending rows or force the position backwards.

## Rebuilding the text projection

Run `dotnet NoteSense.Maintenance.Cli.dll rebuild` with the setup role and the same primary, journal and identity settings as `checkpoint`. First drain writes, compare the checkpoint as above and schedule a window without traffic. Allow disk space for the old and new table, GIN and WAL. The job locks the writer row and takes an exclusive lock on `fragments`. It streams canonical documents into binary COPY, recreates `fragment_infix`, analyses it and verifies the index before commit. An interrupted transaction rolls back the truncate and the index replacement together. Check the returned fragment count, run `checkpoint` again and verify a known visible query before reopening traffic. The journal position does not advance for this derived data.

Each `(page, field, source, part)` identifies one title with empty source, one visible block of the latest report keyed by revision, or a live text line keyed by a JSON pair of layer and item IDs. Parts are zero-based. Inline marks join, hard breaks and blocks separate. Display text stays unchanged. The `normal` column holds NFC, full Unicode folding and NFC again in C collation. Access still requires current grants and a visible layer at read time. Earlier editions, original source, drafts, removed layers, deleted items, strokes and image bytes never enter this projection. The editor's separate lowercase rule determines layer name uniqueness.

Run `node web/tests/reference/unicode.mjs` from the root with the editor dependencies installed and Node 26 to compare the pinned tables and examples. Use `--update` only when reviewing a deliberate Unicode change, then rerun the projection tests and plan a rebuild. Rehearse the maintenance command twice on a disposable installation with `node integration/with-journal.mjs integration/with-postgres.mjs --test integration/rebuild.test.mjs` after a Debug build.
