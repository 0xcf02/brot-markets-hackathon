/**
 * Purpose: the win card's fonts on the server (the link preview, 2026-11-16): the TrueType files in app/assets/og
 *          (Barlow Condensed 700, Inter 400 to 700, Pixelify Sans 600; SOURCES.md there), handed to next/og, and each
 *          file's advance widths and ascent read from its own tables (head, hhea, hmtx, cmap), so the card's layout
 *          (card-layout.ts) measures text on the server as the canvas does in the browser, and a line of text sits on
 *          the baseline the layout chose. Kerning is not applied: a pixel or two on a long line at most. Server only.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen's link preview, 2026-11-16)
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Font, Measure } from "./card-layout";

export type Metrics = { upm: number; ascent: number; descent: number; advance: (code: number) => number };

/** The glyph of a code point from a Unicode cmap subtable: format 12 (any plane) or 4 (the BMP); 0 when absent. */
function glyphs(view: DataView, cmap: number): (code: number) => number {
  let f4 = -1;
  let f12 = -1;
  for (let i = 0; i < view.getUint16(cmap + 2); i++) {
    const [platform, encoding] = [view.getUint16(cmap + 4 + i * 8), view.getUint16(cmap + 6 + i * 8)];
    const at = cmap + view.getUint32(cmap + 8 + i * 8);
    if (!(platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10)))) continue;
    if (view.getUint16(at) === 12) f12 = at;
    else if (view.getUint16(at) === 4) f4 = at;
  }
  if (f12 >= 0)
    return (code) => {
      for (let g = 0; g < view.getUint32(f12 + 12); g++) {
        const b = f12 + 16 + g * 12;
        if (code >= view.getUint32(b) && code <= view.getUint32(b + 4))
          return view.getUint32(b + 8) + code - view.getUint32(b);
      }
      return 0;
    };
  if (f4 < 0) return () => 0;
  const seg2 = view.getUint16(f4 + 6);
  const [ends, starts] = [f4 + 14, f4 + 16 + seg2];
  const [deltas, offsets] = [starts + seg2, starts + 2 * seg2];
  return (code) => {
    for (let i = 0; i < seg2 && code <= 0xffff; i += 2) {
      if (code > view.getUint16(ends + i)) continue;
      const start = view.getUint16(starts + i);
      if (code < start) return 0;
      const [delta, range] = [view.getInt16(deltas + i), view.getUint16(offsets + i)];
      if (range === 0) return (code + delta) & 0xffff;
      const g = view.getUint16(offsets + i + range + (code - start) * 2);
      return g === 0 ? 0 : (g + delta) & 0xffff;
    }
    return 0;
  };
}

/** A TrueType file's units per em, ascent, descent and advance width by code point, from its own tables. */
export function metricsOf(data: Uint8Array): Metrics {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < view.getUint16(4); i++) {
    const at = 12 + i * 16;
    tables.set(String.fromCharCode(...data.subarray(at, at + 4)), view.getUint32(at + 8));
  }
  const table = (tag: string) => {
    const at = tables.get(tag);
    if (at === undefined) throw new Error(`a card font has no ${tag} table`);
    return at;
  };
  const [head, hhea, hmtx] = [table("head"), table("hhea"), table("hmtx")];
  const longs = view.getUint16(hhea + 34);
  const glyphOf = glyphs(view, table("cmap"));
  return {
    upm: view.getUint16(head + 18),
    ascent: view.getInt16(hhea + 4),
    descent: view.getInt16(hhea + 6),
    advance: (code) => view.getUint16(hmtx + 4 * Math.min(glyphOf(code), longs - 1)),
  };
}

const FILES: { font: Font; weight: number; file: string }[] = [
  { font: "display", weight: 700, file: "BarlowCondensed-700.ttf" },
  ...[400, 500, 600, 700].map((weight) => ({ font: "body" as const, weight, file: `Inter-${weight}.ttf` })),
  { font: "pixel", weight: 600, file: "PixelifySans-600.ttf" },
];

/** The family names next/og knows each font by. */
export const FAMILY: Record<Font, string> = { display: "Barlow Condensed", body: "Inter", pixel: "Pixelify Sans" };

export type CardFonts = {
  /** For next/og's `fonts`. */
  og: { name: string; data: Buffer; weight: 400 | 500 | 600 | 700; style: "normal" }[];
  measure: Measure;
  /** Where a line's box starts above its baseline, and its height, so the text sits on the layout's baseline. */
  box: (font: Font, weight: number, size: number) => { above: number; height: number };
};

let loaded: CardFonts | null = null;

/** The card's fonts, read once from `dir` (the app's assets/og when the server runs from the app's folder). */
export function cardFonts(dir = join(process.cwd(), "assets", "og")): CardFonts {
  if (loaded) return loaded;
  const files = FILES.map((f) => ({ ...f, data: readFileSync(join(dir, f.file)) }));
  const metrics = files.map((f) => ({ ...f, m: metricsOf(f.data) }));
  const pick = (font: Font, weight: number) =>
    metrics
      .filter((f) => f.font === font)
      .reduce((a, b) => (Math.abs(b.weight - weight) < Math.abs(a.weight - weight) ? b : a));
  loaded = {
    og: files.map((f) => ({ name: FAMILY[f.font], data: f.data, weight: f.weight as 400, style: "normal" as const })),
    measure: (text, size, font, weight) => {
      const { m } = pick(font, weight);
      let units = 0;
      for (const ch of text) units += m.advance(ch.codePointAt(0)!);
      return (units * size) / m.upm;
    },
    box: (font, weight, size) => {
      const { m } = pick(font, weight);
      return { above: (m.ascent * size) / m.upm, height: ((m.ascent - m.descent) * size) / m.upm };
    },
  };
  return loaded;
}
