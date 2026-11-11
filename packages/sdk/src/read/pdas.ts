/**
 * Purpose: every program-derived address a client needs: the config, the fee vault, a campaign and
 *          its vault, an entry, a join, a referral link, a sealed fee, the event authority, the program's
 *          ProgramData, and a Pyth feed's sponsored account. Seeds as programs/brot-markets/src/constants.rs
 *          writes them.
 * Version: 0.2.4 (Sprint 43: a pool-price campaign's window; 0.2.3, Sprint 30: a Fornada's vault; 0.2.2, Sprint 29b: the fee vault's token account per mint, a payout's escrow; 0.2.1, Sprint 29: the token
 *          accounts of USDC campaigns; 0.2.0, Sprint 23's scaffold: the six new
 *          accounts' PDAs)
 * Sprint:  05 (SDK); the seeds are Sprint 02's, the join's Sprint 04's; the referral link's and the sealed
 *          fee's from the scaffold of Sprints 14–15 (2026-10-13); 23; 43
 *
 * The IDL carries no seeds (Shank), so they are written here once; tests/sdk/contract-source.test.ts checks
 * them against constants.rs, and tests/sdk/builders.test.ts compares every derived slot with the test kit's.
 */
import {
  getAddressEncoder,
  getProgramDerivedAddress,
  getU16Encoder,
  getU32Encoder,
  getU64Encoder,
  type Address,
  type ProgramDerivedAddress,
} from "@solana/kit";

import { hexToBytes } from "./bytes";
import { BPF_LOADER_UPGRADEABLE_ID, PROGRAM_ID, PYTH_PUSH_ORACLE_ID, PYTH_SHARD, SEEDS } from "./constants";

const key = (value: Address) => getAddressEncoder().encode(value);

/** A PDA of the program (or of `programAddress`) with its bump. */
const derive = (seeds: Parameters<typeof getProgramDerivedAddress>[0]["seeds"], programAddress = PROGRAM_ID) =>
  getProgramDerivedAddress({ programAddress, seeds });

/** `["config"]`. */
export const findConfigPda = (): Promise<ProgramDerivedAddress> => derive([SEEDS.config]);
/** `["fee_vault"]`: data-less, the fees Brot keeps until `sweep_fees`. */
export const findFeeVaultPda = (): Promise<ProgramDerivedAddress> => derive([SEEDS.feeVault]);
/** `["campaign", id as u64 LE]`: the client draws `id` at random and saves it before signing (T17). */
export const findCampaignPda = (id: bigint): Promise<ProgramDerivedAddress> =>
  derive([SEEDS.campaign, getU64Encoder().encode(id)]);
/** `["vault", campaign]`: data-less, the campaign's lamports. */
export const findVaultPda = (campaign: Address): Promise<ProgramDerivedAddress> => derive([SEEDS.vault, key(campaign)]);
/** `["entry", campaign, baker]`: one baker's entry, both sides. */
export const findEntryPda = (campaign: Address, baker: Address): Promise<ProgramDerivedAddress> =>
  derive([SEEDS.entry, key(campaign), key(baker)]);
/** `["join", campaign, baker, index as u32 LE]`: one account per join (Sprint 04). */
export const findJoinPda = (campaign: Address, baker: Address, index: number): Promise<ProgramDerivedAddress> =>
  derive([SEEDS.join, key(campaign), key(baker), getU32Encoder().encode(index)]);
/** `["referral", referee]`: who referred a wallet, signed once by the referee (Sprint 14). */
export const findReferralLinkPda = (referee: Address): Promise<ProgramDerivedAddress> =>
  derive([SEEDS.referral, key(referee)]);
/** `["sealed", campaign, sponsor]`: the fee a sponsor's sealed entries hold in a campaign (Sprint 15). */
export const findSealedFeePda = (campaign: Address, sponsor: Address): Promise<ProgramDerivedAddress> =>
  derive([SEEDS.sealedFee, key(campaign), key(sponsor)]);
/** The scaffold's accounts (V5-PROGRAM-SPEC section 3.5): credits, a question, a prize, a voucher, a Fornada, a ticket. */
export const findCreditsPda = (creator: Address) => derive([SEEDS.credits, key(creator)]);
export const findQuestionPda = (keyHash: Uint8Array) => derive([SEEDS.question, keyHash]);
export const findPrizeSponsorPda = (campaign: Address, sponsor: Address) =>
  derive([SEEDS.prize, key(campaign), key(sponsor)]);
export const findVoucherPda = (baker: Address, nonce: bigint) =>
  derive([SEEDS.voucher, key(baker), getU64Encoder().encode(nonce)]);
export const findFornadaPda = (id: bigint) => derive([SEEDS.fornada, getU64Encoder().encode(id)]);
export const findTicketPda = (fornada: Address, baker: Address, index: number) =>
  derive([SEEDS.ticket, key(fornada), key(baker), getU32Encoder().encode(index)]);
/** Sprint 30: `["fornada_vault", fornada]`, data-less, a Fornada's stakes and the rollover it received. */
export const findFornadaVaultPda = (fornada: Address) => derive([SEEDS.fornadaVault, key(fornada)]);
/**
 * V1 (Sprint 29): `["vault_token", holder]`, the USDC token account a campaign (owned by its vault PDA), a voucher or a
 * SealedFee (owned by itself) holds; (Sprint 29b) `["fee_vault_token", mint]`, the fee vault's for one mint, created
 * by `admin_set_usdc`; `["escrow", source, recipient, mint]`, a payout's escrow (the source a campaign or a voucher,
 * the mint its own).
 */
export const findVaultTokenPda = (holder: Address) => derive([SEEDS.vaultToken, key(holder)]);
export const findFeeVaultTokenPda = (mint: Address) => derive([SEEDS.feeVaultToken, key(mint)]);
export const findEscrowPda = (source: Address, recipient: Address, mint: Address) =>
  derive([SEEDS.escrow, key(source), key(recipient), key(mint)]);
/** Sprint 43: `["pool_window", campaign]`, Brot's copy of a pool-price campaign's pool record (`PoolWindow`). */
export const findPoolWindowPda = (campaign: Address) => derive([SEEDS.poolWindow, key(campaign)]);
/** `["__event_authority"]`, also the constant `EVENT_AUTHORITY` (bump 254). */
export const findEventAuthorityPda = (): Promise<ProgramDerivedAddress> => derive([SEEDS.eventAuthority]);
/** The program's ProgramData account under the upgradeable loader, which `admin_initialize_config` reads. */
export const findProgramDataPda = (): Promise<ProgramDerivedAddress> =>
  derive([key(PROGRAM_ID)], BPF_LOADER_UPGRADEABLE_ID);
/** A feed's sponsored push-oracle account: `[shard 0 as u16 LE, feed_id]` under the push oracle. */
export const findSponsoredPriceAccount = (feedId: Uint8Array | string): Promise<ProgramDerivedAddress> =>
  derive(
    [getU16Encoder().encode(PYTH_SHARD), typeof feedId === "string" ? hexToBytes(feedId) : feedId],
    PYTH_PUSH_ORACLE_ID,
  );

/** The address alone of each PDA above, for callers that do not need the bump. */
export const configAddress = async () => (await findConfigPda())[0];
export const feeVaultAddress = async () => (await findFeeVaultPda())[0];
export const campaignAddress = async (id: bigint) => (await findCampaignPda(id))[0];
export const vaultAddress = async (campaign: Address) => (await findVaultPda(campaign))[0];
export const entryAddress = async (campaign: Address, baker: Address) => (await findEntryPda(campaign, baker))[0];
export const joinAddress = async (campaign: Address, baker: Address, index: number) =>
  (await findJoinPda(campaign, baker, index))[0];
export const referralLinkAddress = async (referee: Address) => (await findReferralLinkPda(referee))[0];
export const sealedFeeAddress = async (campaign: Address, sponsor: Address) =>
  (await findSealedFeePda(campaign, sponsor))[0];
export const programDataAddress = async () => (await findProgramDataPda())[0];
export const creditsAddress = async (creator: Address) => (await findCreditsPda(creator))[0];
export const questionAddress = async (keyHash: Uint8Array) => (await findQuestionPda(keyHash))[0];
export const prizeSponsorAddress = async (campaign: Address, sponsor: Address) =>
  (await findPrizeSponsorPda(campaign, sponsor))[0];
export const voucherAddress = async (baker: Address, nonce: bigint) => (await findVoucherPda(baker, nonce))[0];
export const fornadaAddress = async (id: bigint) => (await findFornadaPda(id))[0];
export const ticketAddress = async (fornada: Address, baker: Address, index: number) =>
  (await findTicketPda(fornada, baker, index))[0];
export const fornadaVaultAddress = async (fornada: Address) => (await findFornadaVaultPda(fornada))[0];
export const vaultTokenAddress = async (holder: Address) => (await findVaultTokenPda(holder))[0];
export const feeVaultTokenAddress = async (mint: Address) => (await findFeeVaultTokenPda(mint))[0];
export const escrowAddress = async (source: Address, recipient: Address, mint: Address) =>
  (await findEscrowPda(source, recipient, mint))[0];
export const poolWindowAddress = async (campaign: Address) => (await findPoolWindowPda(campaign))[0];
export const sponsoredPriceAddress = async (feedId: Uint8Array | string) =>
  (await findSponsoredPriceAccount(feedId))[0];
