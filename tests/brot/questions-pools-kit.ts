/**
 * Purpose: what the LiteSVM tests of kinds 11 to 14 share (QUESTION-FORMATS-SPEC sections 3.3, 5.3, 6.1, 7.9 and 12;
 *          questions 26, 27, 28, 31 and 35, Sprint 53): a USDC world with the four kinds switched on for every origin and
 *          the formats section set (the four sources public only when asked); the captured pools written into it (DAMM
 *          v2's two mainnet pools as they are; Raydium's CLMM pool re-owned to a program the devnet build reads; a DBC
 *          pool edited into a time-launched curve, REAL bytes with two fields changed; a SYNTHETIC older-AMM pool); and an
 *          opening of any of the four by the paid path or by the house's, which appends kind 14's `PoolConfig` account and
 *          the operator keys' 64-byte trailer that the SDK's builder does not know yet (lane qw's).
 * Version: 0.1.0
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { AccountRole, address, getAddressEncoder, type Address, type Instruction } from "@solana/kit";

import { Currency } from "@brot/sdk/read";
import { buildHouseOpenCampaign, buildOpenCampaign } from "@brot/sdk/tx";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { newId } from "./flows";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import { version } from "./p1-support";
import * as P from "./program";
import { questionMarkerOf } from "./question";
import { FIXTURES, setFixture, setRawAccount } from "./readers";
import { expectOk, now, send, type World } from "./setup";
import { USD, usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";

export const KINDS = [
  P.ReaderKind.DammV2FeesAtLeast,
  P.ReaderKind.AmmLockedLpAtLeast,
  P.ReaderKind.ClmmFeesAtLeast,
  P.ReaderKind.DbcGraduatedWithin,
] as const;
const KIND_BITS = KINDS.reduce((bits, kind) => bits | (1 << kind), 0);
/** `SubjectSource` of kinds 11 to 14: 6 DAMM v2 fees, 7 older AMM lock, 8 CLMM fees, 5 DBC graduation. */
const SOURCE_BITS = (1 << 6) | (1 << 7) | (1 << 8) | (1 << 5);
export const PUBLIC = { public_kinds: KIND_BITS, public_sources: SOURCE_BITS };
export const RAYDIUM_CLMM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
export const AMM_V1 = address("Eo7WjKq67rjJQSZxS6z3YkapzY3eMj6Xy8X5EQVn5UaB");

/** The offsets the tests edit: DAMM v2's `total_protocol_a_fee`, the CLMM's `total_fees_token_0`, the older AMM's locked LP,
 * the DBC pool's activation point, migration progress and stamp, and the DBC config's activation type. */
export const AT = {
  dammProtocolA: 600,
  dammProtocolB: 608,
  clmmFees0: 1032,
  ammLocked: 395,
  activation: 296,
  raised: 240,
  stage: 308,
  stamp: 344,
  activationType: 234,
};
/** What the real pools hold at the offsets above. */
export const REAL = { dammProtocolA: 461_079_529_385n, clmmFees0: 27_787_021_622_565n };

export const DAMM_POOL = address(FIXTURES["damm-sol-usdc"]!.address);
export const CLMM_POOL = address(FIXTURES["pool-clmm-sol-usdc"]!.address);
export const DBC_POOL = address(FIXTURES["dbc-pool-stage0"]!.address);
export const DBC_CONFIG = address(FIXTURES["dbc-config-85sol"]!.address);
/** A synthetic older-AMM pool: no account of Meteora's older AMM is in the fixtures. */
export const AMM_POOL = address("Bgb8nrJmpYmK3HVyKT3ymEtQF5tTLfVTdKVc8dVjwhk3");

const u64 = (v: bigint) => {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, v, true);
  return out;
};

/** The USDC world with kinds 11 to 14 on for every origin, the formats section set; their kinds and sources public unless
 * `public` is false (a wallet's opening then needs them, the house's does not); the pools written in. */
export type PoolsWorld = UsdcWorld & { launch: bigint };

export async function poolsWorld(
  o: { public?: boolean; formats?: boolean; floors?: number[] } = {},
): Promise<PoolsWorld> {
  const base = await usdcWorld();
  const w = { ...base, launch: now(base.client) - 600n };
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BITS, features_enabled: V1_ON };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  const limits = { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | KIND_BITS };
  expectOk(await send(w, [await I.setLimitsIx(w.admin, limits)]));
  const floors = o.floors ? { subject_floors_usd: o.floors.map((f) => BigInt(f)) } : {};
  const section = { ...defaultFormats(), ...floors, ...(o.public === false ? {} : PUBLIC) };
  if (o.formats !== false) expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
  expectOk(await grant(w, w.authority, w.kol.address, { loaf: 10 }));
  setPools(w, {});
  return w;
}

/** The pools as the tests need them, rewritten whenever a scenario moves a counter (`edit`: a value at an offset). */
export function setPools(
  w: World & { launch: bigint },
  edit: { damm?: bigint; clmm?: bigint; amm?: bigint; dbc?: { launch: bigint; graduatedAt?: bigint; raised?: bigint } },
) {
  const damm = edit.damm;
  setFixture(w.client, "damm-sol-usdc", {
    mutate: (data) => damm !== undefined && data.set(u64(damm), AT.dammProtocolA),
  });
  const clmm = edit.clmm;
  setFixture(w.client, "pool-clmm-sol-usdc", {
    owner: RAYDIUM_CLMM_DEVNET,
    mutate: (data) => clmm !== undefined && data.set(u64(clmm), AT.clmmFees0),
  });
  const synthetic = new Uint8Array(952);
  synthetic.set([0xf1, 0x9a, 0x6d, 0x04, 0x11, 0xb1, 0x6d, 0xbc]);
  synthetic.set(u64(edit.amm ?? 1_000_000n), AT.ammLocked);
  setRawAccount(w.client, AMM_POOL, synthetic, AMM_V1);
  const dbc = edit.dbc ?? { launch: w.launch };
  setFixture(w.client, "dbc-pool-stage0", {
    mutate: (data, view) => {
      view.setBigUint64(AT.activation, dbc.launch, true);
      if (dbc.raised !== undefined) view.setBigUint64(AT.raised, dbc.raised, true);
      if (dbc.graduatedAt !== undefined) {
        data[AT.stage] = 1;
        view.setBigUint64(AT.stamp, dbc.graduatedAt, true);
      }
    },
  });
  setFixture(w.client, "dbc-config-85sol", { mutate: (data) => (data[AT.activationType] = 1) });
}

/** The metric account of each kind. */
export const METRIC: Record<number, Address> = {
  [P.ReaderKind.DammV2FeesAtLeast]: DAMM_POOL,
  [P.ReaderKind.AmmLockedLpAtLeast]: AMM_POOL,
  [P.ReaderKind.ClmmFeesAtLeast]: CLMM_POOL,
  [P.ReaderKind.DbcGraduatedWithin]: DBC_POOL,
};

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

const concat = (...parts: ArrayLike<number>[]) => Uint8Array.from(parts.flatMap((p) => Array.from(p)));

/** An opening of `a`: the SDK's builder, then what it does not know: kind 14's config at the tenth slot and the operators'
 * trailer. */
export async function openPool(w: PoolsWorld, a: Ask) {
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
  const sent = await send(w, [I.withSlot(ix, 4, { address: marker })]);
  return { sent, campaign: await P.campaignPda(id), marker };
}

/** `openPool` that must succeed. */
export async function openedPool(w: PoolsWorld, a: Ask) {
  const o = await openPool(w, a);
  expectOk(o.sent);
  return o;
}
