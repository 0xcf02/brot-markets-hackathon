/**
 * Purpose: what the SDK-against-the-binary tests of the fix round share (Sprint 51, lane qw): the Cake and the clock as the SDK reads them from a
 *          LiteSVM world, the result the program stored, a verdict as a plain value, `cake_resolve`, and `both`, the SDK's verdict on a join and then
 *          the program's, with the accounts the join passes (a missing account is the program's `NotEnoughAccountKeys`, which the mirror throws by name).
 * Version: 0.1.0
 * Sprint:  51 (lane qw, the fix round)
 */
import type { Address } from "@solana/kit";

import * as R from "@brot/sdk/read";

import * as P from "../brot/program";
import { cakeResolveIx } from "../brot/questions-cake-flow";
import { readCake } from "../brot/questions-cake-read";
import { joinPot } from "../brot/questions-pot-flow";
import type { PotAt } from "../brot/questions-pot-kit";
import { send, type fundedWallet, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";
import { raw } from "./pot-open-both";

export const cakeOf = (w: World, at: PotAt) => R.viewCake(raw(w, at.cake)!);
export const chainOf = (w: World): R.ChainTime => {
  const c = w.client.svm.getClock();
  return { slot: c.slot, epoch: c.epoch, unixTimestamp: c.unixTimestamp };
};
export const said = (v: R.PotJudged) =>
  v.kind === "Void" ? { void: v.reason as number } : v.kind === "Winners" ? { winners: v.mask } : v;
export const resolve = (w: World, at: PotAt) => send(w, [cakeResolveIx(at.cake, at.pot)]);
export const stored = (w: World, at: PotAt) => {
  const c = readCake(w, at.cake);
  return c.state === 2 ? { void: c.void_reason as number } : { winners: c.winners as number };
};

/** The SDK's verdict on a join, then the program's, with the accounts the join passes. */
export async function both(
  w: UsdcWorld,
  at: PotAt,
  baker: Awaited<ReturnType<typeof fundedWallet>>,
  live: Address[] = [],
) {
  const clock = w.client.svm.getClock();
  const cake = cakeOf(w, at);
  let sdk: string;
  try {
    const checked = R.checkPotJoin({
      pot: R.decodePot(raw(w, at.pot)!),
      potAddress: at.pot,
      cakeAddress: at.cake,
      cake,
      config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
      entry: null,
      now: clock.unixTimestamp,
      epoch: clock.epoch,
      slot: clock.slot,
      lives: live.map((a) => raw(w, a)),
      expectedLives: await R.raceJoinAccounts(cake),
      baker: baker.address,
      answer: 0,
      amount: P.SOL,
    });
    sdk = checked.ok ? "accepted" : checked.refusal.errorName;
  } catch (error) {
    // A missing account is a program error with no code, which the mirror throws by its own name.
    if (!(error instanceof Error) || error.name !== "NotEnoughAccountKeys") throw error;
    sdk = error.name;
  }
  const sent = await joinPot(w, baker, at, 0, P.SOL, { live });
  const program = sent.ok
    ? "accepted"
    : sent.error.includes("NotEnoughAccountKeys")
      ? "NotEnoughAccountKeys"
      : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk, program };
}
