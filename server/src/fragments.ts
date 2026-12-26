import type { StoredItem } from "../../web/src/storage/document";
import type { TextDocument } from "../../web/src/model/text";
import type { Hit } from "../../web/src/sync/protocol";

export type Fragment = {
  field: Hit["field"];
  source: string;
  part: number;
  text: string;
};

export function titleFragment(title: string): Fragment {
  return { field: "title", source: "", part: 0, text: title };
}

export function noteFragments(layer: string, item: StoredItem): Fragment[] {
  if (item.kind !== "text") return [];
  const result: Fragment[] = [];
  const source = JSON.stringify([layer, item.id]);
  function blocks(children: TextDocument["content"]) {
    for (const block of children) {
      if (block.type === "ordered_list" || block.type === "bullet_list") {
        for (const entry of block.content) blocks(entry.content);
        continue;
      }
      let line = "";
      const finish = () => {
        if (line.trim()) result.push({ field: "note", source, part: result.length, text: line });
        line = "";
      };
      for (const span of block.content ?? []) {
        if (span.type === "text") line += span.text;
        else finish();
      }
      finish();
    }
  }
  blocks(item.doc.content);
  return result;
}

export function worksheetFragments(edition: string, blocks: readonly string[]): Fragment[] {
  return blocks.map((text, part) => ({ field: "worksheet", source: edition, part, text }));
}
