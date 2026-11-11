/**
 * Purpose: what a payout batch pays from (Sprint 31): a program's statement as of a slot, each wallet with everything
 *          it has earned in that program so far (lamports, and what that is made of), as Sprint 32's statement engines
 *          write it (the BD bands and the referral; the sponsor's BD; the seeders' rebate; the Crumbs redeemed, as
 *          voucher lamports), and in USDC base units (`earned_usdc`) the BD program's fixed pay (whole thousands of USDC:
 *          decision D, Ronaldo 2026-10-25, "paid directly in USDC, never converted to SOL") and, since 2026-11-11, the
 *          sponsor's BD on a USDC campaign's prize (any units: "o BD deverá receber em USDC", Ronaldo, 2026-11-11).
 *          Checked whole by its schema: the program, a statement id, the slot, unique wallets that
 *          are addresses, amounts as decimal strings. What a wallet is owed, per asset, is then the referral's rule:
 *          earned, less what the chain shows reached it, less what is still in a signing file; never below zero. No
 *          other program's amounts are read, and nothing caps a line (§9.4: the 40% cap, which counts the fixed pay at
 *          its USD value, is a documented rule only). Since the fix round, the statement id is a short token, as every
 *          text the signer reads. Since Sprint 32's second review, the genesis hash of the cluster whose indexer the
 *          statement was computed from (`genesis`): `prepare` refuses a statement of another cluster than its RPC's.
 * Version: 0.3.0 (the sponsor's BD in USDC; 0.2.0, Sprint 32: the cluster's genesis hash; 0.1.0, the fix round)
 * Sprint:  31 (the payout pipeline); 32
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import type { Store } from "../store";
import { inFlightByWallet, paidByWallet, type Asset } from "./ledger";
import { TOKEN } from "./plan-check";
import { PROGRAMS, type ProgramName } from "./programs";
import { FIXED_PAY_UNITS } from "./usdc";

const Lamports = z.string().regex(/^\d{1,20}$/, "lamports as a decimal string");
// zod 4 runs a refinement past a failed regex: the digits are checked again before BigInt reads them.
const wholeThousands = (s: string | undefined) => s === undefined || (/^\d{1,20}$/.test(s) && BigInt(s) % FIXED_PAY_UNITS === 0n);
/** The programs that pay USDC: the BD's fixed pay, and the sponsor's BD on a USDC prize [FD 2026-11-11, Ronaldo]. */
const USDC_PROGRAMS: readonly ProgramName[] = ["bd", "sponsor-bd"];

export const EarnedFileSchema = z
  .object({
    program: z.enum(Object.keys(PROGRAMS) as [ProgramName, ...ProgramName[]]),
    /** The statement this comes from, as its engine names it (Sprint 32): one id per run, a short token. */
    statement: z.string().regex(TOKEN, "a short token: letters, digits, '.', '_', ':' or '-', up to 64"),
    /** The cluster stamp of its indexer: the RPC genesis hash, `fork:` before it for a fork (Sprint 32). */
    genesis: z
      .string()
      .refine((g) => /^(fork:)?[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(g) && isAddress(g.replace(/^fork:/, "")), "a stamp"),
    as_of_slot: z.string().regex(/^\d{1,20}$/),
    lines: z.array(
      z
        .object({
          wallet: z.string().refine(isAddress, "a base58 address"),
          earned: Lamports,
          /** USDC base units earned so far: the BD's fixed pay (bd), the sponsor's BD on USDC prizes (sponsor-bd). */
          earned_usdc: Lamports.optional(),
          components: z.record(z.string().min(1).max(64), Lamports).optional(),
        })
        .strict(),
    ),
  })
  .strict()
  .refine((f) => new Set(f.lines.map((l) => l.wallet)).size === f.lines.length, "each wallet once")
  .refine(
    (f) => USDC_PROGRAMS.includes(f.program) || f.lines.every((l) => l.earned_usdc === undefined),
    "USDC in the bd and sponsor-bd programs only",
  )
  .refine(
    (f) => f.program !== "bd" || f.lines.every((l) => wholeThousands(l.earned_usdc)),
    "whole thousands of USDC (the fixed pay)",
  );

export type EarnedFile = z.infer<typeof EarnedFileSchema>;

export type Owed = {
  wallet: string;
  asset: Asset;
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

/** Each wallet's owed amount now, per asset, sorted by wallet (SOL first); what is owed nothing is left out. */
export function owedOf(ledger: Store, earned: EarnedFile): Owed[] {
  const of = (asset: Asset, earnedOf: (l: EarnedFile["lines"][number]) => string | undefined) => {
    const [paid, flight] = [paidByWallet(ledger, asset), inFlightByWallet(ledger, asset)];
    return earned.lines.flatMap((l): Owed[] => {
      const text = earnedOf(l);
      if (text === undefined) return [];
      const paidBefore = paid.get(l.wallet) ?? 0n;
      const amount = BigInt(text) - paidBefore - (flight.get(l.wallet) ?? 0n);
      const components = asset === "sol" ? (l.components ?? {}) : {};
      return amount > 0n ? [{ wallet: l.wallet, asset, amount, earned: BigInt(text), paidBefore, components }] : [];
    });
  };
  return [...of("sol", (l) => l.earned), ...of("usdc", (l) => l.earned_usdc)].sort((a, b) =>
    a.wallet < b.wallet ? -1 : a.wallet > b.wallet ? 1 : a.asset < b.asset ? -1 : a.asset > b.asset ? 1 : 0,
  );
}
