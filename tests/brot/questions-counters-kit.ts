/**
 * Purpose: what the LiteSVM tests of the Cake's counter subjects share (QUESTION-FORMATS-SPEC 1.0.6 sections 3.2, 3.4, 6.3, 6.4,
 *          6.7 and 6.11; questions 56, 62, 67, 81 and 100, Sprint 54): DAMM v2 and CLMM pools written at new addresses from
 *          the captured mainnet bytes (`damm-sol-usdc`, `pool-clmm-sol-usdc` re-owned to Raydium's devnet program) with the
 *          counters a scenario names, in ascending address order as a canonical question wants them, and a world with
 *          the counter sources public only when asked.
 * Version: 0.1.0
 * Sprint:  54 (the Cake's subjects on sources 6 and 8)
 */
import { address, generateKeyPairSigner, type Address } from "@solana/kit";

import * as P from "./program";
import { addressBytes, cakeWorld, Source } from "./questions-cake-kit";
import { setFixture } from "./readers";
import type { World } from "./setup";

export const WSOL = address("So11111111111111111111111111111111111111112");
export const USDC_MAINNET = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
/** The operator key a counter duel names (a house demonstration: section 7.9; the program refuses a duel with none). */
export const OPERATOR = address("Stake11111111111111111111111111111111111111");
export const OPERATORS = [OPERATOR, address("11111111111111111111111111111111")];
export const RAYDIUM_CLMM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
/** DAMM v2's counters: `total_lp_{a,b}_fee` (u128) and `total_protocol_{a,b}_fee` (u64); `collect_fee_mode` (u8). */
export const DAMM_AT = {
  lpA: 568,
  lpB: 584,
  protocolA: 600,
  protocolB: 608,
  mode: 484,
  protocolPercent: 48,
  activationPoint: 472,
  activationType: 480,
  status: 481,
} as const;
export const CLMM_AT = { fees0: 1_032, fees1: 1_048 } as const;

export type Counters = {
  lpA?: bigint;
  lpB?: bigint;
  protocolA?: bigint;
  protocolB?: bigint;
  mode?: number;
  /** What `damm_v2_live.rs` reads: the protocol share (a percent), the activation (a point and its type) and the status. */
  protocolPercent?: number;
  activationPoint?: bigint;
  activationType?: number;
  status?: number;
};

/** A DAMM v2 pool at `at`: the captured SOL/USDC pool's bytes with the counters named (the others as captured). */
export function setDamm(w: World, at: Address, c: Counters = {}) {
  setFixture(w.client, "damm-sol-usdc", {
    at,
    mutate: (data, view) => {
      const u128 = (offset: number, v: bigint) => {
        view.setBigUint64(offset, v & 0xffff_ffff_ffff_ffffn, true);
        view.setBigUint64(offset + 8, v >> 64n, true);
      };
      if (c.lpA !== undefined) u128(DAMM_AT.lpA, c.lpA);
      if (c.lpB !== undefined) u128(DAMM_AT.lpB, c.lpB);
      if (c.protocolA !== undefined) view.setBigUint64(DAMM_AT.protocolA, c.protocolA, true);
      if (c.protocolB !== undefined) view.setBigUint64(DAMM_AT.protocolB, c.protocolB, true);
      if (c.mode !== undefined) data[DAMM_AT.mode] = c.mode;
      if (c.protocolPercent !== undefined) data[DAMM_AT.protocolPercent] = c.protocolPercent;
      if (c.activationPoint !== undefined) view.setBigUint64(DAMM_AT.activationPoint, c.activationPoint, true);
      if (c.activationType !== undefined) data[DAMM_AT.activationType] = c.activationType;
      if (c.status !== undefined) data[DAMM_AT.status] = c.status;
    },
  });
}

/** A CLMM pool at `at`: the captured SOL/USDC pool re-owned to Raydium's devnet program, its two totals as named. */
export function setClmm(w: World, at: Address, c: { fees0?: bigint; fees1?: bigint } = {}) {
  setFixture(w.client, "pool-clmm-sol-usdc", {
    at,
    owner: RAYDIUM_CLMM_DEVNET,
    mutate: (_, view) => {
      if (c.fees0 !== undefined) view.setBigUint64(CLMM_AT.fees0, c.fees0, true);
      if (c.fees1 !== undefined) view.setBigUint64(CLMM_AT.fees1, c.fees1, true);
    },
  });
}

/** A Kamino Vaults `VaultState`'s offsets (`readers/values/kamino_vault_fees.rs`): the mint, the performance fee and the three cumulative counters. */
export const VAULT_AT = { mint: 80, perfBps: 256, interest: 58_480, mgmt: 58_496, perf: 58_512 } as const;
export type Vault = { mint?: Address; perfBps?: bigint; perf?: bigint; mgmt?: bigint; interest?: bigint };

/**
 * A vault at `at`: mainnet's first captured `VaultState` (it holds no performance fee and a zero counter, so a charging vault is an
 * EDITED one: said here, as the reader's own tests say it). Counters are whole token units (the program floors the 60-bit fraction).
 */
export function setVault(w: World, at: Address, v: Vault = {}) {
  setFixture(w.client, "house-kamino-vault-mainnet-a", {
    at,
    mutate: (data, view) => {
      const sf = (offset: number, units: bigint) => {
        const raw = units << 60n;
        view.setBigUint64(offset, raw & 0xffff_ffff_ffff_ffffn, true);
        view.setBigUint64(offset + 8, raw >> 64n, true);
      };
      if (v.mint !== undefined) data.set(addressBytes(v.mint), VAULT_AT.mint);
      if (v.perfBps !== undefined) view.setBigUint64(VAULT_AT.perfBps, v.perfBps, true);
      if (v.perf !== undefined) sf(VAULT_AT.perf, v.perf);
      if (v.mgmt !== undefined) sf(VAULT_AT.mgmt, v.mgmt);
      if (v.interest !== undefined) sf(VAULT_AT.interest, v.interest);
    },
  });
}

/** `n` fresh addresses in ascending byte order, the order a canonical question names its subjects. */
export async function addresses(n: number): Promise<Address[]> {
  const made = await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address));
  return made.sort((a, b) => Buffer.compare(Buffer.from(addressBytes(a)), Buffer.from(addressBytes(b))));
}

/** The `values_public` bits of the two counter sources. */
export const COUNTER_BITS = (1 << Source.DammV2Fees) | (1 << Source.ClmmFees);

/** The kind 19 world with the counter sources public only when `public` is true (a wallet's opening then needs them). */
export const counterWorld = (o: { public?: boolean; formats?: number } = {}) =>
  cakeWorld({ ...(o.formats === undefined ? {} : { formats: o.formats }), sources: o.public ? COUNTER_BITS : 0 });

export { P };
