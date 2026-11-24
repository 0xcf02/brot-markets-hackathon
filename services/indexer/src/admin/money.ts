/**
 * Purpose: the team's money metrics (the admin panel), from the indexer's books: the volume (every `EntryAdded`, both
 *          sides, late joins included, and the part of the last 24 hours and 7 days by block time) and what every
 *          settlement paid back out; the reserve, what
 *          the program holds for every campaign not yet closed (its pots, its prize and its opening fee, less what its
 *          settlements paid and the fee it moved to the fee vault); Brot's fees (`FeeCollected`, split into the pots'
 *          part and the openings' kept 10%, the last 24 hours and 7 days by block time, and what `FeesSwept` took out to
 *          the fee recipient); and the creators' shares that reached their wallets (`CreatorShareSettled`).
 *          Since Sprint 37's fix round every total here counts SOL only, and USDC is listed apart (`usdcTotals`).
 *          Since Sprint 47's fix round, read through the metric views: house demonstrations out (metric-views.ts).
 * Version: 0.3.0 (Sprint 37's fix round: SOL only, USDC apart)
 * Sprint:  the admin panel (outside the roadmap; asked by Ronaldo on 2026-10-19); 47 (lane qs)
 *
 * The reserve leaves out rent: the vaults are data-less PDAs, and each account's rent goes back to whoever paid it at
 * close. A creator share the program reserved (the creator's wallet was empty) emits no event and stays in the reserve
 * until the close pays it. A campaign that is still open, in review or contested has paid nothing out yet: its whole
 * remainder is `live`; a finalized one is `settling` until its close.
 */
import type { AdminMetrics } from "@brot/sdk/schemas";

import type { Store } from "../db/store";
import { DAY, isUsdc, lamportSum, many, notUsdc, one } from "./sql";

const LIVE = new Set(["Open", "InReview", "Contested"]);

export function volume(store: Store, now: number): AdminMetrics["volume"] {
  const row = one<{ total: string; yes: string; no: string; entries: number; d: string; w: string }>(
    store,
    `SELECT ${lamportSum("amount")} AS total,
       ${lamportSum("CASE WHEN side = 'Yes' THEN amount ELSE 0 END")} AS yes,
       ${lamportSum("CASE WHEN side = 'No' THEN amount ELSE 0 END")} AS no,
       COUNT(*) AS entries,
       ${lamportSum("CASE WHEN block_time >= $day THEN amount ELSE 0 END")} AS d,
       ${lamportSum("CASE WHEN block_time >= $week THEN amount ELSE 0 END")} AS w
     FROM metric_entries x WHERE ${notUsdc("x")}`,
    { day: now - DAY, week: now - 7 * DAY },
  );
  const paid = one<{ paid: string }>(
    store,
    `SELECT ${lamportSum("paid")} AS paid FROM metric_settlements x WHERE ${notUsdc("x")}`,
  ).paid;
  return {
    ...{ total: row.total, yes: row.yes, no: row.no, entries: String(row.entries) },
    ...{ last_24h: row.d, last_7d: row.w, paid_out: paid },
  };
}

export function reserve(store: Store): AdminMetrics["reserve"] {
  const rows = many<{ status: string; held: string; paid: string; fee: string }>(
    store,
    `SELECT c.status,
       CAST(CAST(c.pool_yes AS INTEGER) + CAST(c.pool_no AS INTEGER) + CAST(c.prize_lamports AS INTEGER)
         + CAST(c.opening_fee_lamports AS INTEGER) AS TEXT) AS held,
       (SELECT ${lamportSum("s.paid")} FROM metric_settlements s
         WHERE s.campaign = c.address AND s.opening = c.opening) AS paid,
       (SELECT ${lamportSum("json_extract(e.data, '$.amount')")} FROM metric_events e
         WHERE e.name = 'FeeCollected' AND e.campaign = c.address AND e.opening = c.opening) AS fee
     FROM metric_campaigns c WHERE c.closed = 0 AND c.currency != 'Usdc'`,
  );
  let live = 0n;
  let settling = 0n;
  for (const r of rows) {
    const left = BigInt(r.held) - BigInt(r.paid) - BigInt(r.fee);
    // The books never pay out more than came in; a negative remainder would be a projection bug, shown as nothing.
    const kept = left > 0n ? left : 0n;
    if (LIVE.has(r.status)) live += kept;
    else settling += kept;
  }
  return {
    total: (live + settling).toString(),
    live: live.toString(),
    settling: settling.toString(),
    campaigns: String(rows.length),
  };
}

const FEE = "json_extract(data, '$.amount')";

export function fees(store: Store, now: number): AdminMetrics["fees"] {
  const brot = one<{ total: string; openings: string; campaigns: number; d: string; w: string }>(
    store,
    `SELECT ${lamportSum(FEE)} AS total,
       ${lamportSum("json_extract(data, '$.openingFeeKept')")} AS openings,
       COUNT(DISTINCT campaign || '#' || opening) AS campaigns,
       ${lamportSum(`CASE WHEN block_time >= $day THEN ${FEE} ELSE 0 END`)} AS d,
       ${lamportSum(`CASE WHEN block_time >= $week THEN ${FEE} ELSE 0 END`)} AS w
     FROM metric_events x WHERE name = 'FeeCollected' AND ${notUsdc("x")}`,
    { day: now - DAY, week: now - 7 * DAY },
  );
  const swept = one<{ swept: string }>(
    store,
    `SELECT ${lamportSum("json_extract(data, '$.amount')")} AS swept FROM metric_events WHERE name = 'FeesSwept'`,
  ).swept;
  const creators = one<{ total: string; payouts: number; wallets: number }>(
    store,
    `SELECT ${lamportSum("paid")} AS total, COUNT(*) AS payouts, COUNT(DISTINCT recipient) AS wallets
     FROM metric_settlements x WHERE role = 'creator' AND ${notUsdc("x")}`,
  );
  const fromPots = BigInt(brot.total) - BigInt(brot.openings);
  return {
    brot: {
      total: brot.total,
      from_pots: (fromPots > 0n ? fromPots : 0n).toString(),
      from_openings: brot.openings,
      swept,
      campaigns: String(brot.campaigns),
      last_24h: brot.d,
      last_7d: brot.w,
    },
    creators: { total: creators.total, payouts: String(creators.payouts), wallets: String(creators.wallets) },
  };
}

/**
 * USDC listed apart (Sprint 37's fix round [FD 2026-10-31, Ronaldo; to review with the partners]): its campaigns, its
 * entries' units, its payouts, Brot's fees and the token sweeps, in token units of six decimals, never in a SOL total.
 */
export function usdcTotals(store: Store) {
  const n = (sql: string) => one<{ n: string }>(store, sql).n;
  const FEE_UNITS = "json_extract(data, '$.amount')";
  return {
    campaigns: n("SELECT CAST(COUNT(*) AS TEXT) AS n FROM metric_campaigns WHERE currency = 'Usdc'"),
    volume: n(`SELECT ${lamportSum("amount")} AS n FROM metric_entries x WHERE ${isUsdc("x")}`),
    paid_out: n(`SELECT ${lamportSum("paid")} AS n FROM metric_settlements x WHERE ${isUsdc("x")}`),
    fees: n(`SELECT ${lamportSum(FEE_UNITS)} AS n FROM metric_events x WHERE name = 'FeeCollected' AND ${isUsdc("x")}`),
    swept: n(`SELECT ${lamportSum(FEE_UNITS)} AS n FROM metric_events WHERE name = 'TokenFeesSwept'`),
  };
}
