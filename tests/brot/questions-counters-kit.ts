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
export const RAYDIUM_CLMM_DEVNET = address("devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH");
/** DAMM v2's counters: `total_lp_{a,b}_fee` (u128) and `total_protocol_{a,b}_fee` (u64); `collect_fee_mode` (u8). */
export const DAMM_AT = { lpA: 568, lpB: 584, protocolA: 600, protocolB: 608, mode: 484 } as const;
export const CLMM_AT = { fees0: 1_032, fees1: 1_048 } as const;

export type Counters = { lpA?: bigint; lpB?: bigint; protocolA?: bigint; protocolB?: bigint; mode?: number };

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
