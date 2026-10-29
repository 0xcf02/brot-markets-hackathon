/**
 * Purpose: Sprint 26's instructions (V5-PROGRAM-SPEC 1.0.5 sections 4.2 and 5.5), built by the Codama client with every
 *          program address derived here: a prize added to a campaign (`sponsor_add_prize`) and one `PrizeSponsor`
 *          settled once the campaign is finalized (`settle_sponsor_prize`).
 * Version: 0.1.1 (Sprint 29b: the settlement's escrow slots; 0.1.0, Sprint 29: a USDC campaign's token tail)
 * Sprint:  26 (sponsorship by added prizes); 29; 29b
 *
 * A builder checks nothing a program rule decides (A-10): ../read/validate/sponsor-prize.ts mirrors the add's rules for
 * the preview, ../read/prize-quote.ts its charge, and the program decides. The settlement takes only what the chain
 * stores (the campaign and the sponsor a `PrizeSponsor` was derived from), never an address the caller chooses for the
 * money.
 */
import type { Address, Instruction, TransactionSigner } from "@solana/kit";

import { getSettleSponsorPrizeInstruction, getSponsorAddPrizeInstruction } from "../../idl/generated/instructions";
import { SOL_USD_ACCOUNT } from "../../read/constants";
import { configAddress, prizeSponsorAddress, vaultAddress } from "../../read/pdas";
import { ataAddress, campaignTail, escrowSlots, withAccounts, type Usdc } from "./token-tail";

/** `sponsor_add_prize`: `sponsor` adds US$`usd` to `campaign`, charged at the sponsored SOL/USD account. */
export async function buildSponsorAddPrize(a: {
  sponsor: TransactionSigner;
  campaign: Address;
  /** Whole US$: a third party's within the sponsorship range; the creator's own up to US$1,000,000. */
  usd: bigint;
  /** The most lamports the prize may cost at the SOL/USD price (the rent of the `PrizeSponsor` apart). */
  maxLamports: bigint;
  /** `GlobalConfig.params_version` as read for the preview: the price rules the sponsor saw. */
  expectedParamsVersion: number;
  /** Sprint 29: a USDC campaign's mint; `usd × 10^6` units from the sponsor's ATA, `maxLamports` then in units. */
  usdc?: Usdc;
}): Promise<Instruction> {
  const ix = getSponsorAddPrizeInstruction({
    sponsor: a.sponsor,
    config: await configAddress(),
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    prizeSponsor: await prizeSponsorAddress(a.campaign, a.sponsor.address),
    solUsdPrice: SOL_USD_ACCOUNT,
    usd: a.usd,
    maxLamports: a.maxLamports,
    expectedParamsVersion: a.expectedParamsVersion,
  });
  if (!a.usdc) return ix;
  return withAccounts(ix, await campaignTail(a.usdc, a.campaign, [await ataAddress(a.sponsor.address, a.usdc.mint)]));
}

/** `settle_sponsor_prize`: anyone settles `sponsor`'s prize on `campaign`; what returns goes to `sponsor` only. */
export async function buildSettleSponsorPrize(a: {
  campaign: Address;
  sponsor: Address;
  usdc?: Usdc;
  sponsorToken?: Address;
  /** Sprint 29b: the sponsor's ATA is frozen or given away, so what returns moves into its escrow. */
  escrow?: boolean;
}): Promise<Instruction> {
  const ix = getSettleSponsorPrizeInstruction({
    prizeSponsor: await prizeSponsorAddress(a.campaign, a.sponsor),
    campaign: a.campaign,
    vault: await vaultAddress(a.campaign),
    sponsor: a.sponsor,
  });
  if (!a.usdc) return ix;
  const to = a.sponsorToken ?? (await ataAddress(a.sponsor, a.usdc.mint));
  const slots = await escrowSlots(a.campaign, a.usdc.mint, a.escrow ? [a.sponsor] : []);
  return withAccounts(ix, [...(await campaignTail(a.usdc, a.campaign, [to])), ...slots]);
}
