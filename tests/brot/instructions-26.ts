/**
 * Purpose: the kit's hand-written layout and builders of Sprint 26's two instructions (V5-PROGRAM-SPEC 1.0.5 sections
 *          4.2 and 5.5), the independent oracle tests/brot/idl.test.ts holds to the IDL and tests/sdk/builders.test.ts
 *          holds the SDK's builders to, byte for byte: `sponsor_add_prize` (38) and `settle_sponsor_prize` (39), with
 *          their accounts in the order of programs/brot-markets/src/instructions/interface.rs.
 * Version: 0.0.1
 * Sprint:  26 (sponsorship by added prizes; out of the scaffold's stub table)
 */
import { type Address, type TransactionSigner } from "@solana/kit";

import { data, eventSlots, ix, ro, rw, signer } from "./instructions";
import { encode, type Layout } from "./layouts";
import * as P from "./program";

/** `SponsorAddPrizeArgs`, 20 bytes. */
export const SPONSOR_ADD_PRIZE_ARGS: Layout = [
  ["usd", "u64"],
  ["max_lamports", "u64"],
  ["expected_params_version", "u32"],
];

export type PrizeTerms = { usd: bigint; maxLamports: bigint; expectedParamsVersion?: number };

/** `sponsor_add_prize`: the sponsor signs and pays; the campaign, its vault and the sponsor's PrizeSponsor are written. */
export async function sponsorAddPrizeIx(sponsor: TransactionSigner, campaign: Address, t: PrizeTerms) {
  const args = encode(SPONSOR_ADD_PRIZE_ARGS, {
    usd: t.usd,
    max_lamports: t.maxLamports,
    expected_params_version: t.expectedParamsVersion ?? 0,
  });
  const accounts = [
    signer(sponsor, true),
    ro(await P.configPda()),
    rw(campaign),
    rw(await P.vaultPda(campaign)),
    rw(await P.prizeSponsorPda(campaign, sponsor.address)),
    ro(P.SOL_USD_ACCOUNT),
    ro(P.SYSTEM_PROGRAM_ID),
    ...eventSlots(),
  ];
  return ix(accounts, data(P.IX.SPONSOR_ADD_PRIZE, args));
}

/** `settle_sponsor_prize`: no signer and no arguments; the prize, the campaign, its vault and the sponsor written. */
export async function settleSponsorPrizeIx(campaign: Address, sponsor: Address) {
  const accounts = [
    rw(await P.prizeSponsorPda(campaign, sponsor)),
    rw(campaign),
    rw(await P.vaultPda(campaign)),
    rw(sponsor),
    ...eventSlots(),
  ];
  return ix(accounts, data(P.IX.SETTLE_SPONSOR_PRIZE));
}
