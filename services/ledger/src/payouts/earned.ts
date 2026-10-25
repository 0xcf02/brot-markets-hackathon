/**
 * Purpose: what a payout batch pays from (Sprint 31): a program's statement as of a slot, each wallet with everything it
 *          has earned in that program so far (lamports, and what that is made of), as Sprint 32's statement engines
 *          write it (the BD bands, the referral and the fixed pay; the sponsor's BD; the seeders' rebate; the Crumbs
 *          redeemed, as voucher lamports). Checked whole by its schema: the program, a statement id, the slot, unique
 *          wallets that are addresses, amounts as decimal strings. What a wallet is owed is then the referral's rule:
 *          earned, less what the chain shows reached it, less what is still in a signing file; never below zero. No
 *          other program's amounts are read, and nothing caps a line (§9.4: the 40% cap is a documented rule only).
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import type { Store } from "../store";
import { inFlightByWallet, paidByWallet } from "./ledger";
import { PROGRAMS, type ProgramName } from "./programs";

const Lamports = z.string().regex(/^\d{1,20}$/, "lamports as a decimal string");

export const EarnedFileSchema = z
  .object({
    program: z.enum(Object.keys(PROGRAMS) as [ProgramName, ...ProgramName[]]),
    /** The statement this comes from, as its engine names it (Sprint 32): one id per run. */
    statement: z.string().min(1).max(200),
    as_of_slot: z.string().regex(/^\d+$/),
    lines: z.array(
      z
        .object({
          wallet: z.string().refine(isAddress, "a base58 address"),
          earned: Lamports,
          components: z.record(z.string().min(1).max(64), Lamports).optional(),
        })
        .strict(),
    ),
  })
  .strict()
  .refine((f) => new Set(f.lines.map((l) => l.wallet)).size === f.lines.length, "each wallet once");

export type EarnedFile = z.infer<typeof EarnedFileSchema>;

export type Owed = {
  wallet: string;
  amount: bigint;
  earned: bigint;
  paidBefore: bigint;
  components: Record<string, string>;
};

/** A statement for another program, or one that does not parse. */
export class StatementRefused extends Error {
  override name = "StatementRefused";
}

/** The statement, parsed and checked for `program`. */
export function parseEarned(text: string, program: ProgramName): EarnedFile {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new StatementRefused("the statement is not JSON");
  }
  const parsed = EarnedFileSchema.safeParse(json);
  if (!parsed.success)
    throw new StatementRefused(`the statement does not match its schema: ${parsed.error.issues[0]?.message}`);
  if (parsed.data.program !== program)
    throw new StatementRefused(`a statement of the ${parsed.data.program} program, not ${program}`);
  return parsed.data;
}

/** Each wallet's owed amount now, sorted by wallet; wallets owed nothing are left out. */
export function owedOf(ledger: Store, earned: EarnedFile): Owed[] {
  const [paid, flight] = [paidByWallet(ledger), inFlightByWallet(ledger)];
  return earned.lines
    .map((l) => {
      const paidBefore = paid.get(l.wallet) ?? 0n;
      const amount = BigInt(l.earned) - paidBefore - (flight.get(l.wallet) ?? 0n);
      return { wallet: l.wallet, amount, earned: BigInt(l.earned), paidBefore, components: l.components ?? {} };
    })
    .filter((o) => o.amount > 0n)
    .sort((a, b) => (a.wallet < b.wallet ? -1 : a.wallet > b.wallet ? 1 : 0));
}
