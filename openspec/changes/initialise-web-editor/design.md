# Design

## Context

The repository contains OpenSpec configuration and no application, package manifest, tests or stored notes. The [proposal](proposal.md#why) introduces the first browser client. The [viewport](specs/editor-viewport/spec.md) and [layer](specs/page-layers/spec.md) contracts must be testable before there are tools for entering notes.

## Goals / Non-Goals

**Goals**

- Give input, layout and rendering one definition of a page coordinate.
- Keep a page independent of its current view and of the technology used to draw or save it.
- Prove that two layers stay aligned through navigation and visibility changes.

**Non-goals**

- Choosing an ink engine, rich text format, backend database or synchronisation protocol.
- Shipping sample notes, inactive tool buttons or a permanent test mode. The application starts blank.

## Decisions

### 1. Put the tools in place before the editor

Start with an npm package and lockfile under `web/`. Install `oxfmt` and `oxlint` locally with the initial tooling, before writing editor modules. Keep one formatter and one linter. Omit sample UI and any competing lint or format configuration from the scaffold.

Use React, TypeScript and Vite. Enable React Strict Mode and TypeScript `strict`, `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`. Include source, tests and build configuration in the compiler check. A single browser entry point needs no server framework.

| npm script in `web/` | Command or sequence |
| --- | --- |
| `format` / `format:check` | `oxfmt --write .` / `oxfmt --check .` |
| `lint` / `lint:fix` | `oxlint --deny-warnings .` / `oxlint --fix .` |
| `typecheck` | `tsc --noEmit -p tsconfig.json` |
| `test:unit` / `test:browser` | `vitest run tests/unit` / `vitest run tests/browser` |
| `check` | Run `format:check`, `lint`, `typecheck`, `test:unit` and `test:browser` in order, stopping on failure |
| `dev` / `build` / `preview` | `vite` / `vite build` / `vite preview` |

Commit [Oxfmt](https://oxc.rs/docs/guide/usage/formatter/cli) and [Oxlint](https://oxc.rs/docs/guide/usage/linter/cli) settings in `.oxfmtrc.json` and `.oxlintrc.json`. Check application code, tests and configuration. Exclude dependencies and generated build, coverage and browser reports. Only the explicit write and fix scripts modify source.

Keep the standard Oxlint plugins, enable React and JSX accessibility checks, and set `typescript/no-explicit-any`, [`react/rules-of-hooks`](https://oxc.rs/docs/guide/usage/linter/rules/react/rules-of-hooks) and [`react/exhaustive-deps`](https://oxc.rs/docs/guide/usage/linter/rules/react/exhaustive-deps) to error. Use the compiler for type errors. Review state ownership separately because a series of individually valid hooks can still duplicate state.

### 2. Give each TypeScript module a small interface

Imports flow from React into the editor operations and from there into the model. All paths below are relative to `web/src/`.

| Module | Owns | Interface used by callers and tests |
| --- | --- | --- |
| `model/geometry.ts` | Immutable page points, viewport offsets and rectangles | Coordinate types, bounds union and intersection |
| `model/page.ts` | White background, note layers, item bounds and stack order | Create a page, append a layer, change visibility and read visible layers |
| `model/viewport.ts` | Coordinate conversion, navigation, fit and clipping | Project and unproject points, move or scale a view, fit bounds and find the visible rectangle |
| `editor/reducer.ts` | Changes that involve the page and session together | Construct initial state and reduce one typed action to the next state |
| `editor/selectors.ts` | Values derived from current state | Panel rows, edit target, navigation readout and projected items in paint order |
| `ui/Editor.tsx` | React state ownership and composition | Accept an initial page, bind the reducer and pass each child its data and allowed actions |
| `main.tsx` | Application startup | Supply initial identifiers and mount one blank editor |

Keep `model/` and `editor/` free of React, DOM access and UI imports. Apply [`no-restricted-imports`](https://oxc.rs/docs/guide/usage/linter/rules/eslint/no-restricted-imports) overrides to reject React, React DOM and UI imports in both directories, and editor imports in the model. Keep DOM events and element measurements at the React end of this seam. Use readonly inputs and return the previous state for an ineffective action.

### 3. Give related editor state one owner

| Owner | Stored values |
| --- | --- |
| Page | Stable ID, a white background descriptor and a back-to-front list of note layers |
| Note layer | Stable ID, display name, visibility and ordered items with stable IDs and page bounds |
| View session | Selected layer ID, centre, zoom and measured viewport size |
| Viewport input adapter | An active pointer ID, drag start position and starting view for the duration of a drag |

`Editor` uses one [`useReducer`](https://react.dev/reference/react/useReducer) for the page and view session. Represent actions as a discriminated union and handle them exhaustively. Create IDs once at startup or in the initiating handler and supply them to the reducer. This makes the same input and action replayable under Strict Mode. Pan and zoom retain the page object.

- **Add a layer.** One action appends a uniquely named visible layer and selects its ID. The panel reads the stack in reverse without mutating paint order. The background lives outside this collection, so it can never become an edit target.
- **Hide the selection.** Only visibility changes. The selector returns no edit target while the selected ID refers to a hidden layer. Revealing it restores the target without a second state update or an automatic switch to another layer.
- **Fit the page.** One action reads all visible page bounds, computes the next view and preserves the selection. Render-time clipping never supplies the fit input.

[Derive values during rendering](https://react.dev/learn/choosing-the-state-structure). Avoid consecutive `useState` calls for related fields, hidden copies of those calls in a custom hook, and effects that copy props, repair selection or trigger the next state update. A single independent UI concern can stay local to its owner. Keep the reducer small by delegating geometry and layer rules to the model.

### 4. Compose focused React controls

- `ui/layers/LayersPanel.tsx` receives ordered rows and add, select and visibility callbacks. `LayerRow.tsx` receives a single row and its actions. Keep the locked background row separate. Use independently named, keyboard-operable controls for selection and visibility.
- `ui/NavigationBar.tsx` receives the centre, percentage and zoom, reset and fit actions. It knows nothing about layer contents.
- `ui/viewport/PageViewport.tsx` owns the clipped white surface and renders its children in a fixed layout. `LayerStack.tsx` receives projected items in paint order. A typed `renderItem` slot lets test marks and later ink or text share placement and clipping. Keep item rendering out of navigation and the Layers panel.
- `ui/viewport/useViewportInput.ts` translates DOM input into typed navigation actions. Keep the drag record in a [ref](https://react.dev/reference/react/useRef) and update the view from event handlers. Use an effect only to subscribe to the size observer and disconnect it on cleanup. Dispatch measurements only when the size changes.

Pass each control the data and callbacks it needs. Passing the entire editor state or a general setter to every child would expose unrelated operations. A global store, a plugin registry and a hook per field would add interfaces before any caller needs them.

### 5. Navigate a coordinate plane through a finite viewport

Use one page unit per CSS pixel at 100% zoom. Define the origin of screen coordinates at the top left of the page viewport, excluding the toolbar and panel. For each axis use these inverse mappings.

```text
screen = viewportSize / 2 + (page - centre) * zoom
page   = centre + (screen - viewportSize / 2) / zoom
```

A drag subtracts its screen displacement divided by zoom from the starting centre. Capture the pointer for the drag and end it on release, cancellation or loss of capture. Arrow keys move the centre in the indicated direction only while the page has focus. Zoom buttons change scale about the centre. Resize uses the new viewport dimensions with the same centre. Round only the displayed coordinates.

Use a clipped white viewport and place visible items relative to its centre. A large scrollable sheet would introduce artificial edges and a fixed allocation. Keep controls outside the transformed content. Use the same mapping for each layer so later SVG ink and HTML text can overlap in layer order.

### 6. Distinguish visibility from what is on screen

Render items from visible layers whose bounds intersect the viewport. Fit uses **all** items from visible layers, including those outside the viewport. Fitting only rendered items would strand users who have panned into empty space.

Centre the union of those bounds and use the smaller of the available width and height scale ratios, allowing a small inset. Ignore zero-length axes. A single point uses 100% zoom at that point. No visible items gives the same result as reset. Defer fit until the viewport has positive size. Keep zoom finite and positive.

### 7. Test the same interfaces the editor uses

Configure separate [Vitest projects](https://vitest.dev/guide/projects) with disjoint test paths. Run `tests/unit/` in Node against the model, actions and selectors. Run `tests/browser/` in headless Chromium through [Vitest Browser Mode](https://vitest.dev/guide/browser/) and Playwright. Exercise rendered controls and pointer input through the browser.

Use test fixtures with bounded marks on two layers. Mount the editor with these items and a test renderer through the same layout path used by the blank editor. This allows checks of overlap, hiding, restoration and off-screen fit without shipping demo content or a public fixture route.

### 8. Preserve the path to a usable notebook

When authoring arrives, allow strokes and movable text boxes to share a layer. Store stroke points and text box geometry in page units alongside their editable content. Flattening a layer to an image would lose individual editing and text selection.

A later save operation can serialise a versioned page document including hidden layers and their order. Browser storage can implement that operation first. A backend can later store the document by page ID with a revision for detecting competing updates. Keep view state separate and defer the wire format and storage code.

Future read-only HTML or Markdown can occupy a bounded region at a stable page position on the white plane. Preserve its layout as the view changes so annotations stay anchored. Reflow, safe handling of imported content and interaction with generated UI need their own design before enabling those backgrounds.

## Risks / Trade-offs

- [An empty white view gives no visual cue when panning] → Keep centre coordinates, zoom and reset visible.
- [Rounding accumulates across repeated zooms] → Use full precision for calculations and test round trips on both sides of the origin.
- [A hidden layer looks editable when selected] → Expose visibility and selection separately, including to keyboard and screen reader users.
- [Reload discards the session] → Document the in-memory limit and omit save indicators until persistence exists.

## Migration Plan

There is no existing client or data migration. From the web package verify a clean install, the complete check command and the static production build. Rolling back this first client only requires withdrawing its static assets.
