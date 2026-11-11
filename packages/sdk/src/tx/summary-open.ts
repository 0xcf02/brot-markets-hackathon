/**
 * Purpose: the summary of `user_open_campaign` (A-3), from its own bytes: the question it asks (the target in the feed's
 *          units when the screen read the exponent), its deadline, its creator, the tier it pays at its exact price
 *          and the SOL price below which the payment is refused, the three rents, and the terms it binds through
 *          `params_version` (V5-PROGRAM-SPEC sections 5.1, 5.9 and 5.11).
 * Version: 0.1.0 (Sprint 24: the tier and its exact price, the question marker's rent, the minimum entry in US$;
 *          moved out of ./summary-brot.ts)
 * Sprint:  05 (SDK); 24
 */
import { coCreatorText } from "./summary-free";
import { Tier } from "../read/constants";
import { formatBps, formatSol, formatUsdCents, formatUtc } from "../read/format";

/** The config's terms an opening binds, as the screen read them (`signedTerms`, ../read/accounts.ts). */
export type OpeningTerms = {
  version: number;
  /** The tier these terms are of: shown only when it is the tier the bytes name. */
  tier?: Tier;
  /** The tier's exact price, whole US$ (0 for `Tier.None`). */
  priceUsd?: bigint;
  feeBps: number;
  oneSidedFeeBps: number;
  creatorShareBps: number;
  openingPrizeBps: number;
  /** A sealed entry's split (`sealed_prize_bps`); without it its fee is said as the ceiling. */
  sealedPrizeBps?: number;
  /** The minimum entry in US$, converted at the opening's price (section 5.11). */
  minEntryUsd?: bigint;
  minEntryLamports: bigint;
};

const tierName = (tier: number) => Tier[tier] ?? `tier byte ${tier}`;

/** What the opening pays, in words; the US$ only when the screen read the tier's price. */
function payment(tier: number, usd: bigint | undefined, maxLamports: bigint): string {
  if (tier === Tier.None) return "nothing (a free opening is a team key's; any other signer is refused)";
  const price = usd === undefined ? "at its exact price in the config" : `US$${usd}`;
  const most = `the ${tierName(tier)} tier, ${price}, at most ${formatSol(maxLamports)} SOL into its vault`;
  if (maxLamports === 0n || usd === undefined || usd === 0n) return most;
  return `${most} (refused if Pyth's SOL/USD price less its confidence is below ${formatUsdCents((usd * 100_000_000_000n) / maxLamports)} when it lands)`;
}

/** The terms bound, in words, when the screen read the version the bytes bind (and the tier's, for its numbers). */
function termsText(version: number, tier: number, t: OpeningTerms | undefined): string {
  if (!t || t.version !== version) return `under creation rules version ${version}`;
  const same = t.tier === undefined || t.tier === tier;
  const share = same ? `${formatBps(t.creatorShareBps)} of the entries (none for a team key)` : "the tier's";
  const prize = tier !== Tier.None && same ? `; ${formatBps(t.openingPrizeBps)} of the payment becomes the prize` : "";
  const entries =
    t.minEntryUsd === undefined
      ? `entries from ${formatSol(t.minEntryLamports)} SOL`
      : `entries from US$${t.minEntryUsd} in SOL at the opening's price`;
  return `under creation rules version ${version}: Brot's fee ${formatBps(t.feeBps)} of the losing side; the creator's share ${share}; a one-sided pot's fee ${formatBps(t.oneSidedFeeBps)}; ${entries}${prize}`;
}

/** The opening's line, and the most it takes from the creator's wallet besides the rents. */
export function describeOpening(
  d: Record<string, any>,
  creator: string,
  question: string,
  what: string,
  curve: string,
  terms: OpeningTerms | undefined,
): { text: string; lamports: bigint } {
  const paid = d.tier !== Tier.None;
  const sameTier = terms !== undefined && terms.version === d.expectedParamsVersion && terms.tier === d.tier;
  const usd = sameTier ? terms.priceUsd : undefined;
  return {
    text: `Open campaign #${d.id} on ${what}${curve}, deadline ${formatUtc(d.deadlineAt)}; created by ${creator}, who pays ${payment(d.tier, usd, d.maxLamports)}, plus the rents of the campaign, its vault and its question marker ${question} (returned at close; the marker refuses a question already asked); ${termsText(d.expectedParamsVersion, d.tier, terms)}${coCreatorText(d)}`,
    lamports: paid ? d.maxLamports : 0n,
  };
}
