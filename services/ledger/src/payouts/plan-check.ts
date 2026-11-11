/**
 * Purpose: every field of a payout plan checked before anything is sent (Sprint 31's fix round, the red team's high
 *          finding), by the signer (`scripts/payouts/sign.ts`) and by `prepare` on what it writes: the format, the
 *          program with its own memo prefix and kind, the batch, the payer and the genesis hash as base58 keys of 32
 *          bytes, the statement and every memo as short tokens (`^[A-Za-z0-9._:-]{1,64}$`: no space, quote, `$`,
 *          backtick, `;`, newline or NUL), the slots and times as integers, every amount a positive integer, each line's
 *          within its asset's total and all of them adding up to it, each line's memo the program's own for its batch
 *          and index, the lines numbered from 1, each wallet once per asset and never the payer, the lines' digest
 *          recomputed, the multisig vault a key other than the payer, its fundings (signatures and amounts) covering
 *          what the batch needs, and no field the format does not name. The USDC part (decision D): only in a bd plan
 *          and, since 2026-11-11, a sponsor-bd plan (the sponsor's BD on a USDC prize, Ronaldo), present exactly when a
 *          line is USDC, the mint and the source token account as keys, 6 decimals, a bd line whole thousands of USDC
 *          (the fixed pay), each to its own token account, never the source, and the vault's USDC fundings covering the
 *          total. The cluster's mint and each token account's derivation are the signer's checks (sign-usdc.ts), which
 *          need the chain. Throws `PlanRefused` naming the first field that fails; never quotes it.
 * Version: 0.2.0 (the sponsor's BD in USDC; 0.1.0, the fix round)
 * Sprint:  31 (the payout pipeline); USDC on devnet
 */
import { isAddress } from "@solana/kit";
import { z } from "zod";

import { linesDigest, PLAN_FORMAT, type DigestLine } from "./plan-file";
import { fundingMemoOf, memoOf, PROGRAMS, type ProgramName } from "./programs";
import { FIXED_PAY_UNITS, USDC_DECIMALS } from "./usdc";

/** What a statement id and every memo may be made of. */
export const TOKEN = /^[A-Za-z0-9._:-]{1,64}$/;
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const MAX_U64 = 18_446_744_073_709_551_615n;

const key = z.string().refine((s) => BASE58.test(s) && isAddress(s), "a base58 key of 32 bytes");
const token = z.string().regex(TOKEN, "a short token");
const whole = z.string().regex(/^(0|[1-9]\d{0,19})$/, "a whole number");
const positive = z
  .string()
  .regex(/^[1-9]\d{0,19}$/, "a positive whole number")
  .refine((s) => /^\d{1,20}$/.test(s) && BigInt(s) <= MAX_U64, "at most a u64"); // zod 4 runs it past a failed regex
const signature = z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{64,88}$/);
const head = { idx: z.number().int().min(1).max(1_000), wallet: key, memo: token };

const SolLine = z
  .object({ ...head, asset: z.literal("sol"), lamports: positive, nonce: positive.optional(), voucher: key.optional() })
  .strict();
const UsdcLine = z
  .object({ ...head, asset: z.literal("usdc"), units: positive, token_account: key, create_ata: z.boolean() })
  .strict();

const PlanSchema = z
  .object({
    format: z.literal(PLAN_FORMAT),
    program: z.enum(Object.keys(PROGRAMS) as [ProgramName, ...ProgramName[]]),
    kind: z.enum(["transfer", "voucher"]),
    memo_prefix: token,
    batch: z.number().int().min(1).max(999_999_999),
    payer: key,
    genesis: key,
    statement: token,
    as_of_slot: whole,
    prepare_slot: whole,
    not_after: z.number().int().min(1).max(99_999_999_999),
    needed_lamports: positive,
    total_lamports: whole,
    rent_min_lamports: whole,
    multisig: key,
    funding_memo: token,
    lines_digest: z.string().regex(/^[0-9a-f]{64}$/, "a SHA-256 in hex"),
    fundings: z
      .array(z.object({ signature, lamports: positive }).strict())
      .min(1)
      .max(20),
    usdc: z
      .object({
        ...{ mint: key, decimals: z.literal(USDC_DECIMALS), source: key, total_units: positive },
        fundings: z
          .array(z.object({ signature, units: positive }).strict())
          .min(1)
          .max(20),
      })
      .strict()
      .optional(),
    lines: z
      .array(z.discriminatedUnion("asset", [SolLine, UsdcLine]))
      .min(1)
      .max(1_000),
  })
  .strict();

export type CheckedPlan = z.infer<typeof PlanSchema>;
export type CheckedLine = CheckedPlan["lines"][number];

/** A plan the signer must not run, with the field that failed. */
export class PlanRefused extends Error {
  override name = "PlanRefused";
}

const refuse = (field: string, why: string): never => {
  throw new PlanRefused(`the plan's ${field} ${why}: nothing sent`);
};

const digestOf = (l: CheckedLine, mint: string | undefined): DigestLine =>
  l.asset === "usdc"
    ? { idx: l.idx, wallet: l.wallet, asset: "usdc", units: l.units, mint: mint!, token_account: l.token_account }
    : { idx: l.idx, wallet: l.wallet, lamports: l.lamports, ...(l.nonce ? { nonce: l.nonce } : {}) };

export function checkPlan(json: unknown): CheckedPlan {
  const parsed = PlanSchema.safeParse(json);
  if (!parsed.success)
    return refuse(parsed.error.issues[0]?.path.join(".") || "shape", "is not what the format allows");
  const p = parsed.data;
  const program = PROGRAMS[p.program];
  if (p.memo_prefix !== program.memoPrefix || p.kind !== program.kind)
    refuse("program", "does not match its prefix or kind");
  if (p.funding_memo !== fundingMemoOf(program, p.batch)) refuse("funding_memo", "is not the batch's");
  const usdcLines = p.lines.filter((l) => l.asset === "usdc");
  if (usdcLines.length > 0 !== (p.usdc !== undefined)) refuse("usdc", "is not there exactly when a line is USDC");
  // USDC lines: the BD's fixed pay, and the sponsor's BD on a USDC prize (2026-11-11); never another program's.
  if (p.usdc !== undefined && p.program !== "bd" && p.program !== "sponsor-bd")
    refuse("usdc", "belongs to the bd and sponsor-bd programs only");
  const [sums, seen] = [
    { sol: 0n, usdc: 0n },
    { sol: new Set<string>(), usdc: new Set<string>() },
  ];
  p.lines.forEach((l, i) => {
    if (l.idx !== i + 1) refuse(`lines.${i}.idx`, "is not numbered in order from 1");
    if (l.memo !== memoOf(program, p.batch, l.idx)) refuse(`lines.${i}.memo`, "is not the line's own");
    if (l.wallet === p.payer || seen[l.asset].has(l.wallet)) refuse(`lines.${i}.wallet`, "is the payer or repeated");
    seen[l.asset].add(l.wallet);
    if (l.asset === "sol") {
      if (
        (l.nonce === undefined) !== (program.kind === "transfer") ||
        (l.voucher === undefined) !== (l.nonce === undefined)
      )
        refuse(`lines.${i}`, "does not carry what its program's kind needs");
      if (BigInt(l.lamports) > BigInt(p.total_lamports)) refuse(`lines.${i}.lamports`, "is above the batch's total");
      sums.sol += BigInt(l.lamports);
      return;
    }
    const units = BigInt(l.units);
    if (p.program === "bd" && units % FIXED_PAY_UNITS !== 0n)
      refuse(`lines.${i}.units`, "is not whole thousands of USDC");
    if (units > BigInt(p.usdc!.total_units)) refuse(`lines.${i}.units`, "is above the batch's USDC total");
    if (l.token_account === p.usdc!.source || l.token_account === l.wallet)
      refuse(`lines.${i}.token_account`, "is the source or the wallet itself");
    sums.usdc += units;
  });
  if (sums.sol !== BigInt(p.total_lamports)) refuse("total_lamports", "is not the SOL lines' sum");
  if (BigInt(p.needed_lamports) < sums.sol) refuse("needed_lamports", "is below the lines' total");
  if (p.fundings.reduce((s, f) => s + BigInt(f.lamports), 0n) < BigInt(p.needed_lamports))
    refuse("fundings", "do not cover what the batch needs");
  if (p.usdc !== undefined) {
    if (sums.usdc !== BigInt(p.usdc.total_units)) refuse("usdc.total_units", "is not the USDC lines' sum");
    if (p.usdc.fundings.reduce((s, f) => s + BigInt(f.units), 0n) < sums.usdc)
      refuse("usdc.fundings", "do not cover the USDC lines");
    if (new Set(usdcLines.map((l) => (l as { token_account: string }).token_account)).size !== usdcLines.length)
      refuse("lines", "name one token account twice");
  }
  if (p.multisig === p.payer) refuse("multisig", "is the payer");
  const lines = p.lines.map((l) => digestOf(l, p.usdc?.mint));
  if (linesDigest(p.program, p.batch, p.payer, lines) !== p.lines_digest)
    refuse("lines_digest", "does not match its lines");
  return p;
}
