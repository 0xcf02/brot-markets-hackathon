/**
 * Purpose: the public report of a batch (Sprint 31), as the referral's: the wallets the batch paid with what reached
 *          each, and the wallets still pending in it (carried, prepared and not landed yet, or cancelled) with what each
 *          is owed in it, each in its asset: SOL, and the BD's fixed pay in USDC (decision D, Ronaldo 2026-10-25); and,
 *          so anyone can match the multisig's transfers to it (Ronaldo, 2026-10-25: "each transfer matches a public
 *          report"), the batch's totals, the funding asked and what arrived under its memo, per asset. Nothing else: no
 *          statement detail, no components, no pairing of one wallet with another, no IP. From the program's ledger
 *          alone; each list sorted by wallet, one line per wallet and asset. The voucher batches' report carries totals
 *          only, never a baker's line (the fix round, privacy P-1): a voucher is a Crumbs redemption, which only its
 *          owner sees (spec §9.3).
 * Version: 0.1.0 (the fix round: the vouchers' report in totals; USDC)
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";
import { solOf, type PayoutProgram } from "./programs";
import { usdcOf } from "./usdc";
import { batchFundingOf } from "./write";

const PAID = new Set(["landed"]);
const PENDING = new Set(["carried", "prepared", "cancelled"]);
type Row = { wallet: string; amount: string; asset: "sol" | "usdc"; status: string };
const shown = (asset: Row["asset"], v: bigint) => (asset === "usdc" ? `${usdcOf(v)} USDC` : `${solOf(v)} SOL`);

/** Count and sum of the rows of `statuses`, for the voucher batches' report. */
const totals = (rows: readonly Row[], statuses: Set<string>) => {
  const kept = rows.filter((r) => statuses.has(r.status));
  return `${kept.length} voucher(s), ${solOf(kept.reduce((s, r) => s + BigInt(r.amount), 0n))} SOL`;
};

export function publicReport(ledger: Store, program: PayoutProgram, batch: number): string {
  const rows = ledger.db.query("SELECT wallet, amount, asset, status FROM payouts WHERE batch = ?").all(batch) as Row[];
  if (rows.length === 0) throw new RangeError(`no batch ${batch} in this ledger`);
  const lines = (statuses: Set<string>) => {
    const sums = new Map<string, bigint>();
    for (const r of rows)
      if (statuses.has(r.status))
        sums.set(`${r.wallet} ${r.asset}`, (sums.get(`${r.wallet} ${r.asset}`) ?? 0n) + BigInt(r.amount));
    return [...sums]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k.split(" ")[0]} ${shown(k.split(" ")[1] as Row["asset"], v)}`);
  };
  const f = batchFundingOf(ledger, batch);
  const usdc = f !== null && BigInt(f.usdc_total) > 0n;
  return [
    `Brot Markets: ${program.name} payouts, batch ${batch} (memo ${program.memoPrefix}:${batch}:<line>)`,
    ...(f === null
      ? []
      : [
          `Total ${solOf(BigInt(f.total))} SOL; funding asked of the multisig ${solOf(BigInt(f.requested))} SOL, ` +
            `received ${solOf(f.received)} SOL under ${f.memo}`,
          ...(usdc
            ? [
                // The bd program's USDC is its fixed pay; the sponsor's BD's, its commission on USDC prizes (2026-11-11).
                `${program.name === "bd" ? "Fixed pay" : "In USDC"} ${usdcOf(BigInt(f.usdc_total))} USDC; ` +
                  `asked ${usdcOf(BigInt(f.usdc_requested))} USDC, ` +
                  `received ${usdcOf(f.receivedUsdc)} USDC under ${f.memo}`,
              ]
            : []),
        ]),
    "",
    "Paid",
    ...(program.kind === "voucher" ? [totals(rows, PAID)] : lines(PAID)),
    "",
    "Pending",
    ...(program.kind === "voucher" ? [totals(rows, PENDING)] : lines(PENDING)),
    "",
  ].join("\n");
}
