/**
 * Purpose: the sponsor's BD statement (V5-PROGRAM-SPEC 1.0.5 §9.4: "the sponsor's BD: 10% of Brot's part of the prize,
 *          earned only on a part Brot keeps"; flows §5.5, §5.6; Sprint 32; Sprint 31's pipeline, program `sponsor-bd`):
 *          for each prize a third-party sponsor added (`SponsorPrizeAdded` with `isCreator` false: the creator's own
 *          prize is not a sponsorship, §5.5), the BD the sponsor registry named for the sponsor's wallet when the prize
 *          was added, its contract in force then [PROP], earns 10% of Brot's part (`brotLamports`), rounded down to the
 *          lamport [FD rate; PROP rounding, Sprint 14's rule], once the prize settles with Brot's part kept [FD
 *          2026-10-27, Ronaldo; Sprint 26's open item 6]. Brot's part is held in the campaign until close and returns
 *          to the sponsor, with the pot part, on every void and on a house campaign's cancel (§5.5): the settle's
 *          `prizeReturned` is then the add's pot part plus Brot's part, and nothing is earned. In a Split it is 0, and
 *          on a one-sided pot, a pot with no entry or a creator's cancel it is the pot part alone: Brot keeps its part,
 *          and the BD earns at the settle's block time, paid to the BD's payout wallet in force then (Ronaldo's answer
 *          5 of 2026-10-26: what is earned stays with the wallet in force when it was earned) [PROP]. A prize not yet
 *          settled earns nothing yet and is not held; a settle with no block time, or one whose add the indexer does
 *          not show, is held. Every amount is cumulative. Reads only. A USDC prize's part is held, never paid as
 *          lamports (RT-1, statements/usdc-held.ts).
 * Version: 0.1.1 (USDC held; 0.1.0, Sprint 33: earned at the settle, only on a part Brot keeps)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs); 33 (the off-chain half of Sprint 26's rule)
 */
import { revive, STORED_EVENT, type StoredEvent } from "../../../indexer/src/codec";
import type { EarnedFile } from "../payouts/earned";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
import { lamportsOnly } from "../statements/usdc-held";
import { walletAt, type BdRegistry } from "./registry";
import { BD_RULES, partOf, SPONSOR_BD_RATE } from "./rules";
import { sponsorOfWallet, type SponsorRegistry } from "./sponsors";

export type SponsorBdLine = {
  campaign: string;
  sponsor: string;
  bd: string;
  wallet: string;
  brot_lamports: string;
  earned: string;
  /** The settle's slot: when Brot's part was known to be kept. */
  slot: number;
};
export type SponsorBdStatement = { file: EarnedFile; lines: SponsorBdLine[]; held: { what: string; reason: string }[] };

type Row = StoredEvent & { campaign: string; opening: number };
type Added = { at: number | null; brot: bigint; prize: bigint; isCreator: boolean };

/** Whether a settle kept Brot's part: it returned less than the add's pot part and Brot's part together. */
export const brotKept = (added: { prize: bigint; brot: bigint }, returned: bigint): boolean =>
  added.brot > 0n && returned < added.prize + added.brot;

export function sponsorBdStatement(i: {
  indexer: IndexerFile;
  asOf: AsOf;
  bds: BdRegistry;
  sponsors: SponsorRegistry;
}): SponsorBdStatement {
  const rows = i.indexer.db
    .query(
      `SELECT campaign, opening, ${STORED_EVENT} FROM events
       WHERE name IN ('SponsorPrizeAdded', 'SponsorPrizeSettled') AND slot <= ?
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(Number(i.asOf.slot)) as Row[];
  const sums = new Sums();
  const lines: SponsorBdLine[] = [];
  const held: { what: string; reason: string }[] = [];
  const adds = new Map<string, Added>();
  const currency = lamportsOnly(i.indexer);
  for (const row of rows) {
    const event = revive(row);
    if (event.name === "SponsorPrizeAdded") {
      adds.set(`${row.campaign}:${row.opening}:${event.data.sponsor}`, {
        ...{ at: event.blockTime === null ? null : Number(event.blockTime), isCreator: event.data.isCreator },
        ...{ brot: event.data.brotLamports, prize: event.data.prizeLamports },
      });
      continue;
    }
    if (event.name !== "SponsorPrizeSettled") continue;
    const what = `${row.campaign}:${row.opening}:${event.data.sponsor}`;
    const added = adds.get(what);
    if (added === undefined) {
      held.push({ what, reason: "the prize's add is not indexed" });
      continue;
    }
    // The creator's own prize is not a sponsorship; a void or a house cancel returned Brot's part.
    if (added.isCreator || !brotKept(added, event.data.prizeReturned)) continue;
    if (added.at === null || event.blockTime === null) {
      held.push({ what, reason: "the prize was added or settled with no block time" });
      continue;
    }
    const sponsor = sponsorOfWallet(i.sponsors, event.data.sponsor, added.at);
    const bd = sponsor?.version.bd ? i.bds.bds.get(sponsor.version.bd) : undefined;
    if (!sponsor || !bd || (bd.endedAt !== null && bd.endedAt <= added.at)) continue;
    const wallet = walletAt(bd, Number(event.blockTime));
    if (wallet === null) continue;
    // RT-1: Brot's part of a USDC prize is units, never paid as lamports (statements/usdc-held.ts); held only where a
    // BD would earn, so a prize no BD is owed raises no alert week after week (the reviews).
    const notLamports = currency(row.campaign, row.opening);
    if (notLamports !== null) {
      held.push({ what, reason: notLamports });
      continue;
    }
    const earned = partOf(added.brot, SPONSOR_BD_RATE);
    sums.add(wallet, "sponsor-bd", earned);
    lines.push({
      ...{ campaign: `${row.campaign}:${row.opening}`, sponsor: sponsor.id, bd: bd.id, wallet },
      ...{ brot_lamports: added.brot.toString(), earned: earned.toString(), slot: row.slot },
    });
  }
  return { file: earnedFileOf("sponsor-bd", i.asOf, sums, BD_RULES), lines, held };
}
