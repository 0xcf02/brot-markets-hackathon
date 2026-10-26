/**
 * Purpose: the Crumbs routes of the ledger service as zod schemas (V5-PROGRAM-SPEC 1.0 §9.3; Sprint 32), shared with
 *          the site that will call them (Sprint 34): a challenge asked for a wallet and a purpose (a balance read, or a
 *          redemption of a positive multiple of 1,000 Crumbs), the exact text the ledger answers for the wallet to sign,
 *          and the signed text sent back with its signature (base58). A balance is answered only to the wallet that
 *          signed (its Crumbs, what it earned and redeemed, how many campaigns are still pending), a redemption with its
 *          id and state. Every request is strict: an unknown field is refused. Amounts are decimal strings.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { z } from "zod";

const Address = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/, "a base58 address");
const Count = z.string().regex(/^\d{1,20}$/, "a whole number as a decimal string");

export const CrumbsChallengeRequestSchema = z.discriminatedUnion("purpose", [
  z.object({ purpose: z.literal("balance"), wallet: Address }).strict(),
  z
    .object({
      purpose: z.literal("redeem"),
      wallet: Address,
      crumbs: z.number().int().positive().max(1_000_000_000).multipleOf(1_000),
    })
    .strict(),
]);

export const CrumbsChallengeSchema = z.object({ message: z.string().min(1).max(1_000), expires_at: Count });

export const CrumbsSignedSchema = z
  .object({
    message: z.string().min(1).max(1_000),
    signature: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,90}$/, "a base58 signature"),
  })
  .strict();

export const CrumbsBalanceSchema = z.object({
  wallet: Address,
  crumbs: Count,
  earned: Count,
  redeemed: Count,
  pending: z.number().int().min(0),
  as_of_slot: Count,
});

export const CrumbsRedemptionSchema = z.object({
  redemption: z.number().int().positive(),
  wallet: Address,
  crumbs: Count,
  state: z.literal("queued"),
});

export type CrumbsChallengeRequest = z.infer<typeof CrumbsChallengeRequestSchema>;
export type CrumbsChallenge = z.infer<typeof CrumbsChallengeSchema>;
export type CrumbsSigned = z.infer<typeof CrumbsSignedSchema>;
export type CrumbsBalance = z.infer<typeof CrumbsBalanceSchema>;
export type CrumbsRedemption = z.infer<typeof CrumbsRedemptionSchema>;
