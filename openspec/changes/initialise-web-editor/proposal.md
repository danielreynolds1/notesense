# Proposal

## Why

NoteSense needs a web editor where users can write in any direction and hide one set of notes without disturbing another. Establishing how the page, view and layers relate now will give freehand ink and movable text boxes a common frame of reference.

## What Changes

- Initialise a browser application that opens directly on one blank page with navigation controls and a Layers panel.
- Let users pan in all directions, zoom, return to the origin and fit visible content. Show the current position and zoom so movement is apparent even on a blank page.
- Place one visible, selected note layer above a permanent, read-only white background. Allow users to add, select, hide and show note layers independently.
- Keep page content and layer order separate from the current view. Moving the view or hiding a layer preserves every item's position on the page.

This first change provides an in-memory editor foundation. The first usable note-taking release will also need freehand drawing, movable text boxes and saving and reopening pages. Those tools, richer layer management, HTML and Markdown backgrounds, generated UI and backend services are follow-up work.

## Capabilities

### New Capabilities

- `editor-viewport` — Opening the editor and navigating an unbounded page while keeping all layers aligned.
- `page-layers` — Protecting the white background and managing the order, selection and independent visibility of note layers.

### Modified Capabilities

## Impact

Introduce a standalone web frontend with local development, test and production build commands. The repository currently has no application code, existing APIs or stored user data to migrate. The editor can run without a server for note storage.
