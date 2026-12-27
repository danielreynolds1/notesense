# NoteSense service

Run commands in this directory with the SDK pinned in [global.json](global.json). All projects target .NET 10. The solution uses the public NuGet feed, central package versions and checked-in per-project lock files.

```sh
dotnet restore --locked-mode
dotnet build --no-restore -c Release
dotnet test --no-build -c Release
```

When deliberately changing a version, update [Directory.Packages.props](Directory.Packages.props), run `dotnet restore --force-evaluate`, and review all lock file changes. Run `dotnet format --no-restore` before committing.

The API serves the editor and management interface. The converter accepts untrusted documents in a separate process. Only wire contracts are shared with it. The maintenance command and API share the repository library. Tests use synthetic identities and disposable infrastructure. The [editor reference export](../web/tests/reference/export.mjs) is a separate development check.
## Disposable integration tests

Use Node 26, pnpm 12 and OpenSSL for the development harness. Run from the repository root.

```sh
pnpm --dir integration install --frozen-lockfile
pnpm --dir integration test
```

The wrapper provisions a private PostgreSQL 18 cluster, a streaming standby and a fresh certificate on loopback. It deletes the test databases and cluster afterwards. Leave `NOTESENSE_TEST_URL` unset unless supplying your own disposable local cluster with CREATEDB. The application never reads the test URL.
