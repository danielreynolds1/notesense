# Migration verification

## Compatibility baseline

On 27 December 2026, before retiring the TypeScript server at `05c4fb6`, the connected build and all 47 server tests passed on macOS arm64 with Node 26.15 and disk-backed PostgreSQL 18.7. The [v2 HTTP fixture](../../../web/tests/connected/protocol.test.mjs) passed through a separate process with a loopback issuer. It follows server-issued credentials, versions, cursors and resource references, checks the editor's JSON tuples, HTTP statuses and private response headers, and verifies binary lengths, SHA-256 digests and PNG signatures. Both the ordinary shutdown and failed startup tests verified the listener became unreachable.

Use `cd web && node tests/reference/export.mjs` after installing frontend dependencies and Playwright Chromium. The [reference exporter](../../../web/tests/reference/export.mjs) compares two independent worker conversions before checking the stored fixtures. Regenerate deliberately with `--update` after reviewing editor changes.
All 33 connected tests passed with the HTTP adapter, including snapshot recovery, correction, private and shared editing, interrupted saves, offline access and search. The reference fixtures contain 10 HTML and 16 Markdown fragments, three normalised images and four rejected inputs. Frontend type checking and lint passed.
