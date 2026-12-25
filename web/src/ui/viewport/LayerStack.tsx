import type { ReactNode } from "react";
import type { ProjectedItem } from "../../editor/selectors";
import type { NoteItem } from "../../model/page";

export type RenderItem = (item: NoteItem) => ReactNode;

type LayerStackProps = {
  items: readonly ProjectedItem[];
  renderItem: RenderItem | undefined;
};

export function LayerStack({ items, renderItem }: LayerStackProps) {
  return items.map(({ layerId, item, position, size }) => (
    <div
      key={`${layerId}:${item.id}`}
      style={{ position: "absolute", left: position.x, top: position.y, ...size }}
    >
      {renderItem?.(item)}
    </div>
  ));
}
