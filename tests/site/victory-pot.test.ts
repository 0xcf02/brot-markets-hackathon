/**
 * Purpose: the Victory Screen's pot card (Sprint 51; "never for a house demonstration"): a wallet's win in a pot of several
 *          answers is announced in the campaigns' own words, only when every answer it was paid on is a winning one, the pot
 *          settled as a split, the wallet came out ahead and the route says the pot is no house demonstration (a demonstration,
 *          and a pot the route cannot tell about, never); the events that name the wallet (and no other baker's); the look that
 *          asks the read API for a pot's address alone, never announces a pot the page would hide or one already seen, and says
 *          when it was not whole; the notification's text and link. Needs no binary.
 *          Filter: `bun test tests/ -t "the Victory Screen's pot card"`.
 * Version: 0.1.0
 * Sprint:  51 (lane qw)
 */
import { describe, expect, test } from "bun:test";

import type { DecodedEvent } from "@brot/sdk/read";
import { PotSummarySchema } from "@brot/sdk/schemas";

import { findPotWins, potPaidIn, potToastOf, potWinOf, type PotPaid } from "../../app/features/victory/pot-wins";
import { ADDR, OTHER, summary } from "./pot-list-fixtures";

const WALLET = "BakerWa11et1111111111111111111111111111111111";
const settled = (baker: string, answer: number, paid: bigint, net: bigint, pot = ADDR) =>
  ({
    name: "PotEntrySettled",
    data: { pot, seq: 1n, baker, answer, paid, turboPaid: 0n, net, voucherToFee: 0n, oneSidedFee: 0n },
  }) as unknown as DecodedEvent;
const pot = (more: Record<string, unknown> = {}) =>
  PotSummarySchema.parse(summary({ phase: "closed", settle_mode: "Split", winners: [2], house_demo: false, ...more }));
const paid = (answer: number, back: bigint, net: bigint, at = ADDR): PotPaid => ({ pot: at, answer, back, net });

describe("the Victory Screen's pot card", () => {
  test("only this wallet's settled entries count", () => {
    const events = [settled(WALLET, 2, 2_890_000_000n, 890_000_000n), settled(OTHER, 2, 5n, 1n)];
    expect(potPaidIn(events, WALLET)).toEqual([paid(2, 2_890_000_000n, 890_000_000n)]);
    expect(potPaidIn([{ name: "PotJoined", data: { baker: WALLET } } as unknown as DecodedEvent], WALLET)).toEqual([]);
    expect(potPaidIn([settled(WALLET, 1, 7n, 2n)], WALLET)[0]).toMatchObject({ back: 7n });
  });

  test("a win: a winning answer in a split that is no demonstration, with the wallet ahead", () => {
    const win = potWinOf([paid(2, 2_890_000_000n, 890_000_000n)], pot());
    expect(win).toMatchObject({
      pot: ADDR,
      opening: 1,
      answers: [2],
      back: 2_890_000_000n,
      net: 890_000_000n,
      usdc: false,
    });
    expect(win?.question).toContain("Which rises most by");
    // Another pot's entries are not this pot's.
    expect(potWinOf([paid(2, 9n, 5n, OTHER)], pot())).toBeNull();
  });

  test("never a demonstration, never a pot the route cannot tell about, never a one-sided or empty or voided pot", () => {
    const mine = [paid(2, 2_890_000_000n, 890_000_000n)];
    expect(potWinOf(mine, pot({ house_demo: true }))).toBeNull();
    expect(potWinOf(mine, pot({ house_demo: null }))).toBeNull();
    expect(
      potWinOf(
        mine,
        PotSummarySchema.parse({ ...summary({ settle_mode: "Split", winners: [2] }), house_demo: undefined }),
      ),
    ).toBeNull();
    for (const settle_mode of ["OneSided", "NobodyRight", "Refund", null]) {
      expect([settle_mode, potWinOf(mine, pot({ settle_mode }))]).toEqual([settle_mode, null]);
    }
    expect(potWinOf(mine, pot({ winners: [] }))).toBeNull();
    expect(potWinOf(mine, pot({ winners: null }))).toBeNull();
    expect(potWinOf(mine, pot({ void_reason: "MissedWindow" }))).toBeNull();
    expect(potWinOf(mine, pot({ cancelled: true }))).toBeNull();
  });

  test("a hedge never scores, a late right answer paid less than it put in is no win, a lost answer is none", () => {
    expect(potWinOf([paid(2, 3_000_000_000n, 1_000_000_000n), paid(1, 0n, -1_000_000_000n)], pot())).toBeNull();
    expect(potWinOf([paid(2, 900_000_000n, -100_000_000n)], pot())).toBeNull();
    expect(potWinOf([paid(2, 1_000_000_000n, 0n)], pot())).toBeNull();
    expect(potWinOf([paid(1, 0n, -1n)], pot())).toBeNull();
    // Two winning answers, both paid: one win, the sums.
    const tied = potWinOf([paid(0, 1_500n, 500n), paid(2, 3_000n, 1_000n)], pot({ winners: [0, 2] }));
    expect(tied).toMatchObject({ answers: [0, 2], back: 4_500n, net: 1_500n });
  });

  test("the notification says it in the campaigns' words, and links the closed page of that opening", () => {
    const win = potWinOf([paid(2, 2_890_000_000n, 890_000_000n)], pot({ opening: 3 }))!;
    const said = potToastOf(win);
    expect(said.title).toBe("You won +0.89 SOL");
    expect(said.description).toBe(`1.4× what you put in · ${win.question}`);
    expect(said.page).toBe(`/p/${ADDR}?opening=3&win=1`);
    const usdc = potWinOf([paid(2, 3_000_000n, 1_000_000n)], pot({ currency: "Usdc" }))!;
    expect(potToastOf(usdc).title).toBe("You won +1 USDC");
    expect(potToastOf(usdc).description).toContain("1.5× what you put in");
  });

  test("the look: the route is asked for a pot's address alone; a hidden pot, a demonstration and a pot with none are not announced", async () => {
    const asked: string[] = [];
    const lookup = async (at: string) => {
      asked.push(at);
      return at === ADDR ? pot() : at === OTHER ? pot({ pot: OTHER, house_demo: true }) : null;
    };
    const entries = [
      paid(2, 2_890_000_000n, 890_000_000n),
      paid(2, 9n, 5n, OTHER),
      paid(2, 9n, 5n, "NoSuchPot1111111111111111111111111111111111"),
    ];
    const look = await findPotWins({ paid: entries, missed: 0 }, WALLET, lookup, () => true);
    expect(look.wins.map((w) => w.pot)).toEqual([ADDR]);
    expect(asked).toEqual([ADDR, OTHER, "NoSuchPot1111111111111111111111111111111111"]);
    expect(asked.join(" ")).not.toContain(WALLET); // the wallet is never in what is asked
    // A pot not in the route yet: the look was not whole, and is made again soon.
    expect(look.complete).toBe(false);
    // A pot the page would hide from this wallet (its format off, its source not public) is never announced.
    const hidden = await findPotWins({ paid: entries.slice(0, 1), missed: 0 }, WALLET, lookup, () => false);
    expect(hidden).toEqual({ wins: [], complete: true });
    // A transaction that could not be read now: not whole either.
    expect((await findPotWins({ paid: [], missed: 2 }, WALLET, lookup, () => true)).complete).toBe(false);
    // A route that fails is not a missing pot: the look is not whole.
    const down = await findPotWins(
      { paid: entries.slice(0, 1), missed: 0 },
      WALLET,
      async () => Promise.reject(new Error("x")),
      () => true,
    );
    expect(down).toEqual({ wins: [], complete: false });
  });

  test("at most two are announced in one look", async () => {
    const pots = ["A", "B", "C"].map((c) => c.repeat(32).replace(/A/g, "5").replace(/B/g, "6").replace(/C/g, "7"));
    const found = await findPotWins(
      { paid: pots.map((p) => paid(2, 2_000n, 1_000n, p)), missed: 0 },
      WALLET,
      async (at) => pot({ pot: at }),
      () => true,
    );
    expect(found.wins).toHaveLength(2);
  });
});
