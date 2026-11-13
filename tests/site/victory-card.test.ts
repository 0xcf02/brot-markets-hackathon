/**
 * Purpose: the win card's layout (features/victory/card-layout.ts, the founder's redesign), measured by a stand-in: in
 *          both formats and both themes the multiple is always drawn; every other number only when its chip is on (the
 *          US$ line only when it was read); the result's stamp and Baked's bubble are drawn; nothing is drawn outside
 *          the picture, rotated parts included; a long question is cut to its lines with "…"; the theme picks the
 *          palette; and no text names a wallet, since the input carries none.
 *          Filter: `bun test tests/ -t "victory card"`.
 * Version: 0.2.0 (the redesign; 0.1.0, the first card)
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { describe, expect, test } from "bun:test";

import {
  cardLayout,
  SIZE,
  type CardInput,
  type Format,
  type Op,
  type Show,
  type Theme,
} from "../../app/features/victory/card-layout";
import { PALETTE } from "../../app/features/victory/card-parts";

const measure = (text: string, size: number) => text.length * size * 0.5;
const input: CardInput = {
  coin: "SOL",
  multiple: "3.4×",
  net: "+3.17 SOL",
  entered: "1.32 SOL",
  usd: "≈ US$594.06",
  outcome: "YES",
  question: "Does SOL touch $200 by Nov 30, 2026?",
  kind: { letter: "$", label: "Price" },
  resolvedOn: "Nov 12, 2026",
  link: "brot.markets/c/8231904417",
  devnet: true,
  line: "called it. not bad.",
};
const flat = (ops: Op[]): Op[] => ops.flatMap((op) => (op.t === "rotate" ? flat(op.ops) : [op]));
const texts = (ops: Op[]) => flat(ops).flatMap((op) => (op.t === "text" ? [op.text] : []));
const ALL: Show = { question: true, amount: true, usd: true, entry: true };
const NONE: Show = { question: false, amount: false, usd: false, entry: false };
const has = (all: string[], part: string) => all.some((t) => t.includes(part));

describe("victory card", () => {
  for (const format of ["wide", "square"] as Format[])
    for (const theme of ["dark", "light"] as Theme[]) {
      test(`${format}, ${theme}: the chips decide every number but the multiple`, () => {
        const full = texts(cardLayout(input, ALL, format, theme, measure));
        for (const part of ["3.4×", "+3.17 SOL", "≈ US$594.06", "1.32 SOL", "Does SOL touch", "YES", "WON"])
          expect(has(full, part)).toBe(true);
        expect(full).toContain("called it. not bad.");
        const bare = texts(cardLayout(input, NONE, format, theme, measure));
        expect(bare).toContain("3.4×");
        expect(bare).toContain("my entry");
        for (const hidden of ["+3.17 SOL", "≈ US$594.06", "1.32 SOL", "Does SOL", "WON"])
          expect(has(bare, hidden)).toBe(false);
        const noPrice = texts(cardLayout({ ...input, usd: null }, ALL, format, theme, measure));
        expect(has(noPrice, "US$")).toBe(false);
      });

      test(`${format}, ${theme}: everything inside the picture, the brand and the link on it, no wallet`, () => {
        const [W, H] = SIZE[format];
        const ops = cardLayout(input, ALL, format, theme, measure);
        for (const op of flat(ops)) {
          if (op.t === "rect" || op.t === "image") {
            expect(op.x).toBeGreaterThanOrEqual(0);
            expect(op.x + op.w).toBeLessThanOrEqual(W);
            expect(op.y).toBeGreaterThanOrEqual(0);
            expect(op.y + op.h).toBeLessThanOrEqual(H);
          }
          if (op.t === "text") {
            expect(op.y).toBeGreaterThan(0);
            expect(op.y).toBeLessThanOrEqual(H);
          }
        }
        const all = texts(ops);
        for (const part of [".markets", "brot.markets/c/8231904417", "Devnet beta · test tokens"])
          expect(all).toContain(part);
        expect(all.join(" ")).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
        const first = ops[0];
        expect(first.t === "card" && first.theme).toBe(theme);
        const inks = flat(ops).flatMap((op) => (op.t === "text" ? [op.color] : []));
        expect(inks).toContain(PALETTE[theme].ink);
      });
    }

  test("a long question is cut to two lines on the X card, the last ending with …", () => {
    const question =
      "Does the LOAF–SOL pool lock one million of liquidity before the end of the month of November 2026, as promised by the team?";
    const ops = flat(cardLayout({ ...input, question }, ALL, "wide", "dark", measure));
    const lines = ops.filter((op) => op.t === "text" && op.size === 32 && op.font === "display");
    expect(lines.length).toBe(2);
    expect((lines[1] as { text: string }).text.endsWith("…")).toBe(true);
  });

  test("on mainnet, no devnet badge; a NO win stamps NO", () => {
    expect(texts(cardLayout({ ...input, devnet: false }, ALL, "wide", "dark", measure))).not.toContain(
      "Devnet beta · test tokens",
    );
    expect(texts(cardLayout({ ...input, outcome: "NO" }, ALL, "square", "light", measure))).toContain("NO");
  });
});
