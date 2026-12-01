/**
 * Purpose: what the LiteSVM tests of kinds 12, 15, 17 and 18 share (QUESTION-FORMATS-SPEC 1.0.8 sections 3.3, 6.1, 7.9 and 12; questions
 *          34, 41 and 49, Sprint 54): a USDC world with the four kinds switched on for every origin and the formats section set (their
 *          kinds and sources 9, 11 and 12 public unless asked otherwise), and the captured accounts written into it: an older-AMM `Pool` (REAL devnet bytes), a pepper_curve
 *          `Curve` (REAL devnet bytes), a Kamino `VaultState` (REAL mainnet bytes, EDITED to charge a performance fee: both captures hold
 *          none) and the hub's `BurnState` (REAL). Kind 16's bit is switched on but never public: the program keeps its reader out. Opening is
 *          ./questions-pools-open.ts's `openPool`, which takes the metric by `metric`.
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import type { Address } from "@solana/kit";
import { address } from "@solana/kit";

import { DEFAULT_LIMITS, DEFAULT_SWITCHES } from "./config-defaults";
import { defaultFormats } from "./formats-kit";
import { grant } from "./free-openings";
import * as I from "./instructions";
import * as P from "./program";
import { FIXTURES, fixtureBytes, setFixture } from "./readers";
import { expectOk, now, send } from "./setup";
import { usdcWorld, V1_ON } from "./usdc-support";
import type { PoolsWorld } from "./questions-pools-kit";

export const HOUSE_KINDS = [
  P.ReaderKind.AmmLockedLpAtLeast,
  P.ReaderKind.PepperGraduated,
  P.ReaderKind.KaminoVaultFeesAtLeast,
  P.ReaderKind.HubBurnedAtLeast,
] as const;
const KIND_BITS = HOUSE_KINDS.reduce((bits, kind) => bits | (1 << kind), 0);
/** Kind 16's own bit is switched on in the world (never public): the program must still refuse it at its reader's step. */
const SWITCHED = KIND_BITS | (1 << P.ReaderKind.KaminoReserveFeesAtLeast);
/** `SubjectSource` 7 AmmLockedLp, 9 PepperGraduation, 11 KaminoVaultFees, 12 HubBurns. */
const SOURCE_BITS = (1 << 7) | (1 << 9) | (1 << 11) | (1 << 12);
export const HOUSE_PUBLIC = { public_kinds: KIND_BITS, public_sources: SOURCE_BITS };

/** The offsets the tests edit (the program's own constants, each held by `tests/sdk/house-contract.test.ts`). */
export const HAT = {
  ammLocked: 395,
  phase: 72,
  cpmmSeed: 81,
  realSol: 137,
  paused: 177,
  graduatedAt: 186,
  vaultBps: 256,
  vaultPerf: 58_512,
  burned: 40,
};

export const AMM = address(FIXTURES["house-amm-pool-devnet"]!.address);
export const PEPPER = address(FIXTURES["house-pepper-curve-devnet-a"]!.address);
export const VAULT = address(FIXTURES["house-kamino-vault-mainnet-a"]!.address);
export const BURN = address(FIXTURES["house-hub-burnstate-devnet"]!.address);
export const HOUSE_METRIC: Record<number, Address> = {
  [P.ReaderKind.AmmLockedLpAtLeast]: AMM,
  [P.ReaderKind.PepperGraduated]: PEPPER,
  [P.ReaderKind.KaminoVaultFeesAtLeast]: VAULT,
  [P.ReaderKind.HubBurnedAtLeast]: BURN,
};

const put64 = (data: Uint8Array, at: number, v: bigint) =>
  new DataView(data.buffer, data.byteOffset).setBigUint64(at, v, true);
const read64 = (data: Uint8Array, at: number) => new DataView(data.buffer, data.byteOffset).getBigUint64(at, true);

/** The USDC world with kinds 15, 17 and 18 on, the formats section set and the three accounts written in. */
export async function houseWorld(
  o: { public?: boolean; formats?: boolean; floors?: number[] } = {},
): Promise<PoolsWorld> {
  const base = await usdcWorld();
  const w = { ...base, launch: now(base.client) - 600n };
  const switches = { kinds_enabled: DEFAULT_SWITCHES.kinds_enabled | SWITCHED, features_enabled: V1_ON };
  expectOk(await send(w, [await I.setSwitchesIx(w.admin, switches)]));
  expectOk(
    await send(w, [
      await I.setLimitsIx(w.admin, { ...DEFAULT_LIMITS, house_kinds: DEFAULT_LIMITS.house_kinds | SWITCHED }),
    ]),
  );
  const floors = o.floors ? { subject_floors_usd: o.floors.map((f) => BigInt(f)) } : {};
  const section = { ...defaultFormats(), ...floors, ...(o.public === false ? {} : HOUSE_PUBLIC) };
  if (o.formats !== false) expectOk(await send(w, [await I.setFormatsIx(w.admin, section)]));
  expectOk(await grant(w, w.authority, w.kol.address, { loaf: 10 }));
  setHouse(w, {});
  return w;
}

/** The accounts as the real captures hold them, then edited: the curve's phase, SOL, pause and stamp; the vault's fee and counter (a
 * whole token unit count, written as its 60-bit fraction); the hub's burned total. */
export function setHouse(
  w: PoolsWorld,
  edit: {
    curve?: { phase?: number; real?: bigint; paused?: number; stamp?: bigint; seed?: bigint };
    vault?: { bps?: bigint; perf?: bigint; sf?: bigint };
    burned?: bigint;
    locked?: bigint;
  },
) {
  const c = edit.curve ?? {};
  setFixture(w.client, "house-pepper-curve-devnet-a", {
    mutate: (data) => {
      if (c.phase !== undefined) data[HAT.phase] = c.phase;
      if (c.paused !== undefined) data[HAT.paused] = c.paused;
      if (c.real !== undefined) put64(data, HAT.realSol, c.real);
      if (c.seed !== undefined) put64(data, HAT.cpmmSeed, c.seed);
      if (c.stamp !== undefined) put64(data, HAT.graduatedAt, c.stamp);
    },
  });
  const v = edit.vault ?? {};
  setFixture(w.client, "house-kamino-vault-mainnet-a", {
    mutate: (data) => {
      // Both captured vaults charge no performance fee: the tests that need one edit these bytes.
      put64(data, HAT.vaultBps, v.bps ?? 1_000n);
      const sf = v.sf ?? (v.perf ?? 0n) << 60n;
      put64(data, HAT.vaultPerf, sf & ((1n << 64n) - 1n));
      put64(data, HAT.vaultPerf + 8, sf >> 64n);
    },
  });
  setFixture(w.client, "house-amm-pool-devnet", {
    mutate: (data) => edit.locked !== undefined && put64(data, HAT.ammLocked, edit.locked),
  });
  setFixture(w.client, "house-hub-burnstate-devnet", {
    mutate: (data) => edit.burned !== undefined && put64(data, HAT.burned, edit.burned),
  });
}

/** What the captured accounts hold now at the offsets the tests read back. */
export function realValues() {
  const curve = fixtureBytes("house-pepper-curve-devnet-a");
  const burn = fixtureBytes("house-hub-burnstate-devnet");
  const amm = fixtureBytes("house-amm-pool-devnet");
  return {
    locked: read64(amm, HAT.ammLocked),
    pepperSeed: read64(curve, HAT.cpmmSeed),
    pepperReal: read64(curve, HAT.realSol),
    burned: read64(burn, HAT.burned),
  };
}
