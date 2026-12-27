# Spec Delta

## ADDED Requirements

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
