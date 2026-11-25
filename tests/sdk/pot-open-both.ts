/**
 * Purpose: what the pot's opening parity tests share (./pot-open-parity.test.ts): a question as the SDK names it and as
 *          the kit does, and `both`, the SDK's verdict on an opening (`validatePotOpen`) then the program's from the same
 *          LiteSVM world, the kit's hand-built `pot_open` or `house_pot_open` (tests/brot/questions-pot-kit.ts). Needs
 *          the SBF build.
 * Version: 0.1.0
 * Sprint:  49 (lane qw)
 */
import type { Address, KeyPairSigner } from "@solana/kit";

import * as R from "@brot/sdk/read";
import { Format, SubjectSource } from "@brot/sdk/read";

import * as P from "../brot/program";
import { ask as defaultAsk, openerOf, openPot, type Path, type PotAsk as KitAsk } from "../brot/questions-pot-kit";
import type { World } from "../brot/setup";
import type { UsdcWorld } from "../brot/usdc-support";

export const raw = (w: World, at: Address) => {
  const a = w.client.svm.getAccount(at);
  return a.exists ? { address: at, owner: a.programAddress as string, data: new Uint8Array(a.data) } : null;
};
export const shape = (x: { owner: string; data: Uint8Array } | null) =>
  x ? { owner: x.owner, dataLength: x.data.length } : null;
export const price = (feedIndex: number, more: Partial<R.PotSubjectAsk> = {}): R.PotSubjectAsk => ({
  source: SubjectSource.PythPrice,
  feedIndex,
  ...more,
});
/** BTC, SOL and ETH: the canonical order (ascending feed id). */
export const THREE = [price(0), price(3), price(1)];
export const base = (w: World, over: Partial<R.PotAsk> = {}): R.PotAsk => ({
  format: Format.MultipleChoice,
  answerCount: 3,
  subjects: THREE,
  deadlineAt: defaultAsk(w).deadlineAt,
  ...over,
});
/** The kit's ask for the same question: raw subjects, every field a test can name. */
export const toKit = (a: R.PotAsk, usdc = false): KitAsk => ({
  format: a.format,
  deadlineAt: a.deadlineAt,
  answerCount: a.answerCount,
  subjectCount: a.subjects.length,
  usdc,
  orderDesc: a.orderDesc ? 1 : 0,
  values: [...(a.values ?? [])],
  epochStart: a.epochStart,
  subjects: a.subjects.map((s) => ({
    source: s.source,
    feed_index: s.feedIndex ?? 0,
    ...(s.group ? { group: s.group } : {}),
    ...(s.direction ? { direction: s.direction } : {}),
  })),
});

export type Over = { opener?: KeyPairSigner; tier?: number; currency?: number; version?: number; maxLamports?: bigint };

/** The SDK's verdict on an opening of `a`, then the program's, from the same world. */
export async function both(w: UsdcWorld, a: R.PotAsk, path: Path = "paid", o: Over = {}) {
  const clock = w.client.svm.getClock();
  const chain = { unixTimestamp: clock.unixTimestamp, slot: clock.slot, epoch: clock.epoch };
  const currency = (o.currency as number | undefined) ?? 0;
  const key = (() => {
    try {
      return R.potKeyOf(a, currency, chain.unixTimestamp, "devnet");
    } catch {
      return new Uint8Array(32);
    }
  })();
  const pot = await R.potAddress(key);
  const signer = (o.opener ?? openerOf(w, path)).address;
  const creditsRaw = raw(w, await R.creditsAddress(signer));
  const sdk = await R.validatePotOpen({
    signer,
    path,
    ask: a,
    tier: (o.tier as number | undefined) ?? P.Tier.Loaf,
    currency,
    maxLamports: (o.maxLamports as bigint | undefined) ?? 10n * P.SOL,
    expectedParamsVersion:
      (o.version as number | undefined) ?? R.decodeGlobalConfig(raw(w, await P.configPda())!).paramsVersion,
    config: R.decodeGlobalConfig(raw(w, await P.configPda())!),
    chain,
    solUsd: raw(w, R.SOL_USD_ACCOUNT),
    credits: creditsRaw && creditsRaw.owner === R.PROGRAM_ID ? R.decodeOpeningCredits(creditsRaw) : null,
    accounts: {
      pot: shape(raw(w, pot)),
      vault: shape(raw(w, await R.potVaultAddress(pot))),
      cake: shape(raw(w, await R.potCakeAddress(pot))),
      question: shape(raw(w, await R.questionAddress(key))),
    },
  });
  const sent = (await openPot(w, toKit(a, currency === 1), path, o)).sent;
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}
