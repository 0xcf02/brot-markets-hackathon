/**
 * Purpose: what a payout ledger answers (Sprint 31), as the referral ledger does: what reached each wallet (its landed
 *          rows), what is still in a signing file (its prepared rows), each per asset (SOL, or USDC for the BD's fixed
 *          pay, decision D), the batch still open, the next batch number (above every batch this ledger prepared and
 *          every batch a landing's memo named, so a new or restored ledger never reuses a memo), the payer a batch was
 *          prepared for, a mark of what was written (compared before a batch is written), cancelling a batch's lines
 *          that did not land, each batch's rows by status, and what the weekly fundings brought in per asset (the
 *          multisig vault's only, since the fix round) and what a payer's open batch still needs, which another program
 *          sharing the payer must leave alone. Reads and small writes only; the batch itself is write.ts's.
 * Version: 0.1.0 (the fix round: per asset)
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";

export type Asset = "sol" | "usdc";

const sums = (ledger: Store, status: string, asset: Asset): Map<string, bigint> => {
  const rows = ledger.db
    .query("SELECT wallet, amount FROM payouts WHERE status = ? AND asset = ?")
    .all(status, asset) as { wallet: string; amount: string }[];
  const out = new Map<string, bigint>();
  for (const r of rows) out.set(r.wallet, (out.get(r.wallet) ?? 0n) + BigInt(r.amount));
  return out;
};

/** What reached each wallet in `asset`: its landed rows. */
export const paidByWallet = (ledger: Store, asset: Asset = "sol") => sums(ledger, "landed", asset);
/** What is in a signing file and not seen on-chain yet, in `asset`: its prepared rows. */
export const inFlightByWallet = (ledger: Store, asset: Asset = "sol") => sums(ledger, "prepared", asset);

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

/** The accepted fundings of batch `batch` in `asset`: each transfer from the multisig vault under the batch's memo. */
export const fundingsOf = (ledger: Store, batch: number, asset: Asset = "sol") =>
  (
    ledger.db
      .query(
        `SELECT signature, lamports FROM funding_landings WHERE batch = ? AND asset = ? AND accepted = 1
         ORDER BY slot, signature`,
      )
      .all(batch, asset) as { signature: string; lamports: string }[]
  ).map((r) => ({ signature: r.signature, lamports: BigInt(r.lamports) }));

/** What the multisig's fundings of batch `batch` brought in `asset`; any other sender's transfer is never counted. */
export const fundedFor = (ledger: Store, batch: number, asset: Asset = "sol"): bigint =>
  fundingsOf(ledger, batch, asset).reduce((sum, f) => sum + f.lamports, 0n);

/**
 * What `payer`'s open batch in this ledger still needs, in `asset`: for SOL, its prepared SOL lines, a network fee per
 * prepared line and the rent of each token account a USDC line creates; for USDC, its prepared USDC lines.
 */
export function outstandingFor(ledger: Store, payer: string, feePerLine: bigint, asset: Asset = "sol"): bigint {
  const rows = ledger.db
    .query(
      `SELECT p.amount, p.asset, p.rent_min FROM payouts p JOIN batches b ON b.batch = p.batch
       WHERE p.status = 'prepared' AND b.payer = ?`,
    )
    .all(payer) as { amount: string; asset: Asset; rent_min: string | null }[];
  if (asset === "usdc") return rows.filter((r) => r.asset === "usdc").reduce((s, r) => s + BigInt(r.amount), 0n);
  return rows.reduce((s, r) => s + feePerLine + (r.asset === "sol" ? BigInt(r.amount) : BigInt(r.rent_min ?? "0")), 0n);
}

/** The highest nonce this ledger ever gave a voucher of `baker`, or 0. */
export const lastNonce = (ledger: Store, baker: string): bigint =>
  (
    ledger.db.query("SELECT nonce FROM payouts WHERE wallet = ? AND nonce IS NOT NULL").all(baker) as {
      nonce: string;
    }[]
  ).reduce((max, r) => (BigInt(r.nonce) > max ? BigInt(r.nonce) : max), 0n);
