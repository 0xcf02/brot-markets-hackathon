/**
 * Purpose: the parts of the win card (card-layout.ts) and its drawing operations: the dark palette (the site's dark
 *          tokens, written out because the card ignores the page's theme), the top row (the loaf, the wordmark, the
 *          devnet badge), the footer strip (the campaign's link, the tagline), the question box (the kind's tile, the
 *          question in at most a few lines, the winning side and the day) and the word wrap.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import type { CardInput } from "./card-layout";

export type Font = "display" | "body";
export type Measure = (text: string, size: number, font: Font, weight: number) => number;
export type Op =
  | { t: "bg"; w: number; h: number }
  | { t: "rect"; x: number; y: number; w: number; h: number; r: number | number[]; fill?: string; stroke?: string }
  | {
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
    }
  | { t: "image"; src: "loaf" | "art"; x: number; y: number; w: number; h: number };

export const COLOR = {
  bg: "#10151c",
  text: "#f7eedb",
  muted: "#d9d1c1",
  dim: "#a3acba",
  accent: "#eea546",
  line: "#3a4558",
  strip: "#0b0f15",
  box: "rgba(23, 30, 41, 0.85)",
  yesBg: "#1c3a30",
  yesFg: "#a6ffcf",
  noBg: "#402530",
  noFg: "#ff9a7a",
};

export const text = (
  x: number,
  y: number,
  value: string,
  size: number,
  font: Font,
  weight: number,
  color: string,
  spacing = 0,
  align: "left" | "right" | "center" = "left",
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

export function cardTop(ops: Op[], devnet: boolean, W: number, PX: number, TOP: number, measure: Measure): void {
  ops.push({ t: "image", src: "loaf", x: PX, y: TOP + 2, w: 58, h: 35 });
  ops.push(text(PX + 70, TOP + 37, "brot", 44, "display", 700, COLOR.text));
  ops.push(text(PX + 70 + measure("brot", 44, "display", 700), TOP + 37, ".markets", 44, "display", 700, COLOR.accent));
  if (!devnet) return;
  const label = "Devnet beta · test tokens";
  const w = measure(label, 20, "body", 600) + 32;
  ops.push({ t: "rect", x: W - PX - w, y: TOP + 3, w, h: 34, r: 17, stroke: COLOR.line });
  ops.push(text(W - PX - w + 16, TOP + 27, label, 20, "body", 600, COLOR.dim));
}

export function cardFoot(ops: Op[], link: string, W: number, H: number, PX: number, FOOT: number): void {
  ops.push({ t: "rect", x: 0, y: H - FOOT, w: W, h: FOOT, r: 0, fill: COLOR.strip });
  const base = H - FOOT / 2 + 8;
  ops.push(text(PX, base, link, 22, "body", 600, COLOR.text));
  ops.push(text(W - PX, base, "Settled by the chain, not by an opinion.", 22, "body", 600, COLOR.dim, 0, "right"));
}

/** The question box: its height, and its operations once placed at `y`. */
export function questionBox(input: CardInput, lines: string[], qSize: number, PX: number, colW: number, measure: Measure) {
  const lineH = qSize * 1.06;
  const h = 16 + 34 + 6 + lines.length * lineH + 10 + 30 + 16;
  const ops = (y: number): Op[] => {
    const x = PX + 6 + 22;
    const out: Op[] = [
      { t: "rect", x: PX, y, w: 6, h, r: 0, fill: COLOR.accent },
      { t: "rect", x: PX + 6, y, w: colW - 6, h, r: [0, 12, 12, 0], fill: COLOR.box },
      { t: "rect", x, y: y + 16, w: 34, h: 34, r: 7, fill: input.kind.bg },
      text(x + 17, y + 41, input.kind.letter, 20, "display", 700, input.kind.fg, 0, "center"),
      text(x + 44, y + 40, input.kind.label, 20, "body", 700, COLOR.text),
    ];
    lines.forEach((line, k) =>
      out.push(text(x, y + 56 + qSize * 0.86 + k * lineH, line, qSize, "display", 700, COLOR.text)),
    );
    const ry = y + 56 + lines.length * lineH + 10;
    const yes = input.outcome === "YES";
    const pill = measure(input.outcome, 22, "display", 700) + 28;
    out.push({ t: "rect", x, y: ry, w: pill, h: 30, r: 15, fill: yes ? COLOR.yesBg : COLOR.noBg });
    out.push(text(x + 14, ry + 23, input.outcome, 22, "display", 700, yes ? COLOR.yesFg : COLOR.noFg, 0.6));
    out.push(text(x + pill + 10, ry + 22, `won · ${input.resolvedOn}`, 20, "body", 400, COLOR.dim));
    return out;
  };
  return { h, ops };
}
