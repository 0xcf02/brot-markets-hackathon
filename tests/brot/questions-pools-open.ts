/**
 * Purpose: the opening of kinds 11 to 15, 17 and 18 for the LiteSVM tests (Sprint 53), its failed bump tries counted (Sprint 54): the SDK's house or paid builder, then what it does
 *          not know yet (lane qw's): kind 14's `PoolConfig` account at index 10 (the eleventh account) and the operator keys' 64-byte trailer,
 *          then the question marker's slot. `openingOf` builds the instruction, `openPool` sends it, `openedPool` sends it and
 *          must succeed. The world and the captured pools are ./questions-pools-kit.ts's.
 * Version: 0.2.0 (Sprint 54's fix round: `openingOf` returns the id and the failed bump tries; 0.1.0, split out of the kit in Sprint 53's fix round)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { AccountRole, getAddressEncoder, getProgramDerivedAddress, type Address, type Instruction } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenCampaign } from "@brot/sdk/tx";

import { newId } from "./flows";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { questionKeyOf, questionMarkerOf } from "./question";
import { DBC_CONFIG, METRIC, type PoolsWorld } from "./questions-pools-kit";
import { expectOk, send } from "./setup";
import { USD } from "./usdc-support";

const concat = (...parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));

export type Ask = {
  kind: number;
  target: bigint;
  deadlineAt: bigint;
  usdc?: boolean;
  path?: "paid" | "house";
  operators?: Address[];
  /** The trailer's raw bytes, whatever their length, in place of `operators`. */
  trailer?: Uint8Array;
  metric?: Address;
  /** Kind 14's `PoolConfig`, passed by default; `false` omits it. */
  config?: Address | false;
};

const text = (s: string) => new TextEncoder().encode(s);

/** The failed bump tries a search for the PDA of `seeds` makes: the program tries 255 downwards, so the bump found is 255 less them. */
async function failedTries(seeds: Uint8Array[]) {
  const [, bump] = await getProgramDerivedAddress({ programAddress: P.PROGRAM_ID, seeds });
  return 255 - bump;
}

/** The opening of `a` as one instruction (the SDK's builder, then what it does not know: kind 14's config at index 10 and
 * the operators' trailer, then the question marker's slot), unsent. */
export async function openingOf(w: PoolsWorld, a: Ask) {
  const id = newId();
  const currency = a.usdc ? Currency.Usdc : Currency.Sol;
  const usdc = a.usdc ? w.usdc : undefined;
  const metric = a.metric ?? METRIC[a.kind]!;
  const question = {
    id,
    kind: a.kind,
    direction: P.Direction.Above,
    feedId: new Uint8Array(32),
    target: a.target,
    deadlineAt: a.deadlineAt,
    epoch: 0n,
    expectedParamsVersion: await version(w),
    currency,
  };
  let ix: Instruction =
    (a.path ?? "house") === "house"
      ? await buildHouseOpenCampaign({ opener: w.opener, args: question, metricAccount: metric, usdc })
      : await buildOpenCampaign({
          creator: w.creator,
          args: { ...question, tier: P.Tier.Loaf, maxLamports: a.usdc ? 500n * USD : 10n * P.SOL },
          metricAccount: metric,
          usdc,
        });
  const accounts = [...ix.accounts!];
  const config =
    a.kind === P.ReaderKind.DbcGraduatedWithin && a.config !== false ? (a.config ?? DBC_CONFIG) : undefined;
  if (config) accounts.splice(10, 0, { address: config, role: AccountRole.READONLY });
  const keys = (a.operators ?? []).map((k) => getAddressEncoder().encode(k) as Uint8Array);
  const trailer =
    a.trailer ??
    (a.operators ? concat(...keys, ...Array.from({ length: 2 - keys.length }, () => new Uint8Array(32))) : undefined);
  ix = { ...ix, accounts, data: trailer ? concat(ix.data!, trailer) : ix.data };
  const asked = { kind: a.kind, direction: P.Direction.Above, metric, target: a.target };
  const marker = await questionMarkerOf({ ...asked, deadlineAt: a.deadlineAt, epoch: 0n, currency });
  const campaign = await P.campaignPda(id);
  // The PDAs the opening searches for: the campaign's, its vault's, the question marker's and, in USDC, the vault's token account.
  const searched = [
    [text("campaign"), P.u64le(id)],
    [text("vault"), getAddressEncoder().encode(campaign) as Uint8Array],
    [text("question"), questionKeyOf({ ...asked, deadlineAt: a.deadlineAt, epoch: 0n, currency })],
    ...(a.usdc ? [[text("vault_token"), getAddressEncoder().encode(campaign) as Uint8Array]] : []),
  ];
  const tries = (await Promise.all(searched.map(failedTries))).reduce((sum, n) => sum + n, 0);
  return { ix: I.withSlot(ix, 4, { address: marker }), id, campaign, marker, tries };
}

/** An opening of `a`, sent. */
export async function openPool(w: PoolsWorld, a: Ask) {
  const { ix, campaign, marker } = await openingOf(w, a);
  return { sent: await send(w, [ix]), campaign, marker };
}

/** `openPool` that must succeed. */
export async function openedPool(w: PoolsWorld, a: Ask) {
  const o = await openPool(w, a);
  expectOk(o.sent);
  return o;
}
