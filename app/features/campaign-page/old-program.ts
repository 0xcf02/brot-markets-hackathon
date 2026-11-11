/**
 * Purpose: the earlier devnet program's campaigns after the v5 cutover (Sprint 34; the sprint file's [AC]: they are
 *          settled and paid first, and shown read-only): the address a campaign id had under the earlier program
 *          (`5Rx8…9n8o`, the same `["campaign", id as u64 LE]` seeds), and whether an account of that program still
 *          lives there. The site never decodes, signs or opens anything on that program: it says the campaign ran
 *          there and links its account on the explorer. The one file of the site allowed to name that id
 *          (tests/ops/release-train.test.ts).
 * Version: 0.1.0
 * Sprint:  34 (the site for v5)
 */
import { address, getProgramDerivedAddress, getU64Encoder, type Address } from "@solana/kit";
import { fetchRaw, type SolanaRpc } from "@brot/sdk/read";

/** The program the site ran on before v5 (devnet, until the cutover; CLAUDE.md). */
export const OLD_PROGRAM_ID: Address = address("5Rx8o5c5frxqF17mZwvTFg36ZcW5xU12ePojqDbj9n8o");

/** The address campaign `id` had under the earlier program. */
export async function oldCampaignAddress(id: bigint): Promise<Address> {
  const seeds = [new TextEncoder().encode("campaign"), getU64Encoder().encode(id)];
  return (await getProgramDerivedAddress({ programAddress: OLD_PROGRAM_ID, seeds }))[0];
}

/** The earlier program's account for `id`, when one still exists there and that program owns it; else `null`. */
export async function oldCampaignAt(rpc: SolanaRpc, id: bigint): Promise<Address | null> {
  const at = await oldCampaignAddress(id);
  const raw = await fetchRaw(rpc, at);
  return raw && raw.owner === OLD_PROGRAM_ID ? at : null;
}
