/**
 * Purpose: the sponsor's BD statement (V5-PROGRAM-SPEC 1.0 §9.4: "the sponsor's BD: 10% of Brot's part of the prize";
 *          flows §5.5, §5.6; Sprint 32; Sprint 31's pipeline, program `sponsor-bd`): for each prize a third-party
 *          sponsor added (`SponsorPrizeAdded` with `isCreator` false: the creator's own prize is not a sponsorship,
 *          §5.5), the BD the sponsor registry names for the sponsor's wallet when the prize was added earns 10% of
 *          Brot's part of it (`brotLamports`), rounded down to the lamport [FD rate; PROP rounding, Sprint 14's rule].
 *          Brot's part reaches the fee vault at the add and never returns (§5.5, "Brot always takes the fee"), so it is
 *          earned from the add's block time whatever the campaign's outcome [PROP]. Paid to the BD's payout wallet in
 *          force at the add; nothing for a BD whose contract had ended. A prize with no block time is held. Every
 *          amount is cumulative. Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { revive, STORED_EVENT, type StoredEvent } from "../../../indexer/src/codec";
import type { EarnedFile } from "../payouts/earned";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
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
  slot: number;
};
export type SponsorBdStatement = { file: EarnedFile; lines: SponsorBdLine[]; held: { what: string; reason: string }[] };

export function sponsorBdStatement(i: {
  indexer: IndexerFile;
  asOf: AsOf;
  bds: BdRegistry;
  sponsors: SponsorRegistry;
}): SponsorBdStatement {
  const rows = i.indexer.db
    .query(
      `SELECT campaign, opening, ${STORED_EVENT} FROM events WHERE name = 'SponsorPrizeAdded' AND slot <= ?
       ORDER BY slot, ord, ix_index, inner_index`,
    )
    .all(Number(i.asOf.slot)) as (StoredEvent & { campaign: string; opening: number })[];
  const sums = new Sums();
  const lines: SponsorBdLine[] = [];
  const held: { what: string; reason: string }[] = [];
  for (const row of rows) {
    const event = revive(row);
    if (event.name !== "SponsorPrizeAdded" || event.data.isCreator) continue;
    const what = `${row.campaign}:${row.opening}:${event.data.sponsor}`;
    if (event.blockTime === null) {
      held.push({ what, reason: "the prize was added with no block time" });
      continue;
    }
    const at = Number(event.blockTime);
    const sponsor = sponsorOfWallet(i.sponsors, event.data.sponsor, at);
    const bd = sponsor?.version.bd ? i.bds.bds.get(sponsor.version.bd) : undefined;
    if (!sponsor || !bd || (bd.endedAt !== null && bd.endedAt <= at)) continue;
    const wallet = walletAt(bd, at);
    if (wallet === null) continue;
    const earned = partOf(event.data.brotLamports, SPONSOR_BD_RATE);
    sums.add(wallet, "sponsor-bd", earned);
    lines.push({
      ...{ campaign: `${row.campaign}:${row.opening}`, sponsor: sponsor.id, bd: bd.id, wallet },
      ...{ brot_lamports: event.data.brotLamports.toString(), earned: earned.toString(), slot: row.slot },
    });
  }
  return { file: earnedFileOf("sponsor-bd", i.asOf, sums, BD_RULES), lines, held };
}
