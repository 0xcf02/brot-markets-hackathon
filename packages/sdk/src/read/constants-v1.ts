/**
 * Purpose: the V1 numbers a client needs for USDC campaigns and co-creators (V5-PROGRAM-SPEC sections 5.13 and 5.14):
 *          the Associated Token Account program, the mainnet USDC mint, USDC's decimals, the co-creator's split range,
 *          and which payout a `PayoutReserved` holds back. Mirrors programs/brot-markets/src/constants/v1.rs.
 * Version: 0.0.1
 * Sprint:  29 (USDC and co-creators, in the audited code and switched off)
 */
import { address } from "@solana/kit";

export { ReserveSource } from "../idl/generated/types";

/** The Associated Token Account program: a recipient's canonical token account is its ATA. */
export const ATA_PROGRAM_ID = address("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
/** The USDC mint on mainnet, for reference: no build pins it; the admin (the multisig on mainnet) sets it [FD 2026-10-29]. */
export const USDC_MAINNET_MINT = address("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
/** USDC's decimals: one unit is one micro-dollar, so a USDC amount is its own `usd_micros`. */
export const USDC_DECIMALS = 6;
/** One US$ in USDC units. */
export const USDC_PER_USD = 1_000_000n;
/**
 * The SOL the fee vault keeps for escrows' rents above its minimum, which the SOL sweep never takes (Sprint 29b's
 * review): ten 165-byte token accounts at today's rent. Mirrors `ESCROW_RENT_FLOOR` in constants/v1.rs.
 */
export const ESCROW_RENT_FLOOR = 20_392_800n;
/**
 * A co-creator's part of the creator share, in bps of the share: 0 to 10,000 with a co-creator named, so it may take
 * none of the share or all of it (`CoCreatorSplitOutOfRange` above) [FD 2026-10-29, Sprint 29b].
 */
export const CO_CREATOR_SHARE_BPS = { min: 0, max: 10_000 } as const;
