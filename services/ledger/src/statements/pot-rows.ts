/**
 * Purpose: the indexer's file of a pot's life as the ledger's statements read it (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9
 *          rule 6; Sprint 51 lane qs, split out and widened in Sprint 52): every opening of a pot with the joins of its own slots,
 *          the program's lateness rule join by join (`join_race.rs` `late_from`: joined at or after the Cake's `info_at`, and for a race
 *          on prices, a touch recorded, 180 s before it) and when `PotFinalized` landed. Shared by the counted volume (pot-joins.ts:
 *          the Levain goals and the BD's bands) and, until the founders rule on pots, nothing else (the seeders' rebate and the BD's band read none). A house demonstration is `house_demo = 0`
 *          only: a pot the indexer cannot tell about (`null`) is "maybe a demonstration" and is not here. Reads only.
 * Version: 0.1.0
 * Sprint:  52 (lane qs)
 */
import type { IndexerFile } from "./facts";

export type PotRow = {
  pot: string;
  opening: number;
  creator: string;
  opens_at: number;
  opened_slot: number;
  detail: string;
  origin: string;
  currency: string;
  settle_mode: string | null;
  house_demo: number | null;
};
export type JoinRow = {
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

/** Every opening of every pot in the file, its joins, its lateness and its finalization; nothing when the file has no pots. */
export function potRows(indexer: IndexerFile) {
  const present = indexer.db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'pots'").get() !== null;
  // A pot's events carry the pot as their subject and no opening: an opening's joins are the ones from its own `PotOpened`'s
  // slot to the next opening of the same address (a closed pot's address is opened again by the same question).
  const all = present
    ? (indexer.db
        .query(
          `SELECT pot, opening, creator, opens_at, opened_slot, house_demo, origin, currency, settle_mode, detail FROM pots ORDER BY pot, opening`,
        )
        .all() as PotRow[])
    : [];
  const upper = (p: PotRow) =>
    all.find((q) => q.pot === p.pot && q.opening === p.opening + 1)?.opened_slot ?? Number.MAX_SAFE_INTEGER;
  const joins = present
    ? indexer.db.query(
        `SELECT signature, ix_index, inner_index, json_extract(data, '$.baker') AS baker, json_extract(data, '$.amount') AS amount,
                json_extract(data, '$.usdMicros') AS usd, json_extract(data, '$.flags') AS flags,
                json_extract(data, '$.joinedAt') AS joined_at, block_time
           FROM events WHERE name = 'PotJoined' AND subject = ? AND slot >= ? AND slot < ? ORDER BY slot, ord, ix_index, inner_index`,
      )
    : null;
  const recorded = present
    ? indexer.db.query(
        `SELECT json_extract(data, '$.what') AS what, json_extract(data, '$.infoAt') AS info_at FROM events
          WHERE name = 'CakeRecorded' AND json_extract(data, '$.owner') = ? AND slot >= ? AND slot < ? ORDER BY slot, ord, ix_index, inner_index`,
      )
    : null;
  const finalized = present
    ? indexer.db.query(
        `SELECT slot, block_time FROM events WHERE name = 'PotFinalized' AND subject = ? AND slot >= ? AND slot < ? ORDER BY slot LIMIT 1`,
      )
    : null;
  return {
    all,
    joinsOf: (p: PotRow) => (joins?.all(p.pot, p.opened_slot, upper(p)) ?? []) as JoinRow[],
    /** The time from which a join of this opening is late, null for none (the Cake's last `info_at`, less 180 s for a touch race). */
    lateFrom(p: PotRow): bigint | null {
      const rows = (recorded?.all(p.pot, p.opened_slot, upper(p)) ?? []) as { what: number | string; info_at: string | number }[];
      const info = rows.reduce((a, r) => (BigInt(r.info_at) > 0n ? BigInt(r.info_at) : a), 0n);
      if (info === 0n) return null;
      return rows.some((r) => Number(r.what) === 3) ? (info - 180n > 1n ? info - 180n : 1n) : info;
    },
    /** The block time and slot of the opening's `PotFinalized`, null before it (or without a time). */
    finalizedOf(p: PotRow): { slot: number; at: number | null } | null {
      const row = finalized?.get(p.pot, p.opened_slot, upper(p)) as { slot: number; block_time: number | null } | null | undefined;
      return row ? { slot: row.slot, at: row.block_time } : null;
    },
  };
}

/** A join the program judges late (`late_from`): returned whole, it counts nothing. */
export const isLate = (j: JoinRow, late: bigint | null) => late !== null && j.joined_at !== null && BigInt(j.joined_at) >= late;
