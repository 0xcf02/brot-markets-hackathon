/**
 * Purpose: the programs the weekly payout pipeline pays (V5-PROGRAM-SPEC 1.0 §9.3, §9.4; flows §3.13, §3.14; Sprint 31),
 *          generalized from the referral routine (TP §3.4.11): each with its own memo prefix and its own ledger file, so
 *          the chain itself says, per program, what was paid (`<prefix>:<batch>:<index>` on every line) and one program's
 *          lost ledger never touches another's. Three are transfers a person sends from the operations wallet: the
 *          BD (Miller) commissions with their referral in SOL and the fixed pay in USDC (decision D, Ronaldo
 *          2026-10-25: "paid directly in USDC, never converted to SOL"), the sponsor's BD, the seeders' rebate. The fourth,
 *          the voucher batches, is `voucher_load`s the voucher authority signs. The weekly funding of each payer by the
 *          multisig carries `brot-funding:<program>:<batch>`. No program adds another's amounts up or holds a line back
 *          for a cap: the 40% cap on what leaves Brot's fee is a documented rule only (§9.4, Ronaldo, 2026-10-25).
 * Version: 0.1.0 (the fix round: the fee per line; the fixed pay in USDC)
 * Sprint:  31 (the payout pipeline)
 *
 * The memo prefixes follow the referral's `brot-referral` and are this sprint's choice, listed in its open questions.
 */

export type ProgramName = "bd" | "sponsor-bd" | "seeder-rebate" | "vouchers";

/**
 * The programs that pay USDC lines, one list for the statement's schema, the plan's check and the commands' mint: the
 * BD's fixed pay (decision D) and the sponsor's BD on a USDC prize ("o BD deverá receber em USDC", Ronaldo, 2026-11-11).
 */
export const USDC_PROGRAMS: readonly ProgramName[] = ["bd", "sponsor-bd"];
export const paysUsdc = (program: { name: ProgramName }): boolean => USDC_PROGRAMS.includes(program.name);

export type PayoutProgram = {
  name: ProgramName;
  memoPrefix: string;
  /** `transfer`: SOL from the operations wallet; `voucher`: `voucher_load` by the voucher authority. */
  kind: "transfer" | "voucher";
  /** Who signs the batch: the role whose wallet the multisig funds each week. */
  payer: "operations wallet" | "voucher authority";
  pays: string;
};

export const PROGRAMS: Readonly<Record<ProgramName, PayoutProgram>> = {
  bd: {
    ...{ name: "bd", memoPrefix: "brot-bd", kind: "transfer", payer: "operations wallet" },
    pays: "BD (Miller) commissions and their one-degree referral, in SOL, and the fixed US$1,000 in USDC (§9.4)",
  },
  "sponsor-bd": {
    ...{ name: "sponsor-bd", memoPrefix: "brot-sponsor-bd", kind: "transfer", payer: "operations wallet" },
    pays: "the sponsor's BD: 10% of Brot's part of each sponsor prize (§9.4), in SOL, or in USDC for a USDC prize (2026-11-11)",
  },
  "seeder-rebate": {
    ...{ name: "seeder-rebate", memoPrefix: "brot-seeder-rebate", kind: "transfer", payer: "operations wallet" },
    pays: "the seeders' 0.05% weekly rebate (§9.4)",
  },
  vouchers: {
    ...{ name: "vouchers", memoPrefix: "brot-voucher", kind: "voucher", payer: "voucher authority" },
    pays: "Crumbs redemptions, as entry vouchers valid 60 days (§9.3)",
  },
};

export const FUNDING_PREFIX = "brot-funding";

/** The network fee of one line: one signature, no priority fee. */
export const FEE_PER_LINE = 5_000n;

export const programOf = (name: string): PayoutProgram => {
  const found = (PROGRAMS as Record<string, PayoutProgram | undefined>)[name];
  if (!found) throw new RangeError(`no payout program ${name}: one of ${Object.keys(PROGRAMS).join(", ")}`);
  return found;
};

export const memoOf = (p: PayoutProgram, batch: number, idx: number) => `${p.memoPrefix}:${batch}:${idx}`;
export const fundingMemoOf = (p: PayoutProgram, batch: number) => `${FUNDING_PREFIX}:${p.name}:${batch}`;

const NUMBER = "([1-9][0-9]{0,8})";
const escape = (text: string) => text.replace(/[-]/g, "\\-");

/** The batch and index a line's memo names, for this program only; null for any other memo. */
export function parseMemo(p: PayoutProgram, memo: string): { batch: number; idx: number } | null {
  const match = new RegExp(`^${escape(p.memoPrefix)}:${NUMBER}:${NUMBER}$`).exec(memo);
  return match ? { batch: Number(match[1]), idx: Number(match[2]) } : null;
}

/** The batch a funding memo names, for this program only; null for any other memo. */
export function parseFundingMemo(p: PayoutProgram, memo: string): number | null {
  const match = new RegExp(`^${FUNDING_PREFIX}:${escape(p.name)}:${NUMBER}$`).exec(memo);
  return match ? Number(match[1]) : null;
}

/** A lamport amount as SOL with all nine decimals, exactly (no float). */
export function solOf(lamports: bigint): string {
  const sign = lamports < 0n ? "-" : "";
  const abs = lamports < 0n ? -lamports : lamports;
  return `${sign}${abs / 1_000_000_000n}.${(abs % 1_000_000_000n).toString().padStart(9, "0")}`;
}
