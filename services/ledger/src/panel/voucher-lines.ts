/**
 * Purpose: the open voucher batch's lines as the voucher authority loads them (Sprint 33; its fix round): each prepared
 *          line's baker, lamports and nonce (the nonce is the batch's and the line's own, payouts/plan.ts's
 *          `voucherNonceOf`), and whether that voucher was ever seen loaded, in any status since (loaded, spent or
 *          reclaimed): a `VoucherLoaded` the indexer holds for that baker at that nonce, or a landing the payout ledger
 *          recorded for it. The program lets a closed voucher's nonce load a new one (tests/brot/voucher-reload.test.ts),
 *          so the browser's account check alone would load a spent or reclaimed voucher again: the line is skipped
 *          instead (fix round 2). Without the indexer's file, only the ledger's landings decide (`null` when it has none).
 *          Reads only.
 * Version: 0.2.0 (fix round 2: seen in any status, the ledger's landings too)
 * Sprint:  33 (the team panel for v5, its fix round)
 */
import type { IndexerFile } from "../statements/facts";
import type { Store } from "../store";

export type VoucherLine = { index: number; baker: string; lamports: string; nonce: string; loaded: boolean | null };

export function openVoucherLines(ledger: Store | null, indexer: IndexerFile | null) {
  if (ledger === null) return { batch: null, lines: [] as VoucherLine[] };
  const open = ledger.db.query("SELECT max(batch) AS b FROM payouts WHERE status = 'prepared'").get() as {
    b: number | null;
  };
  if (open.b === null) return { batch: null, lines: [] as VoucherLine[] };
  const rows = ledger.db
    .query("SELECT idx, wallet, amount, nonce FROM payouts WHERE batch = ? AND status = 'prepared' ORDER BY idx")
    .all(open.b) as { idx: number; wallet: string; amount: string; nonce: string }[];
  // The indexer's `vouchers` table keeps every generation in every state; the ledger, each landing it scanned.
  const indexed = indexer?.db.query("SELECT 1 FROM vouchers WHERE baker = ? AND nonce = ? LIMIT 1");
  const landed = ledger.db.query("SELECT 1 FROM payouts WHERE wallet = ? AND nonce = ? AND status = 'landed' LIMIT 1");
  return {
    batch: open.b,
    lines: rows.map((l) => {
      const inLedger = landed.get(l.wallet, l.nonce) !== null;
      const inIndexer = indexed === undefined ? null : indexed.get(l.wallet, l.nonce) !== null;
      return {
        ...{ index: l.idx, baker: l.wallet, lamports: l.amount, nonce: l.nonce },
        loaded: inLedger || inIndexer === true ? true : inIndexer,
      };
    }),
  };
}
