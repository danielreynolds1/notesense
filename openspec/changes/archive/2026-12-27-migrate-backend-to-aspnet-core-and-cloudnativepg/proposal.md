# Proposal

## Why

An engineering pipeline should be able to publish a corrected report while engineers keep reviewing the same page. Today publication needs a desktop, a local socket and human confirmation, and a change of application pod loses sign-in state and search continuations.

## What Changes

- **BREAKING** Replace the Node.js service, local operator credentials and preview CLI with an ASP.NET Core service and an Entra-protected REST API. A permitted pipeline uploads one self-contained UTF-8 HTML or Markdown file per page with embedded PNG or JPEG images. Validation triggers automatic publication of both initial reports and corrections. Group grants require separate authority.
- Convert reports entirely in .NET, including layout, chart decoding, annotation anchors and text extraction. Ship no server-side JavaScript engine, Node.js or browser runtime. The React editor and its local import workflow remain available.
- **BREAKING** Start a new shared repository on PostgreSQL managed by CloudNativePG. Leave the old installation offline. Import no shared records, sessions, queued writes or approval state. Preserve browser-only data, offline editing and local title search.
- Run at least two interchangeable application pods without session affinity. Preserve valid sign-ins, paging and retry outcomes across pod replacement. Keep current access checks, author-only edits and private layers intact.
- Verify failover and restoration against acknowledged changes, including revocations and deletions. Keep native PostgreSQL substring search and repeat the existing 50,000-page browser measurements.

## Capabilities

### New Capabilities

- `analysis-availability` covers starting a fresh installation, continuing reviews through pod changes, handling database failover and resuming service safely.

### Modified Capabilities

- `analysis-publication` replaces manual approval with authenticated, conditional uploads, defines native conversion and automatic publication, separates grant administration and specifies recovery checks for a restored cluster.
- `analysis-repository` distinguishes the signed-in engineer's membership checks from application permissions. Publication authority alone grants no access to annotations or reader search.

## Impact

Replace the production service under `server/` and the desktop publication workflow under `web/operator/`. Add .NET builds and tests, an API contract, Kubernetes deployment resources and operational instructions. Adapt the connected test harness and search benchmark to exercise deployed HTTP endpoints. Preserve the editor's [v2 protocol](../../../../web/src/repository/protocol.ts), the [review workflow](../../../../docs/analysis-repository.md) and the existing [search acceptance criteria](../../../specs/analysis-search/spec.md).

The [controlled comparison](../2026-12-27-add-shared-analysis-storage-and-search/verification.md#browser-search-comparison) favoured PostgreSQL. Elasticsearch stays outside production. The previous measurements describe the Node.js baseline. The replacement must independently demonstrate correct results below 200 ms at p95, including directory checks, network and rendering.
