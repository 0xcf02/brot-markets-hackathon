/**
 * Purpose: what the summary says for Sprint 26's added prizes, from their own bytes (V5-PROGRAM-SPEC 1.0.5 section
 *          5.5): an add (the campaign, the sponsor, the US$ and the most it can cost, the SOL price below which that
 *          bound refuses it, the split at the campaign's rate when the screen read it, where each part goes in each
 *          outcome, the rules the program checks, the rent), a settlement, and what a cancel does to the added
 *          prizes. Kept apart from ./summary-brot.ts, which it would push past 200 lines; read against
 *          `sponsor_add_prize.rs`, `settle_sponsor_prize.rs` and `prizes/rules.rs`.
 * Version: 0.0.2 (the review round: a cancel names the added prizes)
 * Sprint:  26 (sponsorship by added prizes)
 */
import type { Campaign } from "../read/accounts";
import { ACCOUNT_LEN, Origin } from "../read/constants";
import { formatBps, formatSol, formatUsdCents } from "../read/format";

/** The runtime's default rent of a 128-byte `PrizeSponsor`, 6,960 lamports a byte with the 128-byte header (1,781,760). */
export const DEFAULT_PRIZE_SPONSOR_RENT = (BigInt(ACCOUNT_LEN.prizeSponsor) + 128n) * 6_960n;

type Said = { text: string; lamports: bigint };
type Slots = Record<string, { address: string }>;

/** The split in words: exact at the campaign's copied `sponsor_prize_bps` when the screen read it. */
export function splitText(campaign: Campaign | undefined): string {
  if (campaign === undefined) return "split at the campaign's prize share";
  const bps = campaign.sponsorPrizeBps;
  return `${formatBps(bps)} of it the pot part and ${formatBps(10_000 - bps)} Brot's part`;
}

/**
 * `sponsor_add_prize`: the most it takes from the sponsor is `max_lamports`, the whole charge into the campaign's
 * vault, plus the `PrizeSponsor`'s rent, which comes back when the prize settles.
 */
export function describeSponsorAddPrize(d: Record<string, any>, a: Slots, about: string, campaign?: Campaign): Said {
  const usd: bigint = d.usd;
  const most: bigint = d.maxLamports;
  const price =
    most === 0n
      ? ""
      : ` (refused if Pyth's SOL/USD price less its confidence is below ${formatUsdCents((usd * 100_000_000_000n) / most)} when it lands)`;
  return {
    text: `Add a prize to campaign ${a.campaign.address}${about} from ${a.sponsor.address} under creation rules version ${d.expectedParamsVersion}: US$${usd}, at most ${formatSol(most)} SOL${price}, all of it into the campaign's vault, ${splitText(campaign)}; the pot part joins the winners' prize in a split and comes back otherwise, Brot's part waits in the campaign until it closes and comes back with the pot part on a void (not on a creator's cancel or a one-sided pot); refused for the admin or a team key, outside the sponsorship range or past the sponsor places (a third party), below the campaign's minimum entry or above US$1,000,000 (its creator), after entries close, while paused, or for a second prize from this wallet; plus the rent of the PrizeSponsor ${a.prizeSponsor.address}, at most ${formatSol(DEFAULT_PRIZE_SPONSOR_RENT)} SOL (returned to the sponsor when the prize settles)`,
    lamports: most + DEFAULT_PRIZE_SPONSOR_RENT,
  };
}

/** `settle_sponsor_prize`: any wallet; what returns goes to the prize's stored sponsor only. */
export function describeSettleSponsorPrize(a: Slots): string {
  return `Settle ${a.sponsor.address}'s added prize on campaign ${a.campaign.address}: its pot part back to that sponsor unless the campaign split, and Brot's part with it on a void or a house campaign's cancel; the PrizeSponsor ${a.prizeSponsor.address} closes, its lamports back to the sponsor (refused before the campaign is finalized, or with another sponsor)`;
}

/** What a cancel does to the campaign's added prizes (Ronaldo, 2026-10-27): each pot part back to its sponsor when the
 * prize settles; Brot's parts back too on a house campaign's cancel, kept by Brot on a paid or credit campaign's.
 * Without the campaign read, both readings are named. */
export function cancelledPrizesText(stored: Campaign | undefined): string {
  if (stored === undefined)
    return "; an added prize's pot part goes back to its sponsor, and its Brot part too on a house campaign, kept by Brot otherwise";
  const [pot, brot] = [stored.sponsorPrizeLamports, stored.sponsorBrotLamports];
  if (pot + brot === 0n) return "";
  return stored.origin === Origin.House
    ? `; the added prizes, ${formatSol(pot + brot)} SOL, go back whole to their sponsors`
    : `; of the added prizes, ${formatSol(pot)} SOL goes back to their sponsors and Brot keeps its ${formatSol(brot)} SOL`;
}
