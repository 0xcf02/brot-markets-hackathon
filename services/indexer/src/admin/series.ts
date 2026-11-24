/**
 * Purpose: the team's series (the admin panel's chart): the last 30 UTC days, 12 weeks (from Monday) and 12 months,
 *          each bucket with its volume and entries (`EntryAdded` by block time), its active wallets (an entry or an
 *          opening, as wallets.ts counts them) and Brot's fees (`FeeCollected` by block time). The current bucket is
 *          last and still running; a bucket without activity is there with zeros, so the chart's axis has no holes.
 *          Since Sprint 47's fix round, read through the metric views: house demonstrations out (metric-views.ts).
 * Version: 0.1.0
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 47 (lane qs)
 *
 * UTC, not São Paulo: a bucket is grouped in SQL, which knows no time zones, and the rolling 24-hour and 7-day figures
 * (DAU, WAU, the fees of the last day) already answer "today" in any zone. Entries and fees the node gave no block
 * time are in the totals and never in a bucket.
 */
import { ADMIN_SERIES_SIZE, type AdminBucket, type AdminMetrics, type AdminPeriod } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { ACTS } from "./wallets";
import { DAY, lamportSum, many, notUsdc } from "./sql";

const WEEK = 7 * DAY;
/** 1970-01-05, the first Monday of Unix time: weeks are counted from it. */
const MONDAY = 4 * DAY;

/** The SQL that turns the Unix time `t` into the start of its bucket. */
function bucketOf(period: AdminPeriod, t: string): string {
  if (period === "day") return `((${t}) / ${DAY}) * ${DAY}`;
  if (period === "week") return `(((${t}) - ${MONDAY}) / ${WEEK}) * ${WEEK} + ${MONDAY}`;
  return `CAST(strftime('%s', ${t}, 'unixepoch', 'start of month') AS INTEGER)`;
}

/** Every bucket's start, oldest first, the one holding `now` last. */
export function bucketStarts(period: AdminPeriod, now: number): number[] {
  const size = ADMIN_SERIES_SIZE[period];
  const back = (i: number) => size - 1 - i;
  if (period === "day") return Array.from({ length: size }, (_, i) => Math.floor(now / DAY) * DAY - back(i) * DAY);
  if (period === "week") {
    const current = Math.floor((now - MONDAY) / WEEK) * WEEK + MONDAY;
    return Array.from({ length: size }, (_, i) => current - back(i) * WEEK);
  }
  const at = new Date(now * 1_000);
  return Array.from({ length: size }, (_, i) => Date.UTC(at.getUTCFullYear(), at.getUTCMonth() - back(i), 1) / 1_000);
}

function seriesOf(store: Store, period: AdminPeriod, now: number): AdminBucket[] {
  const starts = bucketStarts(period, now);
  const from = { from: starts[0] };
  const entries = many<{ b: number; volume: string; entries: number }>(
    store,
    `SELECT ${bucketOf(period, "block_time")} AS b, ${lamportSum("amount")} AS volume, COUNT(*) AS entries
     FROM metric_entries x WHERE block_time >= $from AND ${notUsdc("x")} GROUP BY b`,
    from,
  );
  const wallets = many<{ b: number; wallets: number }>(
    store,
    `SELECT ${bucketOf(period, "t")} AS b, COUNT(DISTINCT wallet) AS wallets FROM (${ACTS})
     WHERE t >= $from GROUP BY b`,
    from,
  );
  const fees = many<{ b: number; revenue: string }>(
    store,
    `SELECT ${bucketOf(period, "block_time")} AS b, ${lamportSum("json_extract(data, '$.amount')")} AS revenue
     FROM metric_events x WHERE name = 'FeeCollected' AND block_time >= $from AND ${notUsdc("x")} GROUP BY b`,
    from,
  );
  const byStart = <T extends { b: number }>(rows: T[]) => new Map(rows.map((r) => [r.b, r]));
  const [e, w, f] = [byStart(entries), byStart(wallets), byStart(fees)];
  return starts.map((start) => ({
    start: String(start),
    volume: e.get(start)?.volume ?? "0",
    entries: String(e.get(start)?.entries ?? 0),
    wallets: String(w.get(start)?.wallets ?? 0),
    revenue: f.get(start)?.revenue ?? "0",
  }));
}

export function series(store: Store, now: number): AdminMetrics["series"] {
  return { day: seriesOf(store, "day", now), week: seriesOf(store, "week", now), month: seriesOf(store, "month", now) };
}
