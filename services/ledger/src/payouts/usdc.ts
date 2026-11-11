/**
 * Purpose: the BD's fixed pay in USDC (V5-PROGRAM-SPEC 1.0 §9.4; Sprint 31's fix round, Ronaldo 2026-10-25: "the
 *          fixed US$1,000 is paid directly in USDC, never converted to SOL"): its unit (USDC has 6 decimals; a fixed pay
 *          is whole thousands of USDC, 1,000,000,000 base units each), the SPL Token and Associated Token Account
 *          programs, the mint of each cluster (config.ts's `USDC_MINTS`, chosen by the RPC's genesis hash; a local
 *          cluster's from PAYOUTS_USDC_MINT only), an owner's associated token account derived as the ATA program does,
 *          and the bytes of a token account (mint, owner, amount) and of a mint (its decimals) read at their fixed
 *          offsets, only from an account the classic Token program owns. Reads only; holds no key.
 * Version: 0.1.0 (the fix round, decision D)
 * Sprint:  31 (the payout pipeline)
 */
import { address, getAddressDecoder, getAddressEncoder, getProgramDerivedAddress } from "@solana/kit";

import { GENESIS } from "../../../keeper/src/cluster-check";
import { USDC_MINTS } from "../config";

export const USDC_DECIMALS = 6;
/** One fixed pay, US$1,000, in USDC base units. */
export const FIXED_PAY_UNITS = 1_000_000_000n;
export const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
export const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
export const TOKEN_ACCOUNT_LEN = 165;
const MINT_LEN = 82;

/** No USDC mint is configured for the cluster the RPC answers for. */
export class MintRefused extends Error {
  override name = "MintRefused";
}

/** The USDC mint of the cluster whose genesis hash is `genesis`: the config's, or PAYOUTS_USDC_MINT on a local one. */
export function usdcMintFor(genesis: string, env: Record<string, string | undefined>): string {
  if (genesis === GENESIS.mainnet) return USDC_MINTS.mainnet;
  if (genesis === GENESIS.devnet) return USDC_MINTS.devnet;
  const local = env.PAYOUTS_USDC_MINT?.trim();
  if (!local)
    throw new MintRefused("no USDC mint for this cluster: PAYOUTS_USDC_MINT names it on a local cluster only");
  try {
    return address(local);
  } catch {
    throw new MintRefused("PAYOUTS_USDC_MINT is not an address");
  }
}

/** The associated token account of `owner` for `mint` (classic Token program), as the ATA program derives it. */
export async function ataOf(owner: string, mint: string): Promise<string> {
  const enc = getAddressEncoder();
  const [pda] = await getProgramDerivedAddress({
    programAddress: address(ATA_PROGRAM),
    seeds: [enc.encode(address(owner)), enc.encode(address(TOKEN_PROGRAM)), enc.encode(address(mint))],
  });
  return pda;
}

/** USDC base units as a decimal with all six places, exactly (no float). */
export const usdcOf = (units: bigint) => `${units / 1_000_000n}.${(units % 1_000_000n).toString().padStart(6, "0")}`;

export type TokenAccount = { mint: string; owner: string; amount: bigint };

/** A classic token account's mint, owner and amount; null for any other account. */
export function decodeTokenAccount(programOwner: string, data: Uint8Array): TokenAccount | null {
  if (programOwner !== TOKEN_PROGRAM || data.length !== TOKEN_ACCOUNT_LEN) return null;
  const dec = getAddressDecoder();
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (data[108] !== 1) return null; // initialized, not frozen
  return {
    mint: dec.decode(data.slice(0, 32)),
    owner: dec.decode(data.slice(32, 64)),
    amount: view.getBigUint64(64, true),
  };
}

/** A classic mint's decimals; null for any other account or an uninitialized mint. */
export function mintDecimals(programOwner: string, data: Uint8Array): number | null {
  if (programOwner !== TOKEN_PROGRAM || data.length !== MINT_LEN || data[45] !== 1) return null;
  return data[44]!;
}
