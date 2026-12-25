import type { Dispatch } from "react";
import type { EditorAction } from "../editor/reducer";
import type { Tools } from "../editor/tools";
import type { NoteItem } from "../model/page";
import { ActionButton } from "./ActionButton";
import { Icon } from "./Icon";
import { newId } from "./newId";

type Props = {
  layerId: string;
  items: readonly NoteItem[];
  tools: Tools;
  onAction: Dispatch<EditorAction>;
};

export function SelectionControls({ layerId, items, tools, onAction }: Props) {
  const box = items.length === 1 && items[0]?.kind === "text" ? items[0] : null;
  return (
    <div className="flex items-center gap-1 icon-nav:gap-0">
      {tools.selected === "select" &&
        (["rectangle", "lasso"] as const).map((shape) => (
          <ActionButton
            key={shape}
            variant="tool"
            label={shape === "rectangle" ? "Rectangle" : "Lasso"}
            aria-pressed={shape === tools.shape}
            onClick={() => onAction({ type: "tool/shape", shape })}
          >
            <Icon name={shape} />
            <span className="hidden @min-[370px]:inline">
              {shape === "rectangle" ? "Rectangle" : "Lasso"}
            </span>
          </ActionButton>
        ))}
      <span
        aria-live="polite"
        aria-atomic="true"
        className="px-1 text-xs font-medium whitespace-nowrap text-muted"
      >
        {items.length}{" "}
        <span className={items.length ? "icon-nav:sr-only" : undefined}>selected</span>
      </span>
      {box && (
        <ActionButton
          variant="icon"
          label="Edit"
          onClick={() => onAction({ type: "text/start", id: newId(), layerId, itemId: box.id })}
        >
          <Icon name="rename" />
        </ActionButton>
      )}
      {items.length > 0 && (
        <ActionButton
          variant="icon"
          label="Delete selection"
          onClick={() => onAction({ type: "selection/delete" })}
        >
          <Icon name="trash" />
        </ActionButton>
      )}
    </div>
  );
}
