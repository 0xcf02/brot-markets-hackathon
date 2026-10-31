/**
 * Purpose: the zod schemas of the indexer's USDC answers (Sprint 37, lane s37a's routes, read by the site since lane
 *          s37b's fix round): one opening's token payouts (`/api/v1/campaigns/:address/payouts`: each part with its role,
 *          recipient, units, and where it went: the recipient's ATA, its escrow, or `reserved`, held back until the
 *          recipient opens its USDC account), one wallet's escrows (`/api/v1/wallets/:address/escrows`: what each still
 *          owes since its last release), and the fields a campaign's activity gained (its `currency`, a USDC
 *          settlement's `destination` and `token_account`). Amounts are token units (6 decimals) of the mint each row
 *          names, never lamports. Mirrors services/indexer/src/api/escrows.ts and campaign-pages.ts.
 * Version: 0.0.1
 * Sprint:  37 (lanes s37a and s37b)
 */
import { z } from "zod";

const Units = z.string().regex(/^\d+$/, "token units as a decimal string");
const Count = z.string().regex(/^\d+$/, "a whole number as a decimal string");
const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Signature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/, "a base58 signature");
const Time = Count.nullable();
const Fresh = { as_of_slot: Count, chain_time: Time };

/** A campaign's currency as the indexer names it: what every amount of it is counted in. */
export const CurrencyNameSchema = z.enum(["Sol", "Usdc"]);

/** Where a USDC payout part went: the recipient's own ATA, its escrow, or held back for a missing account. */
export const PayoutDestinationSchema = z.enum(["ata", "escrow", "reserved"]);

export const TokenPayoutSchema = z.object({
  seq: Count,
  role: z.string(),
  recipient: Address,
  mint: Address.nullable(),
  amount: Units,
  destination: PayoutDestinationSchema,
  /** The ATA or the escrow paid; `null` while reserved. */
  token_account: Address.nullable(),
  slot: Count,
  signature: Signature,
  block_time: Time,
});

export const CampaignPayoutsSchema = z.object({
  ...Fresh,
  campaign: Address,
  opening: z.number().int().min(1),
  currency: CurrencyNameSchema,
  items: z.array(TokenPayoutSchema),
});

/** An escrow and what it still owes (the units moved into it since its last release). */
export const EscrowSchema = z.object({
  escrow: Address,
  source: Address,
  recipient: Address,
  mint: Address,
  owed: Units,
  released: Units,
  releases: z.number().int().min(0),
  last_slot: Count,
});

export const WalletEscrowsSchema = z.object({ ...Fresh, wallet: Address, items: z.array(EscrowSchema) });

export type TokenPayout = z.infer<typeof TokenPayoutSchema>;
export type CampaignPayouts = z.infer<typeof CampaignPayoutsSchema>;
export type Escrow = z.infer<typeof EscrowSchema>;
export type WalletEscrows = z.infer<typeof WalletEscrowsSchema>;
