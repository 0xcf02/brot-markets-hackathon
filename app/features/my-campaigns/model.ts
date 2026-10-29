/**
 * Purpose: "My campaigns" as pure values, from the rows of "My entries" (my-entries/model.ts, the same chain reads):
 *          the campaigns this wallet opened, live first; the entries in their pots (YES and NO, as each account holds
 *          them; a closed account is counted apart, since its pot is gone with it); the creator share received (the
 *          stored amount once the account says it was sent, else the wallet's settlement events, never both) and still
 *          waiting (due, or reserved in the vault); the estimate of a live campaign's share at its own rate, and of all
 *          of them; and the all-time figures of the periods: the entries (a live pot from the chain, a closed
 *          campaign's from the indexer when it answered), the share received, what opening cost and what came back
 *          (ledger.ts). The page shows the invitation while `rows` is empty and the figures otherwise.
 * Version: 0.2.1 (Sprint 34: the share's rate is the campaign's or the config's; 0.2.0, the all-time figures)
 * Sprint:  the creator's page (after Sprint 19's creation box); 34
 */
import type { Row } from "../my-entries/model";
import { sumOf, type Move } from "./ledger";
import type { Figures } from "./periods";

/**
 * The Loaf tier's default creator share (V5-PROGRAM-SPEC §5.1), used by the invitation's example only until the
 * config is read (creator-empty.tsx takes the config's first tier then). Never a campaign's rate.
 */
export const ONE_PERCENT_BPS = 100;
/** The invitation's example: what bakers enter in all, in lamports. */
export const EXAMPLE_ENTRIES = 250_000_000_000n;

export type CreatorView = {
  /** The campaigns this wallet opened: those still taking entries or waiting for a result, then the answered ones. */
  live: Row[];
  answered: Row[];
  /** YES and NO entries over the campaigns whose account is still on-chain. */
  entries: bigint;
  /** Campaigns closed after every payout: their pots cannot be read any more. */
  uncounted: number;
  shareReceived: bigint;
  shareWaiting: bigint;
};

const LIVE: ReadonlySet<Row["state"]> = new Set(["open", "closed", "in_review", "contested"]);

export const isLive = (row: Row): boolean => LIVE.has(row.state);

/** `bps` of `lamports`, rounded down as the program rounds. */
export const shareOf = (lamports: bigint, bps: number): bigint => (lamports * BigInt(bps)) / 10_000n;

/** What a live campaign's 1% would be if its pot split now; `null` for a team campaign or an empty pot. */
export function liveShare(row: Row): bigint | null {
  if (!row.pot || row.team || row.opener) return null;
  const share = shareOf(row.pot.yes + row.pot.no, row.pot.shareBps);
  return share > 0n ? share : null;
}

/** The creator share this row has paid the wallet: the account's own record once sent, else the events read. */
export function shareReceivedIn(row: Row): bigint {
  const share = row.opener?.share;
  return share?.status === "paid" ? share.amount : row.received.asCreator;
}

/** The creator share this row still owes the wallet: due, or kept in the vault for an empty wallet. */
export function shareWaitingIn(row: Row): bigint {
  const share = row.opener?.share;
  return share && (share.status === "due" || share.status === "reserved") ? share.amount : 0n;
}

export function creatorView(summary: { rows: readonly Row[] }): CreatorView {
  const mine = summary.rows.filter((row) => row.isCreator);
  let entries = 0n;
  let uncounted = 0;
  let shareReceived = 0n;
  let shareWaiting = 0n;
  for (const row of mine) {
    if (row.pot) entries += row.pot.yes + row.pot.no;
    else uncounted += 1;
    shareReceived += shareReceivedIn(row);
    shareWaiting += shareWaitingIn(row);
  }
  return {
    live: mine.filter(isLive),
    answered: mine.filter((row) => !isLive(row)),
    entries,
    uncounted,
    shareReceived,
    shareWaiting,
  };
}

/** How many campaigns this wallet opened: the one number the page's wrapper decides by. */
export const openedCount = (view: CreatorView): number => view.live.length + view.answered.length;

/** The 1% every live pot would pay its creator if it split now: an estimate. */
export const estimateOf = (view: CreatorView): bigint =>
  view.live.reduce((sum, row) => sum + (liveShare(row) ?? 0n), 0n);

/**
 * The creator's all-time figures: the entries (each pot still on-chain, else the indexer's sum for a closed campaign;
 * one that neither counts is `uncounted`), the 1% received (the rows'), what opening cost and what came back (the 1%
 * and any returned prize and opening fee).
 */
export function allTimeOf(view: CreatorView, moves: readonly Move[], indexed: ReadonlyMap<string, bigint> | null) {
  let entries = 0n;
  let uncounted = 0;
  for (const row of [...view.live, ...view.answered]) {
    if (row.pot) entries += row.pot.yes + row.pot.no;
    else if (indexed?.has(row.campaign)) entries += indexed.get(row.campaign)!;
    else uncounted += 1;
  }
  const back = view.shareReceived + sumOf(moves, "prize");
  const figures: Figures = { entries, share: view.shareReceived, paid: sumOf(moves, "opening"), back };
  return { figures, uncounted };
}
