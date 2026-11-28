/**
 * Purpose: what the LiteSVM tests of kinds 11 to 14 share (QUESTION-FORMATS-SPEC sections 3.3, 5.3, 6.1, 7.9 and 12;
 *          questions 26, 27, 28, 31 and 35, Sprint 53): a USDC world with the four kinds switched on for every origin and
 *          the formats section set (the four sources public only when asked); the captured pools written into it (DAMM
 *          v2's two mainnet pools as they are; Raydium's CLMM pool re-owned to a program the devnet build reads; a DBC
 *          pool edited into a time-launched curve, REAL bytes with two fields changed; a SYNTHETIC older-AMM pool); and an
 *          opening of any of the four is ./questions-pools-open.ts's. Kind 12 is out of the
 *          program's `has_reader` (no real byte): its bit is switched on here so a test can show it still opens nowhere.
 * Version: 0.2.0 (Sprint 53's fix round: `OPEN_KINDS`, `windowDeadline`, an optional edited DAMM pool for the mode byte)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { address, type Address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { FIXTURES, setFixture, setRawAccount } from "./readers";
import { expectOk, now, send, type World } from "./setup";
import { usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";

export const KINDS = [
  P.ReaderKind.DammV2FeesAtLeast,
  P.ReaderKind.AmmLockedLpAtLeast,
  P.ReaderKind.ClmmFeesAtLeast,
  P.ReaderKind.DbcGraduatedWithin,
] as const;
/** The kinds the program lists in `has_reader`: kind 12 has a reader but is not listed (no captured pool), so it opens nowhere. */
export const OPEN_KINDS = [
  P.ReaderKind.DammV2FeesAtLeast,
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
  collectFeeMode: 484,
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
  o: { public?: boolean; formats?: boolean; floors?: number[]; fornada?: boolean } = {},
): Promise<PoolsWorld> {
  const base = await usdcWorld();
  const w = { ...base, launch: now(base.client) - 600n };
  const FORNADA_BIT = 1_024;
  const switches = {
    kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | KIND_BITS,
    features_enabled: V1_ON | (o.fornada ? FORNADA_BIT : 0),
  };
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

/** Kind 14's deadline for a window: the window's end on the 300 s grid, from the end to less than 300 s after it. */
export const windowDeadline = (w: { launch: bigint }, window: bigint) => {
  const end = w.launch + window;
  return end + ((300n - (end % 300n)) % 300n);
};

/** The pools as the tests need them, rewritten whenever a scenario moves a counter (`edit`: a value at an offset). */
export function setPools(
  w: World & { launch: bigint },
  edit: {
    damm?: bigint;
    dammMode?: number;
    clmm?: bigint;
    amm?: bigint;
    dbc?: { launch: bigint; graduatedAt?: bigint; raised?: bigint };
  },
) {
  const damm = edit.damm;
  const mode = edit.dammMode;
  setFixture(w.client, "damm-sol-usdc", {
    mutate: (data) => {
      if (damm !== undefined) data.set(u64(damm), AT.dammProtocolA);
      if (mode !== undefined) data[AT.collectFeeMode] = mode;
    },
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
