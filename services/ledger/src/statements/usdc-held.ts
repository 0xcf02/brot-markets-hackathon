/**
 * Purpose: the statements that pay lamports never pay a USDC campaign's units (red team RT-1, H-1; 2026-11-11): the
 *          seeders' rebate and a refunded voucher's re-issue read each opening's currency from the indexer's file
 *          (`campaigns.currency`, the `CampaignOpened` it stored), and an item of a USDC opening, or of one whose
 *          currency the file does not show, is held with its reason, never added to an earned total, so the signing
 *          file never carries it; the sponsor's BD reads it the same way and pays a USDC prize's in USDC [FD 2026-11-11],
 *          holding only an unknown currency. The partners set the other USDC rules [D-050: vouchers stay SOL in the MVP].
 *          `ledger_usdc_held` (the statement command) counts these held lines. Reads only.
 * Version: 0.1.0
 * Sprint:  outside the roadmap (USDC on devnet, 2026-11-11)
 */
import type { IndexerFile } from "./facts";

/** Why an item of a USDC opening is held: its amounts are units of six decimals, not lamports. */
export const USDC_NOT_LAMPORTS =
  "a USDC campaign: its amounts are USDC units, not lamports; held until the partners set this program's USDC rule";
/** Why an item is held when the indexer's file does not show its opening's currency, or names one it does not know. */
export const CURRENCY_UNKNOWN = "the campaign's currency is unknown to the indexer: held rather than paid as lamports";

/** The reasons above: the lines `ledger_usdc_held` counts. */
export const USDC_REASONS: ReadonlySet<string> = new Set([USDC_NOT_LAMPORTS, CURRENCY_UNKNOWN]);

/** A reader of one opening's currency in `indexer`: "Sol", "Usdc", or `null` when missing or unknown. */
export function currencyAt(indexer: IndexerFile): (campaign: string, opening: number) => "Sol" | "Usdc" | null {
  const query = indexer.db.prepare("SELECT currency FROM campaigns WHERE address = ? AND opening = ?");
  return (campaign, opening) => {
    const row = query.get(campaign, opening) as { currency: string } | null;
    // The indexer writes "unknown" for a currency byte it does not know.
    return row?.currency === "Sol" || row?.currency === "Usdc" ? row.currency : null;
  };
}

/**
 * A reader of one opening's currency in `indexer`: `null` when the item may be paid in lamports (a SOL opening), else
 * the reason it is held.
 */
export function lamportsOnly(indexer: IndexerFile): (campaign: string, opening: number) => string | null {
  const of = currencyAt(indexer);
  return (campaign, opening) => {
    const currency = of(campaign, opening);
    return currency === "Sol" ? null : currency === "Usdc" ? USDC_NOT_LAMPORTS : CURRENCY_UNKNOWN;
  };
}

/** How many of `held` were held for a currency that is not SOL. */
export const usdcHeldCount = (held: readonly { reason?: unknown }[]): number =>
  held.filter((h) => typeof h.reason === "string" && USDC_REASONS.has(h.reason)).length;
