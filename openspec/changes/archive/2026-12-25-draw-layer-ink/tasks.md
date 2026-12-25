# Tasks

Paths and commands are relative to `web/`. Use the pinned pnpm version and the [web setup instructions](../../../../web/README.md#development). Run `pnpm run check` for a baseline. Follow the [design](design.md) and the [ink](specs/page-ink/spec.md), [navigation](specs/editor-viewport/spec.md) and [control](specs/editor-presentation/spec.md) scenarios.

## 1. Represent and render strokes in page space

- [x] 1.1 Add stroke construction, light smoothing and width-inclusive bounds to `src/model/ink.ts`. In `tests/unit/ink.test.ts`, cover duplicate samples, taps, a noisy line, an exact right angle, final endpoints, negative coordinates and equivalent smoothing limits at two zooms.
- [x] 1.2 Make the stroke a typed item in `src/model/page.ts`. Convert bounds-only fixtures in the page, reducer, selector and browser tests to valid strokes while retaining the test renderer. Run `pnpm run typecheck` and verify the original expected positions and bounds still pass.
- [x] 1.3 Exercise real strokes in the projection and Fit tests. Check a partially visible thick edge, a locked off-screen stroke, a hidden outlier and the line/dot bounds (-82, -42) to (62, 2). Run `pnpm run test:unit` and confirm Fit centres on (-10, -20).
- [x] 1.4 Give `LayerStack` a production SVG renderer for paths and dots. In Chromium, render prepared strokes through `Editor` without the fixture override. Verify fractional placement, round ends, clipping, overlap and correct order after a layer move.
- [x] 1.5 Document the page item and rendering boundaries in the State and rendering section of `README.md`. Check that it distinguishes the stroke properties held in memory from projected screen dimensions and temporary UI state.

## 2. Add mouse navigation to the existing viewport

- [x] 2.1 Extend `src/model/viewport.ts` and the typed zoom action with a surface-local anchor. In viewport and reducer tests, check the 800 by 600 example at (600, 200), centre (40, -20) at 125%, the reverse step, fractional coordinates, both limits and unchanged button zoom.
- [x] 2.2 Handle wheel input in `useViewportInput` with surface offsets and listener cleanup. Extend `tests/browser/navigation.test.tsx` to check coincident marks under the cursor, scrolling outside the canvas, modified wheel events and small deltas. Verify a remount handles each step once.
- [x] 2.3 Route middle-button and Space plus left-button drags through the existing pan calculation. Verify movement at 200%, releasing Space early, losing focus, normal arrow navigation, Space in a rename field and keyboard activation of a button in Chromium.
- [x] 2.4 Update the controls table in `README.md` with both zoom anchors and temporary pan gestures. Follow the example with a mouse and confirm the cursor stays over the same page point while wheel zooming.

## 3. Bind each edit to a layer and gesture

- [x] 3.1 Extend the editor session with Pan as the initial tool, separate brush settings, touch off and a transient active edit. Test initial values, tool switches and changes to colour or thickness after a press. Verify settings leave the page and view unchanged.
- [x] 3.2 Add immutable page operations for appending one stroke and removing a set of stroke IDs on one eligible layer. In `tests/unit/page.test.ts`, check stable survivor order, unchanged sibling references, preserved input arrays and no changes for duplicates, misses, hidden, locked, missing or background targets.
- [x] 3.3 Guard start, commit and cancellation in `src/editor/reducer.ts` using the gesture ID and `editTarget`. Test two additions and one multi-stroke removal as exactly three page changes. Check replay, empty hits, stale releases and the original item order available from each prior page.
- [x] 3.4 Invalidate the active edit on each effective target loss or tool change. Test hide/show, lock/unlock, select away/back, adding a layer and deleting the original target before release. Verify no edit reaches the replacement selection and a rename or reorder preserves a still-valid target.
- [x] 3.5 Document the gesture lifetime in `README.md`. Check that the described boundary between preview and committed edits matches the reducer tests and makes no promise of undo or storage.

## 4. Draw and highlight with accessible tools

- [x] 4.1 Wire Pan, Pen, Highlighter, brush settings and Draw with touch into `Editor` using the shared button styles. Update keyboard tests for the actual focus order. Verify names, selected states, colour and width feedback, accessible canvas hints and return to Pan without a mouse.
- [x] 4.2 Capture one eligible pointer in `PageViewport` and `useViewportInput`. Convert samples using the measured surface and starting view, then commit with an ID from `newId`. In browser tests, verify mouse and stylus dots, pressure-independent widths, fast curves, the last release point and input with and without coalesced samples.
- [x] 4.3 Render the preview inside its target layer and update it at most once per frame. Test an empty lower layer beneath an upper mark, identical final preview and committed geometry, and persistence of earlier colours and widths after settings change.
- [x] 4.4 Check highlighter compositing in Chromium using interior pixel samples or screenshot comparisons. Confirm a retraced stroke matches one pass, a second stroke deepens the tint, different colours blend in order and the underlying line stays visible in preview and after release.
- [x] 4.5 Exercise cancellation through Escape, pointer cancellation, lost capture, tool change, target invalidation, window blur and resize. Verify a late frame or release cannot revive the draft, normal release commits once and the next pointer works.
- [x] 4.6 Test finger-first and stylus-first input, ignored secondary events, opt-in touch drawing and touch Pan. Verify wheel, arrow and Space input during a stroke cannot move the view, and both temporary pan gestures between strokes retain the tool and leave no ink.
- [x] 4.7 Show the selected layer's restrictions visually and to screen readers. Check hidden, locked and combined states in Chromium, including clearing them one at a time. Verify keyboard and touch access at 320 by 700, a canvas taller than 200 CSS pixels, no horizontal scroll and the original 680/681 layout transition.
- [x] 4.8 Update the opening description, tool instructions and controls table in `README.md`. Follow the documented steps to draw a diagram on Notes, highlight it on Review and restore it after hiding and showing Review. Confirm reload opens an empty session.

## 5. Erase whole strokes

- [x] 5.1 Add pure tap and sweep hit tests in the model. Cover dots, round ends, edge equality, a near miss inside the bounds, a crossing between sparse samples and repeated hits. At 200% verify an eight-pixel radius hits a four-unit stroke at six page units from its centreline and misses just beyond.
- [x] 5.2 Connect the Eraser control, constant-size cursor and preview to gesture handling. Test a tap on stacked highlights, stationary jitter, crossing the drag threshold, a sweep returning to its start and a miss. Verify only the frontmost hit disappears on a tap and all distinct swept hits disappear on a drag.
- [x] 5.3 Exercise the eraser on overlapping layers and at several zooms in Chromium. Verify only the selected editable layer changes, hidden and locked targets reject the gesture, touch follows its toggle, and cancelling a sweep restores the original marks and ordering. Recheck keyboard access to all four tools at 320 CSS pixels.
- [x] 5.4 Document tap, drag and cancellation in `README.md`, including the absence of undo. Repeat the Notes and Review example and check that removing one highlight restores the earlier tint while leaving the diagram intact.

## 6. Compare renderers and check input devices

- [x] 6.1 Build a test-only workload with 3,000 handwriting strokes, 25 highlights, rapid dots and a long sampled curve. Compare SVG and a Canvas 2D reference using the [same views and gestures](design.md#4-render-each-stroke-once-in-its-layer). Record frame timings, preview latency, release time and visual differences with the browser and device details.
- [x] 6.2 Use the comparison to confirm the renderer choice and address measured redraw costs. Rerun the workload and ink browser tests, record the choice and observations in the design, and verify no benchmark UI or sample notes appear in the app.
- [x] 6.3 Record the [mouse, pen and touch checks](design.md#input-verification) for small taps, fast curves, temporary pan, fixed width under pressure, a resting hand before and during writing, touch opt-in, interruption and recovery. The user accepted simulated browser coverage for Phase 3 in place of a separate hardware check.

## 7. Verify the complete editor

- [x] 7.1 Run `pnpm run check` and `pnpm run build`. Confirm formatting, lint, type checking, unit tests, Chromium tests and the production build all pass.
- [x] 7.2 Run `pnpm run preview` and exercise the built page on desktop and at 320 CSS pixels. Draw the line and negative dot at 200%, lock the layer, hide a distant mark, pan away, resize and Fit. Check both edges, the expected centre and recovery with Reset. For a lone dot, check zooming out and resetting after Fit.
- [x] 7.3 Complete the [issue #1](https://github.com/danielreynolds1/notesense/issues/1) workflow in the built editor. Verify that reordering, hiding and restoring Review preserves the surviving annotation, the Notes drawing is intact, and temporary navigation after an interrupted erase leaves no stray marks. Stop the preview server.
