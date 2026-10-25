/**
 * Purpose: what a payout ledger answers (Sprint 31), as the referral ledger does: what reached each wallet (its landed
 *          rows), what is still in a signing file (its prepared rows), the batch still open, the next batch number
 *          (above every batch this ledger prepared and every batch a landing's memo named, so a new or restored ledger
 *          never reuses a memo), the payer a batch was prepared for, a mark of what was written (compared before a batch
 *          is written), cancelling a batch's lines that did not land, each batch's rows by status, and what the weekly
 *          fundings brought in. Reads and small writes only; the batch itself is write.ts's.
 * Version: 0.0.1
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";

const sums = (ledger: Store, status: string): Map<string, bigint> => {
  const rows = ledger.db.query("SELECT wallet, amount FROM payouts WHERE status = ?").all(status) as {
    wallet: string;
    amount: string;
  }[];
  const out = new Map<string, bigint>();
  for (const r of rows) out.set(r.wallet, (out.get(r.wallet) ?? 0n) + BigInt(r.amount));
  return out;
};

/** What reached each wallet: its landed rows. */
export const paidByWallet = (ledger: Store) => sums(ledger, "landed");
/** What is in a signing file and not seen on-chain yet: its prepared rows. */
export const inFlightByWallet = (ledger: Store) => sums(ledger, "prepared");

/** The batch that still has prepared rows, or `null`. */
export const openBatch = (ledger: Store): number | null =>
  (ledger.db.query("SELECT min(batch) AS b FROM payouts WHERE status = 'prepared'").get() as { b: number | null }).b;

/**
 * The next batch's number: above every batch prepared here and every batch a line's landing named. A funding names
 * the batch it comes before (the dry run's), so it never moves the number.
 */
export const nextBatch = (ledger: Store): number =>
  (
    ledger.db
      .query(
        `SELECT max(coalesce((SELECT max(batch) FROM batches), 0), coalesce((SELECT max(batch) FROM payouts), 0)) + 1
         AS b`,
      )
      .get() as { b: number }
  ).b;

/** The payer batch `batch` was prepared for, or `null` when this ledger prepared none. */
export const batchPayer = (ledger: Store, batch: number): string | null =>
  (ledger.db.query("SELECT payer FROM batches WHERE batch = ?").get(batch) as { payer: string } | null)?.payer ?? null;

/** Anything written since: the counts and the last ids, compared before a batch is written. */
export const ledgerMark = (ledger: Store): string =>
  JSON.stringify([
    ledger.db.query("SELECT count(*) AS n, max(id) AS id FROM payouts").get(),
    ledger.db.query("SELECT count(*) AS n FROM funding_landings").get(),
  ]);

/** Gives up a batch's lines that have not landed: owed again; one that lands later still counts as paid. */
export const cancelBatch = (ledger: Store, batch: number): number =>
  ledger.db.run("UPDATE payouts SET status = 'cancelled' WHERE batch = ? AND status = 'prepared'", [batch]).changes;

/** Each batch's rows by status, for what `record` prints. */
export const batchStatus = (ledger: Store) =>
  ledger.db
    .query("SELECT batch, status, count(*) AS n FROM payouts GROUP BY batch, status ORDER BY batch, status")
    .all() as { batch: number; status: string; n: number }[];

/** What the fundings of batch `batch` brought in, from every transfer seen under its memo. */
export const fundedFor = (ledger: Store, batch: number): bigint =>
  (
    ledger.db.query("SELECT lamports FROM funding_landings WHERE batch = ?").all(batch) as { lamports: string }[]
  ).reduce((sum, r) => sum + BigInt(r.lamports), 0n);

/** The highest nonce this ledger ever gave a voucher of `baker`, or 0. */
export const lastNonce = (ledger: Store, baker: string): bigint =>
  (
    ledger.db.query("SELECT nonce FROM payouts WHERE wallet = ? AND nonce IS NOT NULL").all(baker) as {
      nonce: string;
    }[]
  ).reduce((max, r) => (BigInt(r.nonce) > max ? BigInt(r.nonce) : max), 0n);
