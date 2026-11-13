/**
 * Purpose: the win card's layout (features/victory/card-layout.ts), measured by a stand-in: in both formats the
 *          multiple is always drawn; every other number only when its switch is on (the US$ line only when it was
 *          read); nothing is drawn outside the picture; a long question is cut to its lines with "…"; and no text
 *          names a wallet, since the input carries none.
 *          Filter: `bun test tests/ -t "victory card"`.
 * Version: 0.1.0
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
} from "../../app/features/victory/card-layout";

const measure = (text: string, size: number) => text.length * size * 0.5;
const input: CardInput = {
  multiple: "3.4×",
  net: "+3.17 SOL",
  entered: "1.32 SOL",
  usd: "≈ US$594.06",
  outcome: "YES",
  question: "Does SOL touch $200 by Nov 30, 2026?",
  kind: { letter: "$", label: "Price", bg: "#2f3a4e", fg: "#f7eedb" },
  resolvedOn: "Nov 12, 2026",
  link: "brot.markets/c/8231904417",
  devnet: true,
};
const texts = (ops: Op[]) => ops.flatMap((op) => (op.t === "text" ? [op.text] : []));
const ALL: Show = { question: true, amount: true, usd: true, entry: true };
const NONE: Show = { question: false, amount: false, usd: false, entry: false };

describe("victory card", () => {
  for (const format of ["wide", "square"] as Format[]) {
    test(`${format}: the switches decide every number but the multiple`, () => {
      const full = texts(cardLayout(input, ALL, format, measure));
      expect(full).toContain("3.4×");
      expect(full).toContain("+3.17 SOL");
      expect(full).toContain("≈ US$594.06");
      expect(full).toContain("my entry of 1.32 SOL");
      expect(full.some((t) => t.startsWith("Does SOL touch"))).toBe(true);
      const bare = texts(cardLayout(input, NONE, format, measure));
      expect(bare).toContain("3.4×");
      expect(bare).toContain("my entry");
      for (const hidden of ["+3.17 SOL", "≈ US$594.06", "my entry of 1.32 SOL"]) expect(bare).not.toContain(hidden);
      expect(bare.some((t) => t.startsWith("Does SOL"))).toBe(false);
      const noPrice = texts(cardLayout({ ...input, usd: null }, ALL, format, measure));
      expect(noPrice.some((t) => t.includes("US$"))).toBe(false);
    });

    test(`${format}: everything inside the picture, the brand and the link on it, no wallet`, () => {
      const [W, H] = SIZE[format];
      const ops = cardLayout(input, ALL, format, measure);
      for (const op of ops) {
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
      expect(all).toContain(".markets");
      expect(all).toContain("brot.markets/c/8231904417");
      expect(all).toContain("Devnet beta · test tokens");
      expect(all.join(" ")).not.toMatch(/[1-9A-HJ-NP-Za-km-z]{32,44}/);
    });
  }

  test("a long question is cut to two lines on the X card, the last ending with …", () => {
    const question =
      "Does the LOAF–SOL pool lock one million of liquidity before the end of the month of November 2026, as promised by the team?";
    const ops = cardLayout({ ...input, question }, ALL, "wide", measure);
    const lines = ops.filter((op) => op.t === "text" && op.size === 32);
    expect(lines.length).toBe(2);
    expect((lines[1] as { text: string }).text.endsWith("…")).toBe(true);
  });

  test("on mainnet, no devnet badge", () => {
    expect(texts(cardLayout({ ...input, devnet: false }, ALL, "wide", measure))).not.toContain(
      "Devnet beta · test tokens",
    );
  });
});
