/**
 * Purpose: what a USDC screen reads from the chain (Sprint 37b), each with the SDK's own decoder: a USDC campaign's
 *          mint (the one its token vault holds; the campaign stores none, and the config's may have changed since), a
 *          wallet's USDC account and its balance, and a recipient's escrow of a campaign (Sprint 29b: a payout whose
 *          USDC account was frozen or no longer the recipient's, held until the recipient's release).
 * Version: 0.0.1
 * Sprint:  37b (the site in USDC, switched off)
 */
import { address, type Address } from "@solana/kit";
import {
  decodeTokenAccount,
  escrowAddress,
  fetchRaw,
  vaultTokenAddress,
  type SolanaRpc,
  type TokenAccount,
} from "@brot/sdk/read";
import { ataAddress } from "@brot/sdk/tx";

/** The mint a USDC campaign's token vault holds, or `null` when the vault is not there. */
export async function readCampaignMint(rpc: SolanaRpc, campaign: string): Promise<Address | null> {
  const vault = decodeTokenAccount(await fetchRaw(rpc, await vaultTokenAddress(address(campaign))));
  return vault?.mint ?? null;
}

/** `owner`'s USDC account of `mint` (its ATA), or `null` when it has none. */
export async function readUsdcAccount(rpc: SolanaRpc, owner: string, mint: Address): Promise<TokenAccount | null> {
  return decodeTokenAccount(await fetchRaw(rpc, await ataAddress(address(owner), mint)));
}

/** A payout held in `recipient`'s escrow of `campaign`: its units, and whether the freeze authority froze it too. */
export type HeldEscrow = { address: Address; units: bigint; frozen: boolean };

export async function readEscrow(
  rpc: SolanaRpc,
  campaign: string,
  recipient: string,
  mint: Address,
): Promise<HeldEscrow | null> {
  const at = await escrowAddress(address(campaign), address(recipient), mint);
  const held = decodeTokenAccount(await fetchRaw(rpc, at));
  return held ? { address: at, units: held.amount, frozen: held.state === "frozen" } : null;
}
