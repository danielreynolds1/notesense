import type { Size } from "./geometry";

export const imagePixels = 16_000_000;
export const totalPixels = 32_000_000;
export const maxImageBytes = 65 * 1024 * 1024;

// Check the stored PNG chunks before granting edit access. A damaged IDAT
// can leave dimensions intact but fail only when scrolled into view.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let i = 0; i < 8; i++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0);
  return value;
});

export function validPngChunks(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let start = 8;
  while (start + 12 <= bytes.length) {
    const end = start + 8 + view.getUint32(start);
    if (end + 4 > bytes.length) return false;
    let crc = 0xffffffff;
    for (let i = start + 4; i < end; i++) crc = crcTable[(crc ^ bytes[i]!) & 255]! ^ (crc >>> 8);
    if (~crc >>> 0 !== view.getUint32(end)) return false;
    start = end + 4;
  }
  return start === bytes.length;
}

// Read dimensions before allocating pixels. All supplied images are decoded
// separately and only the resulting static PNG rendition is retained.
export function pngSize(bytes: Uint8Array): Size | null {
  if (bytes.length < 45 || ![137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => v === bytes[i]))
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
  let data = false;
  for (let i = 33; i + 12 <= bytes.length;) {
    const length = view.getUint32(i);
    const type = view.getUint32(i + 4);
    // acTL, fcTL and fdAT identify animated PNGs.
    if (type === 0x6163544c || type === 0x6663544c || type === 0x66644154 || type === 0x49484452)
      return null;
    if (type === 0x49444154) data = true;
    i += length + 12;
    if (type === 0x49454e44)
      return data && !length && i === bytes.length
        ? { width: view.getUint32(16), height: view.getUint32(20) }
        : null;
  }
  return null;
}

export function jpegSize(bytes: Uint8Array): Size | null {
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
    return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: Size | null = null;
  for (let i = 2; i + 4 <= bytes.length;) {
    if (bytes[i++] !== 255) return null;
    while (bytes[i] === 255) i++;
    const marker = bytes[i++];
    if (marker === undefined || i + 2 > bytes.length) return null;
    const length = view.getUint16(i);
    if (length < 2 || i + length > bytes.length) return null;
    if (marker === 0xda) return size;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (length < 8 || size) return null;
      size = { height: view.getUint16(i + 3), width: view.getUint16(i + 5) };
    }
    // Reject multi-picture files.
    if (marker === 0xe2 && length >= 6 && view.getUint32(i + 2) === 0x4d504600) return null;
    i += length;
  }
  return null;
}

export function withinImageLimits({ width, height }: Size) {
  return (
    width > 0 && height > 0 && width <= 16384 && height <= 16384 && width * height <= imagePixels
  );
}
