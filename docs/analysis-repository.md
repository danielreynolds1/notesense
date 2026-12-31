# Shared engineering analyses

The [connected editor](../web/README.md#open-shared-analyses) uses [PostgreSQL and group grants](../backend/README.md) for shared reports. Browser-only pages remain local. Their hide and lock controls cannot restrict access to another person using that browser profile.

The [automated walkthrough](../backend/publication.md#worked-example) provisions the first report with no audience, grants access, then corrects it under the current report and grant versions. Use separate Entra application identities with `Reports.Publish` and `Grants.Manage`. A valid upload publishes automatically. A correction must identify the expected revision and grant version. Viewing or annotating requires an engineer sign-in.

## A bearing vibration review

Sam and Mei open the same page of **VIB-17**, a bearing vibration analysis. The read-only report contains a vibration graph, a measurement table and an image of the sensor setup. Sam circles a peak. Mei marks a row in the table. Each can see the other's observation and keep a separate working hypothesis private.

An **analysis** is the report to which groups receive access. A **page** holds a read-only background and the annotation layers above it. A **revision** corrects that background on the same page. The annotations belong to the page across revisions.

## Who can read and write

VIB-17 grants access to the **Dynamics** and **Test** groups in Microsoft Entra ID (Azure AD). A second analysis, **THM-04** (thermal survey), grants access only to **Test**. Membership of any one granted group is enough to find an analysis, read its pages and add annotations.

On VIB-17, Sam and Mei each have two layers. Sam's **Shared** layer contains the circle and Sam's **Only me** layer says “Check the sensor mount”. Mei's **Shared** layer marks the table row and Mei's **Only me** layer contains a calibration reminder.

| Engineer | Group | Finds | Reads on VIB-17 | Can edit or erase on VIB-17 |
| --- | --- | --- | --- | --- |
| Sam | Dynamics | VIB-17 | Report, circle, table mark, mount hypothesis | Circle and mount hypothesis |
| Mei | Test | VIB-17 and THM-04 | Report, circle, table mark, calibration reminder | Table mark and calibration reminder |
| Jo | Neither | Neither analysis | Nothing | Nothing |

- **Enter through either group.** Sam and Mei see the same background and Shared layers. Someone in both groups sees VIB-17 once. Membership never confers authorship of existing notes.
- **Follow a link without a grant.** Jo gets no title, preview or search hit. Knowing a page, revision, image, layer or item ID reveals no protected data and permits no write.
- **Lose the last matching grant.** Give Sam both memberships, then remove one. Sam retains access to VIB-17. Remove the other and all subsequent repository reads and writes fail, including a late save from an open page.

## Check the review workflow

Treat each case below as an independent check against VIB-17.

### Choosing a layer

- **Record an observation and a hypothesis.** Before drawing, Sam selects the Shared layer bearing Sam's name. All strokes of the circle inherit that audience. Before typing the hypothesis, Sam selects the Only me layer. The author and audience of the next mark are visible before input starts.
- **Hide a colleague's observations.** Mei hides Sam's circle to read the graph, then shows it again. The original marks return in place. Sam's view is unchanged. Showing, hiding and locking a layer never change its audience or author.

### Checking what leaves the repository

- **Read and copy a page containing a private hypothesis.** Mei receives the report and three annotation layers, even in a permitted copy or recovery view. Sam's private layer is absent from the response, including its name, ID, items and attachments. A direct request for that layer or one of its items also returns none of its data.
- **Keep a private note out of summaries.** Attach only Sam's hypothesis to a region omitted from a correction. Sam sees a missing-anchor warning while that layer is visible. For Mei, the hypothesis has no effect on search results, warning counts, layer counts or the bounds used by **Fit**.

### Protecting work across saves

The [Phase 7 sync brief](https://github.com/danielreynolds1/notesense/issues/5) starts with one owner working across devices. In a shared analysis each engineer sees only part of the page. A layer absent from one person's save carries no instruction to delete it. The repository checks current group access and derives authorship from the signed-in engineer on every change.

- **Protect another author's marks.** Mei can annotate the peak on Mei's own layer. The repository refuses attempts to edit, move, erase or reattach Sam's circle, delete Sam's layer or claim Sam's identity. Annotation rights alone grant no permission to alter a background or change group access.
- **Save independent observations.** Start both engineers from the same page. Save Sam's circle first, then Mei's table mark. Repeat in reverse order. After both saves succeed, a fresh browser shows each shared observation once with its original author. Sam's Undo in the original session, later deletion or restoration of Sam's work leaves Mei's shared and private notes intact.

### Checking a correction

**Revisit an earlier graph.** In revision 2 Sam attaches the circle and private hypothesis to `vibration-trace`. On returning to revision 1, which has the same anchor, Sam sees both items and Mei sees just the circle. Sam corrects the hypothesis and erases the circle in revision 1. Back in revision 2 the correction is visible only to Sam and the circle is gone for both engineers.

Each item keeps its own centre at the same horizontal and vertical fractions of the matching region. A circle 60% across the graph stays 60% across it when the time range changes. Its size stays fixed. NoteSense uses geometry alone and never interprets the underlying measurements. If a region disappears, the editor keeps the attachment and warns at the fallback position. The warning clears when the region returns.
