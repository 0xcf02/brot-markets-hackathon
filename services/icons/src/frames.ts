/**
 * Purpose: how many frames an icon holds (the Sprint 43 security review, L5): an animated GIF, PNG or WebP of 512 KiB
 *          can hold many full-size frames, decoding work for every visitor's browser. Counted from the container only:
 *          a GIF's image descriptors (walking its extension and image blocks), an APNG's `acTL` frame count before its
 *          first `IDAT`, a WebP's `ANMF` chunks. A JPEG, a still PNG or WebP is one frame. A container cut short counts
 *          what it holds so far. image.ts refuses a picture whose frames together pass one 2,048-pixel square. Pure.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker; the security review)
 */

const be32 = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + ((b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]);
const le32 = (b: Uint8Array, at: number) => (b[at] | (b[at + 1] << 8) | (b[at + 2] << 16)) + ((b[at + 3] << 24) >>> 0);
const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** Skips a GIF's data sub-blocks from `at` (each a length byte, then that many bytes, ending with 0). */
function subBlocks(b: Uint8Array, at: number): number {
  while (at < b.length && b[at] !== 0) at += b[at] + 1;
  return at + 1;
}

function gifFrames(b: Uint8Array): number {
  let at = 13;
  if (b[10] & 0x80) at += 3 * 2 ** ((b[10] & 7) + 1); // the global colour table
  let frames = 0;
  while (at < b.length) {
    const block = b[at];
    if (block === 0x3b) break; // the trailer
    if (block === 0x21)
      at = subBlocks(b, at + 2); // an extension: introducer, label, sub-blocks
    else if (block === 0x2c) {
      frames += 1;
      const flags = b[at + 9];
      at += 10;
      if (flags & 0x80) at += 3 * 2 ** ((flags & 7) + 1); // a local colour table
      at = subBlocks(b, at + 1); // the LZW minimum code size, then the image data
    } else break;
  }
  return Math.max(frames, 1);
}

function pngFrames(b: Uint8Array): number {
  for (let at = 8; at + 8 <= b.length;) {
    const length = be32(b, at);
    const type = tag(b, at + 4);
    if (type === "acTL") return at + 12 <= b.length ? Math.max(be32(b, at + 8), 1) : 1;
    if (type === "IDAT" || type === "IEND") return 1;
    at += 12 + length;
  }
  return 1;
}

function webpFrames(b: Uint8Array): number {
  let frames = 0;
  for (let at = 12; at + 8 <= b.length;) {
    if (tag(b, at) === "ANMF") frames += 1;
    const size = le32(b, at + 4);
    at += 8 + size + (size % 2);
  }
  return Math.max(frames, 1);
}

/** The frames `bytes` of `type` hold: 1 for a still picture. */
export function frameCount(bytes: Uint8Array, type: string): number {
  if (type === "image/gif") return gifFrames(bytes);
  if (type === "image/png") return pngFrames(bytes);
  if (type === "image/webp") return webpFrames(bytes);
  return 1;
}
