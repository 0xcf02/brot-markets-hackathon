/**
 * Purpose: the public report of a batch (Sprint 31), as the referral's: the wallets the batch paid with what reached
 *          each, and the wallets still pending in it (carried, prepared and not landed yet, or cancelled) with what each
 *          is owed in it, in SOL; and, so anyone can match the multisig's transfer to it (Ronaldo, 2026-10-25: "each
 *          transfer matches a public report"), the batch's total, the funding asked and what arrived under its memo.
 *          Nothing else: no statement detail, no components, no pairing of one wallet with another, no IP. From the
 *          program's ledger alone; each list sorted by wallet, one line per wallet.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";
import { solOf, type PayoutProgram } from "./programs";
import { fundingOf } from "./write";

const PAID = new Set(["landed"]);
const PENDING = new Set(["carried", "prepared", "cancelled"]);

export function publicReport(ledger: Store, program: PayoutProgram, batch: number): string {
  const rows = ledger.db.query("SELECT wallet, amount, status FROM payouts WHERE batch = ?").all(batch) as {
    wallet: string;
    amount: string;
    status: string;
  }[];
  if (rows.length === 0) throw new RangeError(`no batch ${batch} in this ledger`);
  const lines = (statuses: Set<string>) => {
    const sums = new Map<string, bigint>();
    for (const r of rows) if (statuses.has(r.status)) sums.set(r.wallet, (sums.get(r.wallet) ?? 0n) + BigInt(r.amount));
    return [...sums].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([w, sol]) => `${w} ${solOf(sol)}`);
  };
  const funding = fundingOf(ledger, batch);
  return [
    `Brot Markets: ${program.name} payouts, batch ${batch}, in SOL (memo ${program.memoPrefix}:${batch}:<line>)`,
    ...(funding === null
      ? []
      : [
          `Total ${solOf(BigInt(funding.total))}; funding asked of the multisig ${solOf(BigInt(funding.requested))}, ` +
            `received ${solOf(funding.received)} under ${funding.memo}`,
        ]),
    "",
    "Paid",
    ...lines(PAID),
    "",
    "Pending",
    ...lines(PENDING),
    "",
  ].join("\n");
}
