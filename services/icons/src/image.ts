/**
 * Purpose: what an icon is, by its own bytes (Sprint 43 §7.2, item 3, "Raster only"): PNG, JPEG, GIF or WebP by the
 *          magic number, with the width and height read from the image's own header (PNG's IHDR, GIF's logical screen,
 *          JPEG's first SOF frame, WebP's VP8, VP8L or VP8X header), each from 1 to 2,048 pixels, so a small file that
 *          decodes into a huge bitmap is refused (at most 16 MiB decoded). The plan said 1,024; measured on 2026-11-09,
 *          WIF's own picture is 1,125 by 1,117 and another of eight sampled tokens 1,011 by 1,024, so 2,048 it is. An
 *          animated picture's frames together may not pass that one square either (frames.ts; the security review, L5).
 *          SVG, HTML and anything else is null: no icon. Nothing is decoded beyond the headers. Pure.
 * Version: 0.2.0 (the security review: the frames counted; 0.1.0, the sniffer)
 * Sprint:  43 (the token beside its ticker)
 */
import { frameCount } from "./frames";

export const MAX_SIDE = 2_048;
/** The most pixels a picture may decode to, all its frames together: one 2,048 square (16 MiB as RGBA). */
export const MAX_PIXELS = MAX_SIDE * MAX_SIDE;
export type ImageType = "image/png" | "image/jpeg" | "image/gif" | "image/webp";
export type Sniffed = { type: ImageType; width: number; height: number };

const starts = (b: Uint8Array, at: number, sig: readonly number[]) =>
  b.length >= at + sig.length && sig.every((byte, i) => b[at + i] === byte);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));
const be16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const le16 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const le24 = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);
const be32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);

function png(b: Uint8Array): [number, number] | null {
  if (b.length < 24 || !starts(b, 12, ascii("IHDR"))) return null;
  return [be32(b, 16), be32(b, 20)];
}

const gif = (b: Uint8Array): [number, number] | null => (b.length < 10 ? null : [le16(b, 6), le16(b, 8)]);

/** The first start-of-frame's size, walking the markers; null at the scan or the end without one. */
function jpeg(b: Uint8Array): [number, number] | null {
  let at = 2;
  while (at + 3 < b.length) {
    if (b[at] !== 0xff) return null;
    const marker = b[at + 1];
    if (marker === 0xff) {
      at += 1; // fill byte
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2; // no length
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) return null; // end, or the scan without a frame header
    const length = be16(b, at + 2);
    if (length < 2) return null;
    const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (sof) return at + 9 <= b.length ? [be16(b, at + 7), be16(b, at + 5)] : null;
    at += 2 + length;
  }
  return null;
}

function webp(b: Uint8Array): [number, number] | null {
  if (b.length < 30) return null;
  if (starts(b, 12, ascii("VP8 "))) {
    if (!starts(b, 23, [0x9d, 0x01, 0x2a])) return null;
    return [le16(b, 26) & 0x3fff, le16(b, 28) & 0x3fff];
  }
  if (starts(b, 12, ascii("VP8L"))) {
    if (b[20] !== 0x2f) return null;
    const bits = b[21] | (b[22] << 8) | (b[23] << 16) | ((b[24] << 24) >>> 0);
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (starts(b, 12, ascii("VP8X"))) return [le24(b, 24) + 1, le24(b, 27) + 1];
  return null;
}

/** The image `bytes` hold, or null when they are not an allowed raster image of an allowed size. */
export function sniffImage(bytes: Uint8Array): Sniffed | null {
  let type: ImageType;
  let size: [number, number] | null;
  if (starts(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) [type, size] = ["image/png", png(bytes)];
  else if (starts(bytes, 0, [0xff, 0xd8, 0xff])) [type, size] = ["image/jpeg", jpeg(bytes)];
  else if (starts(bytes, 0, ascii("GIF87a")) || starts(bytes, 0, ascii("GIF89a")))
    [type, size] = ["image/gif", gif(bytes)];
  else if (starts(bytes, 0, ascii("RIFF")) && starts(bytes, 8, ascii("WEBP")))
    [type, size] = ["image/webp", webp(bytes)];
  else return null;
  if (size === null) return null;
  const [width, height] = size;
  const fits = (side: number) => Number.isInteger(side) && side >= 1 && side <= MAX_SIDE;
  if (!fits(width) || !fits(height)) return null;
  // All frames together decode to no more than one 2,048-pixel square (the security review, L5).
  return frameCount(bytes, type) * width * height <= MAX_PIXELS ? { type, width, height } : null;
}
