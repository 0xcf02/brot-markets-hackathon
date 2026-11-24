/**
 * Purpose: the parts of the win card (card-layout.ts), as the founder's redesign draws them (2026-11-13, "Share Card"):
 *          the light and dark palettes and each coin's tint, the drawing operations, the top row (the loaf, the
 *          wordmark, the devnet badge), the footer strip, the question box with its rotated "YES WON" stamp, Baked's
 *          pixel speech bubble, and the word wrap.
 * Version: 0.2.0 (the redesign: two themes, coin tints, the stamp, the bubble; 0.1.0, the first card)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import type { CardInput } from "./card-layout";

export type Font = "display" | "body" | "pixel";
export type Measure = (text: string, size: number, font: Font, weight: number) => number;
export type Theme = "dark" | "light";
type Text = {
  t: "text";
  x: number;
  y: number;
  text: string;
  size: number;
  font: Font;
  weight: number;
  color: string;
  align: "left" | "right" | "center";
  spacing: number;
};
type Box = { t: "rect"; x: number; y: number; w: number; h: number; r: number | number[]; fill?: string; stroke?: string; line?: number };
export type Op =
  | { t: "card"; w: number; h: number; theme: Theme; tint: readonly (readonly [number, string])[]; glow: readonly [number, number] }
  | { t: "border"; w: number; h: number; color: string }
  | Box
  | Text
  | { t: "image"; src: "loaf" | "art"; x: number; y: number; w: number; h: number }
  | { t: "rotate"; cx: number; cy: number; deg: number; ops: Op[] };

export const PALETTE = {
  dark: {
    logo: "#f2a23c", bg: "#11151c", border: "#262d39", ink: "#f5ecdc", mute: "#98a2b3", acc: "#f2a23c",
    line: "#2a3240", line2: "#343c4a", foot: "rgba(0, 0, 0, 0.32)", card: "rgba(255, 255, 255, 0.045)",
    dot: "rgba(255, 255, 255, 0.055)", yes: "#5ee39a", no: "#ff9a7a", bubbleBg: "#f5ecdc", bubbleInk: "#11151c",
    glow: ["rgba(255, 236, 205, 0.20)", "rgba(255, 236, 205, 0.06)"],
  },
  light: {
    logo: "#9a4a18", bg: "#fdf7ec", border: "#e6d5b8", ink: "#1d1813", mute: "#6f6455", acc: "#b3501d",
    line: "#e6d5b8", line2: "#d9c6a3", foot: "rgba(120, 80, 30, 0.06)", card: "rgba(255, 255, 255, 0.62)",
    dot: "rgba(120, 80, 30, 0.13)", yes: "#17803f", no: "#b8432a", bubbleBg: "#1d1813", bubbleInk: "#fdf7ec",
    glow: ["rgba(255, 255, 255, 0.95)", "rgba(255, 255, 255, 0.40)"],
  },
} as const;
export type Colors = (typeof PALETTE)[Theme];

/** The 115° tint across the card, by coin and theme: stops as [offset, colour]. */
export function tintOf(coin: "SOL" | "USDC", theme: Theme): (readonly [number, string])[] {
  const light = theme === "light";
  if (coin === "USDC")
    return light
      ? [[0.25, "rgba(39, 117, 202, 0)"], [0.65, "rgba(39, 117, 202, 0.30)"], [1, "rgba(80, 160, 240, 0.52)"]]
      : [[0.3, "rgba(39, 117, 202, 0)"], [0.68, "rgba(39, 117, 202, 0.22)"], [1, "rgba(80, 160, 240, 0.38)"]];
  return light
    ? [[0.22, "rgba(153, 69, 255, 0)"], [0.6, "rgba(153, 69, 255, 0.34)"], [1, "rgba(20, 241, 149, 0.36)"]]
    : [[0.28, "rgba(153, 69, 255, 0)"], [0.62, "rgba(153, 69, 255, 0.24)"], [1, "rgba(20, 241, 149, 0.22)"]];
}

export const text = (
  x: number, y: number, value: string, size: number, font: Font, weight: number, color: string,
  spacing = 0, align: "left" | "right" | "center" = "left",
): Op => ({ t: "text", x, y, text: value, size, font, weight, color, align, spacing });

/** `value` in lines no wider than `width`, at most `max`, the last ending "…" when cut. */
export function wrap(value: string, size: number, width: number, max: number, measure: Measure): string[] {
  const fits = (s: string) => measure(s, size, "display", 700) <= width;
  const lines: string[] = [];
  let line = "";
  for (const word of value.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (fits(next) || !line) line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (lines.length <= max) return lines;
  let last = lines[max - 1];
  while (last.length > 1 && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
  return [...lines.slice(0, max - 1), `${last}…`];
}

/** The loaf and the wordmark on the left, the devnet badge on the right, centred on `cy`. */
export function cardTop(ops: Op[], c: Colors, devnet: boolean, W: number, PX: number, cy: number, s: number, m: Measure) {
  const logoH = s * 1.13;
  const logoW = logoH * (58 / 37);
  ops.push({ t: "image", src: "loaf", x: PX, y: cy - logoH / 2, w: logoW, h: logoH });
  const x = PX + logoW + 12;
  const base = cy + s * 0.36;
  ops.push(text(x, base, "brot", s, "display", 700, c.logo));
  ops.push(text(x + m("brot", s, "display", 700), base, ".markets", s, "display", 700, c.ink));
  if (!devnet) return;
  const label = "Devnet beta · test tokens";
  const p = s * 0.37;
  const w = m(label, p, "body", 500) + p * 2 + 3;
  const h = p * 1.2 + p * 0.85 + 3;
  ops.push({ t: "rect", x: W - PX - w, y: cy - h / 2, w, h, r: h / 2, stroke: c.line2, line: 1.5 });
  ops.push(text(W - PX - w / 2, cy + p * 0.36, label, p, "body", 500, c.mute, 0, "center"));
}

/** The footer strip: the campaign's address on the left, the tagline on the right. */
export function cardFoot(ops: Op[], c: Colors, link: string, W: number, H: number, PX: number, FOOT: number, s: number) {
  ops.push({ t: "rect", x: 0, y: H - FOOT, w: W, h: FOOT, r: 0, fill: c.foot });
  ops.push({ t: "rect", x: 0, y: H - FOOT, w: W, h: 1.5, r: 0, fill: c.line });
  const base = H - FOOT / 2 + s * 0.36;
  ops.push(text(PX, base, link, s, "body", 600, c.ink));
  ops.push(text(W - PX, base, "Settled by the chain, not by an opinion.", s * 0.91, "body", 400, c.mute, 0, "right"));
}

/** Baked's pixel bubble at (x, y), its tail under the right end. */
export function bubble(ops: Op[], c: Colors, line: string, x: number, y: number, s: number, m: Measure) {
  const w = m(line, s, "pixel", 600) + s * 1.25;
  const h = s * 1.95;
  ops.push({ t: "rect", x: x + 3, y: y + 3, w, h, r: 3, fill: "rgba(0, 0, 0, 0.45)" });
  ops.push({ t: "rotate", cx: x + w - s * 1.6, cy: y + h, deg: 45, ops: [{ t: "rect", x: x + w - s * 1.9, y: y + h - s * 0.3, w: s * 0.6, h: s * 0.6, r: 0, fill: c.bubbleBg }] });
  ops.push({ t: "rect", x, y, w, h, r: 3, fill: c.bubbleBg });
  ops.push(text(x + s * 0.62, y + h / 2 + s * 0.36, line, s, "pixel", 600, c.bubbleInk));
}

/** The question box: its height, and its operations once placed at `y` (the stamp included). */
export function questionBox(input: CardInput, c: Colors, x: number, w: number, s: number, m: Measure, maxLines: number) {
  const pad = s * 0.5;
  const head = s * 0.5;
  const lineH = s * 1.1;
  const lines = wrap(input.question, s, w - pad * 2.75 - s * 1.75, maxLines, m);
  const h = pad * 2 + head * 1.5 + 6 + lines.length * lineH;
  const ops = (y: number): Op[] => {
    const ix = x + pad * 1.375;
    const out: Op[] = [{ t: "rect", x, y, w, h, r: s * 0.56, fill: c.card, stroke: c.line, line: 1.5 }];
    const tileW = m(input.kind.letter, head, "body", 700) + head;
    out.push({ t: "rect", x: ix, y: y + pad, w: tileW, h: head * 1.5, r: 6, fill: c.line });
    out.push(text(ix + tileW / 2, y + pad + head * 1.1, input.kind.letter, head, "body", 700, c.ink, 0, "center"));
    out.push(text(ix + tileW + 10, y + pad + head * 1.1, `${input.kind.label} · settled ${input.resolvedOn}`, head, "body", 500, c.mute));
    lines.forEach((l, k) => out.push(text(ix, y + pad + head * 1.5 + 6 + s * 0.9 + k * lineH, l, s, "display", 700, c.ink)));
    const yes = input.outcome === "YES";
    const colour = yes ? c.yes : c.no;
    const big = s * 0.94;
    const sw = Math.max(m(input.outcomeWord ?? input.outcome, big, "display", 700), m("WON", big * 0.43, "display", 700) * 1.6) + s * 0.75 + 6;
    const sh = big * 0.95 + big * 0.43 + s * 0.35 + 6;
    const sx = x + w + s * 0.44 - sw;
    const sy = y - s * 0.56;
    out.push({
      t: "rotate", cx: sx + sw / 2, cy: sy + sh / 2, deg: -8,
      ops: [
        { t: "rect", x: sx, y: sy, w: sw, h: sh, r: 10, fill: c.bg, stroke: colour, line: 3 },
        text(sx + sw / 2, sy + 3 + s * 0.19 + big * 0.8, input.outcomeWord ?? input.outcome, big, "display", 700, colour, big * 0.06, "center"),
        text(sx + sw / 2, sy + sh - 3 - s * 0.16, "WON", big * 0.43, "display", 700, colour, big * 0.43 * 0.2, "center"),
      ],
    });
    return out;
  };
  return { h, ops };
}
