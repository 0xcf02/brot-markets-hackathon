/**
 * Purpose: one sponsored price account's recorded updates, for the site's live price chart (2026-11-13, the home
 *          page's price campaigns): the rows of the evidence table `feed_history` (feeds.ts), the account the program
 *          itself reads, over the last 24 hours, 7 days or 30 days, thinned to at most `MAX_POINTS` by keeping the
 *          last update of each equal slice of the range, oldest first, each `[publish_time, price]` in the account's
 *          own exponent. The range ends at the later of the indexer's chain time and the account's last recorded
 *          update: the chain time is the block time of the program's last event, hours old when nobody acts on-chain,
 *          while the account keeps being recorded every few minutes (on v5, 2026-11-13, it lagged ten hours and cut
 *          the line there). Display only: the program never reads this. An account the indexer never recorded (no
 *          price campaign used it while the indexer ran) answers no points.
 * Version: 0.1.1 (the range ends at the last update when the chain time lags; 0.1.0, the history)
 * Sprint:  outside the roadmap, 2026-11-13
 */
import type { Store } from "../db/store";

/** Each range's length in seconds. */
export const RANGES = { "24h": 86_400, "7d": 604_800, "30d": 2_592_000 } as const;
export type Range = keyof typeof RANGES;
export const DEFAULT_RANGE: Range = "7d";
/** At most this many points a range: a chart a few hundred pixels wide draws no more. */
export const MAX_POINTS = 400;

export const isRange = (text: string): text is Range => Object.hasOwn(RANGES, text);

type Row = { t: number; p: string; e: number };

export type FeedHistory = {
  account: string;
  range: Range;
  /** Unix seconds: the range's start and end (the later of the indexer's chain time and the last update). */
  from: number;
  to: number;
  /** The exponent of every point's price; null when there is no point. */
  exponent: number | null;
  points: [number, string][];
};

/** The updates of `account` in the range ending at the later of `now` (the chain time) and its last update. */
export function feedHistory(store: Store, account: string, range: Range, now: number | null): FeedHistory {
  const last = store.db
    .query("SELECT max(publish_time) AS t FROM feed_history WHERE feed_account = ?")
    .get(account) as { t: number | null };
  const to = Math.max(now ?? 0, last.t ?? 0);
  const from = to - RANGES[range];
  const rows = store.db
    .query(
      `SELECT publish_time AS t, price AS p, exponent AS e FROM feed_history
       WHERE feed_account = ? AND publish_time > ? AND publish_time <= ? ORDER BY publish_time`,
    )
    .all(account, from, to) as Row[];
  // A feed keeps one exponent; a row in another (never seen) is left out rather than drawn at the wrong scale.
  const exponent = rows.length ? rows[rows.length - 1].e : null;
  const slice = RANGES[range] / MAX_POINTS;
  const kept: { bucket: number; row: Row }[] = [];
  for (const row of rows) {
    if (row.e !== exponent) continue;
    // The range's last second belongs to its last slice, so the points never pass MAX_POINTS.
    const bucket = Math.min(MAX_POINTS - 1, Math.floor((row.t - from) / slice));
    if (kept.length && kept[kept.length - 1].bucket === bucket) kept[kept.length - 1] = { bucket, row };
    else kept.push({ bucket, row });
  }
  return { account, range, from, to, exponent, points: kept.map(({ row }) => [row.t, row.p]) };
}
