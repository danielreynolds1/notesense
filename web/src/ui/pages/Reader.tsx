import type { LayerRowData } from "../../editor/selectors";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import { BackgroundRow, layerStatus } from "../layers/LayerRow";

export function ReaderBar({
  copy,
  conflict,
  recovery,
}: {
  copy: () => void;
  conflict: boolean;
  recovery: string | undefined;
}) {
  if (recovery)
    return (
      <p
        role="alert"
        className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-950 [grid-area:tools] stacked:text-xs"
      >
        <strong>Read-only recovery.</strong> {recovery} See Pages for recovery options.
      </p>
    );
  return (
    <div className="flex items-center justify-between gap-3 border-b border-line bg-panel px-6 py-2 text-sm text-readout [grid-area:tools] stacked:px-3 stacked:text-xs">
      <p>
        {conflict
          ? "Editing rights changed. Your unsaved edits are still in this tab."
          : "Another tab is editing this page. You can pan and zoom here."}
      </p>
      <ActionButton variant="primary" onClick={copy}>
        {conflict ? "Keep edits as a copy" : "Edit a copy"}
      </ActionButton>
    </div>
  );
}

export function ReaderLayers({ rows }: { rows: readonly LayerRowData[] }) {
  return (
    <aside
      aria-label="Layers"
      className="min-h-0 w-[clamp(280px,22vw,310px)] overflow-y-auto border-l border-line bg-panel p-4 [grid-area:layers] stacked:w-full stacked:border-t stacked:border-l-0"
    >
      <h2 className="mb-3 font-semibold">Layers</h2>
      <ol>
        {rows.map((row) => (
          <li key={row.id} className="flex items-center gap-3 rounded-lg px-2 py-3 text-readout">
            <Icon name={row.visible ? "eye" : "eyeOff"} className="size-5 text-muted" />
            <span className="min-w-0 wrap-anywhere">
              {row.name}
              <span className="block text-xs text-muted">{layerStatus(row)}</span>
            </span>
          </li>
        ))}
        <BackgroundRow />
      </ol>
    </aside>
  );
}
