# Design

## Context

The [proposal](proposal.md#why) establishes a shared visual scale. The current editor distributes global resets, named grid areas and shared button rules across `src/ui/editor.css`, `src/ui/navigation.css` and `src/ui/layers/layers.css`. Paths below are relative to `web/`.

Vite and the Vitest browser project each register React separately. Browser tests mount components directly, including a standalone page viewport. The viewport observes its content box, so changes to the layout affect the size used for projection and fit. The [presentation scenarios](specs/editor-presentation/spec.md) cover visible results.

## Goals / Non-Goals

**Goals**

- Give the app and browser tests a common source of compiled styles, keeping the Node unit project independent.
- Make repeated control styles easy to recognise and change together. Keep full precision for everything positioned in page coordinates.

**Non-Goals**

- Changing page data, navigation maths, input handling, paint order or the editing model.
- Reproducing every legacy measurement, introducing a component library or adding another formatter.

## Decisions

### 1. Compile one stylesheet in both browser environments

Install matching v4 releases of `tailwindcss` and [`@tailwindcss/vite`](https://tailwindcss.com/docs/installation/using-vite) as development dependencies and commit the npm lockfile. Register the plugin beside React in `vite.config.ts`. Have only the browser project in `vitest.config.ts` [extend the Vite config](https://vitest.dev/guide/projects.html) and remove its duplicate React registration. Repeating the plugin list in two files would leave two places to keep in sync.

Use `src/styles.css` for the Tailwind import, [theme variables](https://tailwindcss.com/docs/theme) and responsive variants. Load it from `src/main.tsx` and a browser-only [setup file](https://vitest.dev/config/setupfiles) at `tests/browser/setup.ts`. An import in the application entry alone misses component tests. An import in `Editor` makes an isolated viewport test depend on another component being loaded. Keep the existing npm scripts and the Node project unchanged.

Point [Oxfmt class sorting](https://oxc.rs/docs/guide/usage/formatter/config-file-reference#sorttailwindcss) at `./src/styles.css` through `sortTailwindcss.stylesheet` in `.oxfmtrc.json`. This gives the existing format and check commands the same theme and variant order.

### 2. Choose values by purpose

Use Tailwind's default scales for spacing, type, weight, radius and control sizing. The following choices give equivalent controls the same treatment and replace the small differences in the old rules.

| Role | Starting utilities |
| --- | --- |
| Add layer, Fit and Reset with labels | `inline-flex items-center gap-1.5 rounded-lg text-sm font-medium` |
| Zoom and visibility buttons | `inline-flex size-9 items-center justify-center rounded-lg` |
| Compact navigation buttons | `size-10` with centred icons and no horizontal padding |
| Layer names and supporting text | `text-sm font-medium` for names and `text-xs font-normal text-muted` for supporting text |
| Layers heading and editor brand | `text-base font-semibold` and `text-xl font-bold` respectively, with a smaller brand on narrow screens |

Map the existing palette into named theme colours, including accent `#6446d6`, muted text `#686978`, dividers `#e6e6ed`, panel surface `#f9f9fc` and the selection, hover and pressed colours. Keep the canvas explicitly white. Use one theme image or a static background utility for the checkerboard thumbnail. Recreating the old 13px labels, 540 weight or 7px corners with arbitrary values would defeat the shared scale.

Keep utilities in the React components, including the logo and icon sizes. Preserve SVG artwork, paths and view boxes. Share repeated button treatment with a small React component or complete static class strings. Preserve button names, callbacks and disabled behaviour. Avoid `@apply` wrappers and component selectors. Tailwind [detects whole class names](https://tailwindcss.com/docs/detecting-classes-in-source-files), so select complete alternatives or use state variants.

### 3. Preserve layout at each boundary

Keep the full-height grid and named areas using static grid utilities, including arbitrary properties for the area definitions. This preserves the standalone viewport measurement fixture and the existing tab order. Use a shrinkable canvas track, a desktop panel width of `clamp(260px, 22vw, 310px)` and a compact panel height of `min(224px, 36dvh)`. These expressions constrain available space. The layer list scrolls inside the panel and adding a row still reveals it at the top.

Use [custom variants](https://tailwindcss.com/docs/adding-custom-styles#adding-custom-variants) with inclusive media queries in the shared entry, widest first. Tailwind's ordinary [maximum breakpoints](https://tailwindcss.com/docs/responsive-design#targeting-a-breakpoint-range) use a strict upper bound. A direct substitution would change the layout at exactly 680px.

| Width in CSS pixels | Behaviour at and below the threshold |
| --- | --- |
| 740 | Hide the visible pan hint, retain the canvas description and align coordinates to the start. |
| 680 | Compact the header, hide the page icon and stack header, canvas, navigation and Layers vertically. |
| 520 | Stack the coordinates, hide their icon and show Fit and Reset as named icon buttons. |
| 375 | Tighten header spacing and hide the session icon while keeping both text labels visible. |

Use `focus-visible` outlines on the canvas and buttons, with an inset outline on the clipped canvas. Keep grab and grabbing cursors, touch panning, selection suppression and clipping on the viewport. Use enabled hover and disabled variants for navigation. Preserve the separate selection and visibility attributes on layer rows. Restrict hover highlighting to the name control of unselected rows so a hidden selection retains its highlight and muted label. Keep the status output available to screen readers with `sr-only`.

### 4. Keep projected geometry precise

Use `relative` on the viewport and `absolute` on each item wrapper. In `LayerStack.tsx`, pass the projected numbers directly to React's `left`, `top`, `width` and `height` style properties. These are the only inline style properties in application source. Positions can be negative and all four values can be fractional. Snapping them to a spacing scale would lose precision. Passing the numbers through CSS variables would add a second representation of the same measurements.

Leave `projectedItems`, the reducer and the model unchanged. Keep the measurement harness and coloured test marks independent of application styling so they remain reliable references for the browser assertions.

## Risks / Trade-offs

- [Default line heights or resets cause wrapping] → Use [Preflight](https://tailwindcss.com/docs/preflight) in the final stylesheet and test the 320px header, full canvas width and accessible actions after removing legacy resets.
- [A selected row loses its highlight on hover or focus] → Test selection, hidden status and keyboard focus together. Check rendered styles and accessible names without depending on class order.
- [A missing plugin or class goes unnoticed in one environment] → Compare rendered controls in browser tests and the production preview. Check computed styles and geometry against the presentation scenarios.

## Migration Plan

1. Establish the browser checks and record which visual differences the new scale intentionally introduces.
2. Connect the shared build and formatter, then migrate the shell, viewport, navigation and layers. Unlayered legacy rules can override generated utilities. Scope any reset still needed by unmigrated controls to those controls, then remove each obsolete selector and import as its last consumer moves.
3. Run the complete check and build from a clean install. Inspect the static preview at desktop and phone widths. Ship the compiled assets together.
4. To roll back, restore the previous static assets or revert the UI, configuration and lockfile changes together. No stored data needs conversion.
