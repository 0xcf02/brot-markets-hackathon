/**
 * Purpose: a planned batch written to its program's ledger (Sprint 31; plan.ts plans it), as the referral's write.ts:
 *          `prepared` rows for the lines of the signing file, `carried` rows for the lines below the rent-exempt minimum
 *          and for the lines held for a person (with why), all owed again next batch; the batch itself; and the weekly
 *          funding it asks of the multisig (the memo, the lines' total, the reserve, the payer's balance, what was asked).
 *          Refused when the payer does not hold what the batch needs (the multisig funds it first, from the dry run's
 *          request: `prepare --dry-run`, then the funding, then `prepare`), and when the ledger changed since the plan:
 *          one immediate transaction, all or nothing. Nothing is written when nothing is owed.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import { solOf } from "./programs";
import type { Store } from "../store";
import { fundedFor, ledgerMark, openBatch } from "./ledger";
import { BatchRefused, type Line, type Plan } from "./plan";

export function writeBatch(ledger: Store, plan: Plan, preparedAt: number): boolean {
  if (plan.send.length + plan.carried.length + plan.held.length === 0) return false;
  if (plan.send.length > 0 && plan.funding.requested > 0n)
    throw new BatchRefused(
      `the ${plan.program.payer} holds ${solOf(plan.funding.balance)} SOL; the batch needs ${solOf(plan.needed)}: ` +
        `ask the multisig for ${solOf(plan.funding.requested)} SOL under the memo ${plan.funding.memo}, then prepare again`,
    );
  const insert = ledger.db.prepare(
    `INSERT INTO payouts (batch, idx, wallet, amount, status, components, earned, paid_before, balance, rent_min, nonce,
       note) VALUES ($batch, $idx, $wallet, $amount, $status, $components, $earned, $paid, $balance, $rent, $nonce, $note)`,
  );
  const row = (l: Line, status: string, note: string | null) =>
    insert.run({
      ...{ batch: plan.batch, idx: l.idx, wallet: l.wallet, amount: `${l.amount}`, status, note },
      ...{ components: JSON.stringify(l.components), earned: `${l.earned}`, paid: `${l.paidBefore}` },
      ...{ balance: `${l.balance}`, rent: `${l.rentMin}`, nonce: l.nonce === null ? null : `${l.nonce}` },
    } as never);
  ledger.db
    .transaction(() => {
      if (openBatch(ledger) !== null || ledgerMark(ledger) !== plan.mark)
        throw new BatchRefused("the ledger changed while the batch was planned: plan it again");
      ledger.db.run(
        `INSERT INTO batches (batch, payer, statement, as_of_slot, rent_min, total, prepared_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [plan.batch, plan.payer, plan.statement, plan.asOfSlot, `${plan.rentMin}`, `${plan.total}`, preparedAt],
      );
      const f = plan.funding;
      ledger.db.run(
        `INSERT INTO fundings (batch, payer, memo, total, reserve, balance, requested, requested_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [plan.batch, plan.payer, f.memo, `${f.total}`, `${f.reserve}`, `${f.balance}`, `${f.requested}`, preparedAt],
      );
      for (const l of plan.send) row(l, "prepared", null);
      for (const l of plan.carried) row(l, "carried", "below the rent-exempt minimum: owed again next batch");
      for (const l of plan.held) row(l, "carried", `held for a person: ${l.reason}`);
    })
    .immediate();
  return true;
}

/** What batch `batch`'s funding asked and what its memo brought in, for the summary and the report. */
export function fundingOf(ledger: Store, batch: number) {
  const row = ledger.db.query("SELECT memo, requested, total, reserve FROM fundings WHERE batch = ?").get(batch) as {
    memo: string;
    requested: string;
    total: string;
    reserve: string;
  } | null;
  return row === null ? null : { ...row, received: fundedFor(ledger, batch) };
}
