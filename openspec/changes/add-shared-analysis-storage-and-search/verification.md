# Shared analysis verification

## Regression baseline

On 26 December 2026, with Node 26.15.1 and pnpm 12.30.1 on Apple Silicon, the rebased private-library branch passed the following checks after the fixture corrections. These figures describe the starting point before the repository replacement.

- `cd server && pnpm run check` passed 55 tests. The isolated converter rejected a deliberately mismatched layout.
- `cd web && pnpm run check` passed 172 unit tests, 310 browser tests, the tab checks and three search trace tests.
- `cd web && pnpm run build && pnpm run test:connected` passed 29 tests against the built service, including the updated bearing report and its correction. The latest text matched “occurred at 120 s” and the prior “occurred at 60 s” was excluded.
- A disposable copy of the compiled recovery suite threw immediately after opening the service and database, before publication. The normal Node test runner reported that deliberate failure and exited with status 1 in 270 ms without a signal or forced exit. The disposable copy was removed.
