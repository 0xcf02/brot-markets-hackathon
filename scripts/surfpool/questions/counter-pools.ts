/**
 * Purpose: the counter pools of the house demonstrations (Sprint 56, lane qp): a DAMM v2 pool, a Kamino vault and a CLMM pool written on the
 *          surfnet at fresh addresses from the captured MAINNET bytes (`damm-sol-usdc`, `house-kamino-vault-mainnet-a`, `pool-clmm-sol-usdc`,
 *          the last re-owned to the devnet CLMM program id the devnet build accepts), each with its one counter set to a value, as the
 *          third-party programs are not on an offline surfnet; and `n` fresh addresses in the byte order a canonical question names them.
 * Version: 0.1.0
 * Sprint:  56 (lane qp, fix round)
 */
import { generateKeyPairSigner, getAddressEncoder, type Address } from "@solana/kit";

import { SubjectSource } from "@brot/sdk/read";

import { putFixture } from "./pools";
import type { QWorld } from "./world";

export const WSOL = "So11111111111111111111111111111111111111112" as Address;

/** `n` fresh addresses in ascending byte order, the order a canonical question names its subjects. */
export const addresses = async (n: number) =>
  (await Promise.all(Array.from({ length: n }, async () => (await generateKeyPairSigner()).address))).sort((a, b) =>
    Buffer.compare(Buffer.from(getAddressEncoder().encode(a)), Buffer.from(getAddressEncoder().encode(b))),
  );

/** A counter source: its subject source, and a write of its pool's counter to `value` at an address (captured mainnet bytes, edited). */
export type Src = { source: SubjectSource; put: (w: QWorld, at: Address, value: bigint) => Promise<Address> };

/** A DAMM v2 pool at `at`: the captured mainnet pool with `total_lp_a_fee` (a u128 at 568) set to `value`. */
const damm = (w: QWorld, at: Address, value: bigint) =>
  putFixture(w, "damm-sol-usdc", {
    at,
    mutate: (_d, view) => {
      view.setBigUint64(568, value & 0xffff_ffff_ffff_ffffn, true);
      view.setBigUint64(576, value >> 64n, true);
    },
  });

/** A Kamino vault at `at`: the captured vault counting wrapped SOL, charging 10%, its performance counter at `value` token units. */
const vault = (w: QWorld, at: Address, value: bigint) =>
  putFixture(w, "house-kamino-vault-mainnet-a", {
    at,
    mutate: (data, view) => {
      data.set(getAddressEncoder().encode(WSOL), 80);
      view.setBigUint64(256, 1_000n, true);
      const fixed = value << 60n;
      view.setBigUint64(58_512, fixed & 0xffff_ffff_ffff_ffffn, true);
      view.setBigUint64(58_520, fixed >> 64n, true);
    },
  });

/** A CLMM pool at `at`: the captured mainnet pool re-owned to the devnet CLMM program id, its token 0 total at `value`. */
const clmm = (w: QWorld, at: Address, value: bigint) =>
  putFixture(w, "pool-clmm-sol-usdc", {
    at,
    owner: "devi51mZmdwUJGU9hjN27vEz64Gps7uUefqxg27EAtH",
    mutate: (_d, view) => view.setBigUint64(1_032, value, true),
  });

export const DAMM: Src = { source: SubjectSource.DammV2Fees, put: damm };
export const VAULT: Src = { source: SubjectSource.KaminoVaultFees, put: vault };
export const CLMM: Src = { source: SubjectSource.ClmmFees, put: clmm };
