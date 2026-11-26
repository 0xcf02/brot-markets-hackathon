/**
 * Purpose: what the page quotes for an amount is what the binary pays that amount (Sprint 50's fix round, red team H-1 and the
 *          diff audit's H1, inverted from their proofs): x puts 2 SOL on BTC and y 1 SOL on SOL; the page's quote (`potQuote`)
 *          is read for an entry of 10 SOL, on the empty answer (ETH) and on a crowded one (BTC); the entry is then made, the
 *          answer wins, and the pot is tallied and finalized by the binary: the entry's payout is the quote to the unit, and
 *          is far from ten times the quote of one SOL. A second baker who joins the same answer after the reading is paid
 *          less than the quote (so no figure is a floor). Needs the SBF build. Filter: `bun test tests/ -t "the page's quote against the binary"`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, the fix round)
 */
import { describe, expect, test } from "bun:test";

import * as R from "@brot/sdk/read";
import * as T from "@brot/sdk/tx";

import { potQuote } from "../../app/features/pot/model";
import { cakeResolveIx } from "../brot/questions-cake-flow";
import { joinPot, potConfirmIx, recordAll } from "../brot/questions-pot-flow";
import { ask, E8, openPot, potWorld, readPot } from "../brot/questions-pot-kit";
import { entriesOf } from "../brot/questions-pot-settle-kit";
import { expectOk, fundedWallet, now, send, setTime } from "../brot/setup";
import { raw } from "./pot-join-both";

const SOL = 10n ** 9n;
/** The prices at the baselines (BTC, SOL, ETH), then the end that makes answer i rise most. */
const BASE = [60_000n, 100n, 3_000n];
const ENDS = [
  [66_000n, 100n, 3_000n],
  [60_000n, 120n, 3_000n],
  [60_000n, 100n, 3_600n],
];

/** Runs the pot to its snapshot and returns the quote read before the entry, and what the binary paid the entrant. */
async function cycle(winner: number, stake: bigint, laterOnSameAnswer = 0n) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, { orderDesc: 0 }));
  expectOk(o.sent);
  expectOk(
    (
      await recordAll(
        w,
        o,
        0,
        BASE.map((v) => v * E8),
      )
    ).sent,
  );
  const [x, y, entrant, late] = [
    await fundedWallet(w, 1_000n),
    await fundedWallet(w, 1_000n),
    await fundedWallet(w, 1_000n),
    await fundedWallet(w, 1_000n),
  ];
  expectOk(await joinPot(w, x, o, 0, 2n * SOL));
  expectOk(await joinPot(w, y, o, 1, SOL));
  const pot = R.decodePot(raw(w, o.pot)!);
  const t = BigInt(now(w.client));
  const chain = { slot: 1n, epoch: 0n, unixTimestamp: t };
  const quote = potQuote({ pot, chain, answer: winner, amount: stake, name: "answer" })!;
  expectOk(await joinPot(w, entrant, o, winner, stake));
  if (laterOnSameAnswer > 0n) expectOk(await joinPot(w, late, o, winner, laterOnSameAnswer));
  setTime(w.client, (readPot(w, o.pot).deadline_at as bigint) + 30n);
  expectOk(
    (
      await recordAll(
        w,
        o,
        1,
        ENDS[winner]!.map((v) => v * E8),
      )
    ).sent,
  );
  expectOk(await send(w, [cakeResolveIx(o.cake, o.pot)]));
  expectOk(await send(w, [await potConfirmIx(w.team, o.pot)]));
  const bakers = [x.address, y.address, entrant.address, late.address];
  const entries = await entriesOf(w, o, laterOnSameAnswer > 0n ? bakers : bakers.slice(0, 3));
  for (const e of entries) {
    const total = R.decodePotEntry(raw(w, e.entry)!).joinCount;
    expectOk(
      await send(w, [await T.buildPotTally({ pot: o.pot, baker: e.baker, answer: e.answer, from: 0, to: total })]),
    );
  }
  expectOk(await send(w, [await T.buildPotFinalize({ pot: o.pot })]));
  const mine = entries.find((e) => e.baker === entrant.address)!;
  const owed = R.potOwed(R.decodePot(raw(w, o.pot)!), R.decodePotEntry(raw(w, mine.entry)!));
  return { quote, one: R.potStandingRow(pot, winner, t, SOL).pays, paid: owed.payout.amount as bigint };
}

describe("the page's quote against the binary", () => {
  test("an empty answer: a 10 SOL entry is paid exactly its quote, which is no ten times the 1 SOL figure", async () => {
    const { quote, one, paid } = await cycle(2, 10n * SOL);
    expect(paid).toBe(quote.pays);
    expect(paid).toBeLessThan(10n * one);
  });

  test("a crowded answer: a 10 SOL entry is paid exactly its quote, below ten times the 1 SOL figure", async () => {
    const { quote, one, paid } = await cycle(0, 10n * SOL);
    expect(paid).toBe(quote.pays);
    expect(paid).toBeLessThan(10n * one);
  });

  test("a second baker who joins the same answer after the reading lowers what is paid: the quote is no floor", async () => {
    const { quote, paid } = await cycle(0, 10n * SOL, 30n * SOL);
    expect(paid).toBeLessThan(quote.pays);
  });
});
