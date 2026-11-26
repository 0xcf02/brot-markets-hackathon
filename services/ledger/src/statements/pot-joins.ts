/**
 * Purpose: the counted volume of a pot (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9 rule 6; Sprint 51, lane qs, carried
 *          from Sprint 50's open items: "the ledger's counted volume does not count pots"): what a finalized `Split` pot adds to
 *          the volume behind the Levain goals, by the rule of a campaign's (joins.ts `countedOf`): the on-time joins, leaving out
 *          voucher-funded joins, seeder joins, the opener's own joins and the BD's wallets from the time each became the BD's,
 *          each valued at its `usd_micros` or, for a join the program did not price, at the price ledger's frozen price
 *          (prices/frozen.ts, the same function and the same freeze); a join that cannot be valued makes the count a lower
 *          bound, named in `held`. A house demonstration, a house pot and a pot the indexer cannot tell is not a demonstration
 *          (`house_demo` not 0) count nothing here. A refunded pot (`OneSided`, `NobodyRight`, `Refund`) counts nothing, as a
 *          refunded campaign's entries do not. The joins are read from the stored `PotJoined` events, and each is judged late the
 *          way the program does (`join_race.rs` `late_from`): joined at or after the Cake's `info_at`, and for a race on prices
 *          (a touch recorded, `what` 3) 180 s before it (120 s and `CLOCK_MARGIN`). A late join is returned whole and counts
 *          nothing; every other join counts, join by join, as a campaign's do [ORCH under the founder's delegation, 2026-11-26,
 *          for Ronaldo's review]. A USDC pot counts at the rate a campaign's USDC join counts: its `usd_micros`.
 * Version: 0.2.0 (the fix round: late join by join, USDC counted; 0.1.0)
 * Sprint:  51 (lane qs)
 */
import { JOIN_FLAGS } from "@brot/sdk/read";

import { valueJoinFrozen } from "../prices/frozen";
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { IndexerFile } from "./facts";
import { leftOut, type Counted, type Excluded } from "./joins";

export type PotCounted = { pot: string; opening: number; creator: string; openedAt: number; counted: Counted };

type PotRow = { pot: string; opening: number; creator: string; opens_at: number; opened_slot: number; detail: string };
type JoinRow = {
  signature: string;
  ix_index: number;
  inner_index: number;
  baker: string;
  amount: string;
  usd: string;
  flags: number;
  joined_at: string | number | null;
  block_time: number | null;
};

/** Every finalized `Split` SOL pot of a paid or credit opening, with what its joins add to the counted volume. */
export function countedPots(
  indexer: IndexerFile,
  excluded: Excluded,
  prices: Store,
  params: ValuationParams,
): PotCounted[] {
  const present = indexer.db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pots'").get() !== null;
  if (!present) return [];
  // A pot's events carry the pot as their subject and no opening: an opening's joins are the ones from its own `PotOpened`'s
  // slot to the next opening of the same address (a closed pot's address is opened again by the same question).
  const all = indexer.db
    .query(
      `SELECT pot, opening, creator, opens_at, opened_slot, house_demo, origin, currency, settle_mode, detail FROM pots ORDER BY pot, opening`,
    )
    .all() as (PotRow & { house_demo: number | null; origin: string; currency: string; settle_mode: string | null })[];
  const pots = all.filter((p) => p.house_demo === 0 && p.origin !== "House" && p.settle_mode === "Split");
  const joinsOf = indexer.db.query(
    `SELECT signature, ix_index, inner_index, json_extract(data, '$.baker') AS baker, json_extract(data, '$.amount') AS amount,
            json_extract(data, '$.usdMicros') AS usd, json_extract(data, '$.flags') AS flags,
            json_extract(data, '$.joinedAt') AS joined_at, block_time
       FROM events WHERE name = 'PotJoined' AND subject = ? AND slot >= ? AND slot < ? ORDER BY slot, ord, ix_index, inner_index`,
  );
  const recordedOf = indexer.db.query(
    `SELECT json_extract(data, '$.what') AS what, json_extract(data, '$.infoAt') AS info_at FROM events
      WHERE name = 'CakeRecorded' AND json_extract(data, '$.owner') = ? AND slot >= ? AND slot < ? ORDER BY slot, ord, ix_index, inner_index`,
  );
  /** The time from which a join of this opening is late, null for none (the Cake's last `info_at`, less 180 s for a touch race). */
  const lateFrom = (p: PotRow, upperSlot: number): bigint | null => {
    const rows = recordedOf.all(p.pot, p.opened_slot, upperSlot) as {
      what: number | string;
      info_at: string | number;
    }[];
    const info = rows.reduce((a, r) => (BigInt(r.info_at) > 0n ? BigInt(r.info_at) : a), 0n);
    if (info === 0n) return null;
    return rows.some((r) => Number(r.what) === 3) ? (info - 180n > 1n ? info - 180n : 1n) : info;
  };
  const upper = (p: PotRow) =>
    all.find((q) => q.pot === p.pot && q.opening === p.opening + 1)?.opened_slot ?? Number.MAX_SAFE_INTEGER;
  return pots.map((p) => {
    const base = { pot: p.pot, opening: p.opening, creator: p.creator, openedAt: p.opens_at };
    let [usdMicros, held] = [0n, null as string | null];
    const wallets = new Set<string>();
    const late = lateFrom(p, upper(p));
    for (const j of joinsOf.all(p.pot, p.opened_slot, upper(p)) as JoinRow[]) {
      const flags = Number(j.flags);
      const out = (flags & (JOIN_FLAGS.voucher | JOIN_FLAGS.seeder)) !== 0 || j.baker === p.creator;
      // A late join is returned whole: it counts nothing, as a campaign's late join does (`countedOf`).
      if (late !== null && j.joined_at !== null && BigInt(j.joined_at) >= late) continue;
      if (out || leftOut(excluded, j.baker, j.block_time)) continue;
      wallets.add(j.baker);
      const key = { signature: j.signature, ixIndex: j.ix_index, innerIndex: j.inner_index };
      const joined = {
        ...{
          lamports: BigInt(j.amount),
          usdMicros: BigInt(j.usd),
          priceMissing: (flags & JOIN_FLAGS.priceMissing) !== 0,
        },
        blockTime: j.block_time === null ? null : BigInt(j.block_time),
      };
      const v = valueJoinFrozen(prices, key, joined, params);
      if ("held" in v) held ??= `join ${j.signature.slice(0, 8)}: ${v.held}`;
      else usdMicros += v.usdMicros;
    }
    return { ...base, counted: { usdMicros, wallets, held } };
  });
}
