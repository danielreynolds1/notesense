import type { Source } from "../model/background";
import type { ImportReply } from "./client";
import { layout } from "./layout";
import { prepareContent } from "./prepare";

async function prepare(source: Source): Promise<ImportReply> {
  try {
    const { content, assets } = await prepareContent(source);
    const approved = layout(content);
    const title = content.title || source.name.replace(/\.[^.]*$/, "").trim() || "Untitled page";
    const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
    return {
      preview: {
        title,
        revision: { id, source, warnings: content.warnings, layout: approved, assets },
      },
    };
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Could not prepare the document." };
  }
}

self.onmessage = async (event: MessageEvent<Source>) => {
  const reply = await prepare(event.data);
  self.postMessage(reply);
};
