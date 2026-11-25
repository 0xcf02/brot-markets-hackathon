/**
 * Purpose: what the pot's join parity tests share (./pot-join-parity.test.ts, ./pot-floor.test.ts): `both`, the SDK's
 *          verdict on a join (`checkPotJoin`) then the program's from the same LiteSVM world, the kit's hand-built
 *          `pot_join` (tests/brot/questions-pot-flow.ts), and `opened`, a world with one open pot. Needs the SBF build.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";

import * as P from "../brot/program";
import { entryOf, joinPot, type JoinOver } from "../brot/questions-pot-flow";
import { ask, openPot, potWorld, readPot, type PotAt } from "../brot/questions-pot-kit";
import { expectOk, type World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";

export const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};

/** What `checkPotJoin` is fed for a join, read from the world now. */
export async function inputOf(
  w: UsdcWorld,
  o: PotAt,
  baker: KeyPairSigner,
  answer: number,
  amount: bigint,
  over: JoinOver,
) {
  const clock = w.client.svm.getClock();
  const entryRaw = raw(w, (await entryOf(w, o.pot, baker.address, answer)).entry);
  return {
    pot: R.decodePot(raw(w, o.pot)!),
    potAddress: o.pot,
    cakeAddress: over.cake ?? o.cake,
    cake: R.viewCake(raw(w, o.cake)!),
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    entry: entryRaw && entryRaw.data.length > 0 ? R.decodePotEntry(entryRaw) : null,
    now: clock.unixTimestamp,
    epoch: clock.epoch,
    baker: baker.address,
    answer,
    amount,
    minReturnBps: over.minReturnBps,
    expectedEntryTotal: over.expected,
    maxTurboLamports: over.turbo,
    guess: over.guess,
  };
}

/** The floor `min_return_bps` the SDK computes for a join now (`undefined` when the join is refused). */
export async function floorOf(w: UsdcWorld, o: PotAt, baker: KeyPairSigner, answer: number, amount: bigint) {
  const verdict = R.checkPotJoin(await inputOf(w, o, baker, answer, amount, {}));
  return verdict.ok ? verdict.estimateBps : undefined;
}

/** The SDK's verdict on a join, then the program's, from the same world. */
export async function both(
  w: UsdcWorld,
  o: PotAt,
  baker: KeyPairSigner,
  answer: number,
  amount: bigint,
  over: JoinOver = {},
) {
  const sdk = R.checkPotJoin(await inputOf(w, o, baker, answer, amount, over));
  const sent = await joinPot(w, baker, o, answer, amount, over);
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}

export async function opened(over = {}) {
  const w = await potWorld();
  const o = await openPot(w, ask(w, over));
  expectOk(o.sent);
  return { w, o, min: readPot(w, o.pot).min_entry_lamports as bigint };
}
