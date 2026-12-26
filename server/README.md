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
