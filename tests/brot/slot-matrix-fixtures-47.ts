/**
 * Purpose: the slot matrix's baselines for the Cake's four instructions of kind 19 (Sprint 47, QUESTION-FORMATS-SPEC
 *          1.0.3 section 5.1), spread into slot-matrix-fixtures.ts's table: a two-price Cake created for a campaign
 *          id; both baselines recorded on an opened duel; an opened duel's Cake resolved on its four records; and a
 *          Cake never attached, released a slot after its creation. Each accepted by the program.
 * Version: 0.1.0
 * Sprint:  47 (the Cake and kind 19)
 */
import type { Instruction } from "@solana/kit";

import * as P from "./program";
import {
  cakeRecordIx,
  cakeReleaseIx,
  cakeResolveIx,
  laterSlot,
  minuteOf,
  openCake,
  proofsAt,
} from "./questions-cake-flow";
import { cakeCreateIx, cakeWorld, Format, onGrid, Source, type CakeAsk } from "./questions-cake-kit";
import { expectOk, now, send, setTime, type World } from "./setup";

type Baseline = { w: World; ix: Instruction };
const E8 = 100_000_000n;
const duel = (deadlineAt: bigint): CakeAsk => ({
  format: Format.Duel,
  subjects: [
    { source: Source.PythPrice, group: 0, feed: "SOL" },
    { source: Source.PythPrice, group: 1, feed: "ETH" },
  ],
  deadlineAt: onGrid(deadlineAt),
});
const prices = (sol: bigint, eth: bigint): [string, bigint][] => [
  ["pyth-sol-usd-devnet", sol * E8],
  ["pyth-eth-usd-devnet", eth * E8],
];

/** A duel opened now, with its baselines recorded when `both` is set (and the clock then past the deadline). */
async function opened(records: number) {
  const w = await cakeWorld();
  const t0 = now(w.client);
  const ask = duel(t0 + 7n * P.DAY);
  const o = await openCake(w, ask);
  expectOk(o.sent);
  const base = await proofsAt(w, minuteOf(t0), prices(100n, 3_000n));
  if (records >= 1) expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 0, 0b11, base)]));
  if (records >= 2) {
    setTime(w.client, ask.deadlineAt + 5n);
    const meas = await proofsAt(w, ask.deadlineAt, prices(110n, 3_150n));
    expectOk(await send(w, [cakeRecordIx(o.cake, o.campaign, 1, 0b11, meas)]));
  }
  return { w, o, base };
}

export const BASELINES_47: Record<string, () => Promise<Baseline>> = {
  CakeCreate: async () => {
    const w = await cakeWorld();
    return { w, ix: await cakeCreateIx(w.creator, await P.campaignPda(4_747n), duel(now(w.client) + 7n * P.DAY)) };
  },
  CakeRecord: async () => {
    const { w, o, base } = await opened(0);
    return { w, ix: cakeRecordIx(o.cake, o.campaign, 0, 0b11, base) };
  },
  CakeResolve: async () => {
    const { w, o } = await opened(2);
    return { w, ix: cakeResolveIx(o.cake, o.campaign) };
  },
  CakeRelease: async () => {
    const w = await cakeWorld();
    const campaign = await P.campaignPda(4_748n);
    expectOk(await send(w, [await cakeCreateIx(w.creator, campaign, duel(now(w.client) + 7n * P.DAY))]));
    laterSlot(w);
    return { w, ix: cakeReleaseIx(await P.cakePda(campaign), campaign, w.creator.address) };
  },
};
