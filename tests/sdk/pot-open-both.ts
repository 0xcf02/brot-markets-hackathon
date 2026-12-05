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
import { levelAccountOf, raceAccountsOf } from "@brot/sdk/tx";

import * as P from "../brot/program";
import { FEEDS } from "../brot/questions-cake-kit";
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
/** The kit names a price pot's subjects by ticker (it hashes them so) and a Clock one by a flag. */
const feedsOf = (a: R.PotAsk): KitAsk["feeds"] => {
  const names = a.subjects.map((s) => Object.entries(FEEDS).find(([, f]) => f.index === s.feedIndex)?.[0]);
  return a.subjects.every((s) => s.source === SubjectSource.PythPrice) && names.every((n) => n !== undefined)
    ? (names as (keyof typeof FEEDS)[])
    : undefined;
};
export const toKit = (a: R.PotAsk, usdc = false): KitAsk => ({
  ...(feedsOf(a) ? { feeds: feedsOf(a) } : {}),
  ...(a.subjects[0]?.source === SubjectSource.Clock ? { clock: true } : {}),
  format: a.format,
  deadlineAt: a.deadlineAt,
  answerCount: a.answerCount,
  subjectCount: a.subjects.length,
  usdc,
  orderDesc: a.orderDesc ? 1 : 0,
  values: [...(a.values ?? [])],
  epochStart: a.epochStart,
  epochEnd: a.epochEnd,
  subjects: a.subjects.map((s) => ({
    source: s.source,
    feed_index: s.feedIndex ?? 0,
    ...(s.group ? { group: s.group } : {}),
    ...(s.direction ? { direction: s.direction } : {}),
  })),
  // Sprint 51: the marks a race, when, how many and ranking store with each subject, hashed into the question's key.
  ...(a.subjects.some((s) => s.field || s.direction)
    ? { marks: a.subjects.map((s) => ({ field: s.field ?? 0, direction: s.direction ?? 0 })) }
    : {}),
});

export type Over = {
  opener?: KeyPairSigner;
  tier?: number;
  currency?: number;
  version?: number;
  maxLamports?: bigint;
  /** F5 on a price: the live account passed (the feed's own by default); `null` passes none, another address another. */
  liveAt?: Address | null;
  /** A race on absolute targets: the accounts passed in place of each subject's own sponsored account (Sprint 51). */
  raceAt?: Address[];
  /** A house demonstration on DBC curves (Sprint 52): its curves in subject order, its operators, and the kit's own ask for it. */
  curves?: Address[];
  /** A house demonstration on counters (Sprint 55): each subject's pool or vault in subject order, as the opening passes them. */
  pools?: Address[];
  operators?: Address[];
  kit?: KitAsk;
};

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
  // F5: the live price account (a missing one reads as no account) and, on the Clock, the pace `projected_start` reads.
  const liveAt = o.liveAt === undefined ? await levelAccountOf(a) : o.liveAt;
  const live = liveAt
    ? (raw(w, liveAt) ?? { address: liveAt, owner: R.SYSTEM_PROGRAM_ID, data: new Uint8Array(0) })
    : null;
  // A race on absolute targets passes one sponsored price account a subject (read as they stand, a missing one as none).
  const raceAt = o.raceAt ?? (await raceAccountsOf(a));
  const lives = raceAt.map((at) => raw(w, at) ?? { address: at, owner: R.SYSTEM_PROGRAM_ID, data: new Uint8Array(0) });
  const curves = o.curves?.map(
    (at) => raw(w, at) ?? { address: at, owner: R.SYSTEM_PROGRAM_ID, data: new Uint8Array(0) },
  );
  const pools = o.pools?.map(
    (at) => raw(w, at) ?? { address: at, owner: R.SYSTEM_PROGRAM_ID, data: new Uint8Array(0) },
  );
  const sysvar = raw(w, R.CLOCK_SYSVAR_ID);
  const schedule = raw(w, R.EPOCH_SCHEDULE_SYSVAR_ID);
  const pace =
    sysvar && schedule
      ? {
          epochStartTimestamp: new DataView(sysvar.data.buffer, sysvar.data.byteOffset).getBigInt64(8, true),
          epochSchedule: R.epochScheduleFromBytes(schedule.data),
        }
      : null;
  const sdk = await R.validatePotOpen({
    live,
    lives,
    curves,
    pools,
    operators: o.operators,
    pace,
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
  const extra = o.pools ?? o.curves ?? (liveAt ? [liveAt] : raceAt);
  const sent = (await openPot(w, o.kit ?? toKit(a, currency === 1), path, { ...o, extra })).sent;
  const program = sent.ok ? "accepted" : (R.errorName(sent.code ?? -1) ?? `code ${sent.code}`);
  return { sdk: sdk.ok ? "accepted" : sdk.refusal.errorName, program };
}
