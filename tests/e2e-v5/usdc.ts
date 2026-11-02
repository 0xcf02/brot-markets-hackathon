/**
 * Purpose: the USDC side of the v5 pass (Sprint 36 lane s36b; flows document §4.1): a wallet's USDC account written in
 *          place with a test balance (the local USDC mint's bytes are the real mint's, and no key of its authorities
 *          exists here), frozen or thawed in place as USDC's freeze authority would, or removed (a closed account), and
 *          a token account's units read back; as scripts/surfpool/usdc-world.ts does on its own surfnet.
 * Version: 0.1.0
 * Sprint:  36 (pre-beta verification), lane s36b
 */
import type { Address } from "@solana/kit";
import { SPL_TOKEN_PROGRAM_ID, SYSTEM_PROGRAM_ID } from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

import { units, writeAta } from "../../scripts/surfpool/usdc-world";
import { setAccount } from "../../scripts/validator/surfnet";
import { addr, rpc, world } from "./kit";

export const USD = 1_000_000n;
const w = () => ({ rpc, mint: world.usdcMint as Address }) as never;

export const ataOf = (name: string) => ataAddress(addr(name) as Address, world.usdcMint as Address);
export const usdcOf = async (name: string) => units(w(), await ataOf(name));
export const fund = (name: string, amount: bigint, state = 1) => writeAta(w(), addr(name) as Address, amount, state);
/** Freezes (2) or thaws (1) the wallet's account in place, its balance kept. */
export async function setState(name: string, state: number) {
  await writeAta(w(), addr(name) as Address, await usdcOf(name), state);
}
/** The wallet's USDC account gone, as a closed one. */
export async function closeAta(name: string) {
  await setAccount(rpc, await ataOf(name), { lamports: 0n, data: new Uint8Array(), owner: SYSTEM_PROGRAM_ID });
}
export const TOKEN = SPL_TOKEN_PROGRAM_ID;
