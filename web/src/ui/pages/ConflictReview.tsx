import type { Report } from "../../repository/report";
import { union } from "../../model/geometry";
import { fit, createViewport } from "../../model/viewport";
import type { NoteLayer } from "../../model/page";
import { projectLayer } from "../../editor/selectors";
import { readDocument } from "../../storage/textSchema";
import { LayerStack } from "../viewport/LayerStack";
import { ActionButton } from "../ActionButton";

function preview(layer: NoteLayer | undefined) {
  if (!layer) return <p>No layer</p>;
  const view = fit(
    createViewport({ width: 232, height: 132 }),
    union(layer.items.map((i) => i.bounds)),
  );
  return (
    <>
      <p className="font-semibold">
        {layer.name} · {layer.by?.audience === "shared" ? "Shared" : "Only me"}
      </p>
      <div
        className="relative h-[132px] w-[232px] max-w-full overflow-hidden rounded-lg border border-line bg-white"
        aria-hidden="true"
      >
        <LayerStack
          view={view}
          layers={[projectLayer(view, layer)]}
          draft={null}
          renderItem={undefined}
        />
      </div>
      <p>{layer.items.filter((i) => i.kind === "stroke").length} strokes</p>
      {layer.items.map((item) =>
        item.kind === "text" ? <p key={item.id}>{readDocument(item.doc).textContent}</p> : null,
      )}
    </>
  );
}
function modal(node: HTMLDialogElement | null) {
  if (!node) return;
  node.showModal();
  return () => node.close();
}
export function ConflictReview({
  review,
  failed,
  resolve,
  close,
}: {
  review: NonNullable<Report["review"]>;
  failed: boolean;
  resolve: (apply: boolean) => void;
  close: () => void;
}) {
  return (
    <dialog
      aria-label="Review unsaved edits"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto max-h-[90dvh] w-[min(38rem,95vw)] overflow-auto rounded-xl bg-white p-5 whitespace-normal text-ink shadow-xl backdrop:bg-ink/35"
    >
      <h2 className="text-lg font-semibold">
        {failed ? "Save failed" : "This layer changed in another session"}
      </h2>
      <p className="mt-2">
        {review.canApply
          ? "Reapply your edits to the latest version, or discard your pending changes to this layer."
          : "This edit cannot be applied. Inspect your work before discarding it."}
      </p>
      <div className="my-4 grid grid-cols-1 gap-4 wrap-anywhere sm:grid-cols-2">
        <section>
          <h3 className="mb-2 font-semibold text-muted">Current repository version</h3>
          {preview(review.current)}
        </section>
        <section>
          <h3 className="mb-2 font-semibold text-muted">Your pending version</h3>
          {preview(review.candidate)}
        </section>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <ActionButton variant="text" onClick={close}>
          Cancel
        </ActionButton>
        <ActionButton variant="danger" onClick={() => resolve(false)}>
          Discard pending edits
        </ActionButton>
        {review.canApply && (
          <ActionButton variant="primary" onClick={() => resolve(true)}>
            Reapply my edits
          </ActionButton>
        )}
      </div>
    </dialog>
  );
}
