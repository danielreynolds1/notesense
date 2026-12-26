# Proposal

## Why

Engineers use NoteSense to annotate graphs, tables and images in engineering analyses. The current examples describe classroom work, and the [Phase 7 sync brief](https://github.com/danielreynolds1/notesense/issues/5) assumes a single owner, leaving the next backend change without an agreed way for engineers to review the same analysis.

## What Changes

- Use a vibration analysis and its corrected revision throughout the local import walkthrough, sample files, diagnostics and tests. Update the active specification examples to use the same vocabulary.
- Describe the background as a read-only revision of an analysis. Keep one set of editable annotations across revisions. A mark 60% across a graph stays 60% across every matching region, even when the time range changes.
- Define the contract for the next backend change. Membership in any Azure AD (Microsoft Entra ID) group granted access to an analysis lets an engineer discover it and read its pages and all shared layers.
- Give every repository layer an author and an audience. Engineers choose **Shared** or **Only me** before writing and can change only their own annotations. Distinguish audience from hiding a layer or locking it against edits.
- Document a worked review involving two engineers in different groups and a third person without access. Separate the future repository acceptance cases from the checks that run against today's local editor.

## Capabilities

### New Capabilities

- `analysis-repository` defines the future repository's access, layer privacy, independent authorship and revision guarantees. This change delivers the contract and worked examples.

### Modified Capabilities

- `document-backgrounds` describes HTML and Markdown analysis reports, including the stable layout of graphs, tables, images and empty cells.
- `annotation-anchors` makes the effect of a corrected graph explicit, including attachments created on a newer revision and viewed on an older one.
- `editor-presentation` requires analysis-oriented import feedback and wording that distinguishes reuse across revisions from sharing with colleagues.

## Impact

Applying this change updates the web editor's wording, examples, tests, release checks, documentation and active OpenSpec language. The remaining specification edits concern example names and descriptions only. Archived changes and existing user documents retain their original text.

The current editor continues to work locally without an account. Its HTML and Markdown syntax, saved document formats, IndexedDB schema and dependencies stay unchanged. Sign-in, group resolution, shared storage, repository controls, synchronisation and deployment belong to later work. Kubernetes remains a hosting option.
