/**
 * Purpose: a planned batch written to its program's ledger (Sprint 31; plan.ts plans it), as the referral's write.ts:
 *          `prepared` rows for the lines of the signing file (each with its asset: SOL, or USDC for the BD's fixed pay
 *          with its token account), `carried` rows for the lines below the rent-exempt minimum and for the lines held for
 *          a person (with why), all owed again next batch; the batch itself; and the weekly funding it asks of the
 *          multisig (the memo, the lines' total, the reserve, the payer's balance, what was asked, in SOL and in USDC).
 *          Refused, since the fix round, unless the multisig vault's fundings under this batch's own memo cover what it
 *          needs in each asset and the payer holds that beside what its other programs' open batches still need and its
 *          own minimum (the multisig funds it first, from the dry run's request: `prepare --dry-run`, then the funding,
 *          then `prepare`); and when the ledger changed since the plan: one immediate transaction, all or nothing.
 *          Nothing is written when nothing is owed. The batch keeps its lines' digest, its plan file's SHA-256, its
 *          NOT_AFTER time, the slot it was prepared at, the multisig vault and its USDC mint and total.
 * Version: 0.1.0 (the fix round)
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";
import { fundedFor, ledgerMark, openBatch } from "./ledger";
import { BatchRefused, type Line, type Plan } from "./plan";
import { planDigest } from "./plan-file";
import { solOf } from "./programs";
import { usdcOf } from "./usdc";

/** Why the batch's own funding does not cover it yet, with what to ask; null when it does. */
export function fundingShortfall(plan: Plan): string | null {
  const f = plan.funding;
  const held = f.balance >= plan.needed + f.othersOutstanding + plan.rentMin;
  const u = f.usdc;
  const usdcHeld = u === null || u.balance >= u.total + u.othersOutstanding;
  if (f.funded >= plan.needed && held && f.requested === 0n && (u === null || u.requested === 0n) && usdcHeld)
    return null;
  const ask = [`${solOf(f.requested)} SOL`, ...(u === null ? [] : [`${usdcOf(u.requested)} USDC`])].join(" and ");
  return (
    `batch ${plan.batch} needs ${solOf(plan.needed)} SOL${u === null ? "" : ` and ${usdcOf(u.total)} USDC`} from its ` +
    `own funding; the multisig sent ${solOf(f.funded)} SOL${u === null ? "" : ` and ${usdcOf(u.funded)} USDC`} under ` +
    `${f.memo}${held && usdcHeld ? "" : `, and the ${plan.program.payer} does not hold it beside its other open batches`}` +
    `: ask the multisig for ${ask} under the memo ${f.memo}, then prepare again`
  );
}

export function writeBatch(
  ledger: Store,
  plan: Plan,
  preparedAt: number,
  planSha256: string,
  planText: string | null = null,
): boolean {
  if (plan.send.length + plan.carried.length + plan.held.length === 0) return false;
  const f = plan.funding;
  const short = plan.send.length > 0 ? fundingShortfall(plan) : null;
  if (short !== null) throw new BatchRefused(short);
  const insert = ledger.db.prepare(
    `INSERT INTO payouts (batch, idx, wallet, amount, asset, status, components, earned, paid_before, balance, rent_min,
       nonce, token_account, note) VALUES ($batch, $idx, $wallet, $amount, $asset, $status, $components, $earned, $paid,
       $balance, $rent, $nonce, $token, $note)`,
  );
  const row = (l: Line, status: string, note: string | null) =>
    insert.run({
      ...{ batch: plan.batch, idx: l.idx, wallet: l.wallet, amount: `${l.amount}`, asset: l.asset, status, note },
      ...{ components: JSON.stringify(l.components), earned: `${l.earned}`, paid: `${l.paidBefore}` },
      ...{ balance: `${l.balance}`, rent: `${l.rentMin}`, nonce: l.nonce === null ? null : `${l.nonce}` },
      token: l.tokenAccount,
    } as never);
  const usdcTotal = f.usdc?.total ?? 0n;
  ledger.db
    .transaction(() => {
      if (openBatch(ledger) !== null || ledgerMark(ledger) !== plan.mark)
        throw new BatchRefused("the ledger changed while the batch was planned: plan it again");
      ledger.db.run(
        `INSERT INTO batches (batch, payer, statement, as_of_slot, rent_min, total, prepared_at, lines_digest,
           plan_sha256, not_after, prepare_slot, multisig, usdc_mint, usdc_total, plan_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ...[plan.batch, plan.payer, plan.statement, plan.asOfSlot, `${plan.rentMin}`, `${plan.total}`, preparedAt],
          ...[planDigest(plan), planSha256, plan.notAfter, `${plan.prepareSlot}`, f.multisig],
          ...[f.usdc?.mint ?? null, `${usdcTotal}`, planText],
        ],
      );
      ledger.db.run(
        `INSERT INTO fundings (batch, payer, memo, total, reserve, balance, requested, usdc_total, usdc_requested,
           requested_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ...[plan.batch, plan.payer, f.memo, `${f.total}`, `${f.reserve}`, `${f.balance}`, `${f.requested}`],
          ...[`${usdcTotal}`, `${f.usdc?.requested ?? 0n}`, preparedAt],
        ],
      );
      for (const l of plan.send) row(l, "prepared", null);
      for (const l of plan.carried) row(l, "carried", "below the rent-exempt minimum: owed again next batch");
      for (const l of plan.held) row(l, "carried", `held for a person: ${l.reason}`);
    })
    .immediate();
  return true;
}

/** What batch `batch`'s funding asked and what its memo brought in, per asset, for the summary and the report. */
export function batchFundingOf(ledger: Store, batch: number) {
  const row = ledger.db
    .query("SELECT memo, requested, total, reserve, usdc_total, usdc_requested FROM fundings WHERE batch = ?")
    .get(batch) as {
    memo: string;
    requested: string;
    total: string;
    reserve: string;
    usdc_total: string;
    usdc_requested: string;
  } | null;
  if (row === null) return null;
  return { ...row, received: fundedFor(ledger, batch), receivedUsdc: fundedFor(ledger, batch, "usdc") };
}
