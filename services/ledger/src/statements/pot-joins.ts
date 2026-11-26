/**
 * Purpose: the counted volume of a pot (QUESTION-FORMATS-SPEC 1.0.5 sections 7.6 and 7.9 rule 6; Sprint 51, lane qs, carried
 *          from Sprint 50's open items: "the ledger's counted volume does not count pots"): what a finalized `Split` pot adds to
 *          the volume behind the Levain goals, by the rule of a campaign's (joins.ts `countedOf`): the on-time joins, leaving out
 *          voucher-funded joins, seeder joins, the opener's own joins and the BD's wallets from the time each became the BD's,
 *          each valued at its `usd_micros` or, for a join the program did not price, at the price ledger's frozen price
 *          (prices/frozen.ts, the same function and the same freeze); a join that cannot be valued makes the count a lower
 *          bound, named in `held`. A house demonstration, a house pot, a pot the indexer cannot tell is not a demonstration
 *          (`house_demo` not 0) and a USDC pot count nothing here (the BD bands and the goals are in lamports and micro-dollars
 *          of SOL). A refunded pot (`OneSided`, `NobodyRight`, `Refund`) counts nothing, as a refunded campaign's entries do not.
 *          The indexer's `pot_entries` hold a wallet's money per answer, never a join, so the joins are read from the stored
 *          `PotJoined` events; whether a join was late is told per answer only (`answer_books.late`), so a pot with any late
 *          money is held and counts nothing rather than count what may have been refunded. Reads only.
 * Version: 0.1.0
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
  block_time: number | null;
};

const NONE = { usdMicros: 0n, wallets: new Set<string>() };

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
  const pots = all.filter(
    (p) => p.house_demo === 0 && p.origin !== "House" && p.currency !== "Usdc" && p.settle_mode === "Split",
  );
  const joinsOf = indexer.db.query(
    `SELECT signature, ix_index, inner_index, json_extract(data, '$.baker') AS baker, json_extract(data, '$.amount') AS amount,
            json_extract(data, '$.usdMicros') AS usd, json_extract(data, '$.flags') AS flags, block_time
       FROM events WHERE name = 'PotJoined' AND subject = ? AND slot >= ? AND slot < ? ORDER BY slot, ord, ix_index, inner_index`,
  );
  const upper = (p: PotRow) =>
    all.find((q) => q.pot === p.pot && q.opening === p.opening + 1)?.opened_slot ?? Number.MAX_SAFE_INTEGER;
  return pots.map((p) => {
    const base = { pot: p.pot, opening: p.opening, creator: p.creator, openedAt: p.opens_at };
    const books = (JSON.parse(p.detail) as { answer_books?: { late: string }[] }).answer_books ?? [];
    if (books.some((a) => BigInt(a.late) > 0n))
      return { ...base, counted: { ...NONE, held: "a late join is not told apart from an on-time one" } };
    let [usdMicros, held] = [0n, null as string | null];
    const wallets = new Set<string>();
    for (const j of joinsOf.all(p.pot, p.opened_slot, upper(p)) as JoinRow[]) {
      const flags = Number(j.flags);
      const out = (flags & (JOIN_FLAGS.voucher | JOIN_FLAGS.seeder)) !== 0 || j.baker === p.creator;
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
