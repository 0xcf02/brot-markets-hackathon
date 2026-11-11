/**
 * Purpose: what a USDC screen reads from the chain (Sprint 37b), each with the SDK's own decoder: a USDC campaign's
 *          mint (the one its token vault holds; once the campaign closed its vault, the config's current mint, the
 *          fix round's coordinator 2 and red team 5), a wallet's USDC account and its balance, and a recipient's escrow
 *          of a campaign (Sprint 29b: a payout whose USDC account was frozen or no longer the recipient's, held until
 *          the recipient's release), found even after the campaign closed.
 * Version: 0.1.0 (the fix round: the escrow after the close)
 * Sprint:  37b (the site in USDC, switched off)
 */
import { address, type Address } from "@solana/kit";
import {
  configAddress,
  decodeGlobalConfig,
  decodeTokenAccount,
  escrowAddress,
  fetchRaw,
  SYSTEM_PROGRAM_ID,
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

/** The mints a campaign's escrows may be in: its vault's while it is open, then the config's (`usdc_mint`). */
export async function mintsOf(rpc: SolanaRpc, campaign: string): Promise<Address[]> {
  const vault = await readCampaignMint(rpc, campaign);
  const raw = await fetchRaw(rpc, await configAddress());
  const config = raw ? decodeGlobalConfig(raw).usdcMint : null;
  const mints = [vault, config === SYSTEM_PROGRAM_ID ? null : config].filter((m): m is Address => m !== null);
  return [...new Set(mints)];
}

/** `owner`'s USDC account of `mint` (its ATA), or `null` when it has none. */
export async function readUsdcAccount(rpc: SolanaRpc, owner: string, mint: Address): Promise<TokenAccount | null> {
  return decodeTokenAccount(await fetchRaw(rpc, await ataAddress(address(owner), mint)));
}

/** A payout held in `recipient`'s escrow of `campaign`: its units, its mint, and whether the issuer froze it too. */
export type HeldEscrow = { address: Address; mint: Address; units: bigint; frozen: boolean };

export async function readEscrow(
  rpc: SolanaRpc,
  campaign: string,
  recipient: string,
  mint: Address,
): Promise<HeldEscrow | null> {
  const at = await escrowAddress(address(campaign), address(recipient), mint);
  const held = decodeTokenAccount(await fetchRaw(rpc, at));
  return held ? { address: at, mint, units: held.amount, frozen: held.state === "frozen" } : null;
}

/** The first escrow holding units for `recipient` of `campaign`, in any mint it may be in; `null` for none. */
export async function findEscrow(
  rpc: SolanaRpc,
  campaign: string,
  recipient: string,
  known: readonly Address[] = [],
): Promise<HeldEscrow | null> {
  // The mints the indexer saw this recipient paid in come first (lane s37a), then the vault's and the config's.
  for (const mint of [...new Set([...known, ...(await mintsOf(rpc, campaign))])]) {
    const held = await readEscrow(rpc, campaign, recipient, mint);
    if (held && held.units > 0n) return held;
  }
  return null;
}
