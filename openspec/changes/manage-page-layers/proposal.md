# Proposal

## Why

The editor can add, select and hide layers, but users cannot tell a stack of numbered layers apart at a glance, change which notes appear on top or protect a reference layer. Before drawing arrives, users need a predictable way to organise that stack and remove a layer safely.

## What Changes

- Rename note layers inline with non-empty, unique names. Keep automatic names distinct after renames and deletions.
- Reorder using a drag handle or the layer menu's Move up and Move down commands. Change which notes appear in front while keeping their page positions, the selection and the view stable.
- Lock a layer against changes to its contents and deletion. Keep selection, visibility, naming and ordering available while locked. Show hidden and locked states independently.
- Confirm every deletion by layer name, including empty layers. Keep at least one note layer. When removing the selection, select the layer immediately below it, or above it if there is none below.
- Keep the white background permanently outside these controls. Preserve keyboard and touch access on wide and narrow screens.

## Capabilities

### New Capabilities

### Modified Capabilities

- `page-layers` — Extend the existing layer controls with naming, reordering, content locks and confirmed deletion. Clarify which operations are available on hidden layers.

## Impact

The change affects the web editor's in-memory page model, editor actions and selectors, Layers panel, tests and user documentation. Existing viewport behaviour and page coordinates stay intact. No service, storage migration or new runtime dependency is planned.

Layer duplication, drawing, text editing, undo and redo, persistence and richer backgrounds remain separate work.
