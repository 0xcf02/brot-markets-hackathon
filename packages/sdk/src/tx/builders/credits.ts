/**
 * Purpose: the Levain credits' two instructions (V5-PROGRAM-SPEC section 5.2), built by the Codama client with every
 *          program address derived here: `credits_set`, which replaces a KOL's balances, level and expiry, and
 *          `credits_close`, which closes an empty or expired record with its rent back to whoever paid it.
 * Version: 0.1.1 (the review round: what the revision guards, and what it does not)
 * Sprint:  25 (house campaigns and Levain credits)
 *
 * Both are the admin's (the multisig on mainnet) or `GlobalConfig.credits_authority`'s, never a team key's. Who is a
 * partner KOL is the panel's whitelist (Sprint 33); on-chain the record is the gate. A builder checks nothing a
 * program rule decides (A-10): the ceiling per tier, the revision and the closing rule are the program's.
 */
import { type Address, type Instruction, type TransactionSigner } from "@solana/kit";

import { getCreditsCloseInstruction, getCreditsSetInstruction } from "../../idl/generated/instructions";
import { configAddress, creditsAddress } from "../../read/pdas";

/** A grant: the balances that replace the record's, per tier, its level and expiry. */
export type CreditsGrant = {
  /** The KOL whose credits are set; its record is `["credits", creator]`. */
  creator: Address;
  loaf: number;
  batch: number;
  bakery: number;
  /** The Levain level of the package (1 to 3), recorded as signed. */
  level: number;
  /** Unix seconds; a credit fails after it (2027-03-16 for the Levain, section 5.2). */
  expiresAt: bigint;
  /** The record's `revision` as read when the grant was prepared (A-9); 0 for a record that does not exist yet. */
  expectedRevision: number;
};

/**
 * `credits_set`: `authority` (the admin or the credits authority) replaces `creator`'s credits, set and not added, each
 * balance at most its tier's `credits_max` (`CreditsAboveCeiling`). The first grant creates the record and its signer
 * pays the rent, stored as `rent_payer`; a grant prepared on another revision is refused (`CreditsRevisionMismatch`),
 * so a retry never applies twice to the same record. A closed record starts again at revision 0 when a first grant
 * creates it anew, and spending a credit does not move the revision: a client re-reads the record (or its
 * `CreditsSet` and `CreditsClosed` events) before it resends a grant prepared earlier.
 */
export async function buildCreditsSet(a: { authority: TransactionSigner; grant: CreditsGrant }): Promise<Instruction> {
  return getCreditsSetInstruction({
    authority: a.authority,
    config: await configAddress(),
    credits: await creditsAddress(a.grant.creator),
    creator: a.grant.creator,
    loaf: a.grant.loaf,
    batch: a.grant.batch,
    bakery: a.grant.bakery,
    level: a.grant.level,
    expiresAt: a.grant.expiresAt,
    expectedRevision: a.grant.expectedRevision,
  });
}

/**
 * `credits_close`: `authority` closes `creator`'s record once every balance is zero or it has expired
 * (`CreditsNotClosable` otherwise); its rent goes to the record's stored `rentPayer` and to no other address
 * (`RentPayerNotStored`). Removing a KOL from the whitelist is a grant of zeros, then this.
 */
export async function buildCreditsClose(a: {
  authority: TransactionSigner;
  creator: Address;
  /** The record's `rent_payer`, read from the record: the signer of its first grant. */
  rentPayer: Address;
}): Promise<Instruction> {
  return getCreditsCloseInstruction({
    authority: a.authority,
    config: await configAddress(),
    credits: await creditsAddress(a.creator),
    rentPayer: a.rentPayer,
  });
}
