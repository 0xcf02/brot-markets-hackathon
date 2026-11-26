/**
 * Purpose: `GET /api/v1/leaderboard` (TP §6; Sprint 13, BR-29): devnet points from the program's events (history.ts)
 *          and the live campaign accounts (the snapshot), through the SDK's rule (`pointsTable`): 1 point per campaign
 *          entered on the side that won, once the result is final and the pot splits (the founder's answer 3a): correct
 *          calls. Since Sprint 34 (D20, 2026-10-24/25) every wallet with an entry is listed, a wallet with no correct
 *          call unranked (`rank` null) at 0, in pages, each with its points only; no amount, no Crumbs, no count of
 *          campaigns entered (Ronaldo, 2026-10-29: with the 0-point wallets listed, `entered − points` counted the
 *          campaigns that scored nothing), no success rate (the privacy review). Seeder joins never count (spec
 *          §5.6): each `EntryAdded` flagged `JOIN_FLAGS.seeder` is dropped before the rule; a voucher join is the baker's entry
 *          (its `VoucherUsed` read as the `EntryAdded` it carries). Wallets whose owner asked to be left out
 *          (hidden.ts) are dropped before ranking. The route takes no wallet: a visitor's page finds its own line in
 *          the list, so a request to Brot never carries a wallet (TP §8.2). Since Sprint 47, a house demonstration
 *          (QUESTION-FORMATS-SPEC 1.0.3 section 7.9) never enters it, by the indexer's own filter (cake-events.ts).
 *          Since Sprint 50, a pot's point (the indexer's pot-points.ts, section 7.6) is summed into the same table.
 *          Since Sprint 51 (lane qs), through the indexer's context of each pot opening (pot-openings.ts), so a house
 *          demonstration earns no point here either and the two boards agree on every pot.
 * Version: 0.4.3 (Sprint 51: the pot context; 0.4.2, Sprint 50: the pot's point; 0.4.1, Sprint 47: house demonstrations out; 0.4.0, Sprint 34, D20: every wallet, seeders out, vouchers in, no
 *          `entered`; 0.3.1, Sprint 08: the SDK's `campaignNow`; 0.3.0, the founder's answer 3a; 0.2.0, Sprint 13)
 * Sprint:  13 (site: ranking, notices and copy); 08; 34; 47 (lane qs)
 */
import {
  BOTH_SIDES_SCORE,
  campaignNow,
  JOIN_FLAGS,
  pointsTable,
  ranksOf,
  type CampaignNow,
  type DecodedEvent,
} from "@brot/sdk/read";

import { withoutHouseDemos } from "../../indexer/src/cake-events";
import { potPointsRows, withPotPoints } from "../../indexer/src/pot-points";
import type { Hidden } from "./hidden";
import type { History } from "./history";
import type { PotOpenings } from "./pot-openings";
import { BadQuery, integer } from "./query";
import type { Row, Snapshot } from "./snapshot";

const KNOWN = new Set(["limit", "offset"]);

/** The rule in words, from the same switch as the table. */
const RULE = [
  "1 point per correct call: a campaign entered on the side that won, once the result is final and the pot splits",
  ...(BOTH_SIDES_SCORE ? [] : ["none for a wallet with entries on both sides"]),
  "none for the creator's own wallet where the creator can control the result",
  "seeder entries are left out; an entry paid with a voucher counts as the baker's",
].join("; ");
/** Sprint 47's fix round (coordinator L6): the clause on a hidden format, said only once kind 19 is switched on. */
const DEMOS = "house demonstrations never count";
export const ruleOf = (kind19On: boolean | undefined) => (kind19On ? `${RULE}; ${DEMOS}` : RULE);

/**
 * The events the points rule reads, as D20 counts them: a voucher join is its baker's `EntryAdded` (the same fields,
 * without the voucher's), and a seeder join, voucher or not, is dropped (spec §5.6).
 */
export function rankedEvents(events: readonly DecodedEvent[]): DecodedEvent[] {
  const out: DecodedEvent[] = [];
  for (const event of events) {
    if (event.name === "VoucherUsed") {
      const { voucher: _voucher, nonce: _nonce, ...data } = event.data;
      if ((data.flags & JOIN_FLAGS.seeder) === 0) out.push({ ...event, name: "EntryAdded", data });
    } else if (event.name !== "EntryAdded" || (event.data.flags & JOIN_FLAGS.seeder) === 0) out.push(event);
  }
  return out;
}

export type LeaderboardQuery = { limit: number; offset: number };
export type Line = { rank: number | null; wallet: string; points: number };

export function parseLeaderboardQuery(url: URL): LeaderboardQuery {
  for (const key of url.searchParams.keys()) if (!KNOWN.has(key)) throw new BadQuery(`unknown parameter: ${key}`);
  return {
    limit: integer(url, "limit", 50, 1, 100),
    offset: integer(url, "offset", 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

/** What a snapshot row's account says now for the points rule: the SDK's `campaignNow` (Sprint 13's rule). */
export const nowOf = (row: Row): CampaignNow => campaignNow(row.campaign, row.view);

/** The ranked lines, computed once per change of the history, the snapshot or the hide list. */
export function createBoard(history: History, hidden?: Hidden, pots?: PotOpenings) {
  let key = "";
  let lines: Line[] = [];
  return (snap: Snapshot): Line[] => {
    const next = `${history.version()}|${snap.takenAt}|${hidden?.version() ?? 0}|${pots?.version() ?? 0}`;
    if (next === key) return lines;
    const now = new Map(snap.rows.map((row) => [row.address.toString(), nowOf(row)] as const));
    const left = hidden?.current() ?? new Set<string>();
    const kept = history.events();
    const events = rankedEvents(withoutHouseDemos(kept));
    // Sprint 51: the pot's context is the indexer's (pot-openings.ts), so a house demonstration earns no point here
    // either and the opener's rule is the same; with none read yet, the older rule (no context) stands.
    const ctx = pots?.current() ?? {};
    const all = withPotPoints(pointsTable(events, now), potPointsRows(kept, ctx)).filter(
      (row) => !left.has(row.wallet),
    );
    const ranks = ranksOf(all);
    lines = all.map((row, i) => ({ rank: ranks[i], wallet: row.wallet, points: row.points }));
    key = next;
    return lines;
  };
}

export function leaderboardOf(history: History, snap: Snapshot, query: LeaderboardQuery, lines: Line[]) {
  return {
    as_of_slot: snap.asOfSlot,
    chain_time: snap.chain.unixTimestamp,
    complete: history.complete(),
    rule: ruleOf(snap.kind19On),
    both_sides_score: BOTH_SIDES_SCORE,
    total: lines.length,
    offset: query.offset,
    limit: query.limit,
    rows: lines.slice(query.offset, query.offset + query.limit),
  };
}
