/**
 * Purpose: "My campaigns" as pure values, from the rows of "My entries" (my-entries/model.ts, the same chain reads):
 *          the campaigns this wallet opened, live first; the entries in their pots (YES and NO, as each account holds
 *          them; a closed account is counted apart, since its pot is gone with it); the creator share received (the
 *          stored amount once the account says it was sent, else the wallet's settlement events, never both) and still
 *          waiting (due, or reserved in the vault); and the estimate of a live campaign's 1%. The page shows the
 *          invitation while `rows` is empty and the figures otherwise.
 * Version: 0.1.0
 * Sprint:  the creator's page (after Sprint 19's creation box)
 */
import type { Row } from "../my-entries/model";

/** The creator share the program holds today (GlobalConfig, 100 bps per BP v0.0.4), for the invitation's example. */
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
