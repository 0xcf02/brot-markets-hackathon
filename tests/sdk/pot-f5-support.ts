/**
 * Purpose: the helpers of the F5 flow tests (Sprint 50, second pass): the SOL feed's index, three price bounds, a Clock pot
 *          opened in epoch E0 on E0 + 1 and E0 + 2, reading a Cake and the Clock sysvar's epoch start, landing a prepared
 *          opening, and one SOL joined on answer 1. Shared by `pot-f5-flow.test.ts` and `pot-f5-bounds.test.ts`.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */
import { signTransactionMessageWithSigners } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import * as P from "../brot/program";
import { onGrid } from "../brot/questions-cake-kit";
import { clockAt, E0, firstSlot } from "../brot/questions-clock-kit";
import { joinPot } from "../brot/questions-pot-flow";
import { E8, ask, openPot, PotFormat, potWorld } from "../brot/questions-pot-kit";
import { setMainnetEpochSchedule } from "../brot/readers";
import { fundedWallet, now, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

export const SOL = R.feedsOf("devnet").findIndex(([, symbol]) => symbol === "Crypto.SOL/USD");
export const BOUNDS = [60n * E8, 120n * E8, 240n * E8];
export const EPOCH_SECS = 172_800n;
export const must = <X extends { ok: boolean }>(p: X): Extract<X, { ok: true }> => {
  if (p.ok) return p as Extract<X, { ok: true }>;
  throw new Error(`not ready: ${JSON.stringify(p, (_, v) => (typeof v === "bigint" ? String(v) : v)).slice(0, 300)}`);
};
export const land = async (w: World, done: { message: Parameters<typeof signTransactionMessageWithSigners>[0] }) =>
  w.client.svm.sendTransaction(await signTransactionMessageWithSigners(done.message));
export const cakeOf = (w: World, at: string) => R.viewCake(raw(w, at as never)!);
/** The Clock sysvar's epoch start (byte 8), as the pace reads it. */
export const readClockStart = (w: World) => new DataView(raw(w, R.CLOCK_SYSVAR_ID)!.data.buffer).getBigInt64(8, true);
/** One SOL on answer 1 of a pot the kit opened. */
export const joinPotAt = async (w: UsdcWorld, at: Awaited<ReturnType<typeof openPot>>) =>
  joinPot(w, await fundedWallet(w, 100n), at, 1, P.SOL);
export const priceAsk = (w: World, bounds = BOUNDS): R.PotAsk => ({
  format: Format.Ranges,
  answerCount: bounds.length + 1,
  subjects: [{ source: SubjectSource.PythPrice, feedIndex: SOL }],
  deadlineAt: ask(w).deadlineAt,
  values: bounds,
});

/** A Clock pot opened in epoch E0 on E0 + 1 and E0 + 2, as lane qp's Clock tests open one. */
export async function clockPot(bounds = [400n, 500n, 600n]) {
  const w = await potWorld({ formats: 0b1111, sources: 1 << 4 });
  setMainnetEpochSchedule(w.client);
  const t = now(w.client);
  const s0 = t - 40_000n;
  clockAt(w, { slot: firstSlot(E0) + 100_000n, epoch: E0, unix: t, start: s0 });
  const a = ask(w, {
    clock: true,
    format: PotFormat.Ranges,
    answerCount: bounds.length + 1,
    values: bounds,
    epochStart: E0 + 1n,
    epochEnd: E0 + 2n,
    deadlineAt: onGrid(s0 + 3n * EPOCH_SECS),
  });
  return { w, at: await openPot(w, a), s0 };
}
