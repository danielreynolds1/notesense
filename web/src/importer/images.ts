import {
  jpegSize,
  pngSize,
  validPngChunks,
  totalPixels,
  withinImageLimits,
  maxImageBytes,
} from "../model/illustration";
import type { Illustration } from "../model/background";
import type { Content } from "./content";

function embedded(source: string) {
  const header = /^data:image\/(png|jpeg);base64,/i.exec(source);
  if (!header) return null;
  const payload = source.slice(header[0].length);
  if (!payload || payload.length % 4 || /[^A-Za-z0-9+/=]/.test(payload)) return null;
  let decoded: string;
  try {
    decoded = atob(payload);
  } catch {
    return null;
  }
  if (btoa(decoded) !== payload) return null;
  const bytes = Uint8Array.from(decoded, (c) => c.charCodeAt(0));
  const type = header[1]?.toLowerCase() === "png" ? "image/png" : "image/jpeg";
  const size = type === "image/png" ? pngSize(bytes) : jpegSize(bytes);
  if (!size || !withinImageLimits(size)) return null;
  // Some browser decoders accept a damaged PNG if it still yields pixels.
  if (type === "image/png" && !validPngChunks(bytes)) return null;
  return { size, bytes, type };
}

export async function resolveImages(content: Content): Promise<Illustration[]> {
  const assets: Illustration[] = [];
  let remaining = totalPixels;
  for (const [index, { node, source }] of content.images.entries()) {
    const input = embedded(source);
    const missing = (reason: string) =>
      content.warn("Image " + (index + 1) + ": " + reason + " A placeholder reserves its space.");
    if (!input) {
      missing("Expected an embedded, static Base64 PNG or JPEG within the size limit.");
      continue;
    }
    const { width, height } = input.size;
    if (width * height > remaining) {
      missing("The document exceeds 32 million image pixels.");
      continue;
    }
    remaining -= width * height;
    try {
      const bitmap = await createImageBitmap(new Blob([input.bytes], { type: input.type }));
      try {
        if (bitmap.width !== width || bitmap.height !== height) throw new Error();
        const canvas = new OffscreenCanvas(width, height);
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error();
        ctx.drawImage(bitmap, 0, 0);
        const blob = await canvas.convertToBlob({ type: "image/png" });
        if (blob.size > maxImageBytes) throw new Error();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (!pngSize(bytes)) throw new Error();
        node.illustration = { id: "image-" + index, bytes, width, height };
        assets.push(node.illustration);
      } finally {
        bitmap.close();
      }
    } catch {
      missing("The diagram could not be decoded.");
    }
  }
  // Untrusted image URLs end here. Renderers only see local asset IDs.
  content.images.length = 0;
  return assets;
}

export function imageSize(node: import("./content").Block, available: number) {
  const { width: hint, height: declared } = node.style;
  const image = node.illustration;
  const requested = hint && ("px" in hint ? hint.px : (available * hint.percent) / 100);
  const width =
    requested ?? (image ? (declared ? (image.width * declared) / image.height : image.width) : 160);
  const height = declared ?? (image ? (image.height * width) / image.width : 96);
  const scale = Math.min(1, available / width);
  return { width: width * scale, height: height * scale };
}
