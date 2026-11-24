/**
 * Purpose: "My wins" (2026-11-14): only paid wins are listed (strictly more back than in), newest first with an
 *          unknown time last; each with its sides, answer, what went in and came back, the amount won and the
 *          multiple; the figures count them and add the amount won per currency, never USDC units to lamports.
 *          Filter: `bun test app/features/my-wins/model.test.ts`.
 * Version: 0.1.0
 * Sprint:  12 (site: my entries and campaign states), outside the roadmap, 2026-11-14
 */
import { describe, expect, test } from "bun:test";

import type { Row } from "@/features/my-entries/model";
import { NOTHING } from "@/features/my-entries/received";
import { figuresOf, winsOf } from "./model";

const SOL = 1_000_000_000n;
const settled = (amount: bigint) => ({ ...NOTHING, asBaker: amount, entrySettled: true });

function row(campaign: string, change: Partial<Row> = {}): Row {
  return {
    ...{ campaign, id: campaign, title: `Campaign ${campaign}`, sentence: null, state: "closedAccount" },
    ...{ sides: { yes: 0n, no: SOL / 2n }, payout: { kind: "none" }, received: NOTHING, opener: null },
    ...{ isCreator: false, pot: null, team: false, opening: null, clock: null, pending: false },
    ...change,
  };
}

describe("my wins: never a house demonstration (Sprint 47)", () => {
  test("a kind 19 win is listed once its Cake's flag says it is no demonstration; a demonstration never is", () => {
    const cake = { kind: "CakeAnswer" } as Row["sentence"];
    const demo = row("demo", { received: settled(9n * SOL), at: 1n, team: true, sentence: cake });
    const mine = row("mine", { received: settled(SOL), at: 2n, sentence: cake });
    const unknown = row("unknown", { received: settled(2n * SOL), at: 3n, sentence: cake });
    const flags = new Map([
      ["demo", true],
      ["mine", false],
    ]);
    const wins = winsOf([demo, mine, unknown], flags);
    expect(wins.map((w) => w.row.campaign)).toEqual(["mine"]);
    expect(figuresOf([demo, mine, unknown], wins, flags).best?.row.campaign).toBe("mine");
    expect(winsOf([demo, mine])).toEqual([]);
  });
});

describe("my wins", () => {
  const rows = [
    row("bonk", { received: settled(6_531_805_991n), answer: "No", at: 200n }),
    row("lost", { received: settled(0n), at: 300n }),
    row("refund", { received: settled(SOL / 2n), at: 250n }),
    row("owed", { state: "paid", pending: true, payout: { kind: "owed", amount: 2n * SOL }, at: 260n }),
    row("checkin", { sides: { yes: 0n, no: SOL }, received: settled(3_465_189_178n), at: null }),
    row("usdc", { money: "USDC", sides: { yes: 10_000_000n, no: 0n }, received: settled(25_000_000n), at: 400n }),
    row("both", { sides: { yes: SOL, no: SOL }, received: settled(3n * SOL), answer: "Yes", at: 100n }),
  ];

  test("only paid wins, newest first, an unknown time last", () => {
    expect(winsOf(rows).map((w) => w.row.campaign)).toEqual(["usdc", "bonk", "both", "checkin"]);
  });

  test("each win's sides, answer, flow, amount won and multiple", () => {
    const [usdc, bonk, both] = winsOf(rows);
    expect(bonk).toMatchObject({ sides: "NO", answer: "No", money: "SOL", multiple: "13.0×" });
    expect(bonk).toMatchObject({ entered: SOL / 2n, received: 6_531_805_991n, net: 6_031_805_991n });
    expect(both).toMatchObject({ sides: "YES and NO", answer: "Yes", net: SOL, multiple: "1.5×" });
    expect(usdc).toMatchObject({ money: "USDC", net: 15_000_000n, multiple: "2.5×" });
  });

  test("the figures: how many, the amount won per currency, the biggest win", () => {
    const wins = winsOf(rows);
    const figures = figuresOf(rows, wins);
    expect(figures.count).toBe(4);
    expect(figures.won).toEqual({ SOL: 6_031_805_991n + SOL + 2_465_189_178n, USDC: 15_000_000n });
    expect(figures.best?.row.campaign).toBe("bonk");
    expect(figuresOf([], [])).toEqual({ count: 0, won: { SOL: 0n, USDC: 0n }, best: null });
  });
});
