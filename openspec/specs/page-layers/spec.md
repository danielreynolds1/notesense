# page-layers Specification

## Purpose

Let users organise notes on independent layers so they can hide and reveal content while keeping a stable white surface beneath it.

## Requirements

### Requirement: Start with a protected white background
Each new blank or imported page SHALL have one visible, selected, empty note layer above a single read-only background fixed below all note layers. The background SHALL fill the view with white at every position and zoom, with the selected document revision painted over a bounded part of that white surface on imported pages. Reopened, restored and copied pages SHALL retain their saved stack and background kind.

#### Scenario: Inspect the initial stack
- **WHEN** the user opens a new blank page
- **THEN** the Layers panel shows one selected note layer above a background identified as read-only
- **AND** the background offers no action to select it for editing, change its content, hide it, move it or remove it

#### Scenario: Navigate with all notes hidden
- **GIVEN** all note layers are hidden on a white page
- **WHEN** the user pans away from the origin and changes zoom
- **THEN** the whole page area stays blank white with no exposed edge
- **AND** the background remains read-only

#### Scenario: Open a copy with all layers protected
- **GIVEN** a saved white page has a hidden Findings layer above a locked Notes layer
- **WHEN** the user chooses Edit a copy
- **THEN** the copy keeps the same two layers in order above one read-only white background, with their contents and protections intact
- **AND** no extra layer is inserted, no hidden layer is revealed and no locked layer is unlocked

#### Scenario: Reveal the report
- **GIVEN** an imported report below Notes and Findings
- **WHEN** the user draws across a diagram, moves Findings below Notes, erases the stroke and hides both layers
- **THEN** the report remains visible and unchanged beneath every note layer
- **AND** the background row has no selection, visibility, menu, drag, lock or removal action

#### Scenario: Write outside the report
- **WHEN** the user pans beyond any edge of the document and writes on a visible unlocked note layer
- **THEN** the surrounding area remains white and usable in every direction and returning to the document preserves the margin notes

### Requirement: Add note layers in a predictable order
The editor SHALL let users add an empty, visible, unlocked note layer at the top of the stack and select it. The panel SHALL distinguish layers by name and list them from front to back.

#### Scenario: Add a layer over existing notes
- **GIVEN** a page with a visible note layer and a hidden note layer
- **WHEN** the user adds a layer
- **THEN** the new layer appears first with a distinct name and is the only selected layer
- **AND** the existing layers keep their relative order, visibility, locks and contents

#### Scenario: Add after renaming or deleting layers
- **GIVEN** the only remaining note layers are named "Layer 1" and "Layer 3"
- **WHEN** the user adds a layer
- **THEN** the new layer is named "Layer 2", the lowest unused positive layer number
- **AND** it starts visible, unlocked and selected

### Requirement: Select a layer independently of visibility
The editor SHALL allow one note layer to be selected at a time. Selecting a layer SHALL leave its visibility, stacking order and the current view unchanged.

#### Scenario: Select a lower layer
- **GIVEN** marks on two visible layers overlap and the upper layer is selected
- **WHEN** the user selects the lower layer
- **THEN** the panel identifies the lower layer as selected
- **AND** the upper mark still appears in front at the same position and zoom

#### Scenario: Select a hidden layer
- **WHEN** the user selects a hidden note layer by name
- **THEN** the panel identifies it as both selected and hidden
- **AND** the layer remains unavailable for editing until shown

### Requirement: Toggle note layers without losing content
The editor SHALL let users hide or show each note layer independently. Hiding a layer SHALL preserve its contents, lock, position in the stack and selection state. A hidden layer SHALL never receive content edits or cause them to be redirected to a different layer. Its layer controls SHALL remain available under the same rules as for a visible layer.

#### Scenario: Hide and restore one of two overlapping layers
- **GIVEN** two visible layers contain overlapping marks
- **WHEN** the user hides the upper layer
- **THEN** the lower mark is revealed and the view stays in place
- **AND** showing the upper layer restores its mark above the lower one at its original page coordinates

#### Scenario: Hide the selected layer
- **GIVEN** two visible note layers and one is selected
- **WHEN** the user hides the selected layer
- **THEN** that layer remains selected and is indicated as hidden with no available edit target
- **AND** the other layer stays visible and unselected

#### Scenario: Restore a layer after navigating
- **GIVEN** a mark on a hidden layer shares page coordinates with a mark on a visible layer
- **WHEN** the user pans, zooms and shows the hidden layer
- **THEN** the two marks still coincide in the current view
- **AND** the layer selection and stacking order are unchanged

#### Scenario: Organise a hidden layer
- **GIVEN** a hidden layer named "Draft" and a different selected layer
- **WHEN** the user renames "Draft" to "Findings", moves it above the selection and locks it
- **THEN** "Findings" remains hidden and locked in its new position
- **AND** the selected layer and the view stay unchanged

### Requirement: Manage a layer from its own row
Each note layer SHALL have a labelled actions menu operable by keyboard, pointer and touch. The menu SHALL target that row independently of selection. Visibility SHALL remain directly accessible. The background SHALL have neither a menu nor a drag handle.

#### Scenario: Inspect another layer's actions
- **GIVEN** "Working notes" is selected
- **WHEN** the user opens the menu for "Reference" with the keyboard
- **THEN** the menu offers Rename, Move up, Move down, Lock or Unlock, and Delete with unavailable actions disabled
- **AND** pressing Escape closes it and returns focus to the "Reference" menu button without changing selection

#### Scenario: Use the panel on a narrow screen
- **WHEN** the user opens a layer's actions on a 320 CSS pixel wide screen
- **THEN** the user can reach each command and dismiss the menu without dragging or horizontal page scrolling
- **AND** the read-only background remains outside the available actions

### Requirement: Rename note layers inline
Users SHALL be able to rename a note layer inline, commit with Enter or Save and cancel with Escape or Cancel. The editor SHALL trim surrounding whitespace and reject blank names and names matching another layer, including the background, ignoring case. A rename SHALL preserve the layer's identity, contents, order, visibility, lock, selection and the current view.

#### Scenario: Commit a new name
- **WHEN** the user renames "Layer 1" to "  Test observations  " and presses Enter
- **THEN** the row and its labelled controls use "Test observations" and no new layer appears

#### Scenario: Resolve an invalid name
- **GIVEN** another layer is named "Notes"
- **WHEN** the user tries to save whitespace alone, " notes " or "Background"
- **THEN** the original name stays in use and the inline editor exposes a validation message
- **AND** the user can correct the name and save it without reopening the editor

#### Scenario: Cancel a draft
- **WHEN** the user changes the name in the field and presses Escape
- **THEN** the original name is retained and focus returns to the row's actions button

### Requirement: Reorder note layers
Users SHALL be able to drag a note layer by its handle to any position in the note stack. Move up and Move down SHALL move it one place towards the front or back respectively. The frontmost layer SHALL appear first in the panel and paint last. Both methods SHALL preserve selection, visibility, locks, contents, page coordinates, the view and the relative order of all other layers.

#### Scenario: Drag across several rows
- **GIVEN** the panel lists A, B, C and D above the background, with B selected
- **WHEN** the user drags D's handle to the gap above A and releases it
- **THEN** the order is D, A, B, C, followed by the background
- **AND** B stays selected and a visible mark on D covers an overlapping mark on A

#### Scenario: Move a layer using only the keyboard
- **GIVEN** A is directly above B and their visible marks overlap
- **WHEN** the user invokes Move down on A from its menu
- **THEN** B appears above A in the panel and its mark appears in front
- **AND** focus follows A's actions button and Move up on A restores the original order

#### Scenario: Respect stack boundaries
- **WHEN** the user inspects the frontmost and backmost note layers
- **THEN** Move up is disabled at the front and Move down is disabled at the back
- **AND** no drag can place a note layer beneath the background

#### Scenario: Abandon a drag
- **WHEN** a drag is cancelled, loses pointer capture before release or ends outside a valid drop location
- **THEN** the original order and selection remain intact and the drop indicator disappears

### Requirement: Lock note layer contents
Every note layer SHALL start unlocked. Locking SHALL prevent content edits and deletion. Locked layers SHALL still allow selection, visibility changes, renaming, reordering and unlocking. Only a selected, visible, unlocked note layer SHALL be eligible for content edits. The panel SHALL communicate hidden and locked states independently, including to screen readers.

#### Scenario: Protect a visible reference
- **GIVEN** "Reference" is selected and another visible layer is unlocked
- **WHEN** the user locks "Reference"
- **THEN** it remains visible and selected, its notes still contribute to Fit, and Delete is disabled
- **AND** the editor reports the lock and offers no edit target on any layer

#### Scenario: Organise a locked layer
- **GIVEN** "Reference" is locked
- **WHEN** the user selects it, renames it to "Source", reorders it and hides it
- **THEN** "Source" remains selected and is identified as both hidden and locked
- **AND** showing it restores its contents in the new order with the lock intact

#### Scenario: Unlock while hidden
- **WHEN** the user unlocks a selected hidden layer
- **THEN** it remains hidden and unavailable for content edits
- **AND** showing it makes it the edit target again

### Requirement: Confirm deletion of note layers
The editor SHALL disable Delete for locked layers and the last note layer. Every other deletion SHALL require explicit confirmation naming the layer, including empty or hidden layers. The dialog SHALL explain how to recover the layer during the session. Confirming SHALL remove only that layer and its contents, preserving the view and the remaining stack. If the selected layer is removed, selection SHALL move to the layer immediately below, or immediately above when there is none below.

#### Scenario: Cancel deletion of an empty layer
- **WHEN** the user chooses Delete on an empty, unlocked layer with another note layer present
- **THEN** the dialog names the layer and focuses Cancel before any change occurs
- **AND** Cancel or Escape leaves the page and selection intact and returns focus to the initiating button

#### Scenario: Delete a selected middle layer
- **GIVEN** the panel lists A, B and C, with B selected and C hidden and locked
- **WHEN** the user confirms deletion of B
- **THEN** A and C remain in order and C receives selection and keyboard focus
- **AND** C stays hidden and locked, with no fallback edit target

#### Scenario: Delete the lowest note layer
- **GIVEN** the panel lists A, B and C above the background, with C selected
- **WHEN** the user confirms deletion of C
- **THEN** B receives selection and keyboard focus and the background stays fixed

#### Scenario: Delete an unselected hidden layer
- **GIVEN** "Notes" is selected and "Findings" is hidden, unlocked and contains marks
- **WHEN** the user chooses Delete on "Findings" and confirms the dialog naming "Findings"
- **THEN** "Findings" and its marks are removed and "Notes" remains selected

#### Scenario: Preserve the final note layer
- **WHEN** only one note layer remains, even if it is empty or hidden
- **THEN** its Delete command is disabled and the user can still add another layer

#### Scenario: Explain recovery
- **WHEN** the user opens Delete for Findings
- **THEN** the dialog explains that all notes on Findings will be removed and that Undo can restore them during this session
- **AND** confirming and then choosing Undo restores the layer with all of its notes

### Requirement: Confirm removals requested by history
Undoing an addition and redoing a deletion SHALL apply the same named confirmation, lock, last-layer, selection and focus rules as direct removal. Cancelling or declining an invalid removal SHALL leave the history step available. Confirmation SHALL apply only to the named layer and the requested history step.

#### Scenario: Cancel removal during Undo
- **GIVEN** a layer has just been added
- **WHEN** the user invokes Undo and presses Escape in the confirmation
- **THEN** the layer and its selection remain, focus returns to the initiating control and the same Undo is available
- **AND** confirming a retry removes the layer exactly once and makes the addition available for Redo

#### Scenario: Protect a restored layer
- **GIVEN** the user undoes the deletion of Findings and locks the restored layer
- **WHEN** the user invokes Redo
- **THEN** the editor explains the lock and neither deletes Findings nor advances history
- **AND** after unlocking and retrying, the dialog names Findings and focuses Cancel

#### Scenario: Reject an obsolete confirmation
- **WHEN** the requested removal is no longer the next history step or the layer has become locked, absent or the final layer before confirmation
- **THEN** confirming cannot delete a layer, change selection or consume a history entry

### Requirement: Select an authored destination on repository pages
On a repository page the editor SHALL start without a writing target until the current engineer explicitly creates or selects their own layer with a known audience. An engineer SHALL be able to choose Shared or Only me when creating a layer. The author and audience SHALL be fixed for that layer and inherited by all its items. Personal pages SHALL retain their existing layer creation rules.

#### Scenario: Begin with no observations
- **WHEN** Sam opens a published report with no layers visible to Sam
- **THEN** the report remains readable with no automatic Shared layer and no input can create a mark before a destination is chosen
- **AND** creating a Shared layer selects it and makes Sam's authorship and audience apparent

#### Scenario: Change the destination of the next mark
- **WHEN** Sam finishes a Shared circle and explicitly selects an Only me layer before writing a hypothesis
- **THEN** the circle remains Shared and only the hypothesis belongs to the Only me layer
- **AND** changing tools, renaming a layer or switching revisions cannot republish either item

### Requirement: Restrict repository mutations to owned targets
Only an engineer's own visible, unlocked repository layer SHALL accept ink, text, selection edits, movement, erasure or attachment changes. Only its author SHALL rename or remove it. Removal SHALL require explicit confirmation and SHALL never switch writing to a colleague's layer. Name uniqueness SHALL be checked within the author's layers on that page so private names cannot affect another author.

#### Scenario: Review a colleague's mark
- **WHEN** Mei inspects Sam's Shared circle and attempts to edit, erase, reattach, rename or remove it by any input method
- **THEN** the editor prevents the operation and Mei can annotate the same location on a layer of Mei's own

#### Scenario: Choose an independent layer name
- **GIVEN** Sam has a private layer called Findings
- **WHEN** Mei creates Findings on the same page
- **THEN** creation works exactly as if Sam's private layer were absent
- **AND** if both engineers also use the same Shared name the panel distinguishes the authors

### Requirement: Keep repository layer presentation personal
Showing, hiding, rearranging or locking layers in a repository view SHALL affect only that reader's presentation and input. Such actions SHALL never change server authorship, audience, annotation order within a layer or another reader's view. Hidden or locked targets SHALL explain why editing is unavailable without redirecting the next action to a different audience.

#### Scenario: Hide and show a colleague's findings
- **WHEN** Mei hides Sam's Shared layer, moves it in the displayed stack and shows it again
- **THEN** its original marks reappear at the same coordinates, Sam's view is unchanged and Mei gains no editing rights

#### Scenario: Lock the selected private layer
- **WHEN** Sam locks the selected Only me layer and attempts to draw
- **THEN** no mark is added to that or any other layer and unlocking it preserves its audience
