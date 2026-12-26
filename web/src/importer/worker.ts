import type { Source } from "../model/background";
import { validateRevision } from "../storage/background";
import { DocumentError } from "../storage/validation";
import type { ImportReply } from "./client";
import { layout } from "./layout";
import { prepareContent } from "./prepare";

async function prepare(source: Source): Promise<ImportReply> {
  try {
    const { content, assets } = await prepareContent(source);
    const approved = layout(content);
    const title = content.title || source.name.replace(/\.[^.]*$/, "").trim() || "Untitled page";
    const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
    const revision = { id, source, warnings: content.warnings, layout: approved, assets };
    // Never offer a preview that cannot round-trip through the page format.
    validateRevision(revision);
    return { preview: { title, revision } };
  } catch (error) {
    if (error instanceof DocumentError)
      return { error: "This layout cannot be saved. Simplify the document and try again." };
    return { error: error instanceof Error ? error.message : "Could not prepare the document." };
  }
}

self.onmessage = async (event: MessageEvent<Source>) => {
  const reply = await prepare(event.data);
  self.postMessage(reply);
};
