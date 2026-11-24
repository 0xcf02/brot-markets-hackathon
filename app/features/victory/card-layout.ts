/**
 * Purpose: the win card's layout, pure, as the founder's redesign draws it (2026-11-13, "Share Card"): from what the
 *          baker chose to show, the drawing of the picture in its two formats (1200 × 630 for X, 1080 × 1080 square),
 *          in the site's theme at the time (light or dark), tinted by the coin won. Text is measured by the caller (the
 *          canvas in the browser, a stand-in in tests). The multiple is always on it; the wallet never is, since nothing
 *          in the input names it. Drawn in the browser, never on the server (Sprint 34's rule for share cards). The
 *          referral QR of the design waits for the site's referral link (the founder, 2026-11-13).
 * Version: 0.2.0 (the redesign; 0.1.0, the first card)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { bubble, cardFoot, cardTop, PALETTE, questionBox, text, tintOf, type Font, type Measure, type Op, type Theme } from "./card-parts";

export type { Font, Measure, Op, Theme };
export type Format = "wide" | "square";
export type Show = { question: boolean; amount: boolean; usd: boolean; entry: boolean };
export const DEFAULT_SHOW: Show = { question: true, amount: true, usd: false, entry: false };
export const SIZE: Record<Format, readonly [number, number]> = { wide: [1200, 630], square: [1080, 1080] };

export type CardInput = {
  coin: "SOL" | "USDC";
  /** "3.4×" */
  multiple: string;
  /** "+3.17 SOL" */
  net: string;
  /** "1.32 SOL" */
  entered: string;
  /** "≈ US$594.06" for a SOL campaign whose price was read, else `null`. */
  usd: string | null;
  outcome: "YES" | "NO";
  /** Sprint 47: the result's word drawn (kind 19's answer name); `outcome` keeps the colour. */
  outcomeWord?: string;
  question: string;
  kind: { letter: string; label: string };
  /** "Nov 12, 2026" */
  resolvedOn: string;
  /** "brot.markets/c/123", without the scheme. */
  link: string;
  devnet: boolean;
  /** Baked's line in the bubble. */
  line: string;
};

/** The picture as drawing operations, in order. */
export function cardLayout(input: CardInput, show: Show, format: Format, theme: Theme, m: Measure): Op[] {
  const [W, H] = SIZE[format];
  const wide = format === "wide";
  const c = PALETTE[theme];
  const usd = show.usd ? input.usd : null;
  const art = wide ? { x: 680, y: 86, s: 480 } : { x: 300, y: 100, s: 480 };
  const ops: Op[] = [{ t: "card", w: W, h: H, theme, tint: tintOf(input.coin, theme), glow: wide ? [920, 326] : [540, 340] }];
  const PX = wide ? 56 : 64;
  cardTop(ops, c, input.devnet, W, PX, wide ? 66 : 85, wide ? 46 : 50, m);
  ops.push({ t: "image", src: "art", x: art.x, y: art.y, w: art.s, h: art.s });
  bubble(ops, c, input.line, art.x - art.s * (wide ? 0.06 : 0.08), art.y + art.s * (wide ? 0.09 : 0.12), wide ? 16 : 18, m);
  cardFoot(ops, c, input.link, W, H, PX, wide ? 72 : 86, wide ? 22 : 24);

  const kick = wide ? 28 : 30;
  const mult = wide ? 200 : 236;
  const multW = m(input.multiple, mult, "display", 700);
  const qSize = wide ? 32 : 38;
  const box = show.question ? questionBox(input, c, PX, wide ? 600 : W - 2 * PX, qSize, m, 2) : null;
  const kickH = kick * 1.2;
  const rowH = mult * 0.8;
  const amountH = wide && show.amount ? 14 + 62 : 0;
  const boxH = box ? (wide ? 22 : 26) + box.h : 0;
  const top = wide ? 124 : H - 118 - (kickH + 4 + rowH + boxH);

  ops.push(text(PX, top + kickH / 2 + kick * 0.36, `CALLED IT · ON ${input.outcomeWord ?? input.outcome}`, kick, "display", 700, c.acc, kick * 0.08));
  const rowTop = top + kickH + 4;
  const rowBottom = rowTop + rowH;
  ops.push(text(PX, rowTop + rowH / 2 + mult * 0.36, input.multiple, mult, "display", 700, c.acc, -mult * 0.02));
  const sideX = PX + multW + (wide ? 18 : 26);
  if (wide) {
    const lines = show.entry ? ["my entry", `of ${input.entered}`] : ["my entry"];
    lines.forEach((l, k) =>
      ops.push(text(sideX, rowBottom - 16 - (lines.length - 1 - k) * 35.7, l, 34, "display", 700, c.ink)),
    );
    if (show.amount) {
      const base = rowBottom + 14 + 53;
      ops.push(text(PX, base, input.net, 62, "display", 700, c.ink));
      if (usd) ops.push(text(PX + m(input.net, 62, "display", 700) + 14, base, usd, 28, "body", 500, c.mute));
    }
  } else {
    let y = rowBottom - 8;
    if (usd) {
      ops.push(text(sideX, y - 6, usd, 26, "body", 500, c.mute));
      y -= 35;
    }
    if (show.amount) {
      ops.push(text(sideX, y - 10, input.net, 66, "display", 700, c.ink));
      y -= 70;
    }
    ops.push(text(sideX, y - 8, show.entry ? `my entry of ${input.entered}` : "my entry", 32, "display", 700, c.ink));
  }
  if (box) ops.push(...box.ops(rowBottom + amountH + (wide ? 22 : 26)));
  ops.push({ t: "border", w: W, h: H, color: c.border });
  return ops;
}
