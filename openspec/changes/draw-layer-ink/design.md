# Design

## Context

See the [proposal](proposal.md#why), [ink](specs/page-ink/spec.md), [navigation](specs/editor-viewport/spec.md) and [controls](specs/editor-presentation/spec.md) scenarios. Source and test paths below are relative to `web/`.

Today `NoteItem` carries only an ID and bounds. The browser tests supply coloured rectangles through `LayerStack`'s optional renderer. The application opens an empty page. `projectedItems` clips visible items to the view in paint order, while `visibleBounds` includes distant items for Fit. `editTarget` already distinguishes selection from permission to edit.

Two assumptions change. Every accepted canvas drag currently pans, and the viewport specification anchors all zooming to the centre. Tool choice now determines the drag action, and wheel zoom needs a different anchor from the zoom buttons.

## Goals / Non-Goals

**Goals**

- Use one page-space shape for display, hit testing, clipping and Fit.
- Keep the page immutable between press and release. Make each successful edit replayable as a single change to one layer.
- Preserve existing module boundaries and let the viewport render ink alongside future text items.

**Non-goals**

- A second editor store, a general command framework, a file format, a pressure model or a gesture recogniser for pinch zoom. The [proposal](proposal.md#impact) defines the phase boundaries.

## Decisions

### 1. Keep one ordered list of page items

Make an ink stroke the first concrete `NoteItem` kind in `src/model/page.ts`. Give it a stable ID, a Pen or Highlighter brush, non-empty page points, colour, width in page units, opacity and derived bounds. The owning layer and array position supply membership and paint order. A second list of strokes would lose interleaving with future text. Generate IDs in the initiating UI handler with `newId` so replaying a reducer action produces the same item.

Keep the browser fixture renderer. Replace bounds-only literals in tests with a shared test helper that constructs valid strokes with the specified bounds. A dot fits a square and a round-ended straight stroke fits a wider or taller rectangle. This keeps existing projection assertions useful without introducing a production test item kind.

### 2. Freeze the path the user sees

Put pure stroke geometry in `src/model/ink.ts`. Subtract the page surface's client rectangle origin from each pointer position, then use `unproject` with the starting view. Retain fractions and negative coordinates. Use chronological [coalesced samples](https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/getCoalescedEvents) when available and the move event when absent or empty. Include the press and final release, discarding consecutive duplicates. Ignore pressure.

Choose a lightly filtered polyline with round joins and caps. Start with a weighted sum of three consecutive points (1, 2, 1) divided by four for interior points. Keep endpoints and turns of 90 degrees or more intact. Limit movement of any point to one CSS pixel at capture zoom, converted to page units. A single distinct point is a disc. Filter the original samples once, leaving only the trailing point provisional while more samples arrive. Freeze the final points without re-filtering on release, zoom or resize. An independently fitted display curve could move outside the saved bounds or away from the eraser.

Compute the extrema of the resulting points and expand each side by half the width. For the four-unit line and dot in the ink scenario, the combined bounds span (-82, -42) to (62, 2). The existing Fit path therefore centres on (-10, -20). A preview never contributes to Fit.

### 3. Separate pointer capture from permission to commit

Keep tool, brush settings and Draw with touch in the editor session. Let `useViewportInput` own one captured pointer, its start view and gesture kind, a sample buffer or erasure candidates, and pending animation work. Accept the first eligible press only. An ignored touch never takes ownership. Check the pointer ID on every event since a pen and a finger can [both be primary](https://www.w3.org/TR/pointerevents3/#the-primary-pointer).

Use a short-lived edit record in the existing editor reducer with a unique gesture ID, the original target ID and the tool settings at press. A fresh gesture ID prevents an old completion from committing the next stroke when the browser reuses a pointer ID. Keep live samples local to the viewport so pointer motion does not require projecting the whole page on every event.

```text
Idle
  +-- Pan or temporary Pan --> update view only --> release or cancel --> idle
  +-- ineligible press -----> stay idle
  +-- eligible ink press ---> preview on original layer
                                +-- valid release --> one edit or empty hit --> idle
                                +-- interruption ---> discard preview -------> idle
```

Re-evaluate the record as each selection, layer or tool action is reduced. Clear it immediately if the target changes, disappears or becomes hidden or locked, including when adding a layer selects it. Switching tools cancels. A colour or width change applies to the next stroke. Renaming or moving a still-eligible layer preserves its ID and the preview follows its paint order. Checking only on release would let a hide/show or select-away-and-back sequence revive an abandoned edit.

Show a draft only while its gesture ID matches the live record. On release, process the last sample synchronously, check that the gesture and current edit target still match, then append one stroke or remove the hit IDs in one immutable page update. Keep the previous page for an empty hit, duplicate addition, invalid target or stale action. The before and after item arrays retain IDs, geometry and original positions for Phase 4 to restore. No history stack is needed yet.

For Escape, pointer cancellation, premature capture loss or window focus loss, discard the record and local preview. If layout or explicit navigation changes the view during an edit, cancel before accepting samples under a new transform. Always clear local ownership and pending frames before releasing capture, including on invalidation and unmount. A normal [loss of capture after release](https://www.w3.org/TR/pointerevents3/#implicit-release-of-pointer-capture) cannot undo a committed edit.

### 4. Render each stroke once in its layer

Start with a single SVG path per visible stroke inside the existing projected item wrapper. Use a local view box based on the stroke bounds, page-unit widths, round caps and joins, and a circle for dots. The wrapper supplies the fractional screen position and scale. Apply [object opacity](https://www.w3.org/TR/SVG2/render.html#ObjectAndGroupOpacityProperties) once to the complete stroke. At 30% opacity a self-crossing stays at 30%, while two separate passes of the same colour contribute 51% together over an opaque background.

Insert the live path at the end of the target layer, including when that layer has no projected items. Keep higher layers above it. Temporarily omit erasure candidates from that layer's rendering. A global overlay would briefly place a lower stroke over a higher one. Keep a separate non-interactive cursor for the eraser, sized to its hit area. Display at most one preview update per animation frame, retaining all input samples between frames.

Compare the SVG approach with Canvas 2D using the same test data before settling on the renderer. Canvas reduces element count but needs explicit redraws for zoom, device pixel ratio and layer changes. Keep vector items in either case. A Canvas comparison must draw each entire path in [one stroke operation](https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-stroke) so overlap matches SVG.

| Workload | Compare at the same viewport and device pixel ratio |
| --- | --- |
| 3,000 handwriting strokes and 25 highlights on two layers | Initial paint, pan and wheel frame times at 100% and 200%, then hide/show Review |
| Rapid taps, self-crossing marks and two separate highlights | Dot size, interior pixel colours, legibility and layer order |
| A long, fast curve over the dense page | Time from input to preview, dropped frames, endpoint accuracy and release time |

Record the browser, device, workload and frame timings. Prefer SVG when interaction remains responsive and the visual checks pass. If SVG stalls, profile preview updates and repeated projection first. Compare the measured cost of Canvas redraws before changing the production renderer. Keep comparison fixtures out of the shipped editor.

#### Renderer measurements

Run `pnpm run bench:ink` from `web/`. The [test build](../../../web/tests/benchmark/run.mjs) substitutes a measured layer stack in memory. Both renderers use the same production React editor, reducer, pointer samples, projected strokes and clipping. The Canvas reference clears and repaints the visible strokes once per update. Synthetic pointer events go directly to the surface, with capture stubbed. Browser tests cover real mouse capture separately.

Measured on an Apple M2 with 16 GiB, macOS 27.3.1, headless Chromium 161.0.8219.4, 840 by 600 CSS pixel surface and device pixel ratio 1. Each column reports the median of three runs in milliseconds. Pairs give the per-run median and 95th percentile. A commit ends after React applies the DOM changes or the Canvas draw calls finish. A frame ends at the next animation callback after that commit, a proxy for presentation. It does not measure physical display latency.

| Operation | Original SVG | Canvas 2D |
| --- | ---: | ---: |
| First populated frame, 3,000 pen strokes and 25 highlights | 49.1 | 46.8 |
| Pan at 100%, 24 frames | 20.2 / 25.6 | 22.0 / 25.4 |
| Wheel between 100% and 125%, 24 frames | 31.4 / 35.8 | 20.3 / 24.0 |
| Pan at 200%, 24 frames | 16.7 / 18.2 | 16.7 / 18.2 |
| Wheel between 200% and 250%, 24 frames | 16.7 / 18.1 | 16.7 / 17.8 |
| Hide Review, then show it again (one frame each) | 12.0 then 12.1 | 24.9 then 24.5 |
| First preview after press, frame | 33.5 | 45.4 |
| Ten moves per frame for 60 frames, input to preview commit | 21.7 / 23.3 | 24.0 / 25.0 |
| Curve frame intervals | 16.7 / 18.1 | 22.8 / 23.6 |
| Release, commit then frame | 2.8 then 16.5 | 1.5 then 24.6 |
| Burst of 24 taps on a sparse page, frame | 16.7 | 16.7 |

Both produced all 60 previews and committed the 602nd point exactly at the release. Across the three runs, zero SVG curve intervals and one Canvas interval exceeded 25 ms. Both drew two-pixel dots. The sampled tint of one yellow pass, a retrace and a self-crossing matched within each renderer. SVG gave RGB (255, 243, 177) and Canvas (255, 244, 178). A second pass deepened the tint to (255, 235, 123) and (255, 237, 125) respectively. The underlying dark line stayed visible in both. The largest interior channel difference was two levels out of 255.

The original SVG updated a positioned wrapper for every visible mark. At 100% its median wheel commit alone took 29.3 ms, against 1.4 ms to issue the Canvas draw calls. The Canvas frame time includes the additional cost of rasterising those calls.

#### Renderer choice

Keep SVG, with **one view box for the visible page**. Each visible stroke is one memoised path or circle in page units, with opacity on that element. Change the view box when navigating, retaining the geometry of strokes that remain visible. Cull off-screen strokes and keep the per-layer preview order. The optional test renderer still receives fractional projected positions and sizes.

Three further runs of the same workload gave these results.

| Operation | Shared SVG | Canvas 2D rerun |
| --- | ---: | ---: |
| First populated frame | 45.2 | 46.9 |
| Pan at 100% | 16.6 / 18.0 | 22.0 / 25.7 |
| Wheel between 100% and 125% | 16.7 / 18.0 | 20.8 / 24.3 |
| Pan at 200% | 16.7 / 18.0 | 16.7 / 17.8 |
| Wheel between 200% and 250% | 16.7 / 17.9 | 16.7 / 18.1 |
| Hide Review, then show it again | 12.8 then 16.8 | 23.5 then 23.0 |
| First preview after press, frame | 33.3 | 46.1 |
| Input to preview commit | 17.6 / 18.9 | 24.3 / 24.9 |
| Curve frame intervals | 16.7 / 18.0 | 23.0 / 23.6 |
| Release, commit then frame | 1.2 then 15.1 | 1.5 then 24.6 |
| Burst of 24 taps, frame | 16.5 | 16.7 |

The shared SVG reduced the median wheel commit at 100% to 4.1 ms. It delivered all 60 curve previews in each run, with no intervals over 25 ms. Canvas also delivered every preview, with one interval over 25 ms in the three runs. The final SVG and Canvas results matched on the dots, pen, single tint, retrace and crossing. Two passes differed by one channel level. The production SVG keeps the vector geometry directly inspectable and meets the interaction goals on this workload. These observations describe this browser and machine only.

### 5. Test the swept eraser against painted edges

Use an eight CSS pixel radius as a starting value. For a tap, scan the target's strokes from front to back and preview just the first hit at press. When the pointer travels more than three CSS pixels from the press, treat it as a sweep for the rest of the gesture. Include the buffered movement from the press. Collect distinct IDs from every crossed stroke on that layer. Test the original strokes throughout, so a stationary pointer cannot erase through a stack as the preview changes.

Convert the radius to page units by dividing by the starting zoom. Reject candidates whose painted bounds miss the sweep bounds expanded by this radius. For each remaining stroke, compare the shortest distance between each new eraser segment and the stroke's segments with the sum of the page radius and half the stroke width. Include equality, crossings and degenerate segments for dots and taps. At 200% a four-unit stroke is hit within six page units of its centreline. Testing only individual pointer samples would skip strokes between events.

### 6. Route page navigation before starting an edit

Choose the gesture once at press. Middle mouse, Space held with the primary mouse button on the focused page, or Pan with ordinary primary input starts the existing pan path regardless of editability. Suppress browser autoscroll for handled middle presses. Otherwise apply the touch preference and edit guard. Preserve arrow navigation with page focus. Keep Space local to the page so it can still type in a rename field or activate a button. Clear held keys on focus loss.

Scope a [wheel listener](https://developer.mozilla.org/en-US/docs/Web/API/Element/wheel_event) to the surface and remove it on cleanup. Allow cancellation for handled input. Leave modified browser zoom and panel scrolling alone. Account for [delta units](https://developer.mozilla.org/en-US/docs/Web/API/WheelEvent/deltaMode) and accumulate small vertical deltas to avoid stepping through all levels in a single trackpad motion. Ignore wheel and arrow navigation during an active gesture and discard residual wheel input when a gesture starts.

For a wheel step, use the existing next zoom level. If none exists, preserve the view. Let `s` be the surface-local cursor, `m` the viewport midpoint and `p` the page point under `s` before zooming. The new centre on each axis is `p - (s - m) / newZoom`. This preserves the point under the cursor. The buttons keep their existing centre anchor. Rounding belongs only in the readout.

### 7. Make the tools usable on a narrow page

Add a labelled group of native controls outside the measured page in `Editor`. Use the shared button treatments, pressed states and visible focus. Keep Pan directly accessible. Use labelled colour and width choices, a Draw with touch toggle and a compact settings control with a visible current swatch and width. Reuse the responsive styles and keep the canvas above 200 CSS pixels tall at 320 by 700. Squeezing these controls into the existing navigation row would compete with coordinates and zoom.

Derive the canvas description and visible blocked state from the tool, touch setting and selected row. Replace the unconditional pan hint for ink tools. For example, show “Review is hidden and locked. Show and unlock it to draw.” Reuse the layer status for announcements and keep Pan available. Preserve the active tool so editing resumes when both restrictions clear.

**Proposed defaults for review**

Start in Pan, preserving current drags. Remember separate settings during the session. Start Pen with opaque dark ink at two page units and Highlighter with yellow at twelve units and 30% opacity. Include blue and red pen colours and a four-unit width so the [ink examples](specs/page-ink/spec.md) can be reproduced from the toolbar. Offer multiple named colours and widths for both tools.

The one-pixel smoothing limit, eight-pixel eraser radius and three-pixel drag threshold are tuning values. A tap erases the frontmost hit and a drag removes all hits on that layer. Evaluate these defaults with the mouse and pen checks in the [tasks](tasks.md).

## Risks / Trade-offs

- [Accidental deletion before undo exists] → Preview removals, allow Escape and keep taps limited to one hit on the selected layer.
- [A tiny mark can dominate Fit] → A four-unit dot alone in an 800 by 600 viewport currently yields 13,800% zoom. Preserve existing Fit semantics, test the next zoom-out and Reset, and leave a cap for a separate viewport decision.
- [Devices report contact differently] → Exercise palm-first and stylus-first sequences on hardware, including a browser without coalesced samples. Record unavailable hardware checks separately from simulated events.

## Input verification

Chromium 161.0.8219.4 ran the production build with Playwright mouse input and browser-protocol pen and touch events. These checks use browser capture and cancellation. The events are simulated, including the reported contact sizes and pressure.

| Input | Observed in the production build |
| --- | --- |
| Mouse | Ten small taps produced ten two-unit dots. A 50-move curve matched its live preview at release. Escape restored an entire erase sweep. Middle and Space drags returned the view to the origin with the same strokes. A new tap worked. |
| Pen | A four-unit tap and lines kept their width with reported pressures from 0.05 to 1. A fast curve reached its release point. Interrupting a sweep restored the strokes and the next tap erased one. |
| Pen and touch | Contact before the pen and contact during the stroke both left the view still. Lifting the resting contact did not end the pen gesture. Only the pen drew. |
| Touch | At 320 by 700 and device pixel ratio 2, a finger left no mark until Draw with touch was enabled. A second finger did not alter the first finger's highlight. Touch cancellation restored the erased highlight, another tap removed it and Pan worked with the switch off. |

Physical checks remain open. With a mouse, check the feel of small taps and fast curves, the temporary pan gestures, and recovery after cancelling an erasure. With a stylus and touchscreen where available, check natural pressure changes, palm contact before and during writing, finger opt-in and recovery after interruption. Actual palm classification and device latency depend on hardware.

### Built editor walkthrough

The [issue #1](https://github.com/danielreynolds1/notesense/issues/1) walkthrough passed at 1120 and 320 CSS pixels wide. Tapping the overlap removed only the top highlight. Hiding Review revealed the original blue diagram. After panning and wheel zooming, showing Review put the surviving stroke back at the same point on the arrow. Moving Review underneath changed which stroke was in front. Cancelling a sweep and temporarily panning left every stroke intact. Reload returned to an empty page in Pan.

At 200%, the four-unit line and dot on a locked layer survived panning and resizing. Fit ignored the hidden outlier and centred on (-10, -20), with 24 CSS pixels clear of the left and right painted edges on both layouts. The lone dot reached 13,800% on an 800 by 600 surface and 6,200% on a 320 by 296 surface. Both returned to 800% on the next zoom-out and to the origin at 100% on Reset.

With forced colours enabled, a separate marker identified the selected tool while another control had keyboard focus. The native checkbox showed the touch setting at both widths.

## Migration Plan

Update the in-memory item type and fixtures together. There are no persisted documents to migrate. Ship the checked static web build and retain the previous build for rollback. Reloading either version clears the session, so retain the Session only notice.
