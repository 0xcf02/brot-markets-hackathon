/**
 * Purpose: which lines of a voucher batch are still to load (Sprint 33's fix round: a voucher never loaded twice): a line
 *          the ledger or the indexer has seen loaded in any status since, loaded, spent or reclaimed (`loaded`, the
 *          ledger's answer; fix round 2: the program lets a closed voucher's nonce load a new one, so an account that
 *          no longer exists proves nothing), or whose voucher account exists now at its nonce, is skipped; the rest keep
 *          their order. Run when the batch is read and again before each line, so a page reloaded in the middle of a
 *          batch picks up after the last line that landed. The account check is the caller's (the site's RPC). Pure.
 * Version: 0.2.0 (fix round 2: seen in any status)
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
