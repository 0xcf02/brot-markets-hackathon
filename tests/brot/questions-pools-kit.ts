/**
 * Purpose: what the LiteSVM tests of kinds 11 to 15, 17 and 18 share (QUESTION-FORMATS-SPEC sections 3.3, 5.3, 6.1, 7.9 and 12;
 *          questions 26, 27, 28, 31, 34, 35, 41 and 49, Sprints 53 and 54): a USDC world with the kinds switched on for every
 *          origin and the formats section set (the sources public only when asked); the captured pools written into it (DAMM
 *          v2's two mainnet pools as they are; Raydium's CLMM pool re-owned to a program the devnet build reads; a DBC
 *          pool edited into a time-launched curve, REAL bytes with two fields changed; the REAL older-AMM pool, pepper
 *          curve, Kamino vault and hub burn state, each EDITED where a scenario moves its counter); an opening of any of
 *          them is ./questions-pools-open.ts's. Kind 16 is switched on too, so a test can show it opens nowhere.
 * Version: 0.3.0 (Sprint 54's fix round: the header names what is held now; 0.2.0, Sprint 53's fix round: `OPEN_KINDS`, `windowDeadline`, an optional edited DAMM pool for the mode byte)
 * Sprint:  53 (kinds 11 to 14 and the house demonstrations)
 */
import { address, type Address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { FIXTURES, fixtureBytes, setFixture, setRawAccount } from "./readers";
import { expectOk, now, send, type World } from "./setup";
import { usdcWorld, V1_ON, type UsdcWorld } from "./usdc-support";

export const KINDS = [
  P.ReaderKind.DammV2FeesAtLeast,
  P.ReaderKind.AmmLockedLpAtLeast,
  P.ReaderKind.ClmmFeesAtLeast,
  P.ReaderKind.DbcGraduatedWithin,
  // Sprint 54: the house-demonstration readers (kind 16's is built and not listed: its field falls on redemption).
  P.ReaderKind.PepperGraduated,
  P.ReaderKind.KaminoVaultFeesAtLeast,
  P.ReaderKind.HubBurnedAtLeast,
] as const;
/** The kinds the program lists in `has_reader` (kind 12 returned in Sprint 54, its offset proven on three captured pools). */
export const OPEN_KINDS = [
  P.ReaderKind.DammV2FeesAtLeast,
  P.ReaderKind.AmmLockedLpAtLeast,
  P.ReaderKind.ClmmFeesAtLeast,
  P.ReaderKind.DbcGraduatedWithin,
  P.ReaderKind.PepperGraduated,
  P.ReaderKind.KaminoVaultFeesAtLeast,
  P.ReaderKind.HubBurnedAtLeast,
] as const;
const KIND_BITS = KINDS.reduce((bits, kind) => bits | (1 << kind), 0);
/** `SubjectSource` of kinds 11 to 18: 6 DAMM v2 fees, 7 older AMM lock, 8 CLMM fees, 5 DBC graduation, 9 pepper, 11 Kamino vault, 12 hub. */
const SOURCE_BITS = (1 << 6) | (1 << 7) | (1 << 8) | (1 << 5) | (1 << 9) | (1 << 11) | (1 << 12);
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
export const REAL = {
  dammProtocolA: 461_079_529_385n,
  clmmFees0: 27_787_021_622_565n,
  /** `total_locked_lp` of the captured mainnet older-AMM pool (`house-amm-pool-mainnet`). */
  ammLocked: 203_087_396_202_328_546n,
  /** Sprint 54: the captured devnet curve `a`'s threshold, the hub's mainnet `total_hub_burned`, and the counter a charging vault holds after its EDIT. */
  pepperSeed: 24_000_000_000n,
  hubBurned: 260_455_857_009_602n,
  vaultFees: 5_000_000_000n,
};

export const DAMM_POOL = address(FIXTURES["damm-sol-usdc"]!.address);
export const CLMM_POOL = address(FIXTURES["pool-clmm-sol-usdc"]!.address);
export const DBC_POOL = address(FIXTURES["dbc-pool-stage0"]!.address);
export const DBC_CONFIG = address(FIXTURES["dbc-config-85sol"]!.address);
/** The REAL older-AMM pool (`house-amm-pool-mainnet`, Meteora's Eo7WjKq6...), 952 bytes. */
export const AMM_POOL = address(FIXTURES["house-amm-pool-mainnet"]!.address);
export const CURVE = address(FIXTURES["house-pepper-curve-devnet-a"]!.address);
export const VAULT = address(FIXTURES["house-kamino-vault-mainnet-a"]!.address);
export const HUB = address(FIXTURES["house-hub-burnstate-mainnet"]!.address);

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

/** Kind 14's deadline for a window: the window's end, to the second (Sprint 54: no tolerance). */
export const windowDeadline = (w: { launch: bigint }, window: bigint) => w.launch + window;

/** The pools as the tests need them, rewritten whenever a scenario moves a counter (`edit`: a value at an offset). */
export function setPools(
  w: World & { launch: bigint },
  edit: {
    damm?: bigint;
    dammMode?: number;
    clmm?: bigint;
    amm?: bigint;
    dbc?: { launch: bigint; graduatedAt?: bigint; raised?: bigint };
    /** Kind 15's curve (REAL, phase 0): `phase` and the stamp EDITED to move it (1 full, 2 graduated). */
    curve?: { phase: number; stamp?: bigint };
    /** Kind 17's vault: REAL, with `performance_fee_bps` EDITED to 1,000 (both captures hold 0) and the counter to this many token units. */
    vault?: bigint;
    /** Kind 18's `total_hub_burned`, REAL unless edited. */
    hub?: bigint;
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
  // The captured mainnet older-AMM pool, its counter EDITED when a scenario moves it (the owner is the program's own: Eo7WjKq6...).
  const amm = fixtureBytes("house-amm-pool-mainnet");
  if (edit.amm !== undefined) amm.set(u64(edit.amm), AT.ammLocked);
  setRawAccount(w.client, AMM_POOL, amm, AMM_V1);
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
  const curve = edit.curve;
  setFixture(w.client, "house-pepper-curve-devnet-a", {
    mutate: (data, view) => {
      if (curve === undefined) return;
      data[72] = curve.phase;
      if (curve.stamp !== undefined) view.setBigInt64(186, curve.stamp, true);
    },
  });
  const vault = edit.vault ?? REAL.vaultFees;
  setFixture(w.client, "house-kamino-vault-mainnet-a", {
    mutate: (data, view) => {
      view.setBigUint64(256, 1_000n, true);
      const sf = vault << 60n;
      view.setBigUint64(58_512, sf & 0xffff_ffff_ffff_ffffn, true);
      view.setBigUint64(58_520, sf >> 64n, true);
    },
  });
  const hub = edit.hub;
  setFixture(w.client, "house-hub-burnstate-mainnet", {
    mutate: (data, view) => hub !== undefined && view.setBigUint64(40, hub, true),
  });
}

/** The metric account of each kind. */
export const METRIC: Record<number, Address> = {
  [P.ReaderKind.DammV2FeesAtLeast]: DAMM_POOL,
  [P.ReaderKind.AmmLockedLpAtLeast]: AMM_POOL,
  [P.ReaderKind.ClmmFeesAtLeast]: CLMM_POOL,
  [P.ReaderKind.DbcGraduatedWithin]: DBC_POOL,
  [P.ReaderKind.PepperGraduated]: CURVE,
  [P.ReaderKind.KaminoVaultFeesAtLeast]: VAULT,
  [P.ReaderKind.HubBurnedAtLeast]: HUB,
};
