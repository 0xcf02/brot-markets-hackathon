/**
 * Purpose: the open voucher batch's lines as the voucher authority loads them (Sprint 33; its fix round): each prepared
 *          line's baker, lamports and nonce (the nonce is the batch's and the line's own, payouts/plan.ts's
 *          `voucherNonceOf`), and whether the indexer already holds a `VoucherLoaded` for that baker at that nonce, so a
 *          page reloaded in the middle of a batch skips what landed instead of loading it again (the browser also checks
 *          the voucher's account before each line). Without the indexer's file every line is marked unknown (null), and
 *          the browser's own account check decides. Reads only.
 * Version: 0.1.0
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
  const seen = indexer?.db.query("SELECT 1 FROM vouchers WHERE baker = ? AND nonce = ? LIMIT 1");
  return {
    batch: open.b,
    lines: rows.map((l) => ({
      ...{ index: l.idx, baker: l.wallet, lamports: l.amount, nonce: l.nonce },
      loaded: seen === undefined ? null : seen.get(l.wallet, l.nonce) !== null,
    })),
  };
}
