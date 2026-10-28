/**
 * Purpose: which lines of a voucher batch are still to load (Sprint 33's fix round: a voucher never loaded twice): a line
 *          the indexer already holds a `VoucherLoaded` for (`loaded`, the ledger's answer), or whose voucher account
 *          exists now at its nonce (the batch's and the line's own, never reused), is skipped; the rest keep their
 *          order. Run when the batch is read and again before each line, so a page reloaded in the middle of a batch
 *          picks up after the last line that landed. The account check is the caller's (the site's RPC). Pure.
 * Version: 0.1.0
 * Sprint:  33 (the team panel for v5, its fix round)
 */

export type VoucherLine = { index: number; baker: string; lamports: string; nonce: string; loaded: boolean | null };

/** The lines still to load, in order: none the indexer saw loaded, none whose account exists. */
export async function pendingLines(
  lines: readonly VoucherLine[],
  accountExists: (baker: string, nonce: bigint) => Promise<boolean>,
): Promise<VoucherLine[]> {
  const out: VoucherLine[] = [];
  for (const l of lines) if (l.loaded !== true && !(await accountExists(l.baker, BigInt(l.nonce)))) out.push(l);
  return out;
}
