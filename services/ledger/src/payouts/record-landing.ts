/**
 * Purpose: one landing written to a payout ledger (Sprint 31), as the referral's `recordLanding`: a regular landing (one
 *          line memo, one transfer, token move or voucher) that matches its prepared or cancelled row (batch, index,
 *          wallet, asset, amount and, for a voucher, its nonce) turns that row `landed`; anything else under the
 *          program's memo is inserted as landed to whoever received it, in its asset, with a note (a duplicate, a changed
 *          amount, a row this ledger never had, an irregular shape), so what a wallet was paid is always what the chain
 *          shows. A funding transfer is recorded once against its batch, in its asset, and counted only when the
 *          configured multisig vault sent it. Runs inside the scan's transaction.
 * Version: 0.1.0 (the fix round: the asset; the multisig's fundings only)
 * Sprint:  31 (the payout pipeline)
 */
import type { Store } from "../store";

export type Landing = {
  signature: string;
  /** The instruction's place in its transaction (an inner one: (group + 1) × 1,000 + its index). */
  ix: number;
  slot: number;
  /** From the memo; the batch only, for a funding. */
  batch: number;
  idx: number;
  /** Who received it: the payee (a token account's owner, for USDC), or, for a funding, who sent it. */
  wallet: string;
  /** Lamports, or USDC base units for a USDC landing. */
  lamports: bigint;
  asset: "sol" | "usdc";
  nonce: bigint | null;
  irregular: string | null;
};

/** Records one payout; returns its note (`null` for the prepared row it matched), or `undefined` if already known. */
export function recordLanding(ledger: Store, l: Landing): string | null | undefined {
  const db = ledger.db;
  if (db.query("SELECT 1 FROM payouts WHERE signature = ? AND ix = ?").get(l.signature, l.ix)) return undefined;
  const row = db
    .query(
      `SELECT id, wallet, amount, asset, status, nonce FROM payouts WHERE batch = ? AND idx = ?
       AND status IN ('prepared', 'cancelled') ORDER BY id LIMIT 1`,
    )
    .get(l.batch, l.idx) as {
    id: number;
    wallet: string;
    amount: string;
    asset: string;
    status: string;
    nonce: string | null;
  } | null;
  const nonceMatches =
    row !== null && (row.nonce === null ? l.nonce === null : l.nonce !== null && BigInt(row.nonce) === l.nonce);
  const same = row !== null && row.wallet === l.wallet && row.asset === l.asset && BigInt(row.amount) === l.lamports;
  if (l.irregular === null && row && same && nonceMatches) {
    const note = row.status === "cancelled" ? "landed after it was cancelled" : null;
    db.run("UPDATE payouts SET status = 'landed', signature = ?, ix = ?, slot = ?, note = ? WHERE id = ?", [
      ...[l.signature, l.ix, l.slot, note, row.id],
    ]);
    return note;
  }
  const landedBefore = db
    .query("SELECT 1 FROM payouts WHERE batch = ? AND idx = ? AND status = 'landed'")
    .get(l.batch, l.idx);
  const note =
    l.irregular ??
    (row
      ? "not the prepared wallet, asset, amount or nonce"
      : landedBefore
        ? "duplicate: landed twice"
        : "not in this ledger");
  db.run(
    `INSERT INTO payouts (batch, idx, wallet, amount, asset, status, nonce, signature, ix, slot, note)
     VALUES (?, ?, ?, ?, ?, 'landed', ?, ?, ?, ?, ?)`,
    [
      ...[l.batch, l.idx, l.wallet, `${l.lamports}`, l.asset, l.nonce === null ? null : `${l.nonce}`],
      ...[l.signature, l.ix, l.slot, note],
    ],
  );
  return note;
}

/**
 * Records one funding transfer against its batch, in its asset; false when it was known. Only the configured multisig
 * vault's is accepted (counted toward the batch); anyone else's is kept as evidence, never counted (the fix round).
 */
export function recordFunding(ledger: Store, f: Landing, multisig: string): boolean {
  return (
    ledger.db.run(
      `INSERT OR IGNORE INTO funding_landings (signature, ix, batch, sender, lamports, asset, slot, accepted)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [f.signature, f.ix, f.batch, f.wallet, `${f.lamports}`, f.asset, f.slot, f.wallet === multisig ? 1 : 0],
    ).changes > 0
  );
}
