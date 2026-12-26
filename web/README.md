# NoteSense web editor

Use NoteSense to review engineering analyses. Circle a peak on a graph, highlight a measurement in a table or write an observation beside an image. The report stays read-only beneath your annotation layers.

This editor saves pages in one browser. The [shared repository contract](../docs/analysis-repository.md) describes planned group access and private notes. Hiding a local layer changes what you see. Locking it protects against accidental edits. Neither makes the notes private.

NoteSense opens the last editable page in this browser. On first use you get a blank, unbounded **Untitled page**. No account or note service is required. A first stroke, finished text box, layer change or page rename saves this automatic blank. **New page** keeps a new page even when empty.

Draw a diagram on one layer and highlight it on another. You can erase whole strokes, hide a layer or change the order of the layers. The editor opens in **Pan** with your selected layer, centre and zoom. Add rich text labels with **Text**. Choose **Done** or press Escape to finish a box. **Finish text to save** means the open draft is still in this tab.

## Pages in this browser

1. Open the page title, choose **Rename page**, enter **Bearing vibration** and choose **Rename**. Close the panel. Add a layer, draw a stroke and wait for **Saved locally**.
2. Open the title and choose **New page**. Rename it **Thermal survey**. Zoom in once to 125%, pan right with the canvas focused using the Right Arrow key, and wait for **Saved locally**.
3. Open the title, search for **VIB** and select Bearing vibration. Check the stroke and its layer. Return to Thermal survey and reload. Thermal survey opens in Pan at the remembered centre and zoom. Bearing vibration stays in the list.

The title opens recent pages ordered by last edit. Search ignores case and duplicate names show identifying details. Press Enter in search to open the first result, or Escape to return to the title. Opening and navigating leave edit times unchanged. The save control opens details, including pending work on other pages. Wait until every page is saved before closing. A view warning means the notes can still be saved even if your place is lost.

### If saving stops

Choose the save indicator to see affected pages and the reason. If storage is full, free space and choose **Retry**. You can switch, keep editing and use Undo while the failed page stays in this tab. A successful retry saves the latest edits. If another tab has replaced the page, choose **Keep edits as a copy**. When storage cannot open, you can work on temporary pages and retry the connection without replacing existing notes.

Keep this tab open while work is unsaved. The browser may warn before departure, but closing, reloading or losing the tab can discard unfinished and unsaved changes. Both local versions depend on this browser and site. Clearing site data, private browsing cleanup or storage eviction can remove both. Browser-only pages have no server backup.

### Recover a page

- On a saved editable page, open its title and check the previous save time. Choose **Restore previous version** and confirm **Restore version**. This restores the title and note layers and clears the page’s Undo history. Every imported background revision remains available, even if you just imported it. The displaced save becomes the previous version. A later successful edit replaces that recovery slot.
- **Read-only recovery** means the notes passed their own checks but a background resource failed. An unavailable graph or image leaves a gap of exactly the saved size. If a layout is unavailable, the editor shows the notes at their stored coordinates on white. Check alignment against the original report before relying on those positions. You can pan, zoom, use Fit and open other pages. No edits or autosaves can replace the original.
- Open the title to see the problem in the page list. **Recover as a copy** opens the readable previous save under a new ID with just its own editions. A damaged resource can affect both saves if both use it. Unsupported layouts, invalid references and damaged notes stay protected even on hidden layers. If neither save is readable, keep the site data and open another page. A newer release may be needed.
- To remove the current page, wait for **Saved locally**, open the title and choose **Move to Trash**. Check the name and identifying details before confirming. To undo removal, open **Trash** in the page list and choose **Restore**. The original ID and both saves return. Each page expires 30 days (720 hours) after its own removal. If the app was closed, cleanup runs when it can next access storage.

## Use an account on more than one device

Open the title and choose **Sign in** on a [connected installation](../server/README.md). Check the name and account identifier. **This browser** and **Account** have their own lists, last page, zoom and selected revision. Signing in leaves the browser pages private. An automatic blank is temporary in either library. A saved page created in **Account** joins its outgoing queue immediately.

1. In **This browser**, open a saved worksheet and wait for **Saved locally**. Open the title, choose **Copy to account** and check the page, save time and destination. **Cancel** leaves both libraries alone. **Copy page** creates an independent, editable account copy and opens it after the local save. Copy each page you choose this way. If the ID already exists, cancel or choose **Copy with a new ID**. Return to **This browser** to check the unchanged original.
2. An account copy includes the accepted revisions, original files, layouts and embedded images. Originals may include private content or discarded markup missing from the preview. For a new account import or replacement, review the same disclosure before choosing **Create page** or **Add revision**. Preview and cancellation stay on this device.
3. After the first connected visit, open a page to download its contents. Let the save finish. Disconnect, draw a stroke, complete a text box and wait for **Saved locally**. Close the tab, reopen the same site in the same profile while offline and check the edits. Only downloaded pages are available offline. The editor saves each finished change and the information needed to send it together. Reconnect to resume. Check sync before relying on a second device.
4. If the session expires, the unlocked device can still edit its downloaded pages. Choose **Sign in again** as the same owner to resume transfers. A different login has its own library. **Sign out** locks the previous account in every tab and preserves unsent work. Offline sign-out finishes server revocation on reconnect.
5. On shared computers use separate browser profiles. Anyone with profile or device access may be able to read local storage outside the editor. To reduce what stays on the device, finish your saves, close other account tabs, switch to **This browser** and open **Offline storage**. Choose **Remove downloads**. This keeps the title listing and skips pages in use, pending changes and unresolved conflicts. **Sign out** before leaving. Clearing site data can destroy unsent work and browser-only originals.

### Read the two save indicators

The first line describes the open page on this device. **Temporary page**, **Finish text to save**, **Saving**, **Saved locally**, **Save failed** and **Read-only** have the same meaning in both libraries. Open the indicator to see outstanding local saves on other pages. Keep the tab open for an unfinished or failed save.

For **Account**, the second line describes the service separately.

| Status                                   | What to do                                                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Pending sync or Syncing                  | Continue editing. The newest change or its files still need acknowledgement.                                                         |
| Offline                                  | Keep this browser's site data. Reconnect to resume uploads and fetch changes.                                                        |
| Checking sync                            | Wait while the device reconciles the saved page with the service.                                                                    |
| Synced                                   | The service acknowledged this saved version and its required files.                                                                  |
| Sign in to sync                          | Choose **Sign in again** as the same owner.                                                                                          |
| Sync failed, Update failed or Check sync | Open the save indicator for the affected page and choose **Retry sync**. A failed download leaves the previous complete copy intact. |
| Review conflict                          | Open the page list and review both versions before deciding what to keep.                                                            |

Check background problems under **Account sync** even if the active page is synced. The service retries temporary failures with increasing delays up to 30 seconds. Devices check for changes on return to the editor, on reconnect and every 15 seconds while visible. Open a listed page while online to make it available offline.

## Find a page by its words

Open the page title and enter **Dolphin** or **olph**. Both find **Dolphins** and **bottlenosedolphin**, ignoring case. Each page appears once, newest edit first. **Next pages** and **Previous pages** move through results in groups of 20. Enter opens the first current result. Escape closes the list and leaves the page unchanged.

- **Account** online searches titles, finished typed notes and readable text in the newest published HTML or Markdown worksheet. Check the match label and excerpt. Opening a worksheet match shows that edition, even if you were reading an older one. Browsing older editions leaves search unchanged.
- **This browser** always searches titles on this device. No search is sent. The account also uses known titles while offline. A page marked **Needs connection** has no local content to open. If a request fails, reconnect and choose **Retry search**.
- While changes await sync, you can find the page by its latest local title. Its body matches return after publication. Drafts, older editions, Trash, handwriting and text inside images are excluded. Punctuation is literal. A change of bold or a visual line wrap can split a word on screen without breaking a match. Separate boxes, cells and explicit line breaks stay separate.

Try naming a page **Dolphins**, typing **bottlenosedolphin** twice on **Wildlife** and importing a worksheet with **Dolphin** in a cell under a different title. Once all three are synced, either example query finds three pages in the connected account. Disconnect and the same query finds only **Dolphins**. Repeat in **This browser** and only the title matches, online or offline.

## Recover competing account changes

If two devices edit the same page, the first version accepted stays in the account. This applies even when each device wrote on a different layer. Open **Pages**, then **Review conflict** under **Account sync**. Compare the titles, timestamps and version identifiers. Reconnect if the account version is still being checked.

- **Keep my work as a new page** saves the complete local version with a new ID, all its imported files and fresh Undo history. Wait for **Synced** on the copy before opening it elsewhere.
- **Discard my changes** asks again. **Cancel** or Escape leaves the local version available. **Confirm discard** permanently discards those local changes and accepts the account state, which may include removal.
- If a copy fails, check available storage and any edits in other tabs. Reopen the review and retry. After a server backup recovery, the same review protects newer work still on your device.

### Account Trash

Wait for **Saved locally**. Open **Pages**, choose **Move to Trash** and check the name before confirming. The page disappears from this device's active list immediately. **Removal pending** has no expiry date. Choose **Cancel removal** while the request is still unsent. Once the transfer starts, wait for confirmation. If another device edited the page first, choose **Dismiss removal**, review its latest contents and confirm a new removal only if still wanted.

After acceptance, **Trash** shows the account deadline. Choose **Restore** early enough for the service to accept the request before that time. **Restore pending** means the page is still unavailable. The recovery window is 30 days (720 hours) from server acceptance, even if you originally removed the page offline. At expiry the service removes both saves and all editions. Devices learn about remote changes on reconnect and clean up their copies. Independent unsent edits can still be kept under a new ID. **This browser** keeps its own 30-day clock from local removal.

## Review a local analysis and its corrections

Use **Import document** to start a new page and **Import background revision** to correct the report on the current page. All revisions use the same notes. After each import, wait for **Saved locally**. The original file and your annotations stay in this browser.

1. Save the [HTML report](tests/fixtures/bearing-vibration.html) and [Markdown correction](tests/fixtures/bearing-vibration.md) locally. Both use a synthetic bearing velocity trace. Open the page title, choose **Import document** and select the HTML file. Check the proposed title, file name and any warnings. Try **Actual size** to inspect the graph. **Cancel** leaves the library unchanged. Choose **Create page** to open **Bearing vibration** in Pan with an empty note layer.
2. Choose **Find document**. With **Pen**, circle the orange peak on the graph. Choose **Select**, drag a rectangle around the entire circle, then choose **Attach to anchor**. Tap the graph highlight or choose `vibration-trace` in **Anchor target** and press **Attach**. Attaching keeps the circle in place. Each new note starts unattached.
3. Draw a small tick in the middle of the empty cell on the right. Select the tick and attach it to `bearing-rms`. Choose **Hide Layer 1**. The original graph and empty cell are still visible.
4. Open the page title, choose **Import background revision** and select the Markdown file. Check the destination and revision number. Review the notices about the link and literal HTML, then choose **Add revision**. The title and hidden layer stay the same.
5. **Show Layer 1** and use **Find document**. The circle follows the larger graph, where the corrected time scale puts the peak at 120 seconds. The tick follows the paragraph marked `bearing-rms`. Switch between the numbered files in **Background revision**. The camera stays put. Reopen the page after saving and check both marks again.
6. To try a missing match, save a copy of the Markdown file without the line `{#bearing-rms}`. Keep `{#vibration-trace}`. Import the copy as a third revision. Open the **unanchored** warning and choose **Locate**. Only the tick has a missing anchor. Hidden layers do not contribute to the count. Return to a matching revision to clear the warning.

**Fit** finds visible notes, including those in the margins. **Reset** centres the page origin at 100%. Pan into the white space on either side to add a margin note. To start an independent review, use **Import document** again. Even an identical file gets a separate page and notes.

## Local document formats

Use one UTF-8 file. The bearing reports show two ways to identify the same graph and measurement across revisions. Choose your own keys and keep each one stable for as long as it represents the same region. OneNote-style HTML is a reference for the supported subset. No Microsoft account, API call or automated import service is involved.

- HTML (`.html`, `.htm`) keeps normal flow, paragraphs, headings, breaks, lists, emphasis, rectangular tables, nested cells and images. Use positive px or percent widths, cell height, padding, solid borders and colours, left/centre/right alignment and px or pt text sizes. Independent positioning falls back to normal flow with a warning. Split merged table cells in the source before importing. If the importer rejects a table, fix the file and choose it again. The existing page remains unchanged.
- Markdown (`.md`, `.markdown`) supports headings, paragraphs, lists, emphasis, quotations, pipe tables, code and embedded images. HTML and code appear literally. Links keep only their labels. Global CSS, scripts, forms and external resources cannot operate the editor.
- Use a Base64 data URL with a matching PNG or JPEG media type. Missing, malformed, animated, unsupported or linked images produce warnings and a fixed gap with alternate text. Include dimensions when the gap matters. The default gap is 160 by 96 units.
- Mark a supported HTML block, list item, image, table, row or cell with a unique `data-id`. In Markdown put `{#bearing-rms}` on its own line immediately above a heading, paragraph, list, quote, image or table. No blank line may intervene. Escape the opening brace to keep the text. Keys match exactly, including case. Blank, duplicate, orphaned and oversized keys are reported and unavailable.

Empty measurement cell in HTML

```html
<table>
  <tr>
    <td data-id="bearing-rms" style="height: 120px"></td>
  </tr>
</table>
```

Matching Markdown paragraph

```markdown
{#bearing-rms}
The **peak vibration** occurred at 120 s.
```

The importer checks these limits before offering a preview. If a document is too large, split it into shorter reports or simplify its tables. If a single image or anchor fails a check, look for a placeholder or an unavailable target in the preview. After 100 notices the preview reports that further notices were omitted.

| Part              | Limit                                                                                                                                                    |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| File and parsing  | 16 MiB of UTF-8, 50,000 nodes, 64 levels of nesting, 30 seconds for preparation                                                                          |
| Table and anchor  | 256 columns per table, 256 characters per anchor key                                                                                                     |
| Layout            | 800 units of content width by default, up to 16,384 with explicit sizing, plus 32 units of padding on each side. Maximum total height of 5,000,000 units |
| Type and linework | Text sizes from 4 to 144 px, 200,000 laid-out glyphs, 500,000 outline commands and 400,000 drawing records                                               |
| Images            | 16,384 pixels per side, 16 million pixels per image and 32 million pixels across all images                                                              |

The importer bundles Latin faces of [Noto Sans](public/licences/noto-sans.txt) and [Noto Sans Mono](public/licences/noto-sans-mono.txt). It reports substituted fonts and missing characters.

## How annotations follow a correction

The preview and page use the same fixed layout. Graphs, table cells, line breaks and images stay where you approved them when you zoom, resize or reopen a revision. Zoom enlarges the saved outlines of the letters. The report starts at Y = 0, centred horizontally. Try circling the words “peak vibration” below the graph and reopening the same revision at a different width.

**One page has one set of notes.** You can attach a note on revision 2 and see it on revision 1. Editing, moving, erasing or deleting it changes the same item everywhere. Undo and Redo work from either revision and respect hidden and locked layers. Browsing or appending revisions leaves note history alone.

**An anchor tracks a region by its exact ID.** Each attached stroke or text box keeps its own centre at the same horizontal and vertical fractions of that region. For example, a circle centred at (400, 100) in a 500 by 200 graph starting at (100, 50) is 60% across and 25% down. In an 800 by 400 graph starting at (200, 100), its centre moves to (680, 200). Going back restores the first position. Its size, brush width and any text wrapping stay fixed. Strokes 10 units apart horizontally become 20 units apart if the region doubles in width. Unattached notes stay at their page coordinates.

**Check the result after a correction.** A mark 60% across stays 60% across even if the axis changes from 0–100 s to 0–200 s. The editor does not interpret units, track a moving peak or look for words. In Markdown, put the image alone below its marker to target just the graph. Marking a paragraph that also contains text targets the whole paragraph. Select a mark to move it, use **Reassign anchor** to follow a different region or **Detach from anchor** to keep its current page position. Each action takes one Undo step.

**A missing key keeps its attachment.** The editor uses the latest earlier match in import order, regardless of the order you visited the revisions or saved the page. If a note is at Y = 200 in revision 1 and Y = 500 in revision 2, jumping from 1 to a revision 3 without that key shows it at Y = 500 with a warning. Moving it 40 units across a 400-unit-wide fallback cell moves it 20 units in an earlier 200-unit-wide cell. Before the first match, the saved position applies. Browsing alone never rewrites the saved points.

## Development

Use Node.js 22.12+ on the 22.x line, 24.x, or 26+. [Install pnpm](https://pnpm.io/installation) and run all commands from `web/`. Check that `pnpm --version` matches the version pinned in [package.json](package.json) under `packageManager`.

If you're switching an existing checkout to pnpm, remove its old `web/node_modules/` directory once before installing. Keep the committed `pnpm-lock.yaml`.

```sh
pnpm install --frozen-lockfile
pnpm peers check
pnpm exec playwright install chromium
pnpm run dev
```

Open the local URL printed by Vite. Stop the server with Ctrl+C.

## Styling

Use Tailwind CSS v4 utilities in the React components. [The shared stylesheet](src/styles.css) loads Tailwind, defines the NoteSense colour palette and checkerboard, and names the responsive variants. Both the app and the Chromium test project load this entry through the same Vite configuration.

- Use the default spacing, type, weight and radius scales. Use theme colours such as `bg-accent`, `text-muted` and `border-line` for shared roles.
- Use `compact-tools` at 800px, `compact-nav` at 740px, `stacked` at 680px, `icon-nav` at 520px and `compact-header` at 375px. Each variant includes its boundary and all narrower widths.
- Keep class names complete so Tailwind can detect them at build time. Share repeated treatments in React. Oxfmt sorts classes against the shared stylesheet with `pnpm run format`. Use `pnpm run format:check` to check the order without rewriting files.
- [LayerStack](src/ui/viewport/LayerStack.tsx) sets position and dimensions from the projection so notes retain fractional CSS pixels. Rich text uses validated mark styles, shared typography and a single scale transform. Keep these data-dependent values separate from the shared Tailwind treatments.

## Controls

| Action                                                               | Result                                                                                        |
| -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Select Pan and drag with a mouse, stylus or finger                   | Move around the page in any direction                                                         |
| Select Pen or Highlighter, then press and drag                       | Draw on the selected visible, unlocked layer. Tap to make a dot                               |
| Tap with Eraser                                                      | Remove the frontmost stroke under the circle on the selected layer                            |
| Drag with Eraser                                                     | Remove every stroke the circle touches on that layer                                          |
| Choose a colour or width                                             | Change the next stroke for that tool. Widths are in page units                                |
| Turn on Draw with touch                                              | Allow a finger to use the active ink tool                                                     |
| Press Escape before release                                          | Cancel the current edit                                                                       |
| Drag with the middle mouse button                                    | Pan temporarily                                                                               |
| Hold Space with the page focused and drag with the left mouse button | Pan temporarily until you release the mouse button                                            |
| Turn the mouse wheel over the page                                   | Zoom towards or away from the point under the cursor                                          |
| Focus the canvas with Tab and use the arrow keys                     | Move the view by 64 screen pixels per key press                                               |
| Use the minus and plus buttons                                       | Zoom around the current centre                                                                |
| Fit                                                                  | Show all visible notes, including those off screen. An empty page returns to the initial view |
| Reset                                                                | Return to (0, 0) at 100% without changing layers                                              |
| Add layer                                                            | Create and select a visible layer on top                                                      |
| Select a layer by name                                               | Change the selection without reordering or showing it                                         |
| Toggle the eye button                                                | Hide or show the layer without losing its contents                                            |

The navigation bar shows the page coordinates under the centre of the view. X increases to the right and Y increases downwards. To zoom into a detail, point at it and turn the wheel. The detail stays under the cursor as the centre changes. The plus and minus buttons keep the centre fixed.

The Layers panel lists the frontmost layer first. On imported pages the selected report revision stays beneath every note layer. Its read-only background extends as white space in every direction.

## Drawing and highlighting

Use the left mouse button or a stylus tip. Each stroke has a fixed width regardless of pressure. Light smoothing preserves sharp corners and the start and end of your stroke. The Pen and Highlighter remember their own settings until reload. Tab to a control and press Space or Enter to select a tool. The colour and width lists also accept the first letters or digits of an option.

**Draw with touch** starts off. With Pen, Highlighter or Eraser selected, the editor ignores contacts the browser identifies as touch. Turn the switch on to draw or erase with a finger. Choose Pan to move the page with a finger in either mode. Only the pointer that started a gesture can finish it.

Try annotating a diagram in a new session.

1. Rename Layer 1 to **Notes**. Select Pen, choose Blue and 4 units, then draw a box and an arrow.
2. Choose Add layer and rename the new layer to **Review**. Select Highlighter and draw across the arrow. Retrace part of the stroke before releasing. The tint stays even. Lift and draw again to deepen it.
3. Hide Review to see the original diagram. Show Review to restore both highlights in the same place.
4. Keep Review selected. Tap the overlap with Eraser to remove the second highlight. The original tint returns and the drawing on Notes stays intact.

If a layer is hidden or locked, the Layers panel explains how to make it editable. Panning still works. Switching tools, losing the target, resizing the canvas or switching away from the window during a stroke cancels the preview. Wait for release before zooming or navigating.

## Erasing

The eraser circle stays the same size on screen as you zoom. A tap removes one whole stroke, including a dot. Move more than three screen pixels from the press to sweep across several strokes. The proposed removals disappear as you move. Press **Escape before releasing** to bring them all back, or release to confirm. After release, one **Undo** restores every erased stroke in order. Text stays intact throughout a sweep.

## Writing and editing labels

Choose **Text** and tap where the top left of the label should go. A finger works even with Draw with touch off. Tapping a box reopens the foremost label on the selected layer, including under ink. A hidden or locked layer must be shown and unlocked first.

1. Type **Old wording**, press Enter and type **Second line**. Choose **Done**.
2. Reopen the box. Replace the first line with **New wording** and select those words. Choose **Aa Format** or press Tab in the box to reach Bold. Turn on Bold, Italic or Underline. Change the size, colour, alignment, paragraph style or list type in the same panel.
3. Press Escape to close the panel and return to the text. Press Escape again to finish, keep the changes and focus the canvas. Choose page **Undo** once to restore both the wording and formatting. The second line stays put.

Enter starts a paragraph or list item. Shift + Enter breaks a line within the current block. Paste retains supported structure and styling and discards media, active markup and link destinations. For the destination style, use **Paste as plain text** in Format or press Control or Command + Shift + V.

While the caret or formatting controls are active, the history buttons say **Text** and only correct that session. Finishing, clicking away, changing tools or switching layers keeps confirmed input as one page step. Reopening starts another session. An unchanged or blank new label adds no step. Clearing an existing label removes it and page Undo restores it.

## Selecting notes

Choose **Select** on the layer you want to edit. Tap an item to select it. Where notes overlap, Select picks the last painted item on that layer. A gap between the painted parts of a stroke lets you reach the item behind it. A text box includes its whole rectangle. With one label selected, choose **Edit** or press Enter on the canvas to change the words.

To select a diagram, draw two sketches with labels and a connecting arrow on the same layer. Choose **Rectangle** and drag from empty space around the first sketch and label, cutting across the arrow. Try **Lasso** with a freehand outline around the same items. The lasso closes when you lift. Both tools include only fully enclosed items, including the width of each stroke. Touching an edge is fine. Crossing it leaves the arrow out.

Each selected item is highlighted inside one shared outline. The count shows how many will be affected. Tap empty space to clear the set. A selection is temporary. Reordering its layer keeps the selection. Switching, hiding, locking or deleting that layer clears it.

### Moving, resizing and deleting

1. Select just the label beside a sketch. Drag the width grip on the right to make it narrower. Words reflow from the same top left. The box stays wide enough for the largest character. Zooming keeps the grip the same size on screen.
2. Enclose the label and sketch. Drag either selected item or the shared move handle. The items keep their spacing. Releasing completes one move. Press Escape during a drag to cancel it.
3. Choose **Undo** to put both items back. A second Undo restores the original width and wrapping. **Redo** applies those edits in order.

For fine adjustments, tab to the move handle and use the arrow keys. The width grip accepts Left and Right. Hold Shift for ten page units at a time. To delete the set, choose **Delete selection** or press Delete with the canvas focused. One Undo restores all the items in their original paint order. While editing words, Delete acts on the text.

## Managing layers

Open the **…** menu on a note layer to act on that row without changing the selection. Use Enter or Space to open it, the arrow keys to navigate and Escape to dismiss.

**Rename** edits the name in place. Press Enter or choose Save to commit. Press Escape, choose Cancel or leave the editor field and its buttons to discard the draft. Names must be non-empty and unique after trimming spaces and ignoring case. The name Background is reserved. New layers take the first available number. For example, with Layer 1 and Layer 3 present, Add layer creates Layer 2.

**Lock** protects the contents of a layer. **Unlock** removes that protection. Visible locked layers still appear in Fit. You can select, hide or show a locked layer, and unlocking a hidden layer leaves it hidden. A hidden or locked selection has no edit target. The editor never redirects edits to another layer.

**Move up** brings a layer one place towards the front. **Move down** sends it one place towards the back. Where notes overlap, the higher layer appears on top. Both commands work on hidden and locked layers and preserve the selection and view.

**Drag the dotted handle** to move several places at once, or use the menu commands for keyboard control. Release at the purple line to move the layer. Hold near the top or bottom of the list to scroll during a drag. Escape or releasing outside the list cancels. On touch screens, swipe elsewhere in the list to scroll and select Pan to drag the white canvas.

**Delete** asks for confirmation by name every time, even for hidden or empty layers. Cancel has initial focus. Choose Delete layer to remove the layer and all its notes. Use **Undo** to restore them during this session. Locked layers and the last note layer cannot be deleted.

Deleting the selection selects the row directly below it, or the row above when deleting the lowest note layer. This preserves the neighbour's lock and visibility. Deleting another row keeps the current selection.

### Undo and Redo

Use **Undo** (Control or Command + Z) and **Redo** (add Shift, or press Control + Y) to step through content edits, layer additions, deletions, renames and moves across this page. After Undo, making another edit on any layer replaces the Redo path. Changing the view, selection, tools, visibility, locks or page title keeps it.

Each page keeps separate Undo and Redo steps in this tab. Draw a stroke on A, move it and undo the move. Switch to B, draw a dot and undo the dot. Return to A and Redo still moves the stroke. Return to B and Redo brings back the dot. Saving and Retry leave both histories intact. Reloading clears all history. Replacing a page, moving it to Trash or restoring it starts fresh history for that page alone.

Content history selects the affected layer. If the next edit is on a hidden or locked layer, show or unlock that layer and retry. To see how recovery works, add a layer, delete it, then choose Undo. Lock the restored layer and try Redo. The editor explains the lock and keeps the step. Unlock the layer, choose Redo again and confirm the named deletion. Undo of Add also asks first. Use Redo to bring that layer back.

## Verification

`pnpm run check` runs the following commands in order. It stops at the first failure and leaves source files unchanged.

| Command                      | Check                                                                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `pnpm run format:check`      | Oxfmt formatting                                                                                 |
| `pnpm run lint`              | Oxlint rules, including React hooks, accessibility and import direction. Warnings fail the check |
| `pnpm run typecheck`         | Strict TypeScript for source, tests and configuration                                            |
| `pnpm run test:unit`         | Geometry, page operations, reducer and selectors in Node                                         |
| `pnpm run test:browser`      | Controls, focus, layout and rendering in headless Chromium                                       |
| `pnpm run test:tabs`         | Simultaneous page claims and release in two Chromium tabs sharing one origin                     |
| `pnpm run test:search-trace` | Exact results, presented frames and release threshold boundary cases                             |

Use `pnpm run format` to rewrite formatting and `pnpm run lint:fix` to apply automatic lint fixes. Run `pnpm run build` to generate static assets in `dist/`, then `pnpm run preview` to serve them locally.

Run `pnpm run bench:ink` to compare the SVG renderer and a Canvas 2D reference in headless Chromium. The [benchmark](tests/benchmark/run.mjs) builds a test editor in memory and drives the same inputs on both renderers. It checks colours, taps and the final curve endpoint. Times are in milliseconds and vary with the machine and browser load. No timing thresholds gate `pnpm run check`.

Run `pnpm run bench:selection` for the [mixed page benchmark](tests/benchmark/runSelection.mjs). It interleaves 30 boxes with 3,000 pen strokes below 25 highlights. It checks the final preview and release of two lassos against the expected item IDs, then measures the JavaScript heap after erasing strokes, undoing the sweeps, removing and recovering the layer and replacing Redo. The fixture stays in the in-memory benchmark build.

Run `pnpm run bench:storage` for the [IndexedDB comparison](tests/benchmark/storage.ts). It gives Chromium an isolated test origin and saves the same 3,025 strokes using two alternating full snapshots or incremental item records. After a warmup it repeats drawing, hiding or showing Review, erasing and reopening 20 times. The output counts payloads written and reports median and p95 milliseconds for synchronous submission, transaction completion or validated read, and delivery of a queued message. That last measure estimates event-loop availability during each operation. Every cycle checks the reopened document and the run checks retention of exactly two revisions.

After `pnpm run build`, use `node tests/benchmark/release.mjs` to check the static app through a complete Chromium restart in disposable profiles. The [release test](tests/benchmark/release.mjs) covers mixed ink and text, two tabs, camera restoration and an injected quota failure. The [analysis review](tests/benchmark/analysisRelease.mjs) runs offline with local app files. It imports both formats, removes temporary input files, checks annotation positions and images after restart, tests a hostile import and corrupts a diagram in the test profile.

Run `pnpm run bench:editor-storage` to measure [input with saving enabled](tests/benchmark/runEditorStorage.mjs). It verifies item IDs and point counts after a burst of 120 taps, switching and reloading. Run `pnpm run bench:documents` for the [same dense strokes over two long reports](tests/benchmark/runDocuments.mjs). It measures import, revision switching, zoom, saving, retained heap and reload, and checks that note edits write no background records. These commands serve the built files through Playwright request interception, leaving your normal profile untouched.

### Reproduce the account search measurement

Use Node 26 and install both packages with their frozen lockfiles. Install the Playwright Chromium build as described above. Run from `web/` on local SSD storage with several GiB free. The [benchmark](tests/benchmark/runSearch.mjs) starts a loopback test issuer and the built service, creates a temporary account database, then deletes the test profile and database on exit. No personal pages or production credentials are needed.

```sh
pnpm --dir ../server install --frozen-lockfile
pnpm run bench:search
```

The driver verifies the full 50,000-page listing, uses a foreground desktop viewport and applies 50 ms latency, 20 Mbit/s down and 5 Mbit/s up to the query connection. The first search after restarting the service is reported separately. Startup and initial catalogue acquisition use loopback speed. The OS file cache is left intact. Ten warm-ups per rare case precede 100 fresh trials, interleaved with other queries. The report includes observed request and transfer times, SQLite and service timings, result bytes, index costs, common and short terms, misses, continuation, interrupted requests and concurrent writes.

[Trace checks](tests/benchmark/searchTrace.mjs) start at the final trusted input timestamp. They match the panel's result generation, exact ordered IDs, fields and worksheet editions to the dialog paint and the same Chromium frame's presentation. Calendar time outside this interval and extra frames used to collect trace events do not enter the sample. The gate requires nearest-rank p95 **below 200 ms** in each of the four-hit Dolphin, three-hit Dolphin and three-hit olph cases. A wrong, stale, missing or timed-out result fails the run. To verify rejection, run `NOTESENSE_BENCH_PAINT_MS=120 pnpm run test:release`. It intentionally delays the four-hit frames and should fail the same gate. Unset that variable for normal measurements.

`pnpm run test:release` builds both packages and runs the standalone sequence, connected production tests and the full search benchmark. The ordinary checks use deterministic fixtures and synthetic timing records so they are independent of machine speed.

## Updating dependencies

Use `pnpm install --frozen-lockfile` to reproduce the committed versions. For an upgrade, run `pnpm outdated` and check the latest stable releases against the supported Node.js versions and peer requirements.

Update related packages together. For example, `pnpm update react react-dom` stays within the declared ranges. Keep Tailwind and its Vite plugin aligned, and match Vitest to the exact version required by `@vitest/browser-playwright`. If Playwright changes, run `pnpm exec playwright install chromium` again.

Run `pnpm peers check`, `pnpm run check` and `pnpm run build`. Review the lockfile diff and commit it with any manifest changes. If a release has to wait, record the blocking dependency or failing check.

## State and rendering

- [The model](src/model/) owns immutable page data and viewport maths. Background content stays separate from the ordered note layers. Page coordinates survive changes to the view.
- [The editor reducer](src/editor/reducer.ts) applies typed actions to the page and view session. IDs enter with actions so updates are deterministic. [Selectors](src/editor/selectors.ts) derive the panel, edit target, navigation readout and visible items.
- Each ink edit starts with a unique gesture ID, the selected editable layer and the current tool settings. A matching release appends a stroke or removes the hit strokes in one page update. A miss, cancellation or late release leaves the page unchanged. [Page history](src/editor/history.ts) retains affected items and their slots, with a layer snapshot on removal.
- A change of tool, target or view cancels the edit, even if the original selection becomes editable again before release. Renaming or moving the same layer preserves the edit. Colour and width changes apply to the next stroke.
- [Library](src/library/library.ts) manages the active page and one [editing session](src/library/session.ts) per visited page. Each retains its immutable page and history together while the saved revision and lifecycle match. [Editor](src/ui/Editor.tsx) shares the same reducer-driven controls with isolated tests. Switching finishes accepted text on the outgoing page and discards pointer previews, selection and transient UI. Returning starts in Pan with the saved centre, zoom and selected layer, including protected layers.
- Every committed content or title edit starts saving immediately. While a transaction is in flight, only the latest pending snapshot is needed. The editor acknowledges each page separately after its transaction completes. Camera preferences and the last editable page live outside the document and never use a recovery version.
- [LayersPanel](src/ui/layers/LayersPanel.tsx) owns one menu, rename draft or drag preview at a time. The menu and [drag handle](src/ui/layers/useLayerDrag.ts) share the same move action. Previewing a drop leaves the page unchanged. The editor shares one deletion prompt between the panel and history commands.
- [Viewport input](src/ui/viewport/useViewportInput.ts) captures one pointer, measures the surface and collects page points at the starting zoom. It updates the local preview at most once per frame and processes the release synchronously. Cancellation and unmount release capture and discard any pending frame.
- [Ink](src/model/ink.ts) keeps each stroke's ID, brush (tool, colour, width and opacity), smoothed page points and bounds in memory. A dot is a single point. The bounds include the round ends and half the width on each side. Screen positions and temporary previews stay outside the page.
- [The eraser](src/model/eraser.ts) checks every segment of the sweep against the original strokes on the selected layer. It converts the eight-pixel radius to page units and includes the painted edges. The preview omits matching IDs only on that layer.
- [LayerStack](src/ui/viewport/LayerStack.tsx) paints ink and text in a single item sequence per layer. Consecutive strokes share one SVG view box. A label ends that run so later ink remains above it, including while the label is being edited. Text wraps in page units before scaling. The browser tests can supply a renderer for [overlapping marks](tests/browser/fixtures/marks.tsx) through the same interface. Fit uses the bounds of every visible layer before clipping.

### Editing from two tabs

One tab at a time can edit each page. In another tab you can pan and zoom independently, open another page or choose **Edit a copy**. A copy starts from the latest successful save, including hidden and locked layers, with its own page ID and history. To take over the original, wait for saving to finish, leave it in the editing tab and reopen it in the other tab. Inactive pages with outstanding edits keep their writing rights.

[Page ownership](src/storage/writers.ts) uses a Web Lock when available and a shared IndexedDB record on every origin. On local HTTP without Web Locks, tabs use that record alone. An open editor renews a 30-second lease every 10 seconds. After an abrupt close on HTTP you may need to wait for expiry before reopening. A stale owner cannot overwrite a later save or its view. Use the same browser profile, scheme, host and port to reach the same local library.

### Page document

Opening the editor upgrades IndexedDB from schema 1 to 2 by adding the background and image stores. Existing white pages, preferences, Trash and both saves keep their keys and values. If blocked, finish saving and close other NoteSense tabs, then retry. **Earlier builds that request schema 1 cannot reopen this database after upgrade.** Use the current build again. Clearing browser data to downgrade would erase the library.

[Format 1](src/storage/document.ts) wraps a title and the complete page in a versioned document. The white background sits below the back-to-front layer array. Each layer keeps its ID, name, visibility, lock and ordered items, even when hidden or far outside the view. Strokes store final page points and the original brush. Reading recomputes the painted bounds without smoothing again. Each [text box](src/model/text.ts) keeps its own layout version, bounds and editable structured content, including numbered lists, styled runs and line breaks.

Format 2 keeps the same note stack plus optional attachments and an ordered list of background IDs. Each [page-owned revision](src/storage/editions.ts) stores the original file bytes, approved layout, anchor rectangles, warnings and static images locally. The original can contain sensitive or invisible data, including markup omitted from the preview. Reopening reads the saved layout without executing or fetching source content. The local app files must still be available to start NoteSense.

Each accepted edition uses more storage. A note edit reuses existing image and layout records. A copy gets independent records. Trash retains both saves and all page-owned resources for 30 days, then expiry removes only that page’s data. The selected background revision, camera, tools, selections, unfinished input and history are separate from saved content.

The [upgrade](tests/browser/database.test.ts), [resource loss](tests/browser/backgroundRecovery.test.tsx) and [rollback and expiry](tests/browser/editionLifetime.test.tsx) tests use disposable databases. [Round-trip tests](tests/unit/document.test.ts) cover the format example, a [mixed page](tests/fixtures/mixed.ts) and rejection of unfamiliar or damaged data before editing.
