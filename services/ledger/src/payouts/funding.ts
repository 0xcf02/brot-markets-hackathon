/**
 * Purpose: a batch's own weekly funding (Ronaldo, 2026-10-25: the operations wallet gets only the approved batch's
 *          total plus a small reserve; the voucher authority only the week's Crumbs fund; Sprint 31), **per batch**
 *          since the fix round, in SOL and, for the BD's fixed pays, in USDC (decision D). What the batch needs in SOL:
 *          its SOL lines, a network fee per line, each voucher's rent and each token account a USDC line creates (decision
 *          C, Ronaldo 2026-10-25: the voucher authority's funding is the Crumbs fund plus the vouchers' rent, which comes
 *          back when a voucher is spent or reclaimed, plus the fees, so the wallet never drains); in USDC: its USDC lines.
 *          What the multisig vault already sent of each under the batch's own memo `brot-funding:<program>:<batch>`
 *          (only the vault's transfers count), what the payer's other programs' open batches still need, and what to
 *          ask: the larger of the batch's need less its own funding and what the payer lacks to hold the need, the other
 *          batches' and its own SOL minimum (in USDC: the need and the others'). One batch never spends another's funding, though bd, sponsor-bd and seeder-rebate share one operations
 *          wallet. `ready` is the gate write.ts applies and the simulation waits for. Reads the ledger only.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";
import { fundingsOf } from "./ledger";
import type { Line } from "./plan";
import { FEE_PER_LINE, fundingMemoOf, type PayoutProgram } from "./programs";

type Funded = { signature: string; lamports: bigint }[];

/** The USDC a batch's fixed pays need: the mint, the payer's source account, and the same terms as SOL. */
export type UsdcFunding = {
  mint: string;
  source: string;
  total: bigint;
  balance: bigint;
  funded: bigint;
  fundings: Funded;
  othersOutstanding: bigint;
  requested: bigint;
};

/** A batch's SOL funding (its lines' total and reserve, what came, what the payer holds, what to ask) and its USDC. */
export type Funding = {
  memo: string;
  multisig: string;
  total: bigint;
  reserve: bigint;
  balance: bigint;
  funded: bigint;
  fundings: Funded;
  othersOutstanding: bigint;
  requested: bigint;
  usdc: UsdcFunding | null;
};

type Terms = {
  multisig: string;
  voucherRent: bigint;
  rentMin: bigint;
  payerBalance: bigint;
  others: bigint;
  othersUsdc: bigint;
  usdc: { mint: string; source: string; balance: bigint } | null;
};

/** What to ask: the larger of what is short, never below zero. */
const ask = (...shorts: bigint[]) => shorts.reduce((m, s) => (s > m ? s : m), 0n);

const ofAsset = (lines: readonly Line[], asset: "sol" | "usdc") =>
  lines.filter((l) => l.asset === asset).reduce((t, l) => t + l.amount, 0n);

export function fundingTerms(ledger: Store, program: PayoutProgram, batch: number, t: Terms) {
  const fundings = fundingsOf(ledger, batch);
  const funded = fundings.reduce((s, f) => s + f.lamports, 0n);
  const usdcFundings = fundingsOf(ledger, batch, "usdc");
  const usdcFunded = usdcFundings.reduce((s, f) => s + f.lamports, 0n);
  const usdcHeld = t.usdc?.balance ?? 0n;
  const cost = (l: Line) =>
    (l.asset === "sol" ? l.amount : 0n) + FEE_PER_LINE + t.voucherRent + (l.createAta ? l.rentMin : 0n);
  const neededFor = (lines: readonly Line[]) => lines.reduce((s, l) => s + cost(l), 0n);
  const ready = (lines: readonly Line[]) =>
    funded >= neededFor(lines) &&
    t.payerBalance >= neededFor(lines) + t.others + t.rentMin &&
    usdcFunded >= ofAsset(lines, "usdc") &&
    usdcHeld >= ofAsset(lines, "usdc") + t.othersUsdc;
  const of = (lines: readonly Line[]): Funding => {
    const [total, usdcTotal, needed] = [ofAsset(lines, "sol"), ofAsset(lines, "usdc"), neededFor(lines)];
    const usdc: UsdcFunding | null =
      t.usdc === null || usdcTotal === 0n
        ? null
        : {
            ...{ mint: t.usdc.mint, source: t.usdc.source, total: usdcTotal, balance: usdcHeld, funded: usdcFunded },
            ...{ fundings: usdcFundings, othersOutstanding: t.othersUsdc },
            requested: ask(usdcTotal - usdcFunded, usdcTotal + t.othersUsdc - usdcHeld),
          };
    return {
      ...{ memo: fundingMemoOf(program, batch), multisig: t.multisig, total, reserve: needed - total },
      ...{ balance: t.payerBalance, funded, fundings, othersOutstanding: t.others },
      // Its own need not yet funded under its memo, or what keeps the payer at its minimum beside the other batches.
      requested: lines.length === 0 ? 0n : ask(needed - funded, needed + t.others + t.rentMin - t.payerBalance),
      usdc,
    };
  };
  return { batch, neededFor, ready, of };
}
