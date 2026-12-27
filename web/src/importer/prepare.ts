import type { Source } from "../model/background";
import { resolveImages } from "./images";
import { passiveContent } from "./passive";

export async function prepareContent(source: Source) {
  const content = passiveContent(source);
  const assets = await resolveImages(content);
  return { content, assets };
}
