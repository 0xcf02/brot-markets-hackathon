/**
 * Purpose: the win card's layout, pure: from what the baker chose to show, the drawing of the picture in its two
 *          formats (1200 × 630 for X, 1080 × 1080 square), always in the dark palette so a post looks the same in
 *          either site theme. Text is measured by the caller (the canvas in the browser, a stand-in in tests). The
 *          multiple is always on it; the wallet never is, since nothing in the input names it. The layout is the
 *          prototype's (prototype-lab/victory-screen, css/images.css). Drawn in the browser, never on the server
 *          (Sprint 34's decision for share cards, kept by Ronaldo on 2026-11-13).
 * Version: 0.1.0
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { cardFoot, cardTop, questionBox, text, wrap, COLOR, type Font, type Measure, type Op } from "./card-parts";

export type { Font, Measure, Op };
export type Format = "wide" | "square";
export type Show = { question: boolean; amount: boolean; usd: boolean; entry: boolean };
export const DEFAULT_SHOW: Show = { question: true, amount: true, usd: false, entry: false };
export const SIZE: Record<Format, readonly [number, number]> = { wide: [1200, 630], square: [1080, 1080] };

export type CardInput = {
  /** "3.4×" */
  multiple: string;
  /** "+3.17 SOL" */
  net: string;
  /** "1.32 SOL" */
  entered: string;
  /** "≈ US$594.06" for a SOL campaign whose price was read, else `null`. */
  usd: string | null;
  outcome: "YES" | "NO";
  question: string;
  kind: { letter: string; label: string; bg: string; fg: string };
  /** "Nov 12, 2026" */
  resolvedOn: string;
  /** "brot.markets/c/123", without the scheme. */
  link: string;
  devnet: boolean;
};

type Item = { h: number; gap: number; draw: (y: number) => void };

/** The picture as drawing operations, in order. */
export function cardLayout(input: CardInput, show: Show, format: Format, measure: Measure): Op[] {
  const [W, H] = SIZE[format];
  const wide = format === "wide";
  const PX = wide ? 56 : 64;
  const TOP = wide ? 44 : 56;
  const FOOT = wide ? 66 : 70;
  const ops: Op[] = [{ t: "bg", w: W, h: H }];
  cardTop(ops, input.devnet, W, PX, TOP, measure);
  cardFoot(ops, input.link, W, H, PX, FOOT);
  const art = wide ? 400 : 420;
  const artY = wide ? TOP + 50 + (H - FOOT - TOP - 50 - art) / 2 : TOP + 70;
  ops.push({ t: "image", src: "art", x: W - PX - art + 40, y: artY, w: art, h: art });

  const usd = show.usd ? input.usd : null;
  const bare = !show.question && !show.amount && !usd && !show.entry;
  const colW = wide ? W - PX - (art - 40) - 24 - PX : W - 2 * PX;
  const kSize = wide ? 30 : 36;
  const pSize = wide ? 64 : 80;
  const uSize = wide ? 30 : 36;
  const sSize = wide ? 40 : 48;
  let mSize = wide ? (show.question ? 150 : bare ? 290 : 240) : show.question ? 260 : 300;
  const small = show.entry ? `my entry of ${input.entered}` : "my entry";
  const multW = () => measure(input.multiple, mSize, "display", 700);
  while (mSize > 110 && multW() + 18 + measure(small, sSize, "display", 700) > colW) mSize -= 10;

  const items: Item[] = [];
  items.push({
    h: kSize,
    gap: 0,
    draw: (y) => ops.push(text(PX, y + kSize * 0.82, `CALLED IT · ON ${input.outcome}`, kSize, "display", 700, COLOR.accent, 1.5)),
  });
  items.push({
    h: mSize * 0.86,
    gap: 6,
    draw: (y) => {
      const base = y + mSize * 0.78;
      ops.push(text(PX, base, input.multiple, mSize, "display", 700, COLOR.accent));
      ops.push(text(PX + multW() + 18, base, small, sSize, "display", 700, COLOR.muted));
    },
  });
  if (show.amount || usd) {
    items.push({
      h: pSize,
      gap: 4,
      draw: (y) => {
        const base = y + pSize * 0.82;
        let x = PX;
        if (show.amount) {
          ops.push(text(x, base, input.net, pSize, "display", 700, COLOR.text));
          x += measure(input.net, pSize, "display", 700) + 20;
        }
        if (usd) ops.push(text(x, base, usd, uSize, "body", 600, COLOR.dim));
      },
    });
  }
  if (show.question) {
    const qSize = wide ? (input.question.length > 52 ? 32 : 38) : 46;
    const lines = wrap(input.question, qSize, colW - 6 - 44, wide ? 2 : 3, measure);
    const box = questionBox(input, lines, qSize, PX, colW, measure);
    items.push({ h: box.h, gap: wide ? 22 : 30, draw: (y) => ops.push(...box.ops(y)) });
  }

  const total = items.reduce((sum, item) => sum + item.gap + item.h, 0);
  const bodyTop = TOP + 50;
  let y = wide ? Math.max(bodyTop, bodyTop + (H - FOOT - bodyTop - total) / 2) : H - FOOT - 56 - total;
  for (const item of items) {
    y += item.gap;
    item.draw(y);
    y += item.h;
  }
  return ops;
}
