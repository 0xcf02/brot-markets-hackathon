/**
 * Purpose: keeper v5's view of the program's new accounts (Sprint 31; spec 1.0 §3.5): a campaign's `PrizeSponsor`s
 *          (filtered by the account's size and tag and by the campaign's address at its offset 3: tag, version and bump
 *          come first) and every `Voucher` (its size and tag), each decoded by the SDK's loader, which refuses a wrong
 *          owner, size, tag or version: those are skipped, never trusted; a prize whose stored campaign is not the one
 *          asked for is skipped too. Read only when a step needs them: a finalized campaign with open prizes, and the
 *          vouchers only while the reclaim's builder is present.
 * Version: 0.0.1
 * Sprint:  31 (keeper v5)
 */
import {
  accountFilters,
  decodePrizeSponsor,
  decodeVoucher,
  PROGRAM_ID,
  type PrizeSponsor,
  type SolanaRpc,
  type Voucher,
} from "@brot/sdk/read";
import type { Address } from "@solana/kit";

import { byCampaign, decoded, type Raw } from "./campaigns";

export type PrizeSponsorAt = { address: Address; prize: PrizeSponsor };
export type VoucherAt = { address: Address; voucher: Voucher };

/** The offset of `PrizeSponsor.campaign` (state/prize_sponsor.rs). */
const PRIZE_SPONSOR_CAMPAIGN_OFFSET = 3n;

/** The `PrizeSponsor`s of `campaign` still open (`settle_sponsor_prize` closes each), in no particular order. */
export async function listPrizeSponsors(rpc: SolanaRpc, campaign: Address): Promise<PrizeSponsorAt[]> {
  const found: PrizeSponsorAt[] = [];
  for (const raw of await byCampaign(rpc, campaign, "prizeSponsor", PRIZE_SPONSOR_CAMPAIGN_OFFSET)) {
    const prize = decoded(raw, decodePrizeSponsor);
    if (prize && prize.campaign === campaign) found.push({ address: raw.pubkey, prize });
  }
  return found;
}

/** Every voucher still on-chain (a spent or reclaimed one is closed). */
export async function listVouchers(rpc: SolanaRpc): Promise<VoucherAt[]> {
  const raws = (await rpc
    .getProgramAccounts(PROGRAM_ID, { encoding: "base64", filters: [...accountFilters("voucher")] })
    .send()) as unknown as Raw[];
  const found: VoucherAt[] = [];
  for (const raw of raws) {
    const voucher = decoded(raw, decodeVoucher);
    if (voucher) found.push({ address: raw.pubkey, voucher });
  }
  return found;
}
