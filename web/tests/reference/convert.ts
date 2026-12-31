import { formatOf, prepareDocument } from "../../src/importer/client";
import { printed, readable } from "../../src/importer/readable";

async function convert(name: string, input: string) {
  const source = {
    name,
    format: formatOf(name),
    bytes: Uint8Array.from(atob(input), (c) => c.charCodeAt(0)),
  };
  try {
    const { revision } = await prepareDocument(source, new AbortController().signal);
    const { layout, warnings } = revision;
    const images = [];
    for (const { width, height, bytes } of revision.assets) {
      const bitmap = await createImageBitmap(new Blob([new Uint8Array(bytes)]));
      try {
        const canvas = new OffscreenCanvas(width, height).getContext("2d")!;
        canvas.drawImage(bitmap, 0, 0);
        const pixels = canvas.getImageData(0, 0, width, height).data;
        const digest = await crypto.subtle.digest("SHA-256", pixels);
        let png = "";
        for (const b of bytes) png += String.fromCharCode(b);
        images.push({
          width,
          height,
          rgba: Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, "0")).join(""),
          png: btoa(png),
        });
      } finally {
        bitmap.close();
      }
    }
    return { layout, fragments: readable(source, printed(layout)), images, warnings };
  } catch (error) {
    return { error: (error as Error).message };
  }
}

Object.assign(window, { convert });
