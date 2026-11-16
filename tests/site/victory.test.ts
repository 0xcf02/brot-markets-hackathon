/**
 * Purpose: the Victory Screen's rules on synthetic events: what went in (every join, a voucher's included, the Turbo on
 *          top), what came back (`EntrySettled.amount + turbo_amount`), a win only when more came back; one entry's
 *          joins whole once they add up to the entry's totals, bounded by an older settlement, and every join of the
 *          campaign's first baker counted; the multiple, the amounts as shown, the US$ line, a My entries row's win,
 *          and the post text following the switches.
 *          Filter: `bun test tests/ -t "victory rules"`.
 * Version: 0.1.1
 * Sprint:  outside the roadmap (the Victory Screen, Brioche card #100)
 */
import { describe, expect, test } from "bun:test";
import { Side, type DecodedEvent } from "@brot/sdk/read";

import { postText } from "../../app/features/victory/copy";
import {
  enteredOf,
  isWin,
  multipleOf,
  netOf,
  receivedOf,
  walkWin,
  winOfRow,
  type Win,
} from "../../app/features/victory/model";
import { amountOf, usdOf } from "../../app/features/victory/present";

const SOL = 1_000_000_000n;
const C = "Campaign1111111111111111111111111111111111";
const B = "Baker11111111111111111111111111111111111111";

let slot = 100n;
function ev(name: string, data: Record<string, unknown>): DecodedEvent {
  slot += 1n;
  return {
    name,
    data: { campaign: C, baker: B, ...data },
    slot,
    blockTime: 1_700_000_000n,
    key: { ixIndex: 0, innerIndex: 0 },
  } as unknown as DecodedEvent;
}
type J = { side: Side; amount: bigint; turbo?: bigint; voucher?: boolean; first?: boolean };
/** One opening's joins, oldest first, each with the entry's totals after it (`entry_yes`, `entry_no`), as written. */
function joins(...list: J[]): DecodedEvent[] {
  const total = { yes: 0n, no: 0n };
  return list.map((j) => {
    if (j.side === Side.Yes) total.yes += j.amount;
    else total.no += j.amount;
    const data = { side: j.side, amount: j.amount, turboAmount: j.turbo ?? 0n, isFirst: j.first ?? false };
    return ev(j.voucher ? "VoucherUsed" : "EntryAdded", { ...data, entryYes: total.yes, entryNo: total.no });
  });
}
const settle = (amount: bigint, turbo = 0n) => ev("EntrySettled", { amount, turboAmount: turbo });
const win = (put: Partial<Win["put"]>, amount: bigint, turbo = 0n): Win => ({
  put: { yes: 0n, no: 0n, turbo: 0n, voucher: 0n, ...put },
  back: { amount, turbo },
  settledAt: null,
});

describe("victory rules", () => {
  test("a join with Turbo that won: entered and received both count the Turbo", () => {
    const events = [...joins({ side: Side.Yes, amount: SOL, turbo: SOL / 10n }), settle(3n * SOL, (3n * SOL) / 10n)];
    const { win: w, complete } = walkWin(events, C, B);
    expect(complete).toBe(true);
    expect(enteredOf(w!)).toBe((11n * SOL) / 10n);
    expect(receivedOf(w!)).toBe((33n * SOL) / 10n);
    expect(isWin(w!)).toBe(true);
    expect(netOf(w!)).toBe((22n * SOL) / 10n);
    expect(multipleOf(w!)).toBe("3.0×");
  });

  test("both sides held and less came back: no win; a refund equal to the entry: no win", () => {
    const both = joins({ side: Side.Yes, amount: SOL }, { side: Side.No, amount: SOL });
    const hedged = walkWin([...both, settle((3n * SOL) / 2n)], C, B).win!;
    expect(enteredOf(hedged)).toBe(2n * SOL);
    expect(isWin(hedged)).toBe(false);
    expect(isWin(win({ yes: SOL }, SOL))).toBe(false);
  });

  test("a voucher's part counts as put in, and is kept apart to be named", () => {
    const events = joins({ side: Side.No, amount: SOL, voucher: true }, { side: Side.No, amount: SOL / 2n });
    const w = walkWin([...events, settle(2n * SOL)], C, B).win!;
    expect(w.put).toEqual({ yes: 0n, no: (3n * SOL) / 2n, turbo: 0n, voucher: SOL });
    expect(isWin(w)).toBe(true);
  });

  test("one entry only: an older opening's joins and settlement, and a newer unsettled join, are left out", () => {
    const older = [...joins({ side: Side.Yes, amount: 5n * SOL }), settle(9n * SOL)];
    const entry = [...joins({ side: Side.No, amount: SOL }, { side: Side.No, amount: SOL }), settle(5n * SOL)];
    const newer = joins({ side: Side.Yes, amount: 7n * SOL });
    const { win: w, complete } = walkWin([...older, ...entry, ...newer].reverse(), C, B);
    expect(complete).toBe(true);
    expect(w!.put.no).toBe(2n * SOL);
    expect(w!.put.yes).toBe(0n);
    expect(receivedOf(w!)).toBe(5n * SOL);
  });

  test("the campaign's first baker: every join carries is_first, and every one is counted", () => {
    // Devnet, 2026-11-14: the BONK campaign's first baker joined YES 0.1 then 0.5 SOL, both joins marked is_first.
    const first = joins(
      { side: Side.Yes, amount: SOL / 10n, first: true },
      { side: Side.Yes, amount: SOL / 2n, first: true },
    );
    const { win: w, complete } = walkWin([...first, settle(2n * SOL)], C, B);
    expect(complete).toBe(true);
    expect(enteredOf(w!)).toBe((6n * SOL) / 10n);
    expect(multipleOf(w!)).toBe("3.3×");
  });

  test("joins read only in part: not complete; another baker's or campaign's events: ignored", () => {
    const [, latest] = joins({ side: Side.Yes, amount: SOL }, { side: Side.Yes, amount: SOL });
    expect(walkWin([latest!, settle(3n * SOL)], C, B).complete).toBe(false);
    const [one] = joins({ side: Side.Yes, amount: SOL });
    const stranger = { ...one!, data: { campaign: C, baker: "Other", side: Side.Yes } };
    expect(walkWin([stranger as DecodedEvent], C, B).win).toBeNull();
  });

  test("the multiple: rounded down to a tenth, whole numbers from 100×", () => {
    expect(multipleOf(win({ yes: 3n * SOL }, (372n * SOL) / 10n))).toBe("12.4×");
    expect(multipleOf(win({ yes: SOL }, 120n * SOL))).toBe("120×");
  });

  test("a My entries row: a win only once settled and more came back", () => {
    expect(
      winOfRow({ yes: SOL, no: 0n, turbo: SOL / 10n }, { asBaker: 2n * SOL, turbo: 0n, entrySettled: true }),
    ).not.toBeNull();
    expect(winOfRow({ yes: SOL, no: 0n }, { asBaker: 2n * SOL, turbo: 0n, entrySettled: false })).toBeNull();
    expect(winOfRow({ yes: SOL, no: SOL }, { asBaker: SOL, turbo: 0n, entrySettled: true })).toBeNull();
  });

  test("amounts as shown: SOL to the digits that matter, at least two; USDC to the cent; US$ at the price read", () => {
    expect(amountOf((317n * SOL) / 100n, "SOL")).toBe("3.17 SOL");
    expect(amountOf(4_200_000n, "SOL")).toBe("0.0042 SOL");
    expect(amountOf(5n * SOL, "SOL")).toBe("5.00 SOL");
    expect(amountOf(12_500_000n, "USDC")).toBe("12.50 USDC");
    expect(usdOf((317n * SOL) / 100n, { price: 18_740_000_000n, exponent: -8 })).toBe("≈ US$594.05");
    expect(usdOf(SOL, null)).toBeNull();
  });

  test("the post text follows the switches and names no wallet", () => {
    const card = { net: "+3.17 SOL", multiple: "3.4×", question: "Does SOL touch $200?", outcome: "YES" };
    const all = postText(card, { question: true, amount: true, usd: false, entry: false }, "https://brot.markets/c/1");
    expect(all).toContain("3.4× my entry (+3.17 SOL)");
    expect(all).toContain("on “Does SOL touch $200?” YES.");
    expect(all.endsWith("https://brot.markets/c/1")).toBe(true);
    const bare = postText(
      card,
      { question: false, amount: false, usd: false, entry: false },
      "https://brot.markets/c/1",
    );
    expect(bare).not.toContain("+3.17 SOL");
    expect(bare).not.toContain("Does SOL");
    expect(bare).toContain("3.4× my entry.");
    expect(all).not.toContain(B);
  });
});
